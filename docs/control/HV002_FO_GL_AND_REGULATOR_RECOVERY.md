# HV-002 FO/GL and historical regulator recovery — 2026-12-18

Production HOLD. This change is confined to the authorized isolated recovery
branch. The canonical migration files, original 55-regulator assertion,
ordered checkpoint (1,206/1,229, prefix
8b964bb520ee6a2671f1d683328fcab5e77f3c7520d1e16b04b50465ea6e947d)
and release gates remain unchanged.

## FO/GL schema correction

The source-pinned 20260926032000 migration inserts/updates evidence_status
on regulatory_market_access_evidence, which lacks that column in both the
historical migration DDL and current hosted schema. The separate
regulatory_market_access_claims table owns that column. The prepared-workspace
overlay removes only the misplaced column/value/assignment, preserves
claim verification status, types claim date literals explicitly, protects
the one-active-direct-evidence partial unique index, supersedes only the
two incoming direct identities, and refuses mismatched evidence or claim
identities. Execute atomically. The native regression uses the historical
DDL/index, expects SQLSTATE 42703 from the original, checks retained inactive
and inherited evidence, FK-linked claims, and two executions. No assertion
is made about the substantive legal correctness of the historical SQL.

## Historical evidence discovery (read-only, aggregate-only)

Current active Harbourview database: 2,742 exact primary-source registry/hash
joins across 105 jurisdictions, 104 with nonempty retained text, only 12
having both capture and primary verification before September 25, 2026.
Strict successful-capture eligibility: zero. In a separate lineage query,
55 canonical verified regulator rows were created before September 25,
with all 55 having linked historical capture and verification dates,
53 matching all source/registry/capture URLs, all 55 retaining text and
quotes, 54 currently marked extract_failed and one extracted.
None match the currently recorded primary-source hash for their own
jurisdiction, and none meets strict capture eligibility.
73 canonical verified regulator rows and six legacy v2 rows exist now.
Neither the original regulator backfill nor the later FO/GL repair is
present in the hosted migration ledger. This is not proof of ordered replay.
All nine storage buckets checked: 65 objects exclusively in the public
marketplace bucket, no evidence or archive objects. The separate recovery
project remains inactive; no resume, hosted writes, or backup exports.
The 55 canonical records are a concrete original-review lead, not a basis
for reclassifying snapshots or fabricating legacy v2 attestations.
Original bytes and contemporaneous primary-source provenance are still
required; do not substitute present-day captures for the historical gate.

## Registry cache alternative

