\set ON_ERROR_STOP on
do $$begin
 if (select count(*) from hv_regulatory_publication.events)<>2 then raise exception 'baseline'; end if;
end$$;
set role service_role;
update public.countries set verified_regulatory_tier='medical_limited_trade', regulatory_tier_evidence_key='fixture-a',
 regulatory_tier_verified_at='2026-01-01',regulatory_tier_expires_at='2099-01-01' where iso_alpha2='XA';
-- Service caller can read current heads, but cannot write ledger or invoke recorder.
do $$begin
 if (select version from hv_regulatory_publication.changed_heads('{}') where jurisdiction='XA') <> '2' then raise exception 'version'; end if;
 if exists(select 1 from hv_regulatory_publication.changed_heads('{"XA":"2","XA-B":"1"}')) then raise exception 'no delta'; end if;
 begin perform hv_regulatory_publication.record_state('XA','{}'); raise exception 'recorder exposed'; exception when insufficient_privilege then null; end;
 begin update hv_regulatory_publication.heads set version=100; raise exception 'head writable'; exception when insufficient_privilege then null; end;
end$$;
update public.countries set unrelated='fixture' where iso_alpha2='XA';
update public.countries set verified_regulatory_tier='medical_limited_trade' where iso_alpha2='XA';
reset role;
do $$begin
 if (select version from hv_regulatory_publication.heads where jurisdiction='XA')<>2 then raise exception 'idempotency'; end if;
 if (select version from hv_regulatory_publication.heads where jurisdiction='XA-B')<>1 then raise exception 'cross jurisdiction'; end if;
end$$;
begin;
update public.countries set regulatory_tier_evidence_key='rolled-back' where iso_alpha2='XA';
rollback;
do $$begin
 if (select count(*) from hv_regulatory_publication.events where jurisdiction='XA')<>2 then raise exception 'rollback leaked event'; end if;
end$$;
update public.countries set regulatory_tier_evidence_key='fixture-b' where iso_alpha2='XA';
update public.countries set verified_regulatory_tier=null,regulatory_tier_evidence_key=null,regulatory_tier_verified_at=null,regulatory_tier_expires_at=null where iso_alpha2='XA';
delete from public.countries where iso_alpha2='XA';
do $$begin
 if (select state->>'deleted' from hv_regulatory_publication.heads where jurisdiction='XA') <> 'true' then raise exception 'tombstone'; end if;
end$$;
insert into public.countries(iso_alpha2) values('XA');
do $$begin
 if (select version from hv_regulatory_publication.heads where jurisdiction='XA')<>6 then raise exception 'monotonic reinsert'; end if;
 if (select count(*) from hv_regulatory_publication.events where jurisdiction='XA')<>6 then raise exception 'event count'; end if;
end$$;
set role anon;
do $$begin
 begin perform * from hv_regulatory_publication.changed_heads('{}'); raise exception 'anon exposed'; exception when insufficient_privilege then null; end;
end$$;
reset role;
set role authenticated;
do $$begin
 begin perform * from hv_regulatory_publication.changed_heads('{}'); raise exception 'authenticated exposed'; exception when insufficient_privilege then null; end;
end$$;
reset role;
set role service_role;
do $$begin
 begin perform * from hv_regulatory_publication.changed_heads('{"XA":"bad"}'); raise exception 'invalid cursor accepted'; exception when invalid_parameter_value then null; end;
 if (select version from hv_regulatory_publication.changed_heads('{"XA":"100","XA-B":"1"}') where jurisdiction='XA') <> '6' then raise exception 'ahead cursor'; end if;
end$$;
reset role;
select 'GLOBE_PUBLICATION_NATIVE_CONTRACT=PASS';
