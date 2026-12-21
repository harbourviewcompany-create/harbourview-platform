-- Only on the disposable zero-state Clinical corpus database.
-- Prove the failure, the narrowly scoped correction, and RLS in one rolled
-- back transaction. Do not execute against hosted data.
\set ON_ERROR_STOP on
begin;

do $$
begin
  if (select count(*) from public.clinical_medication_interactions) <> 20 then
    raise exception 'expected the 20-row isolated corpus fixture';
  end if;
  if not (select relrowsecurity from pg_class
          where oid = 'public.clinical_medication_interactions'::regclass) then
    raise exception 'Clinical interaction RLS is disabled';
  end if;
end $$;

-- Simulate the missing explicit ACL independently of default privileges.
revoke select on table public.clinical_medication_interactions from service_role;

-- Model the existing security-invoker API boundary without importing the
-- application's later, broad API-schema migration into this narrow replay.
create view api.hv_clinical_interaction_read_probe
with (security_invoker = true) as
select * from public.clinical_medication_interactions;
grant select on api.hv_clinical_interaction_read_probe to service_role;

set local role service_role;
do $$
begin
  begin
    perform count(*) from public.clinical_medication_interactions;
    raise exception 'missing table grant did not reject direct read';
  exception when insufficient_privilege then null;
  end;
  begin
    perform count(*) from api.hv_clinical_interaction_read_probe;
    raise exception 'invoker view unexpectedly bypassed the base-table ACL';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

-- Synthetic review-state change, used only inside this rollback fixture.
update public.clinical_medication_interactions
set review_status = 'published';
update public.clinical_medication_interactions
set review_status = 'under-review'
where id = (select id from public.clinical_medication_interactions order by id limit 1);

create temporary table hv_clinical_privileges_before as
select r.role_name, p.privilege,
       has_table_privilege(r.role_name::name, 'public.clinical_medication_interactions', p.privilege) as allowed
from (values ('anon'), ('authenticated'), ('service_role')) r(role_name)
cross join (values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE'), ('REFERENCES'), ('TRIGGER')) p(privilege);

create temporary table hv_clinical_rows_before as
select id, to_jsonb(t) as record
from public.clinical_medication_interactions t;

-- Exact pending-review statement, twice to prove idempotence.
\ir ../../supabase/migrations_pending_review/clinical_interaction_service_role_read.sql
\ir ../../supabase/migrations_pending_review/clinical_interaction_service_role_read.sql

do $$
begin
  if exists (
    select 1 from hv_clinical_privileges_before b
    where has_table_privilege(b.role_name::name, 'public.clinical_medication_interactions', b.privilege)
      is distinct from (b.allowed or (b.role_name = 'service_role' and b.privilege = 'SELECT'))
  ) then
    raise exception 'unexpected role privilege change';
  end if;
  if exists (
    select 1 from hv_clinical_rows_before b
    full join public.clinical_medication_interactions t using (id)
    where b.record is distinct from to_jsonb(t)
  ) then
    raise exception 'grant changed Clinical interaction records';
  end if;
end $$;

set local role service_role;
do $$
begin
  if (select count(*) from public.clinical_medication_interactions) <> 20
     or (select count(*) from api.hv_clinical_interaction_read_probe) <> 20 then
    raise exception 'service read still fails through the direct or invoker boundary';
  end if;
end $$;
reset role;

set local role anon;
do $$
begin
  if (select count(*) from public.clinical_medication_interactions) <> 19
     or exists (select 1 from public.clinical_medication_interactions where review_status <> 'published') then
    raise exception 'anonymous interaction RLS is not publication-only';
  end if;
end $$;
reset role;

set local role authenticated;
do $$
begin
  if (select count(*) from public.clinical_medication_interactions) <> 19
     or exists (select 1 from public.clinical_medication_interactions where review_status <> 'published') then
    raise exception 'authenticated interaction RLS is not publication-only';
  end if;
end $$;
reset role;

rollback;
\echo HV_CLINICAL_INTERACTION_ROLE_REGRESSION_PASS
