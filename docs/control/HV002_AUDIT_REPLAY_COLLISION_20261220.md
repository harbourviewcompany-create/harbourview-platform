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

## Elite Digest release assertion integrity correction

Exact PR #2237 head 29b2d8d failed [Elite Digest Release Control run
50629446587](https://github.com/harbourviewcompany-create/harbourview-platform/actions/runs/50629446587):
the generic production activation workflow no longer referenced the Digest SQL
packets, and the Elite manifest omitted their paths. Reintroducing paths alone
would reject valid diagnostic output under the existing zero-row convention.
Also the PostgreSQL 17 psql quit command does not document an exit-code
argument; rely instead on SQL errors under ON_ERROR_STOP and a terminal receipt.

- Both reviewed dispatch manifests now pin both exact SQL packets by Git blob
  SHA and project identity; the resolver fails closed before remote access.
- Elite requires a unique terminal success receipt and same row count plus
  SHA-256 JSON-framed feedback fingerprint before/after migration; concurrent
  legitimate changes are also HOLD. Globe retains zero-row assertion behavior.
- Production stays manually authorized, protected and HOLD by default. Elite
  requires explicit confirmation of independently reviewed private rollback
  evidence and paused feedback. This is an attestation, not verified custody.
  Raw SQL catalog diagnostics never enter public artifacts; the full private
  rollback packet must be separately preserved before activation.
- Local combined Node tests 89 passed, including missing/altered/symlink packet,
  invalid/duplicate/missing receipt, same-count mutation and CLI exit-status
  checks. Existing Python workflow/payload checks, YAML and shell syntax,
  migration classification and ordered nine-file sequence passed. Environment
  manifest 302 variables / 236 static references / 101 workflows; release
  safety shadow 0 errors, warnings or informational findings.
- The CI fixture now includes an exact ledger-name failure, a same-count
  feedback mutation, and a forbidden anonymous grant. PostgreSQL 17 and Docker
  are absent locally, so these native cases and full CI have not executed.
- No canonical SQL migration, approved migration list, hosted data, live
  configuration or credentials were changed. No release dispatch or merge.
  Rollback is candidate commit reversion; never rewrite ledger history.

Native replay, private historical regulator evidence, clinical corpus role
privileges, browser regressions and production ruleset verification remain
separate acceptance gates. Production HOLD.

## Clinical interaction service-role read correction

[Clinical Corpus Depth run 50629446787, job 156224685216](https://github.com/harbourviewcompany-create/harbourview-platform/actions/runs/50629446787/job/156224685216)
failed with HTTP 403 / SQLSTATE 42501 on
`public.clinical_medication_interactions`. The base-table creation and
later read-restoration migrations grant SELECT only to anon/authenticated;
the later `api` security-invoker view grants service-role SELECT but cannot
supply its missing underlying table privilege. The application uses the
service client in the api schema, and explicitly restricts public-facing
results to published, inspectable records.

- Added one pending-review SQL statement granting only SELECT on the existing
  table to service_role; no new canonical migration, release authorization,
  DML grants, public grants, row edits, or RLS-policy changes.
- The existing zero-state CI workflow explicitly rehearses the exact draft
  only after local reset and loopback database validation. Its transactional
  native negative control simulates the missing ACL, tests direct/invoker
  denial, applies the draft twice, checks effective role privilege equivalence
  and row preservation, and verifies published-only anonymous/authenticated
  reads against an under-review fixture. The fixture is rolled back before
  the draft is applied to the disposable DB for the existing REST checks.
- The REST proof now rejects omissions, duplicate identities, unpublished rows
  and unexpected identities in anonymous reads relative to the published
  service result. Seven executable Node cases exercise this comparison; four
  additional cases enforce draft scope and isolated verification wiring.
- Focused combined Node suite: 100/100 passing. Workflow YAML/Bash and JS
  syntax valid. Environment manifest: 303 variables, 237 static references,
  101 workflows; release safety shadow 0 errors, warnings or info.
- Native SQL, PostgREST and the actual application API view are not yet
  certified: local PostgreSQL/Docker/Supabase tooling unavailable; the fixture
  models the real invoker boundary, not the full later API migration chain.
  Draft remains pending explicit release review and independent native
  acceptance. No hosted read, migration, production deploy or merge.

Latest independently observed main `a0f5dd0b0f67424e9b9281d0e4ffaad3160a0ed7`
and audit head `bbffc4301d4c4503e123925766fe552cd48f80f2` advanced
outside this candidate; inspected changes did not overlap these corrections.
Reconcile and certify exact integrated head before any merge.