Actions-cache quota endpoint returned HTTP 402 and remains fail-closed.
GitHub documents Container Registry container-image storage and bandwidth as
currently free (https://docs.github.com/en/billing/concepts/product-billing/github-packages).
Use a dedicated repository-linked registry cache solely for the locked
public PostgreSQL fixture. No production/database bytes or credentials are
pushed, and no package visibility or billing setting is changed. The named
private/default-visibility package is scoped to the recovery workflow;
only the dedicated seed job has packages:write. Its output is the immutable
registry manifest. The independently running read-only consumer must
pull that manifest, validate original locked configuration and every layer,
load a normalized image, and run a native PostgreSQL query with network none
and pulls disabled. Existing PostgreSQL users try this registry cache before
upstream fallback. The original Actions-cache guard is retained.
Disable by setting HV_RECOVERY_CACHE_ENABLED=0 if GitHub announces a pricing
change; do not authorize metered storage. One fixture only until proven.
If registry upload is denied or billing-restricted, no workaround that
incurs costs is allowed.

Local verification: 65 replay/migration tests, 12 acquisition tests, 3
registry-cache tests passed; 13 native fixture markers generated; Bash and
YAML syntax and git diff checks passed. Actual native FO/GL and cross-runner
package acceptance pending exact-head isolated CI. Rollback: revert this
recovery-branch change, leaving canonical migration history and checkpoint
unchanged. No production deployment authorized.

Exact 2af55a4 run 50336122574: registry-cache producer and consumer
were skipped at scheduler admission; the alternate/pull-offline proof
passed, the existing cache quota endpoint still returned 402, and private
registry lookup was unsuccessful. Move branch/repository/explicit opt-out
checks to the runner before authentication or persistence; preserve the
strict guard and permissions. Classify Docker/registry errors without
printing their raw responses; test billing restriction prohibits acquisition
and push. The paused project dashboard redirects to sign-in; no backup was
retrieved or inspected. No new ordered checkpoint or persistent-cache
certificate claimed by this follow-up.

## Native execution receipts

- Exact 2af55a4c4f382caacefaf2656d53c9868ae07fc9, run 50336122574,
  job 155276256536: HV002_FO_GL_EVIDENCE_COMPATIBILITY=PASS, independently
  restored 1206, original regulator gate P0001 observedCount=0. The
  diagnostic then successfully executed all 22 subsequent migrations,
  including 20260926032000 (FO/GL), ending with
  HV002_BLOCKED_SUFFIX_DIAGNOSTIC_STOP=all_probes_executed_not_certified.
  The true ordered count remains 1206/1229; none of the 22 diagnostic
  executions constitute ledger advancement or database certification.
- Exact 6fe0554884e76fbf0506aa2b5c7457d5c1e4f945, run 50336845275:
  registry seed job 155279305866 successfully published the lock-verified
  AWS ECR fixture at
  ghcr.io/harbourviewcompany-create/harbourview-platform/hv002-postgres-cache@sha256:b86568d3e0fe1dfaeff52714f9da36f206a30e4c49131b82bf96982d78627409.
  Separate read-only runner 155279743426 retrieved the exact digest,
  validated config SHA256 50903ccdcab597707a1f61c7ae016a06b0b548da53a6f7ad716d56b072bedba0
  and every rootfs layer, loaded the normalized image, ran native
  PostgreSQL 17 with network none and --pull=never, and emitted
  RECOVERY_CACHE_CROSS_RUNNER=PASS. The Actions-cache 402 is unchanged,
  but no longer prevents cross-runner caching of this one fixture.
- Native pgvector 0.8.2 (job 155276256763) and pg_net 0.20.4 compiled
  HTTPS transaction (job 155276256793) pass; offline application run
  50336122739 passes. None constitutes final database-backed application
  certification. Governance run 50336122871 fails unavailable or incomplete
  main ruleset; no governance change or release authorized.

## Remaining authoritative blocker and handoff

An authenticated owner may inspect the inactive recovery project's
downloadable backup without resuming it:
https://supabase.com/dashboard/project/vxosexkwpqbswusapook
(official paused-project documentation:
https://supabase.com/kb/troubleshooting/restore-project-after-90-days-pause).
The existence/date/content of an appropriate archive is not established.

If an original private archive is located, record original acquisition
metadata and obtain SHA-256 before any unpacking. Keep it outside Git,
Actions artifacts, GHCR, and public storage. Restore to a separate
network-isolated PostgreSQL instance with no hosted credentials, no
scheduled jobs, and read-only provenance inspection. Reconcile the actual
primary-source, registry, and snapshot identifiers and URL/hash joins,
the source date/review timestamps, authoritative source status, and
original raw-byte hashes against contemporaneous archive data. Preserve
original captures, row identities, review metadata, and source lineage;
mismatches are review failures, not automatic repairs. The original gate
requires 55 distinct provenance-backed legacy-v2 jurisdictions; no
current-day, transformed, synthetic, or merely similarly named canonical
records may supply historical proof. Only once validated, design the
content-bound narrowly scoped recovery input for the ordered checkpoint,
replay the unchanged original gate and suffix, then require both clean
replays, a separate cold restore, evaluator and ledger proofs, actual
anon/authenticated app-loader HTTP probes and governance checks.
No archive has been obtained or admitted; production HOLD.

## 2026-12-19 correction to ledger and digest findings

The earlier version-only search missed the deployed regulator backfill.
The hosted ledger maps version 20260925101233 to the name
20260924162000_regulator_evidence_depth_backfill. Its sole statement
matches the previously recorded 3385-byte SHA-256 fingerprint in
HV002_LIVE_MIGRATION_SOURCE_COMPARISON_20261205.json. Supplying the
unmodified statement as UTF-8 on stdin to
`python3 tests/recovery/test_regulator_ledger.py` confirmed 555 matching
tokens after ignoring formatting, line comments and six optional alias
keywords. Both versions retain the legacy v2 threshold. This narrow
comparison is bound to these two fingerprints and does not authorize
migration substitution or prove the execution inputs.

The read-only regulator_historical_integrity.sql query verifies 55/55
linked canonical snapshots using the source-engine-fetch composite digest.
The earlier raw-HTML assumption does not apply to those records. All 55
historical review payloads are internally consistent with the backfill
projection. The quote field stores the source title. Two capture URLs differ
from the recorded authority URLs. The current primary-source join is a
different population. Of 105 matched jurisdictions only one has a matching
composite hash and capture URL, and zero have both that match and success
status. Do not reinterpret a failed extraction as a successful fetch or
infer original timestamp precision from a date. For independent historical
validation seek the dated registry, snapshots and primary-source records
as of the original backfill, including source_snapshot_sha256 and expires_at.
The complete private database is unnecessary if those records and their
provenance are available separately.

## Read-only reconstruction of the September regulator projection

Run tests/recovery/regulator_crosscheck.sql against an authorized private
restore to cross-check source hashes in market access claims and evidence.
The 2026-12-19 aggregate inspection linked all 55 composite digests to
same-jurisdiction claims and evidence by evidence_key. Each review had an
earlier or concurrent evidence row with the same expiry date and a single
candidate timestamp on that date. Evidence metadata agreed on 48 authority
URLs, 47 verification times, 28 effective dates (including null matches),
41 authority names and 23 complete combinations. Claims and evidence may
share an upstream data source. The September hosted migration statements
contained six of the 55 hashes as literals before the backfill.

Generate the read-only comparison with
`python3 tests/recovery/regulator_projection.py`. Inspect the generated
SQL and execute only in an authorized private database. It pins the
repository migration blob, extracts its SELECT and substitutes four CTEs
for the primary sources, registry, snapshots and empty destination. It
never invokes the write statements. This isolates the projection from
later duplicate snapshots and existing legacy rows. It compares the 13
shared fields exactly and separately checks the emitted legacy version.

Observed 55 original reviews, 55 candidate sources, 55 projected
jurisdictions, 55 matches and zero missing provenance identifiers or
non-HTTPS source URLs. Omitting one candidate produced 54 matches.
Invalidating the digest comparison produced zero. All three transactions
were read-only. The projection reuses the review's authority metadata and
verification time and cannot prove the exact earlier primary-source table
or raw transport status. No reconstructed candidate was written, exported
or certified. The date-only expiry check is sufficient to compare this
projection and cannot prove the original time of day.

The unresolved input is a private, independently attributable set of
historical primary-source rows or an equivalent change ledger. Compare
those rows to the 55 candidates before admitting the subset to an isolated
replay. Do not copy a live database into the registry or into CI output.
