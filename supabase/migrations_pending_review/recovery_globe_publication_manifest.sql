-- Pending review: install after recovery_globe_publication_transport.sql.
begin;
create table hv_regulatory_publication.identity (
 singleton boolean primary key default true check(singleton),
 epoch uuid not null unique default pg_catalog.gen_random_uuid()
);
insert into hv_regulatory_publication.identity(singleton) values(true);
alter table hv_regulatory_publication.identity enable row level security;
revoke all on hv_regulatory_publication.identity from public,anon,authenticated,service_role;
grant select(epoch) on hv_regulatory_publication.identity to anon,authenticated;
create policy hv_public_epoch on hv_regulatory_publication.identity for select to anon,authenticated using(true);
-- Scalar JSON avoids row-array pagination silently truncating the manifest.
-- Count and payload come from one STABLE statement, under invoker visibility.
create function api.globe_publication_manifest()
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare expected bigint; actual bigint; payload jsonb; e uuid;
begin
 select count(*) into expected from api.countries c where c.iso_alpha2 is not null;
 if expected<1 or expected>512 then raise exception 'publication inventory outside bounds' using errcode='22023'; end if;
 select count(*),jsonb_agg(to_jsonb(h) order by h.jurisdiction)
 into actual,payload from api.globe_publication_heads() h;
 select i.epoch into strict e from hv_regulatory_publication.identity i;
 if actual<>expected or exists(select 1 from jsonb_array_elements(payload) j where j->>'version' is null) then
   raise exception 'publication inventory incomplete' using errcode='22023';
 end if;
 return jsonb_build_object('epoch',e,'count',expected,'rows',payload);
end $$;
revoke all on function api.globe_publication_manifest() from public;
grant execute on function api.globe_publication_manifest() to anon,authenticated;
commit;
