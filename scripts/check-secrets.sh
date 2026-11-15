#!/usr/bin/env bash
# Fails if anything that looks like a private key or secret is in tracked (or staged) files.
# Used by the pre-commit hook (.githooks/pre-commit) and CI. Usage: scripts/check-secrets.sh [--staged]
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"

if [[ "${1:-}" == "--staged" ]]; then
  files=$(git diff --cached --name-only --diff-filter=ACM)
else
  files=$(git ls-files)
fi
[[ -z "$files" ]] && exit 0

# Paths whose 64-hex strings are public data (tx hashes, topics, commit pins, lockfile integrity).
allow='^(contracts/lib/|web/public/runs\.json$|docs/LATENCY\.md$|docs/DEPLOYMENTS\.md$|deployments/|web/src/deployments\.json$|.*package-lock\.json$|.*\.svg$|.*\.png$|.*\.jpg$)'

fail=0
while IFS= read -r f; do
  [[ -f "$f" ]] || continue
  # 1) KEY=0x<64 hex> style assignments, anywhere (even in allowlisted paths)
  if grep -nEi '(PRIVATE_KEY|SECRET|MNEMONIC|TOKEN)[A-Z_]*\s*[=:]\s*["'"'"']?0x[0-9a-f]{64}' "$f" >/dev/null 2>&1; then
    echo "SECRET? key assignment in $f"; grep -nEi '(PRIVATE_KEY|SECRET|MNEMONIC|TOKEN)[A-Z_]*\s*[=:]\s*["'"'"']?0x[0-9a-f]{64}' "$f" | sed -E 's/0x[0-9a-fA-F]{64}/0x<redacted>/g'; fail=1
  fi
  # 2) any PRIVATE_KEY= with a non-placeholder value
  if grep -nE '^\s*(export\s+)?[A-Z_]*PRIVATE_KEY\s*=\s*[^\s<#$]' "$f" >/dev/null 2>&1; then
    echo "SECRET? PRIVATE_KEY with a value in $f"; fail=1
  fi
  # 3) bare 64-hex strings outside allowlisted public-data paths
  if [[ ! "$f" =~ $allow ]]; then
    if grep -nE '(^|[^0-9a-fA-Fx])(0x)?[0-9a-fA-F]{64}([^0-9a-fA-F]|$)' "$f" \
        | grep -vE 'kairos:allow-hex' >/dev/null 2>&1; then
      echo "SECRET? 64-hex string in $f (mark a public constant with 'kairos:allow-hex' on the same line)"
      grep -nE '(^|[^0-9a-fA-Fx])(0x)?[0-9a-fA-F]{64}([^0-9a-fA-F]|$)' "$f" | grep -vE 'kairos:allow-hex' \
        | sed -E 's/[0-9a-fA-F]{64}/<64hex>/g' | head -5
      fail=1
    fi
  fi
done <<< "$files"

if [[ $fail -ne 0 ]]; then echo "secret scan FAILED"; exit 1; fi
echo "secret scan clean ($(echo "$files" | wc -l) files)"
