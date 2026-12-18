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
