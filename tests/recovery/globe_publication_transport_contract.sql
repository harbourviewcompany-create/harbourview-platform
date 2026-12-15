\set ON_ERROR_STOP on
set role anon;
do $$begin
 if (select count(*) from api.globe_publication_heads())<>1 then raise exception 'visibility'; end if;
 if (select version from api.globe_publication_heads() where jurisdiction='XA') is distinct from '8' then raise exception 'version'; end if;
 if exists(select 1 from hv_regulatory_publication.heads where jurisdiction='XA-B') then raise exception 'hidden identity'; end if;
 begin perform state from hv_regulatory_publication.heads; raise exception 'state exposed'; exception when insufficient_privilege then null; end;
 begin perform * from hv_regulatory_publication.events; raise exception 'events exposed'; exception when insufficient_privilege then null; end;
 begin perform * from hv_regulatory_publication.changed_heads('{}'); raise exception 'internal rpc exposed'; exception when insufficient_privilege then null; end;
 begin update hv_regulatory_publication.heads set version=10; raise exception 'write exposed'; exception when insufficient_privilege then null; end;
end$$;
reset role;
-- Simulate a ledger mismatch without changing the authoritative fixture country.
begin;
update hv_regulatory_publication.heads set state='{"deleted":true}' where jurisdiction='XA';
set local role anon;
do $$begin
 if (select version from api.globe_publication_heads() where jurisdiction='XA') is not null then raise exception 'mismatch not blocked'; end if;
end$$;
rollback;
select 'GLOBE_VERSIONED_PUBLIC_PROJECTION=PASS';
