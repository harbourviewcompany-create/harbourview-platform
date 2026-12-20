# HV-002 / PR #2237 — replay workspace version collision

**Production HOLD.** Candidate based on PR #2237 head
`29b2d8d04a9bbda53d84ba5e04d69127d1afe88a`; production main unchanged.
This is an independently scoped correction, not a replacement for the recovery
branch register or the historical regulator-evidence gate.

## Reproduction and correction

[Production Security Hardening run 50629446802](https://github.com/harbourviewcompany-create/harbourview-platform/actions/runs/50629446802),
job 156224685373, fails in local Supabase reset with SQLSTATE 23505, duplicate
ledger version 20260922101715. Prior Node tests missed replay-only foundations.
The canonical migration now exists; its SQL body matches the archived depth
migration exactly after the four header lines. A malformed duplicate FO/GL
object definition supplied unrelated SQL to that depth foundation.

The isolated workspace generator now verifies both source hashes and suppresses
the generated depth migration only when the pinned canonical copy exists. If
it is absent, the exact archive is materialized. Unexpected version collisions
in the complete prepared workspace fail before any rename or patch. No canonical
migration or production ledger is changed. Reuse the complete-workspace
invariant already established on the master recovery branch.

## Fresh local evidence

- Four newly added regression tests failed against the unmodified generator.
- `node --test tests/scripts/production-faithful-migration-replay*.test.mjs tests/scripts/release-closure-migration-classification.test.mjs`: 58 passed, 0 failed.
- Actual apply to disposable copy: 1,304 SQL files, 1,304 unique versions.
- `node scripts/check-release-closure-migration-classification.mjs`: PASS, 88 = 3 approved + 80 deferred + 5 retired; unauthorized candidate unchanged.
- Syntax and diff checks passed. Local Docker, psql and Supabase CLI unavailable:
  native reset, full application and security assertion certification remain pending.
- Rollback: drop this isolated candidate or revert its commit; no deployed or
  canonical schema changes to unwind.

## Master engineering register handoff

Exact master recovery head `75ac9a5a7f3d80a5b1690dafd6e451fff0d08b2c`,
[isolated run 50533633718](https://github.com/harbourviewcompany-create/harbourview-platform/actions/runs/50533633718):
10 support jobs passed, 1206/1229 strict checkpoint. Original P0001 regulator
gate 0/55; all 22 downstream diagnostic steps executed (not certified).
Both anon/authenticated actual Globe HTTP probes succeeded with 291 distinct
jurisdictions and 291 markers each, zero signals. Offline application
50533633701 passed; governance 50533633738 failed. No ledger advancement.
Never substitute the historical regulator evidence or waive its original gate.

Separate audit branch correction must be integrated only after independent review
and native replay certification. No PR opening or production-impacting workflow
dispatch as part of this candidate.

## Independent baseline action-pin correction

[Production Baseline Verification run 50629446582](https://github.com/harbourviewcompany-create/harbourview-platform/actions/runs/50629446582)
failed at the immutable pin checker: 82 references used setup-node v7.2.0
while the checker expected v7.0.0. The upstream release tag resolves to
`8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce`, and its action metadata declares
Node 24. Advance the exact allowlist and align the three remaining v7.0.0
references. The baseline step runs the new regression tests before inventory
verification. No allowed mutable references, no gate suppression. Combined
focused tests: 61 passed; repository pin inventory: all 201 pass.

Two other exact-head failed native workflows (Subnational Regulatory Tier
50629446888 and Regulatory Tier Authority 50629446626) report the same duplicate
migration version as the security workflow. They require native reruns.
Separate clinical corpus service-role privilege, authenticated browser failures,
Elite Digest assertion wiring, and governance ruleset visibility remain open.

The isolated candidate ref observed one invalid PR Agent workflow record
(50643167967), with zero jobs; no workflow dispatch or PR creation. The existing
malformed YAML is unrelated and remains unchanged to avoid enabling paid
advisory review without authorization.
