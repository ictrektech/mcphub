#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "$0")/../.." && pwd)"
version_file="$root/ictrek.app/VERSION"
mode="${1:-patch}"
[[ "$#" -le 1 && ( "$mode" == patch || "$mode" == minor || "$mode" == major || "$mode" == --dry-run ) ]] || {
  echo "Usage: $0 [patch|minor|major|--dry-run]" >&2
  exit 1
}
# A reverted release leaves its git tags behind while VERSION rolls back, so
# the naive "next patch" can collide with an existing tag. Skip taken numbers
# until the trigger and public tags are free on both the local repo and origin.
tag_taken() {
  git show-ref --verify --quiet "refs/tags/$1" && return 0
  [[ -n "$(git ls-remote --tags origin "refs/tags/$1")" ]]
}

bump_version() {
  # PYTHONDONTWRITEBYTECODE keeps the version probe from littering __pycache__
  # into a worktree the release flow requires to stay clean.
  PYTHONDONTWRITEBYTECODE=1 python3 -c 'import sys; sys.path.insert(0, sys.argv[1]); from vos_version import next_version; print(next_version(sys.argv[2], sys.argv[3]))' \
    "$root/ictrek.app/scripts" "$1" "$2"
}

next_free_version() {
  local version trigger public_tag tries=0
  local part="$mode"
  [[ "$part" == --dry-run ]] && part=patch
  version="$(python3 "$root/ictrek.app/scripts/vos_version.py" next "$part")"
  while (( tries++ < 20 )); do
    trigger="vos-mcphub-v${version}"
    public_tag="v${version}"
    tag_taken "$trigger" || tag_taken "$public_tag" || { printf '%s\n' "$version"; return 0; }
    version="$(bump_version "$version" "$part")"
  done
  echo "no free version found after 20 bumps" >&2
  return 1
}

cd "$root"
if [[ "$mode" == --dry-run ]]; then
  next_free_version
  exit 0
fi
[[ -z "$(git status --porcelain)" ]] || { echo "worktree is not clean" >&2; exit 1; }
branch="$(git symbolic-ref --quiet --short HEAD)"
version="$(next_free_version)"
trigger="vos-mcphub-v${version}"
public_tag="v${version}"
printf '%s\n' "$version" > "$version_file"
git add ictrek.app/VERSION
git commit -m "chore: release VOS mcphub ${version}"
git tag "$trigger"
git push --atomic origin "$branch" "$trigger"
echo "Pushed ${trigger}"
