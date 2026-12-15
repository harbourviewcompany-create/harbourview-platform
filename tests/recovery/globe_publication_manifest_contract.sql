\set ON_ERROR_STOP on
set role anon;
do $$declare m jsonb; begin
 m:=api.globe_publication_manifest();
 if (m->>'count')::int<>1 or jsonb_array_length(m->'rows')<>1 or m->'rows'->0->>'jurisdiction'<>'XA' or m->'rows'->0->>'version'<>'8' then raise exception 'manifest'; end if;
 if m->>'epoch' is null then raise exception 'epoch missing'; end if;
 begin update hv_regulatory_publication.identity set epoch=pg_catalog.gen_random_uuid(); raise exception 'epoch writable'; exception when insufficient_privilege then null; end;
end$$;
reset role;
begin;
update hv_regulatory_publication.heads set state='{"deleted":true}' where jurisdiction='XA';
set local role anon;
do $$begin
 begin perform api.globe_publication_manifest(); raise exception 'incomplete manifest accepted'; exception when invalid_parameter_value then null; end;
end$$;
rollback;
select 'GLOBE_COMPLETE_MANIFEST_CONTRACT=PASS';
