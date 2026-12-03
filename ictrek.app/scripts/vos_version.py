"""Validate and bump the VOS package version (plain semver)."""

from pathlib import Path
import re
import sys


APP_DIR = Path(__file__).resolve().parents[1]
SEMVER = re.compile(r"(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)")


def parse(version):
    match = SEMVER.fullmatch(version)
    if not match:
        raise ValueError(f"invalid semver version: {version}")
    return tuple(int(part) for part in match.groups())


def next_version(current, part="patch"):
    major, minor, patch = parse(current)
    if part == "major":
        return f"{major + 1}.0.0"
    if part == "minor":
        return f"{major}.{minor + 1}.0"
    if part == "patch":
        return f"{major}.{minor}.{patch + 1}"
    raise ValueError(f"invalid bump: {part}")


def main():
    args = sys.argv[1:]
    current = (APP_DIR / "VERSION").read_text().strip()
    if args == ["next"]:
        print(next_version(current))
    elif len(args) == 2 and args[0] == "next":
        print(next_version(current, args[1]))
    elif len(args) == 2 and args[0] == "check":
        parse(args[1])
    else:
        raise ValueError("usage: vos_version.py next [patch|minor|major] | check VERSION")


if __name__ == "__main__":
    try:
        main()
    except ValueError as error:
        sys.exit(str(error))
