// Deploy-time data-plane authentication for MCP services running on
// V-Scheduler compute nodes.
//
// A deployed MCP service is reachable over plain HTTP on the node's host port.
// MCPHub is the only legitimate caller, so the service must reject everyone
// else. The control plane offers exactly one way to hand it a secret: the
// deployment `config` object, which the scheduler base64-encodes into
// `V_SCHEDULER_BACKEND_CONFIG_B64` inside the container (see
// V-Scheduler docs/application-backend-deployment.md). No env, mounts or
// commands can be passed otherwise.
//
// Contract v1 — deliberately minimal:
//   * one static Bearer token per deployment, generated here;
//   * the service verifies it on every /mcp request with a constant-time
//     comparison and answers 401 otherwise;
//   * after the container reports running we probe both directions
//     (no token must be denied, the real token must be accepted) and only
//     register the upstream when both hold.

import { createHash, randomBytes } from 'node:crypto';
import {
  deleteCredential,
  getStoredCredential,
  setCredential,
} from './nodeCredentialStore.js';

/** Environment variable the scheduler injects into the container. */
export const DEPLOY_CONFIG_ENV = 'V_SCHEDULER_BACKEND_CONFIG_B64';

/** Field inside `config` that carries the contract below. */
export const DEPLOY_CONFIG_KEY = 'mcphub';

export const DEPLOY_AUTH_VERSION = 1;

const TOKEN_PREFIX = 'mcphub_dp_';

/** A fresh per-deployment secret. 32 random bytes, URL-safe. */
export const issueDeploymentToken = (): string =>
  `${TOKEN_PREFIX}${randomBytes(32).toString('base64url')}`;

/** Value of the `config` field handed to the scheduler. */
export const deploymentConfigFor = (args: {
  token: string;
  service: string;
  nodeId: string;
}): Record<string, unknown> => ({
  [DEPLOY_CONFIG_KEY]: {
    auth: {
      version: DEPLOY_AUTH_VERSION,
      scheme: 'bearer',
      header: 'Authorization',
      token: args.token,
    },
    service: args.service,
    node: args.nodeId,
  },
});

/** Placeholder name used in the persisted upstream config. It is never a real
 * environment variable source: the value comes from node-secrets at connect
 * time, so `/api/servers` only ever shows the `${...}` reference. */
export const deploymentTokenEnvName = (nodeId: string, service: string): string =>
  `MCP_DEPLOY_TOKEN_${nodeId}_${service}`
    .replace(/[^A-Za-z0-9]+/g, '_')
    .toUpperCase()
    .slice(0, 64);

/** Key in node-secrets.json. Matches nodeCredentialStore's id pattern. */
export const deploymentCredentialKey = (nodeId: string, service: string): string => {
  const raw = `${nodeId}:${service}`;
  if (raw.length <= 128) return raw;
  const digest = createHash('sha256').update(raw).digest('hex').slice(0, 16);
  return `${raw.slice(0, 100)}:${digest}`;
};

export const storeDeploymentToken = async (
  nodeId: string,
  service: string,
  token: string,
): Promise<void> => setCredential(deploymentCredentialKey(nodeId, service), token);

export const deleteDeploymentToken = async (
  nodeId: string,
  service: string,
): Promise<void> => deleteCredential(deploymentCredentialKey(nodeId, service));

// ---------------------------------------------------------------------------
// Probe
// ---------------------------------------------------------------------------

export type DeploymentAuthVerdict =
  | 'verified' // both directions hold
  | 'unauthenticated' // the service answered without a token
  | 'token-rejected' // the service rejected the token we injected
  | 'unreachable'; // no usable HTTP answer (not listening, wrong path, slow)

export interface DeploymentAuthCheck {
  name: 'anonymous' | 'bearer';
  status: number | null;
  expected: string;
  passed: boolean;
  detail?: string;
}

export interface DeploymentAuthProbe {
  verdict: DeploymentAuthVerdict;
  verified: boolean;
  checks: DeploymentAuthCheck[];
  /** One-line summary, safe to log. */
  summary: string;
}

export interface ProbeOptions {
  /** MCP endpoint, absolute URL. */
  url: string;
  token: string;
  /** Per-request timeout (default 5000 ms). */
  timeoutMs?: number;
  /** Attempts while the service is not answering yet (default 6). */
  attempts?: number;
  /** Delay between attempts (default 2000 ms). */
  intervalMs?: number;
  /** Injectable for tests. */
  fetchImpl?: typeof fetch;
  /** Injectable for tests: skips the real sleep. */
  sleepImpl?: (ms: number) => Promise<void>;
}

const INITIALIZE_BODY = JSON.stringify({
  jsonrpc: '2.0',
  id: 1,
  method: 'initialize',
  params: {
    protocolVersion: '2025-06-18',
    capabilities: {},
    clientInfo: { name: 'mcphub-deploy-probe', version: '1.0.0' },
  },
});

interface HttpAnswer {
  status: number | null;
  ok: boolean;
  /** True when the body carries a JSON-RPC result (plain JSON or SSE frame). */
  hasResult: boolean;
  error?: string;
}

