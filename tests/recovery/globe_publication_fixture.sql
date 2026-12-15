-- Synthetic publication fixture; no real jurisdiction claims.
create schema api;
create role anon nologin;
create role authenticated nologin;
create role service_role nologin;
create table public.countries (
 iso_alpha2 text primary key, verified_regulatory_tier text,
 regulatory_tier_evidence_key text, regulatory_tier_verified_at timestamptz,
 regulatory_tier_expires_at timestamptz, unrelated text
);
insert into public.countries(iso_alpha2) values('XA'),('XA-B');
grant select,update on public.countries to service_role;
