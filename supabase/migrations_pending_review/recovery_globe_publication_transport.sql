-- Pending review; apply only after recovery_globe_transactional_publication.sql.
begin;
-- Only current visible jurisdiction identity/version is exposed. History and raw state stay private.
grant usage on schema hv_regulatory_publication to anon, authenticated;
grant select(jurisdiction,version) on hv_regulatory_publication.heads to anon, authenticated;
create policy hv_public_current_version on hv_regulatory_publication.heads
for select to anon,authenticated using (
 exists (select 1 from api.countries c where c.iso_alpha2=jurisdiction
   and state->>'deleted'='false'
   and (state->>'tier') is not distinct from c.verified_regulatory_tier
   and (state->>'evidenceKey') is not distinct from c.regulatory_tier_evidence_key
   and (state->>'verifiedAt')::timestamptz is not distinct from c.regulatory_tier_verified_at
   and (state->>'expiresAt')::timestamptz is not distinct from c.regulatory_tier_expires_at)
);
-- Invoker rights preserve the existing api.countries visibility and column permissions.
-- LEFT JOIN intentionally emits a null version for any visible country missing its matching head.
create function api.globe_publication_heads()
returns table(jurisdiction text,version text,tier text,evidence_key text,verified_at timestamptz,expires_at timestamptz)
language sql stable security invoker set search_path='' as $$
 select c.iso_alpha2,h.version::text,c.verified_regulatory_tier,c.regulatory_tier_evidence_key,
        c.regulatory_tier_verified_at,c.regulatory_tier_expires_at
 from api.countries c left join hv_regulatory_publication.heads h on h.jurisdiction=c.iso_alpha2
 where c.iso_alpha2 is not null order by c.iso_alpha2
$$;
revoke all on function api.globe_publication_heads() from public;
grant execute on function api.globe_publication_heads() to anon,authenticated;
commit;
