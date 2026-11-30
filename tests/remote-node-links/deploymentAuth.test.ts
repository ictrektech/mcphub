import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const findByUsername = jest.fn();
const getStoredCredential = jest.fn();
const setCredential = jest.fn();
const resolveDataPlaneToken = jest.fn();

jest.mock('../../src/dao/index.js', () => ({
  getUserDao: () => ({ findByUsername: (...args: unknown[]) => findByUsername(...args) }),
}));

jest.mock('../../src/services/nodeCredentialStore.js', () => ({
  getStoredCredential: (...args: unknown[]) => getStoredCredential(...args),
  setCredential: (...args: unknown[]) => setCredential(...args),
  deleteCredential: jest.fn(),
  resolveDataPlaneToken: (...args: unknown[]) => resolveDataPlaneToken(...args),
}));

import {
  deploymentConfigFor,
  deploymentCredentialKey,
  deploymentTokenEnvName,
  issueDeploymentToken,
  probeDeploymentAuth,
  remediationMessage,
  storeDeploymentToken,
} from '../../src/services/deploymentAuthService.js';
import { getServerEnvironment } from '../../src/services/serverConfigEnvironment.js';

const URL_MCP = 'http://10.144.144.192:42393/mcp';
const TOKEN = 'mcphub_dp_test-token-0123456789abcdef';

type Answer = { status: number; ok: boolean; text: () => Promise<string> };

const answer = (status: number, body = ''): Answer => ({
  status,
  ok: status >= 200 && status < 300,
  text: async () => body,
});

const fetchMock = jest.fn();
const sleep = jest.fn(async () => undefined);

const probe = () =>
  probeDeploymentAuth({
    url: URL_MCP,
    token: TOKEN,
    fetchImpl: fetchMock as unknown as typeof fetch,
    sleepImpl: sleep,
    attempts: 3,
    intervalMs: 1,
  });

const initializer = (body = '') => answer(200, body);
const RESULT_BODY = 'event: message\ndata: {"jsonrpc":"2.0","id":1,"result":{"protocolVersion":"2025-06-18"}}';

beforeEach(() => {
  jest.clearAllMocks();
  findByUsername.mockResolvedValue({ isAdmin: true });
});

describe('deployment credential material', () => {
  it('mints a prefixed, unique, URL-safe token', () => {
    const first = issueDeploymentToken();
    const second = issueDeploymentToken();

    expect(first).toMatch(/^mcphub_dp_[A-Za-z0-9_-]{43}$/);
    expect(first).not.toBe(second);
  });

  it('carries the token only through the scheduler config blob', () => {
    const config = deploymentConfigFor({ token: TOKEN, service: 'demo', nodeId: 'node-a' });

    expect(config).toEqual({
      mcphub: {
        auth: {
          version: 1,
          scheme: 'bearer',
          header: 'Authorization',
          token: TOKEN,
        },
        service: 'demo',
        node: 'node-a',
      },
    });
  });

  it('builds a credential-store key that satisfies the store pattern', () => {
    expect(deploymentCredentialKey('node-a', 'my.svc')).toBe('node-a:my.svc');

    const longKey = deploymentCredentialKey('node-a', 'x'.repeat(64));
    expect(longKey.length).toBeLessThanOrEqual(128);
    expect(longKey).toMatch(/^[A-Za-z0-9._:-]{1,128}$/);
  });

  it('derives a placeholder env name from the node and service', () => {
    expect(deploymentTokenEnvName('node-a', 'my.svc')).toBe('MCP_DEPLOY_TOKEN_NODE_A_MY_SVC');
  });

  it('stores the token under the per-deployment key', async () => {
    await storeDeploymentToken('node-a', 'demo', TOKEN);

    expect(setCredential).toHaveBeenCalledWith('node-a:demo', TOKEN);
  });

  it('resolves the placeholder from the deployment key, not the node token', async () => {
    getStoredCredential.mockResolvedValue(TOKEN);

    const env = await getServerEnvironment({
      type: 'streamable-http',
      url: URL_MCP,
      owner: 'admin',
      dataPlaneTokenEnv: 'MCP_DEPLOY_TOKEN_NODE_A_DEMO',
      dataPlaneCredentialKey: 'node-a:demo',
      headers: { Authorization: 'Bearer ${MCP_DEPLOY_TOKEN_NODE_A_DEMO}' },
    });

    expect(getStoredCredential).toHaveBeenCalledWith('node-a:demo');
    expect(resolveDataPlaneToken).not.toHaveBeenCalled();
    expect(env.MCP_DEPLOY_TOKEN_NODE_A_DEMO).toBe(TOKEN);
  });

  it('withholds the deployment token from a non-admin owner', async () => {
    findByUsername.mockResolvedValue({ isAdmin: false });

    const env = await getServerEnvironment({
      type: 'streamable-http',
      url: URL_MCP,
      owner: 'someone',
      dataPlaneTokenEnv: 'MCP_DEPLOY_TOKEN_NODE_A_DEMO',
      dataPlaneCredentialKey: 'node-a:demo',
      headers: { Authorization: 'Bearer ${MCP_DEPLOY_TOKEN_NODE_A_DEMO}' },
    });

    expect(getStoredCredential).not.toHaveBeenCalled();
    expect(env.MCP_DEPLOY_TOKEN_NODE_A_DEMO).toBeUndefined();
  });
});

