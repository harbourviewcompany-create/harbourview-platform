# Globe publication trust checkpoint — pending review

The endpoint requires a signed exact current manifest, not a database-issued assertion.
Use a separately controlled Ed25519 signing key and independently verified publication inventory. The database/application must not possess the signing private key. A signer MUST validate source evidence, compare retained external history, and maintain a monotonic sequence outside the restored database; it must not blindly sign live responses.

Server configuration (not provisioned):
- HARBOURVIEW_GLOBE_VERSIONED_PUBLICATION=1 only after authorization.
- HARBOURVIEW_GLOBE_CHECKPOINT_PUBLIC_KEY: pinned Ed25519 PEM.
- HARBOURVIEW_GLOBE_SIGNED_CHECKPOINT: JSON with payload (raw signed UTF-8 JSON string) and signature (standard base64).
- Payload: format=1, scope=harbourview-globe-market-access-v1, epoch (database UUID), sequence (positive safe integer), issuedAt/expiresAt (UTC ms, max 15 minutes), root (SHA-256 of JSON array of [jurisdiction,version,digest] sorted by jurisdiction).
- digest = SHA-256 of JSON.stringify({tier,evidenceKey,verifiedAt,expiresAt}) in that order.

Exact-root gating intentionally blocks unanchored new versions as well as restored divergent versions. Signer refresh/availability and trusted configuration rollback protection are required before activation. A restored identical manifest is indistinguishable from identical state; changed data after latest independently signed checkpoint is rejected until the next checkpoint. New devices trust server verification and the external checkpoint, not browser storage. No independent signer, protected trust store, or automatic refresh has been provisioned. Existing browsers retain epoch and per-jurisdiction pins via IndexedDB; epoch changes require explicit reviewed recovery, no automatic reset. Browser deletion/tampering is outside local storage guarantees.

Actual hosted read-only inspection: exposed schemas public, graphql_public, job_search, api; no authenticator max_rows override observed; effective gateway cap not verified. Candidate ledger/RPC absent. Local config max_rows=1000. Scalar manifest/count prevents ordinary row cap truncation, but genuine PostgREST HTTP integration, source-to-evidence publication, rendered browser traces and physical iPhone certification remain required. Do not enable production or fabricate data.
