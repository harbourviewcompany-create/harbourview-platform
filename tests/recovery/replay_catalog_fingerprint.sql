-- Read-only structural fingerprint for isolated PostgreSQL 17 recovery.
-- Never emit raw definitions, role details, or row contents.
begin read only;
set local search_path=pg_catalog,pg_temp;
with ns as (
  select oid,nspname,nspowner,nspacl
  from pg_namespace
  where nspname !~ '^pg_' and nspname<>'information_schema'
), rel as (
  select c.*,n.nspname
  from pg_class c join ns n on n.oid=c.relnamespace
), objects(kind,object_key,definition) as (
  select 'schema',nspname,jsonb_build_object('owner',pg_get_userbyid(nspowner),'acl',nspacl::text) from ns
  union all
  select 'relation',format('%I.%I',nspname,relname),
    jsonb_build_object('kind',relkind,'owner',pg_get_userbyid(relowner),'persistence',relpersistence,
      'rls',relrowsecurity,'force_rls',relforcerowsecurity,'acl',relacl::text,'options',reloptions,
      'view',case when relkind in ('v','m') then pg_get_viewdef(oid,true) end)
  from rel where relkind in ('r','p','v','m','S','f','c')
  union all
  select 'column',format('%I.%I.%I',r.nspname,r.relname,a.attname),
    jsonb_build_object('ordinal',a.attnum,'type',format_type(a.atttypid,a.atttypmod),'not_null',a.attnotnull,
      'identity',a.attidentity,'generated',a.attgenerated,'default',pg_get_expr(d.adbin,d.adrelid),'acl',a.attacl::text)
  from rel r join pg_attribute a on a.attrelid=r.oid
  left join pg_attrdef d on d.adrelid=a.attrelid and d.adnum=a.attnum
  where a.attnum>0 and not a.attisdropped and r.relkind in ('r','p','v','m','f','c')
  union all
  select 'constraint',format('%I.%I.%I',r.nspname,r.relname,c.conname),
    jsonb_build_object('definition',pg_get_constraintdef(c.oid,true),'validated',c.convalidated,'deferrable',c.condeferrable,'deferred',c.condeferred)
  from pg_constraint c join rel r on r.oid=c.conrelid
  union all
  select 'index',format('%I.%I',r.nspname,r.relname),
    jsonb_build_object('definition',pg_get_indexdef(r.oid),'valid',i.indisvalid,'ready',i.indisready,'unique',i.indisunique)
  from pg_index i join rel r on r.oid=i.indexrelid
  union all
  select 'policy',format('%I.%I.%I',r.nspname,r.relname,p.polname),
    jsonb_build_object('command',p.polcmd,'permissive',p.polpermissive,
      'roles',(select jsonb_agg(case when role_oid=0 then 'PUBLIC' else pg_get_userbyid(role_oid) end order by case when role_oid=0 then 'PUBLIC' else pg_get_userbyid(role_oid) end) from unnest(p.polroles) as roles(role_oid)),
      'using',pg_get_expr(p.polqual,p.polrelid),'check',pg_get_expr(p.polwithcheck,p.polrelid))
  from pg_policy p join rel r on r.oid=p.polrelid
  union all
  select 'routine',format('%I.%I(%s)',n.nspname,p.proname,pg_get_function_identity_arguments(p.oid)),
    jsonb_build_object('definition',pg_get_functiondef(p.oid),'owner',pg_get_userbyid(p.proowner),'acl',p.proacl::text)
  from pg_proc p join ns n on n.oid=p.pronamespace where p.prokind in ('f','p','w')
  union all
  select 'trigger',format('%I.%I.%I',r.nspname,r.relname,t.tgname),
    jsonb_build_object('definition',pg_get_triggerdef(t.oid,true),'enabled',t.tgenabled)
  from pg_trigger t join rel r on r.oid=t.tgrelid where not t.tgisinternal
  union all
  select 'extension',e.extname,jsonb_build_object('version',e.extversion,'schema',n.nspname,'owner',pg_get_userbyid(e.extowner))
  from pg_extension e join pg_namespace n on n.oid=e.extnamespace
), kinds(kind) as (values ('schema'),('relation'),('column'),('constraint'),('index'),('policy'),('routine'),('trigger'),('extension'))
select k.kind||'='||count(o.kind)||':'||encode(sha256(convert_to(
  coalesce(jsonb_agg(jsonb_build_array(o.object_key,o.definition) order by o.object_key,o.definition::text) filter(where o.kind is not null),'[]'::jsonb)::text,'UTF8')),'hex')
from kinds k left join objects o on o.kind=k.kind
group by k.kind order by k.kind;
commit;
