#!/usr/bin/env bash
# The gate before every commit; --release also runs one complete mutation campaign.
set -euo pipefail
cd "$(dirname "$0")"
require_clean_tree() {
  local tree_status dist_status
  tree_status=$(git status --porcelain --untracked-files=all)
  dist_status=$(git status --porcelain --ignored --untracked-files=all -- dist)
  if [[ -n $tree_status || -n $dist_status ]]; then
    echo 'check.sh: --release requires a clean tree (including untracked files and ignored files under dist/)' >&2
    exit 1
  fi
}
release=false
if [[ $# -eq 1 && $1 == --release ]]; then
  require_clean_tree
  release=true
elif [[ $# -ne 0 ]]; then
  echo 'usage: ./check.sh [--release]' >&2
  exit 2
fi

scan_secrets=false
if command -v gitleaks >/dev/null; then
  scan_secrets=true
elif [[ $release == true ]]; then
  echo 'check.sh: --release requires gitleaks on PATH' >&2
  exit 1
elif [[ -n ${CI+x} ]]; then
  echo 'check.sh: CI requires gitleaks on PATH' >&2
  exit 1
fi

if ! command -v node >/dev/null; then
  echo 'check.sh: node is required on PATH (see engines.node in package.json)' >&2
  exit 1
fi
node tests/support/check-node.cjs

# Bun follows visible directory symlinks and discovers test dotfiles that the Node glob misses.
find . \( -name node_modules -o -name .git \) -prune -o \
  \( -type f -o -type l \) -print0 | (
  status=0
  while IFS= read -r -d '' path; do
    if [[ -L $path && -d $path ]]; then
      [[ $path == */.* ]] && continue
      printf 'check.sh: directory symlink can hide test files: %s\n' "$path" >&2
      status=1
    elif [[ $path =~ [._]([Tt][Ee][Ss][Tt]|[Ss][Pp][Ee][Cc])\.[^/]*$ ]] &&
      [[ -L $path || ! $path =~ ^\./tests/[^./][^/]*\.test\.ts$ ]]; then
      printf 'check.sh: expected tests/<name>.test.ts, found %s\n' "$path" >&2
      status=1
    fi
  done
  exit "$status"
)
bash tests/support/check-release-tree.sh
python3 tests/mutate-context.py --list
bun run typecheck
bun test --coverage
# Run files serially to keep the compiler growth probe from competing with other tests.
node --test --test-concurrency=1 'tests/*.test.ts'
# A sibling of dist keeps relative source map paths identical.
(
  build_dir=$(mktemp -d './.galley-build.XXXXXXXX')
  trap 'rm -rf -- "$build_dir"' EXIT
  bun run build --outDir "$build_dir"
  git diff --no-index --exit-code -- dist "$build_dir"
)
bash tests/support/check-package.sh
if [[ $scan_secrets == true ]]; then
  gitleaks_flags=(--redact --no-banner --log-level warn)
  gitleaks git . "${gitleaks_flags[@]}"
  gitleaks git . --pre-commit --staged "${gitleaks_flags[@]}"
else
  echo 'check.sh: gitleaks is left out without it'
fi
if [[ $release == true ]]; then
  python3 tests/mutate-context.py
  require_clean_tree
fi
