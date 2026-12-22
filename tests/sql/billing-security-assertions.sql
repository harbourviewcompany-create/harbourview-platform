set role authenticated;
set request.jwt.claim.sub='00000000-0000-0000-0000-000000000001';
update public.user_profiles set full_name='Safe edit' where id=auth.uid();
do $$ begin
 begin update public.user_profiles set tier='operator' where id=auth.uid(); raise exception 'tier escalation succeeded'; exception when insufficient_privilege then null; end;
 begin update public.user_profiles set stripe_customer_id='cus_attacker' where id=auth.uid(); raise exception 'customer override succeeded'; exception when insufficient_privilege then null; end;
 begin insert into public.user_profiles(id,tier) values(auth.uid(),'operator'); raise exception 'profile insert succeeded'; exception when insufficient_privilege then null; end;
 begin perform api.billing_claim_operation('cus_fixture','00000000-0000-0000-0000-000000000002'); raise exception 'public RPC succeeded'; exception when insufficient_privilege then null; end;
end $$;
reset role;
set role service_role;
set request.jwt.claim.role='service_role';
do $$ declare snapshot jsonb; begin
 if not api.billing_claim_operation('cus_fixture','00000000-0000-0000-0000-000000000002') then raise exception 'claim failed'; end if;
 if api.billing_claim_operation('cus_fixture','00000000-0000-0000-0000-000000000003') then raise exception 'concurrent owner accepted'; end if;
 snapshot:=api.billing_apply_subscription_snapshot('cus_fixture','00000000-0000-0000-0000-000000000002','[{"id":"sub_fixture","status":"active","tier":"operator"}]');
 if snapshot->>'tier'<>'operator' then raise exception 'upgrade failed'; end if;
 snapshot:=api.billing_apply_subscription_snapshot('cus_fixture','00000000-0000-0000-0000-000000000002','[]');
 if snapshot->>'tier'<>'free' then raise exception 'absent subscription downgrade failed'; end if;
 if not api.billing_renew_operation('cus_fixture','00000000-0000-0000-0000-000000000002') then raise exception 'renew failed'; end if;
 update public.billing_operation_leases set expires_at=clock_timestamp()-interval '1 second';
 if api.billing_renew_operation('cus_fixture','00000000-0000-0000-0000-000000000002') then raise exception 'expired lease resurrected'; end if;
 begin perform api.billing_apply_subscription_snapshot('cus_fixture','00000000-0000-0000-0000-000000000002','[]'); raise exception 'expired owner accepted'; exception when raise_exception then if sqlerrm<>'Billing lease expired or lost' then raise; end if; end;
end $$;
reset role;
do $$ begin if (select raw_app_meta_data->>'subscription_tier' from auth.users limit 1)<>'free' then raise exception 'metadata not synchronized'; end if; end $$;
do $$ begin if (select raw_app_meta_data->>'unrelated' from auth.users limit 1)<>'preserved' then raise exception 'unrelated metadata lost'; end if; end $$;
create function auth.fail_fixture_update() returns trigger language plpgsql as $$begin raise exception 'synthetic auth failure'; end$$;
create trigger fail_fixture_update before update on auth.users for each row execute function auth.fail_fixture_update();
set role service_role;
select api.billing_claim_operation('cus_fixture','00000000-0000-0000-0000-000000000002');
do $$ begin
 begin
 perform api.billing_apply_subscription_snapshot('cus_fixture','00000000-0000-0000-0000-000000000002','[{"id":"sub_fixture","status":"active","tier":"operator"}]');
 raise exception 'auth error did not propagate';
 exception when raise_exception then if sqlerrm<>'synthetic auth failure' then raise; end if; end;
 if (select tier from public.user_profiles limit 1)<>'free' or (select status from public.subscriptions where id='sub_fixture')<>'canceled' then raise exception 'auth failure did not roll back billing writes'; end if;
end $$;
reset role;
select 'billing/profile SQL assertions passed' as result;

-- Legacy verified Stripe metadata mapping repair is fenced and conflict guarded.
set role service_role;
do $$ begin
 insert into public.user_profiles(id,tier) values('00000000-0000-0000-0000-000000000004','free');
 perform api.billing_claim_operation('cus_legacy','00000000-0000-0000-0000-000000000005');
 begin
 perform api.billing_repair_customer_mapping('cus_legacy',null,'00000000-0000-0000-0000-000000000004');
 raise exception 'null mapping owner accepted';
 exception when raise_exception then if sqlerrm<>'Billing lease expired or lost' then raise; end if; end;
 if (select stripe_customer_id from public.user_profiles where id='00000000-0000-0000-0000-000000000004') is not null then raise exception 'null owner mutated mapping'; end if;
 begin
 perform api.billing_apply_subscription_snapshot('cus_fixture',null,'[{"id":"sub_null_owner","status":"active","tier":"operator"}]');
 raise exception 'null snapshot owner accepted';
 exception when raise_exception then if sqlerrm<>'Billing lease expired or lost' then raise; end if; end;
 if exists(select 1 from public.subscriptions where id='sub_null_owner') or (select tier from public.user_profiles where id='00000000-0000-0000-0000-000000000001')<>'free' then raise exception 'null owner mutated snapshot'; end if;
 if not api.billing_repair_customer_mapping('cus_legacy','00000000-0000-0000-0000-000000000005','00000000-0000-0000-0000-000000000004') then raise exception 'null mapping repair failed'; end if;
 if not api.billing_repair_customer_mapping('cus_legacy','00000000-0000-0000-0000-000000000005','00000000-0000-0000-0000-000000000004') then raise exception 'equal mapping repair failed'; end if;
 begin
 perform api.billing_repair_customer_mapping('cus_legacy','00000000-0000-0000-0000-000000000005','00000000-0000-0000-0000-000000000001');
 raise exception 'conflicting mapping accepted';
 exception when raise_exception then if sqlerrm<>'Customer mapping conflict' then raise; end if; end;
 update public.billing_operation_leases set expires_at=clock_timestamp()-interval '1 second' where customer_id='cus_legacy';
 begin
 perform api.billing_repair_customer_mapping('cus_legacy','00000000-0000-0000-0000-000000000005','00000000-0000-0000-0000-000000000004');
 raise exception 'expired mapping owner accepted';
 exception when raise_exception then if sqlerrm<>'Billing lease expired or lost' then raise; end if; end;
end $$;
reset role;
select 'legacy mapping SQL assertions passed' as result;
