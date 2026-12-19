#!/usr/bin/env bash
set -uo pipefail

: "${GITHUB_TOKEN:?GITHUB_TOKEN is required}"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

fail=0
pass_count=0
fail_count=0
pass_check() { printf 'PASS: %s\n' "$1"; pass_count=$((pass_count+1)); }
fail_check() { printf 'FAIL: %s\n' "$1"; fail_count=$((fail_count+1)); fail=1; }

if python3 scripts/verify_main_ruleset.py; then
  pass_check "active main ruleset matches the canonical governance policy"
else
  fail_check "main ruleset is missing, incomplete, or unverifiable"
fi

workflow_dir="$ROOT/.github/workflows"
mutable_refs=0
while IFS= read -r line; do
  if [[ "$line" =~ uses:[[:space:]]*([^[:space:]#]+)@([^[:space:]#]+) ]]; then
    action_ref="${BASH_REMATCH[2]}"
    if [[ ! "$action_ref" =~ ^[0-9a-fA-F]{40}$ && ! "$line" =~ uses:[[:space:]]*\./ ]]; then printf 'MUTABLE ACTION: %s\n' "$line"; mutable_refs=$((mutable_refs+1)); fi
  fi
done < <(grep -RInE '^[[:space:]-]*uses:[[:space:]]*[^#[:space:]]+@[^#[:space:]]+' "$workflow_dir" 2>/dev/null || true)
if [ "$mutable_refs" -eq 0 ]; then pass_check "all external workflow actions and reusable workflows are pinned to immutable commit SHAs"; else fail_check "$mutable_refs external workflow action/reusable-workflow reference(s) are mutable"; fi

if grep -RInE '^[[:space:]]*pull_request_target[[:space:]]*:' "$workflow_dir" >/tmp/governance-pull-target.txt 2>/dev/null; then cat /tmp/governance-pull-target.txt; fail_check "pull_request_target is prohibited in repository workflows"; else pass_check "no pull_request_target workflow is present"; fi
if grep -RInE 'permissions:[[:space:]]*write-all|^[[:space:]]+permissions:[[:space:]]*write-all' "$workflow_dir" >/tmp/governance-write-all.txt 2>/dev/null; then cat /tmp/governance-write-all.txt; fail_check "permissions: write-all is prohibited"; else pass_check "no workflow grants permissions: write-all"; fi

pr_contents_write=0
while IFS= read -r file; do
  if grep -Eq '^[[:space:]]*pull_request([[:space:]]*:|[[:space:]]*$)' "$file" && grep -Eq '^[[:space:]]+contents:[[:space:]]+write[[:space:]]*$' "$file"; then printf 'PR CONTENTS WRITE: %s\n' "$file"; pr_contents_write=$((pr_contents_write+1)); fi
done < <(find "$workflow_dir" -type f \( -name '*.yml' -o -name '*.yaml' \) -print)
if [ "$pr_contents_write" -eq 0 ]; then pass_check "no pull-request workflow grants repository contents write access"; else fail_check "$pr_contents_write pull-request workflow(s) grant repository contents write access"; fi

production_secret_refs=0
while IFS= read -r file; do
  if grep -Eq '^[[:space:]]*pull_request([[:space:]]*:|[[:space:]]*$)' "$file" && grep -Eq 'secrets[.](SUPABASE_DB_URL|SUPABASE_DB_PASSWORD|SUPABASE_ACCESS_TOKEN|SUPABASE_SERVICE_ROLE_KEY|VERCEL_AUTOMATION_BYPASS_SECRET)' "$file"; then printf 'PR PRODUCTION SECRET: %s\n' "$file"; production_secret_refs=$((production_secret_refs+1)); fi
done < <(find "$workflow_dir" -type f \( -name '*.yml' -o -name '*.yaml' \) -print)
if [ "$production_secret_refs" -eq 0 ]; then pass_check "no pull-request workflow references production database/deployment credentials"; else fail_check "$production_secret_refs pull-request workflow(s) reference production credentials"; fi

if grep -RInE '^[[:space:]]+contents:[[:space:]]+write[[:space:]]*$' "$workflow_dir" >/tmp/governance-contents-write.txt 2>/dev/null; then
  unexpected=$(grep -RlE '^[[:space:]]+contents:[[:space:]]+write[[:space:]]*$' "$workflow_dir" | grep -vE '/deploy-preview\.yml$|/cleanup-preview-branches\.yml$|/marketplace-browser-smoke\.yml$|/sync-figma-tokens\.yml$|/reconstruct-stub-migrations\.yml$|/apply-command-centre-repair\.yml$|/production-admin-security-probe\.yml$|/auto-reconcile-migration-drift\.yml$' || true)
  if [ -n "$unexpected" ]; then printf '%s\n' "$unexpected"; fail_check "contents: write exists outside the explicitly approved controlled workflows"; else pass_check "contents: write is limited to explicitly approved controlled workflows"; fi
else
  pass_check "no workflow grants contents: write"
fi

if grep -RInE 'github\.event\.(pull_request|issue)\.(body|title)' "$workflow_dir" >/tmp/governance-body-title.txt 2>/dev/null; then cat /tmp/governance-body-title.txt; fail_check "workflow directly interpolates attacker-controlled issue/PR body or title data"; else pass_check "no direct issue/PR body or title interpolation detected"; fi

privileged_untrusted_checkout=0
while IFS= read -r file; do
  if grep -Eq 'github\.event\.pull_request\.head\.(sha|repo\.full_name)|refs/pull/\$\{\{[^}]*pull_request[^}]*\}\}/(merge|head)' "$file"; then
    if grep -Eq '^[[:space:]]+contents:[[:space:]]+write[[:space:]]*$|secrets[.](SUPABASE_DB_URL|SUPABASE_DB_PASSWORD|SUPABASE_ACCESS_TOKEN|SUPABASE_SERVICE_ROLE_KEY|VERCEL_AUTOMATION_BYPASS_SECRET)' "$file"; then printf 'PR TRUST-BOUNDARY: %s\n' "$file"; privileged_untrusted_checkout=$((privileged_untrusted_checkout+1)); fi
  fi
done < <(find "$workflow_dir" -type f \( -name '*.yml' -o -name '*.yaml' \) -print)
if [ "$privileged_untrusted_checkout" -eq 0 ]; then pass_check "no privileged workflow checks out untrusted pull-request code"; else fail_check "$privileged_untrusted_checkout privileged workflow(s) contain an untrusted pull-request checkout/fetch pattern"; fi

printf 'GOVERNANCE_POLICY_RESULT=%s PASS_COUNT=%s FAIL_COUNT=%s\n' "$([ "$fail" -eq 0 ] && echo PASS || echo FAIL)" "$pass_count" "$fail_count"
exit "$fail"