describe('deployment auth probe', () => {
  it('accepts a service that denies anonymous calls and accepts the token', async () => {
    fetchMock
      .mockResolvedValueOnce(answer(401))
      .mockResolvedValueOnce(initializer(RESULT_BODY));

    const result = await probe();

    expect(result.verdict).toBe('verified');
    expect(result.verified).toBe(true);
    expect(result.checks.map((check) => check.passed)).toEqual([true, true]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [, anonymousInit] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    const headers = anonymousInit.headers as Record<string, string>;
    expect(headers.authorization).toBeUndefined();
    const [, bearerInit] = fetchMock.mock.calls[1] as unknown as [string, RequestInit];
    expect((bearerInit.headers as Record<string, string>).authorization).toBe(`Bearer ${TOKEN}`);
  });

  it('rejects a service that answers without any credential', async () => {
    fetchMock.mockResolvedValueOnce(initializer(RESULT_BODY));

    const result = await probe();

    expect(result.verdict).toBe('unauthenticated');
    expect(result.verified).toBe(false);
    // One request is enough: the service already proved it has no check.
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(remediationMessage(result, 'demo')).toContain('without a credential');
  });

  it('rejects a service that refuses the injected token', async () => {
    fetchMock
      .mockResolvedValueOnce(answer(401))
      .mockResolvedValueOnce(answer(401));

    const result = await probe();

    expect(result.verdict).toBe('token-rejected');
    expect(result.verified).toBe(false);
    expect(remediationMessage(result, 'demo')).toContain('V_SCHEDULER_BACKEND_CONFIG_B64');
  });

  it('treats a 2xx without a JSON-RPC result as the wrong endpoint', async () => {
    fetchMock
      .mockResolvedValueOnce(answer(401))
      .mockResolvedValueOnce(initializer('<html>not mcp</html>'));

    const result = await probe();

    expect(result.verdict).toBe('token-rejected');
  });

  it('retries while the MCP process is not listening, then reports unreachable', async () => {
    fetchMock.mockImplementation(() => Promise.reject(new Error('ECONNREFUSED')));

    const result = await probe();

    expect(result.verdict).toBe('unreachable');
    // attempts = 3, all anonymous probes.
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(sleep).toHaveBeenCalledTimes(2);
  });

  it('recovers when the service starts answering during the retry window', async () => {
    fetchMock
      .mockRejectedValueOnce(new Error('ECONNREFUSED'))
      .mockResolvedValueOnce(answer(401))
      .mockResolvedValueOnce(initializer(RESULT_BODY));

    const result = await probe();

    expect(result.verdict).toBe('verified');
    expect(result.verified).toBe(true);
  });

  it('refuses a non-http probe target', async () => {
    await expect(
      probeDeploymentAuth({
        url: 'file:///etc/passwd',
        token: TOKEN,
        fetchImpl: fetchMock as unknown as typeof fetch,
        sleepImpl: sleep,
      }),
    ).rejects.toThrow(/Unsupported probe URL protocol/);
  });
});
