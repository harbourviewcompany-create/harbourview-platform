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

alter table public.countries enable row level security;
create policy fixture_visible on public.countries for select to anon,authenticated using(iso_alpha2<>'XA-B');
create policy fixture_service on public.countries for all to service_role using(true) with check(true);
grant usage on schema api to anon,authenticated;
grant select(iso_alpha2,verified_regulatory_tier,regulatory_tier_evidence_key,regulatory_tier_verified_at,regulatory_tier_expires_at) on public.countries to anon,authenticated;
create view api.countries with(security_invoker=true) as select iso_alpha2,verified_regulatory_tier,regulatory_tier_evidence_key,regulatory_tier_verified_at,regulatory_tier_expires_at from public.countries;
grant select on api.countries to anon,authenticated;
