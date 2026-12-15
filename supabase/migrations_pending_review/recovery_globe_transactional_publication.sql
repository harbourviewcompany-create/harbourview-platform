-- Pending review only; not in canonical replay or production deployment.
-- Install in a transaction under a migration owner in a disconnected fixture.
begin;
lock table public.countries in share row exclusive mode;
create schema hv_regulatory_publication;
revoke all on schema hv_regulatory_publication from public, anon, authenticated;
create table hv_regulatory_publication.heads (
  jurisdiction text primary key,
  version bigint not null check(version > 0),
  state jsonb not null,
  recorded_at timestamptz not null
);
create table hv_regulatory_publication.events (
  jurisdiction text not null,
  version bigint not null check(version > 0),
  previous_state jsonb,
  state jsonb not null,
  recorded_at timestamptz not null,
  primary key(jurisdiction,version)
);
alter table hv_regulatory_publication.heads enable row level security;
alter table hv_regulatory_publication.events enable row level security;
revoke all on all tables in schema hv_regulatory_publication from public, anon, authenticated, service_role;
-- Existing published fields remain authoritative. No evidence inference.
create function hv_regulatory_publication.record_state(p_key text,p_state jsonb)
returns void language plpgsql security invoker set search_path = '' as $$
declare v bigint; prior jsonb; stamp timestamptz := pg_catalog.clock_timestamp();
begin
  if p_key is null or p_key !~ '^[A-Z]{2}(-[A-Z0-9]{1,8})?$' then
    raise exception 'invalid jurisdiction identity' using errcode='22023';
  end if;
  -- Serialize a jurisdiction even across delete/reinsert; retain tombstones.
  insert into hv_regulatory_publication.heads as h(jurisdiction,version,state,recorded_at)
    values(p_key,1,p_state,stamp)
    on conflict(jurisdiction) do nothing;
  select h.version,h.state into v,prior from hv_regulatory_publication.heads h
    where h.jurisdiction=p_key for update;
  if not exists (select 1 from hv_regulatory_publication.events e where e.jurisdiction=p_key and e.version=v) then
    insert into hv_regulatory_publication.events values(p_key,v,null,p_state,stamp);
  elsif prior is distinct from p_state then
    update hv_regulatory_publication.heads set version=v+1,state=p_state,recorded_at=stamp where jurisdiction=p_key;
    insert into hv_regulatory_publication.events values(p_key,v+1,prior,p_state,stamp);
  end if;
end $$;
revoke all on function hv_regulatory_publication.record_state(text,jsonb) from public,anon,authenticated,service_role;

create function hv_regulatory_publication.capture_country()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if TG_TABLE_SCHEMA <> 'public' or TG_TABLE_NAME <> 'countries' then
    raise exception 'invalid trigger relation';
  end if;
  if TG_OP='DELETE' then
    if OLD.iso_alpha2 is not null then
      perform hv_regulatory_publication.record_state(OLD.iso_alpha2,jsonb_build_object('deleted',true));
    end if;
    return OLD;
  end if;
  if TG_OP='UPDATE' then
    if OLD.iso_alpha2 is distinct from NEW.iso_alpha2 and OLD.iso_alpha2 is not null then
      perform hv_regulatory_publication.record_state(OLD.iso_alpha2,jsonb_build_object('deleted',true));
    end if;
  end if;
  if NEW.iso_alpha2 is not null then
    perform hv_regulatory_publication.record_state(NEW.iso_alpha2,
      jsonb_build_object('deleted',false,'tier',NEW.verified_regulatory_tier,
      'evidenceKey',NEW.regulatory_tier_evidence_key,'verifiedAt',NEW.regulatory_tier_verified_at,
      'expiresAt',NEW.regulatory_tier_expires_at));
  end if;
  return NEW;
end $$;
revoke all on function hv_regulatory_publication.capture_country() from public,anon,authenticated,service_role;
create trigger hv_regulatory_capture after insert or delete or update of iso_alpha2,verified_regulatory_tier,
  regulatory_tier_evidence_key,regulatory_tier_verified_at,regulatory_tier_expires_at
on public.countries for each row execute function hv_regulatory_publication.capture_country();

-- Baseline is an observation of existing publication, not invented prior history.
select hv_regulatory_publication.record_state(c.iso_alpha2,
  jsonb_build_object('deleted',false,'tier',c.verified_regulatory_tier,
    'evidenceKey',c.regulatory_tier_evidence_key,'verifiedAt',c.regulatory_tier_verified_at,
    'expiresAt',c.regulatory_tier_expires_at))
from public.countries c where c.iso_alpha2 is not null order by c.iso_alpha2;

-- Internal transport contract: per-jurisdiction versions avoid global sequence
-- commit-order holes. Current heads collapse intermediate changes, events retain them.
-- No anonymous or authenticated access; public API authorization still requires review.
create function hv_regulatory_publication.changed_heads(p_known jsonb)
returns table(jurisdiction text,version text,state jsonb)
language plpgsql stable security invoker set search_path = '' as $$
begin
  if p_known is null or jsonb_typeof(p_known) <> 'object' or octet_length(p_known::text)>65536 then
    raise exception 'invalid version vector' using errcode='22023';
  end if;
  if exists(select 1 from jsonb_each_text(p_known) x where x.key !~ '^[A-Z]{2}(-[A-Z0-9]{1,8})?$'
     or x.value is null or x.value !~ '^(0|[1-9][0-9]{0,18})$') then
    raise exception 'invalid version vector entry' using errcode='22023';
  end if;
  -- Compare text equality, not a client-supplied lower-bound watermark:
  -- even a cursor ahead of restored history receives the authoritative head.
  return query select h.jurisdiction,h.version::text,h.state from hv_regulatory_publication.heads h
   where h.version::text is distinct from p_known->>h.jurisdiction order by h.jurisdiction;
end $$;
revoke all on function hv_regulatory_publication.changed_heads(jsonb) from public,anon,authenticated;
grant usage on schema hv_regulatory_publication to service_role;
grant select on hv_regulatory_publication.heads to service_role;
create policy hv_regulatory_heads_service_read on hv_regulatory_publication.heads for select to service_role using(true);
grant execute on function hv_regulatory_publication.changed_heads(jsonb) to service_role;
commit;
