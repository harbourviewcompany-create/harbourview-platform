# HV-002 recovery image infrastructure — 2026-12-18

Scope: isolated recovery and offline application certification only. Production HOLD.
No new hosted services, database copies, secrets, or changes to the ordered migration ledger.

## Observed baseline

Exact parent dd3f6b7c442b21010a7d3a099d7c62b28aa9c7fb:
[isolated contracts run 50119149645](https://github.com/harbourviewcompany-create/harbourview-platform/actions/runs/50119149645)
passed seven supporting jobs, including native pgvector 0.8.2 and real pg_net 0.20.4.
The full-schema job independently restored 1,206/1,229 migrations, prefix
8b964bb520ee6a2671f1d683328fcab5e77f3c7520d1e16b04b50465ea6e947d.
The original regulator evidence gate still fails P0001 on 0/55 qualifying
jurisdictions. A separately labelled, uncertified downstream diagnostic executed
18 subsequent migrations and found 42703 in 20260926032000_repair_fo_gl_regulatory_evidence_fk.sql.
[Offline application run 50119149465](https://github.com/harbourviewcompany-create/harbourview-platform/actions/runs/50119149465)
passed. Governance remains failed. Do not claim full restoration.

## Registry verification

Live OCI Distribution API GETs on 2026-12-18 verified SHA-256 of the returned
manifest index bytes and Linux/amd64 child manifest bytes at Docker Hub and
AWS Public ECR for postgres, supabase-postgres, storage, python and node.
GitHub Container Registry also returned identical manifests for Supabase
PostgreSQL and storage. Exact digest-qualified sources and config digests are
in tests/recovery/ci-image-lock.json. PostgREST v14.18 has only Docker Hub
verified; the two candidate mirror paths returned unavailable/not found.
Manifest compatibility alone does not establish blob availability or prove an
actual container run; the separate image-acquisition-contract job is intended
to prove the real alternative pull and offline PostgreSQL execution.

## Cache and execution controls

- Only committed digest-qualified sources; validate image config identity and
  Linux/amd64 platform. Two bounded passes over the sources, no mutable-tag
  fallback. Fail explicitly if unavailable.
- Docker containers run by verified config identity with --pull=never.
  The replay checkpoint still identifies its original canonical index digest;
  source and restored containers must independently have the pinned config ID.
- An image cache accepts only a single image with the locked config hash and
  every matching uncompressed rootfs DiffID. Rebuild the archive with only
  validated config, layer and manifest records before loading it. Reject
  malformed archives; no database files are cacheable. Archive storage is
  capped at 3 GiB uncompressed per image, and writes are atomic.
- The GitHub cache composite is present in both recovery workflows. Exact
  keys include the lock and acquisition code hashes, runner OS/architecture
  and image name. Saves occur before SQL replay so the intentional evidence
  gate does not prevent them. Enable repository variable
  HV_RECOVERY_CACHE_ENABLED=1 only after verifying available included
  storage quota; default disabled to avoid unapproved metered storage.
  The alternate/offline contract uses a disposable runner-local archive
  regardless of that variable. The external persistent cache has not been
  demonstrated until an enabled subsequent runner successfully restores it.
- PostgREST is pinned but not mirror-certified. The pg_net fixture still
  requires apt and a commit-pinned source fetch for its native build.
- Local Python archive/acquisition tests and all recovery Bash/YAML syntax
  checks pass. Native execution on the changed head is pending CI; there
  is no Docker daemon in the editing environment.

Use a new independently verified run on the exact resulting commit before
updating any certification or advancing the ordered ledger.

### First exact-head CI result and compatibility correction

Run 50308068872 at d06521a18345855a7347f683ac2799a7b810326a:
the Docker pull returned successfully at both registries, but the strict
config-only daemon ID assumption rejected the image and prevented the native
jobs from starting. The image-acquisition unit tests and migration preparation
passed. The follow-up targets the exact reviewed platform manifest directly,
accepts only the pinned config, platform manifest or index identity from Docker,
and verifies a reconstructed local tag by saving and revalidating its config
and rootfs. Actual runtime identity is used for disconnected containers.
The failed run is not successful native certification.

### Exact corrected-head results

Commit 31b368c0662ca7adfe2d020b04e5c6a3a9450be4, run
[50308509775](https://github.com/harbourviewcompany-create/harbourview-platform/actions/runs/50308509775):
- Job 155180420594: real ECR platform manifest pulled; 460472320-byte public
  PostgreSQL image archive written, original image removed, every layer/config
  independently verified before Docker loaded it, native PostgreSQL query
  passed without a registry pull. RECOVERY_IMAGE_ALTERNATE_AND_OFFLINE_CACHE=PASS.
- Job 155180420691: pgvector 0.8.2, ARTIFACT_EMBEDDING_TRANSACTIONS=PASS.
- Job 155180420251: native pg_net source compiled at 698fb055, actual version
  0.20.4, REAL_PGNET_CONTRACT=PASS.
- Organization restoration, historical source contracts, matrix reconciliation,
  isolated SQL contracts and migration preparation all passed. Full ordered
  migration replay remains separately gated.

### Automatic zero-metered-storage policy

Supersedes the original manual opt-in. The workflow now reads the repository
cache storage limit through GitHub's documented read-only Actions cache endpoint
using the ephemeral GitHub token with Actions read permission. If that endpoint
returns an integer included limit at or below 10 GB, caching is automatically
enabled; if not, no archive is uploaded. The service limit is never modified.
The variable HV_RECOVERY_CACHE_ENABLED=0 disables remote cache use.
A dependent job on a separate fresh runner must obtain an exact cache hit
and verify the archive and run PostgreSQL with pulls disabled before emitting
RECOVERY_CACHE_CROSS_RUNNER=PASS. An unconfirmed quota emits an explicit blocked
receipt, never the pass marker. No historical database contents are cached.