const postInitialize = async (
  fetchImpl: typeof fetch,
  url: string,
  token: string | undefined,
  timeoutMs: number,
): Promise<HttpAnswer> => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        // Streamable HTTP servers may answer either shape.
        accept: 'application/json, text/event-stream',
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: INITIALIZE_BODY,
      signal: controller.signal,
      redirect: 'manual',
    });
    const text = await response.text().catch(() => '');
    return {
      status: response.status,
      ok: response.ok,
      hasResult: text.includes('"result"'),
    };
  } catch (error) {
    return {
      status: null,
      ok: false,
      hasResult: false,
      error: error instanceof Error ? error.message : String(error),
    };
  } finally {
    clearTimeout(timer);
  }
};

const denied = (status: number | null): boolean => status === 401 || status === 403;

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

/** Rejects anything that is not a plain http(s) URL without embedded
 * credentials, mirroring the address rules used elsewhere for node services. */
const assertProbeUrl = (url: string): URL => {
  const parsed = new URL(url);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Unsupported probe URL protocol: ${parsed.protocol}`);
  }
  if (parsed.username || parsed.password) {
    throw new Error('Probe URL must not embed credentials');
  }
  return parsed;
};

/**
 * Two-way probe. A service that answers an anonymous `initialize` with 2xx has
 * no credential check at all; a service that rejects the injected token has
 * read something other than our config. Only "denied without token" plus
 * "accepted with token" proves the contract.
 */
export const probeDeploymentAuth = async (
  options: ProbeOptions,
): Promise<DeploymentAuthProbe> => {
  const {
    token,
    timeoutMs = 5_000,
    attempts = 6,
    intervalMs = 2_000,
    fetchImpl = fetch,
    sleepImpl = defaultSleep,
  } = options;
  const url = assertProbeUrl(options.url).toString();
  const checks: DeploymentAuthCheck[] = [];

  const anonymous = await postInitialize(fetchImpl, url, undefined, timeoutMs);
  if (denied(anonymous.status)) {
    checks.push({
      name: 'anonymous',
      status: anonymous.status,
      expected: '401/403',
      passed: true,
    });
  } else if (anonymous.ok) {
    checks.push({
      name: 'anonymous',
      status: anonymous.status,
      expected: '401/403',
      passed: false,
      detail: 'The service accepted a request without any credential.',
    });
    return {
      verdict: 'unauthenticated',
      verified: false,
      checks,
      summary: `anonymous initialize answered HTTP ${anonymous.status} (expected 401/403)`,
    };
  } else {
    // Not an auth answer: not listening yet, wrong path, or a crash.
    const check: DeploymentAuthCheck = {
      name: 'anonymous',
      status: anonymous.status,
      expected: '401/403',
      passed: false,
      detail: anonymous.error ?? `Unexpected HTTP ${anonymous.status} without a credential.`,
    };
    return await retryUnreachable(options, url, check, {
      fetchImpl,
      token,
      timeoutMs,
      attempts,
      intervalMs,
      sleepImpl,
      checks,
    });
  }

  let bearer = await postInitialize(fetchImpl, url, token, timeoutMs);
  if (bearer.status === null) {
    // Container is running but the MCP process may still be binding.
    for (let attempt = 1; attempt < attempts && bearer.status === null; attempt += 1) {
      await sleepImpl(intervalMs);
      bearer = await postInitialize(fetchImpl, url, token, timeoutMs);
    }
  }

  const passed = bearer.ok && bearer.hasResult;
  checks.push({
    name: 'bearer',
    status: bearer.status,
    expected: '2xx with a JSON-RPC result',
    passed,
    detail: passed
      ? undefined
      : bearer.status === null
        ? bearer.error ?? 'No answer.'
        : bearer.ok
          ? 'Answered 2xx but without a JSON-RPC result: is this the MCP path?'
          : `Rejected the injected token (HTTP ${bearer.status}).`,
  });

  if (passed) {
    return {
      verdict: 'verified',
      verified: true,
      checks,
      summary: 'anonymous denied, injected token accepted',
    };
  }

  if (bearer.status === null) {
    return {
      verdict: 'unreachable',
      verified: false,
      checks,
      summary: `no answer after ${attempts} attempts: ${bearer.error ?? 'timeout'}`,
    };
  }

  return {
    verdict: 'token-rejected',
    verified: false,
    checks,
    summary: bearer.ok
      ? 'token accepted but the response was not MCP initialize'
      : `injected token rejected with HTTP ${bearer.status}`,
  };
};

/** Retries only the transport-level "nothing answered" case. */
const retryUnreachable = async (
  options: ProbeOptions,
  url: string,
  anonymousCheck: DeploymentAuthCheck,
  ctx: {
    fetchImpl: typeof fetch;
    token: string;
    timeoutMs: number;
    attempts: number;
    intervalMs: number;
    sleepImpl: (ms: number) => Promise<void>;
    checks: DeploymentAuthCheck[];
  },
): Promise<DeploymentAuthProbe> => {
  let last = anonymousCheck;
  for (let attempt = 1; attempt < ctx.attempts; attempt += 1) {
    await ctx.sleepImpl(ctx.intervalMs);
    const answer = await postInitialize(ctx.fetchImpl, url, undefined, ctx.timeoutMs);
    if (denied(answer.status)) {
      ctx.checks.push({
        name: 'anonymous',
        status: answer.status,
        expected: '401/403',
        passed: true,
      });
      const bearer = await postInitialize(ctx.fetchImpl, url, ctx.token, ctx.timeoutMs);
      const passed = bearer.ok && bearer.hasResult;
      ctx.checks.push({
        name: 'bearer',
        status: bearer.status,
        expected: '2xx with a JSON-RPC result',
        passed,
        detail: passed ? undefined : `HTTP ${bearer.status ?? 'no answer'}`,
      });
      return passed
        ? {
            verdict: 'verified',
            verified: true,
            checks: ctx.checks,
            summary: 'anonymous denied, injected token accepted',
          }
        : {
            verdict: bearer.status === null ? 'unreachable' : 'token-rejected',
            verified: false,
            checks: ctx.checks,
            summary: `token check failed: HTTP ${bearer.status ?? 'no answer'}`,
          };
    }
    if (answer.ok) {
      ctx.checks.push({
        name: 'anonymous',
        status: answer.status,
        expected: '401/403',
        passed: false,
        detail: 'The service accepted a request without any credential.',
      });
      return {
        verdict: 'unauthenticated',
        verified: false,
        checks: ctx.checks,
        summary: `anonymous initialize answered HTTP ${answer.status} (expected 401/403)`,
      };
    }
    last = {
      name: 'anonymous',
      status: answer.status,
      expected: '401/403',
      passed: false,
      detail: answer.error ?? `Unexpected HTTP ${answer.status} without a credential.`,
    };
  }
  ctx.checks.push({ ...last, detail: `${last.detail ?? 'No answer'} (after ${ctx.attempts} attempts)` });
  return {
    verdict: 'unreachable',
    verified: false,
    checks: ctx.checks,
    summary: `the MCP endpoint never answered: ${options.url}`,
  };
};

// ---------------------------------------------------------------------------
// Operator-facing remediation text
// ---------------------------------------------------------------------------

const MINIMAL_CHECK_SNIPPET = [
  "  const cfg = JSON.parse(Buffer.from(process.env.V_SCHEDULER_BACKEND_CONFIG_B64 || 'e30=', 'base64'));",
  "  const TOKEN = cfg.mcphub?.auth?.token || '';",
  "  app.use('/mcp', (req, res, next) => {",
  "    const got = (req.headers.authorization || '').replace(/^Bearer\\s+/i, '');",
  '    const ok = TOKEN.length > 0 && got.length === TOKEN.length &&',
  '      timingSafeEqual(Buffer.from(got), Buffer.from(TOKEN));',
  "    if (!ok) return res.status(401).json({ error: 'unauthorized' });",
  '    next();',
  '  });',
].join('\n');

/** Builds the 422 body shown both in the dashboard and in automation output. */
export const remediationMessage = (probe: DeploymentAuthProbe, service: string): string => {
  const lines: string[] = [
    `Deployment of '${service}' was rejected: the MCP service does not enforce the MCPHub bearer contract.`,
  ];
  for (const check of probe.checks) {
    const mark = check.passed ? 'PASS' : 'FAIL';
    lines.push(
      `- [${mark}] ${check.name === 'anonymous' ? 'request without Authorization' : 'request with the injected token'}` +
        ` -> HTTP ${check.status ?? 'no answer'} (expected ${check.expected})` +
        (check.detail ? `: ${check.detail}` : ''),
    );
  }
  if (probe.verdict === 'unauthenticated') {
    lines.push(
      'Cause: the /mcp endpoint returned success without a credential, so anyone who can reach the node port can call it.',
    );
  } else if (probe.verdict === 'token-rejected') {
    lines.push(
      'Cause: the token injected through V_SCHEDULER_BACKEND_CONFIG_B64 was not accepted. Read the token from that variable and compare it verbatim.',
    );
  } else if (probe.verdict === 'unreachable') {
    lines.push(
      'Cause: the MCP endpoint never answered. Check that the image listens on 0.0.0.0, that containerPort matches, and that the MCP path is correct.',
    );
  }
  lines.push('', 'Required implementation (Node.js, ~10 lines):', MINIMAL_CHECK_SNIPPET);
  lines.push(
    '',
    'Contract: every /mcp request must carry "Authorization: Bearer <config.mcphub.auth.token>"; a missing or wrong token must answer 401.',
    'Docker images can read the JSON config from $V_SCHEDULER_BACKEND_CONFIG_B64 (base64).',
    'Docs: docs/features/node-deployment-auth.mdx',
    'The container was removed; redeploy after fixing the service.',
  );
  return lines.join('\n');
};
