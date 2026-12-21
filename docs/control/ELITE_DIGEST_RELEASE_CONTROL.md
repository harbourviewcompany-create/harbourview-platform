# Elite Digest release control

Status: **HOLD until the fail-closed production preflight returns GO, the operator explicitly selects `APPLY_PRODUCTION_MIGRATIONS`, confirms independently reviewed private rollback evidence and paused feedback, and the protected `production-database` environment receives its independent approval.**

Source baseline for this release-control review: `d2e03cb13b61da12d37e0ed128032242570963fb`. This is audit metadata, not an activation-SHA lock; production activation must run from the then-current reviewed `main` commit.

## Approved production migration allowlist

Only this exact ordered sequence is approved by this release control:

```text
20260802073000_hv_dedup_assign_restore_hnsw_knn.sql
20260802152500_signal_feedback_api_rpcs.sql
20260802163000_elite_digest_rpc_boundary_hardening.sql
```

The allowlist is machine-readable in:

```text
supabase/release-controls/elite-digest-production-activation.json
```

Each entry must bind the version, exact filename and Git blob SHA. A missing hash,
filename reuse, content change, missing file or duplicate pending version fails the
activation preflight.

## Fail-closed repository-versus-live manifest

`scripts/migration-ledger-manifest.mjs` reads:

1. the complete repository migration directory;
2. the linked Supabase migration-list output;
3. the approved release-control file.

It accepts both ASCII `|` and box-drawing `│` Supabase CLI tables. A nonempty
linked-project result that parses to zero migration rows or zero remote versions
is an error rather than a false green.

The activation preflight returns GO only when all conditions are true:

- no live migration version is missing from the repository;
- the complete repository-only pending set is exactly the three approved versions;
- none of the approved versions is already applied;
- the approved versions are in the documented order;
- each approved filename and mandatory Git blob SHA matches the control file;
- no pending version has multiple migration files;
- no invalid migration filename exists.

Any unrelated pending migration causes HOLD. The manifest is emitted as JSON and
Markdown and retained as workflow evidence.

## Manual production workflow

`.github/workflows/supabase-migrate.yml` remains manual-dispatch only. The default
input is `HOLD`. The write job runs only when the operator explicitly selects
`APPLY_PRODUCTION_MIGRATIONS`, the workflow is dispatched from `main`, the
read-only preflight succeeds, and the `production-database` GitHub environment is
approved.

Configure `production-database` with required reviewers and a `main` deployment
branch restriction before activation. The environment approval is a separate
control from the dispatcher's input. Until that repository setting is verified,
production activation remains HOLD.

The workflow intentionally has `contents: read`; it cannot auto-generate migration
stubs, commit reconciliation files or push to `main`. Both migration workflows use
the same explicit project reference, `zvxdgdkukjrrwamdpqrg`.

Immediately before activation, the workflow regenerates the manifest against
the live ledger, resolves both mandatory content-bound SQL packets, and runs
the preflight. It applies only the exact approved files, registering each ledger
row in the same transaction as that migration. No activation is authorized by
this documentation or by the packet wiring correction.

## Read-only evidence packet

Preflight evidence:

```text
tests/sql/elite_digest_production_preflight_read_only.sql
```

It verifies the exact names of the first six Elite Digest migrations, confirms the
approved three are unapplied, checks PostgreSQL/pgvector/schema/function
prerequisites, rejects feedback duplicates and captures grants, policies, indexes,
function definitions, definition hashes, ACLs and the feedback-content fingerprint
needed for a rollback-forward review.

Postflight evidence:

```text
tests/sql/elite_digest_production_postflight_read_only.sql
```

It verifies exact ledger names, RPC and internal-function existence, RPC grants,
direct-table denial, RLS, service-role access, HNSW function shape, the unique
current-verdict index and feedback integrity. The workflow compares both terminal success receipts and the exact feedback
row count plus SHA-256 fingerprint (ordered, JSON-framed fields, UTC, repeatable
read). Missing, duplicate, malformed or mismatched receipts fail closed. The
Globe release retains its independent zero-row assertion protocol.

Run activation in a controlled window with feedback submissions paused. The
fingerprint is intentionally strict: a concurrent legitimate feedback write also
causes HOLD rather than allowing ambiguous data-preservation evidence after the
migration push.

Both SQL packets use read-only repeatable-read transactions. They do not invoke
the Digest runner, dedup assignment or feedback writer. Each failure branch
raises a SQL error under `ON_ERROR_STOP`; it does not rely on an exit argument
to the psql quit command. The manifest pins each packet's Git blob SHA and
the reviewed protocol. The existing CI fixture now requires real failing exit
statuses for a wrong migration name and an excess anonymous grant, and a
failed integrity comparison for a same-count feedback mutation. Native
execution on the corrected head remains a separate acceptance gate.

Production catalog diagnostics may contain nonpublic metadata. The workflow
keeps full SQL output in a mode-restricted temporary runner directory and
publishes only sanitized PASS status; raw diagnostics are not uploaded to
public GitHub artifacts. Before dispatching APPLY for Elite Digest, obtain
and preserve the full preflight rollback packet in an authorized private
location and have an independent reviewer confirm its availability and paused
feedback. The new default-false confirmation input is an operator attestation,
not independently verified backup custody. No private archive destination is
created or assumed. If that evidence is unavailable, retain HOLD.

## Rollback-forward control

Do not delete migration ledger rows and do not rewrite an applied migration.
Sanitized workflow preflight and activation artifacts are retained for 90 days.
Independently preserve the full preflight packet for the same period in the
reviewed private rollback archive, containing:

- exact migration ledger;
- feedback row count and content fingerprint;
- table ACL, RLS state and policies;
- relevant indexes and constraints;
- function definitions, owners, search paths, ACLs and definition hashes.

If activation fails after a successful migration push, create a new uniquely
versioned forward repair that restores only the reviewed prior contract. Do not
restore the superseded sequential-scan dedup implementation, reopen direct client
feedback-table access or delete operator feedback. A failure before a successful
push does not itself require a rollback-forward migration.

## Current production posture

The August 2, 2026 read-only preflight found the Elite Digest schema and data
prerequisites ready, with zero feedback rows and zero duplicate user/signal
groups. It also found unrelated repository migrations pending outside this
allowlist. Production activation therefore remains HOLD until the generated
manifest proves that the complete pending set is exactly the approved sequence.
