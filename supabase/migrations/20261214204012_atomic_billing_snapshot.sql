-- Service-only customer serialization. Snapshot is fetched AFTER acquiring the lease.
-- Expired owners cannot commit; all entitlement writes share one transaction.
begin;
alter table public.subscriptions add column if not exists tier text not null default 'free';
alter table public.subscriptions add column if not exists canceled_at timestamptz;
create table public.billing_operation_leases (
 customer_id text primary key, owner uuid not null, expires_at timestamptz not null
);
alter table public.billing_operation_leases enable row level security;
revoke all on public.billing_operation_leases from public,anon,authenticated;
grant all on public.billing_operation_leases to service_role;
create function public.billing_claim_operation(p_customer_id text,p_owner uuid,p_lease_seconds int default 120)
returns boolean language plpgsql security invoker set search_path=pg_catalog,public as $$
declare acquired boolean; begin
 if p_owner is null or p_customer_id is null or length(p_customer_id)=0 or p_lease_seconds is null or p_lease_seconds not between 1 and 300 then raise exception 'Invalid billing lease'; end if;
 insert into public.billing_operation_leases(customer_id,owner,expires_at)
 values(p_customer_id,p_owner,clock_timestamp()+make_interval(secs=>p_lease_seconds))
 on conflict(customer_id) do update set owner=excluded.owner,expires_at=excluded.expires_at
 where billing_operation_leases.expires_at < clock_timestamp() or billing_operation_leases.owner=p_owner
 returning true into acquired;
 return coalesce(acquired,false);
end $$;
create function public.billing_release_operation(p_customer_id text,p_owner uuid)
returns boolean language plpgsql security invoker set search_path=pg_catalog,public as $$
begin delete from public.billing_operation_leases where customer_id=p_customer_id and owner=p_owner; return found; end $$;
create function public.billing_apply_subscription_snapshot(p_customer_id text,p_owner uuid,p_subscriptions jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare uid uuid; t text; s jsonb; lease public.billing_operation_leases; begin
 if (select auth.role()) is distinct from 'service_role' then raise insufficient_privilege using message='Service role required'; end if;
 select * into lease from public.billing_operation_leases where customer_id=p_customer_id for update;
 if not found or p_owner is null or p_customer_id is null or btrim(p_customer_id)='' or lease.owner is distinct from p_owner or lease.expires_at<=clock_timestamp() then raise exception 'Billing lease expired or lost'; end if;
 if jsonb_typeof(p_subscriptions) is distinct from 'array' then raise exception 'Expected subscription array'; end if;
 select id into strict uid from public.user_profiles where stripe_customer_id=p_customer_id for update;
 for s in select value from jsonb_array_elements(p_subscriptions) loop
  if s->>'id' is null or s->>'status' is null or coalesce(s->>'tier','') not in ('free','intel','operator') then raise exception 'Invalid subscription'; end if;
  if exists(select 1 from public.subscriptions where id=s->>'id' and (user_id<>uid or stripe_customer_id<>p_customer_id)) then raise exception 'Subscription mapping conflict'; end if;
 end loop;
 -- Full authoritative snapshot: absent rows cease contributing without deleting history.
 update public.subscriptions set status='canceled',tier='free',updated_at=clock_timestamp()
 where stripe_customer_id=p_customer_id and not exists(select 1 from jsonb_array_elements(p_subscriptions) x where x->>'id'=subscriptions.id);
 for s in select value from jsonb_array_elements(p_subscriptions) loop
  insert into public.subscriptions(id,user_id,stripe_customer_id,status,tier,price_id,current_period_start,current_period_end,cancel_at_period_end,canceled_at)
  values(s->>'id',uid,p_customer_id,s->>'status',s->>'tier',s->>'price_id',(s->>'current_period_start')::timestamptz,(s->>'current_period_end')::timestamptz,coalesce((s->>'cancel_at_period_end')::boolean,false),(s->>'canceled_at')::timestamptz)
  on conflict(id) do update set status=excluded.status,tier=excluded.tier,price_id=excluded.price_id,current_period_start=excluded.current_period_start,current_period_end=excluded.current_period_end,cancel_at_period_end=excluded.cancel_at_period_end,canceled_at=excluded.canceled_at,updated_at=clock_timestamp();
 end loop;
 select case max(case tier when 'operator' then 2 when 'intel' then 1 else 0 end) when 2 then 'operator' when 1 then 'intel' else 'free' end into t from public.subscriptions where user_id=uid and status in ('active','trialing');
 update public.user_profiles set tier=t,updated_at=clock_timestamp() where id=uid;
 -- Metadata cache advances atomically, never through an unfenced external Auth request.
 update auth.users set raw_app_meta_data=jsonb_set(coalesce(raw_app_meta_data,'{}'::jsonb),'{subscription_tier}',to_jsonb(t),true) where id=uid;
 if not found then raise exception 'Billing user auth record missing'; end if;
 return jsonb_build_object('user_id',uid,'tier',t);
end $$;
revoke all on function public.billing_claim_operation(text,uuid,int),public.billing_release_operation(text,uuid),public.billing_apply_subscription_snapshot(text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.billing_claim_operation(text,uuid,int),public.billing_release_operation(text,uuid),public.billing_apply_subscription_snapshot(text,uuid,jsonb) to service_role;
create function public.billing_renew_operation(p_customer_id text,p_owner uuid,p_lease_seconds int default 120)
returns boolean language plpgsql security invoker set search_path=pg_catalog,public as $$
begin
 if p_owner is null or p_lease_seconds is null or p_lease_seconds not between 1 and 300 then raise exception 'Invalid billing lease'; end if;
 update public.billing_operation_leases set expires_at=clock_timestamp()+make_interval(secs=>p_lease_seconds)
 where customer_id=p_customer_id and owner=p_owner and expires_at>clock_timestamp();
 return found;
end $$;
revoke all on function public.billing_renew_operation(text,uuid,int) from public,anon,authenticated;
grant execute on function public.billing_renew_operation(text,uuid,int) to service_role;
create function api.billing_claim_operation(p_customer_id text,p_owner uuid,p_lease_seconds int default 120)
returns boolean language sql security invoker set search_path=pg_catalog as $$select public.billing_claim_operation(p_customer_id,p_owner,p_lease_seconds)$$;
create function api.billing_release_operation(p_customer_id text,p_owner uuid)
returns boolean language sql security invoker set search_path=pg_catalog as $$select public.billing_release_operation(p_customer_id,p_owner)$$;
create function api.billing_renew_operation(p_customer_id text,p_owner uuid,p_lease_seconds int default 120)
returns boolean language sql security invoker set search_path=pg_catalog as $$select public.billing_renew_operation(p_customer_id,p_owner,p_lease_seconds)$$;
create function api.billing_apply_subscription_snapshot(p_customer_id text,p_owner uuid,p_subscriptions jsonb)
returns jsonb language sql security invoker set search_path=pg_catalog as $$select public.billing_apply_subscription_snapshot(p_customer_id,p_owner,p_subscriptions)$$;
revoke all on function api.billing_claim_operation(text,uuid,int),api.billing_release_operation(text,uuid),api.billing_renew_operation(text,uuid,int),api.billing_apply_subscription_snapshot(text,uuid,jsonb) from public,anon,authenticated;
grant execute on function api.billing_claim_operation(text,uuid,int),api.billing_release_operation(text,uuid),api.billing_renew_operation(text,uuid,int),api.billing_apply_subscription_snapshot(text,uuid,jsonb) to service_role;
create function public.billing_repair_customer_mapping(p_customer_id text,p_owner uuid,p_user_id uuid)
returns boolean language plpgsql security definer set search_path=pg_catalog,public as $$
declare lease public.billing_operation_leases; mapped text; begin
 if (select auth.role()) is distinct from 'service_role' then raise insufficient_privilege using message='Service role required'; end if;
 select * into lease from public.billing_operation_leases where customer_id=p_customer_id for update;
 if not found or p_owner is null or p_customer_id is null or btrim(p_customer_id)='' or lease.owner is distinct from p_owner or lease.expires_at<=clock_timestamp() then raise exception 'Billing lease expired or lost'; end if;
 select stripe_customer_id into mapped from public.user_profiles where id=p_user_id for update;
 if not found then raise exception 'Billing profile not found'; end if;
 if mapped is not null and mapped<>p_customer_id then raise exception 'Customer mapping conflict'; end if;
 if exists(select 1 from public.user_profiles where stripe_customer_id=p_customer_id and id<>p_user_id) then raise exception 'Customer mapping conflict'; end if;
 update public.user_profiles set stripe_customer_id=p_customer_id where id=p_user_id and stripe_customer_id is null;
 return true;
end $$;
revoke all on function public.billing_repair_customer_mapping(text,uuid,uuid) from public,anon,authenticated;
grant execute on function public.billing_repair_customer_mapping(text,uuid,uuid) to service_role;
create function api.billing_repair_customer_mapping(p_customer_id text,p_owner uuid,p_user_id uuid)
returns boolean language sql security invoker set search_path=pg_catalog as $$select public.billing_repair_customer_mapping(p_customer_id,p_owner,p_user_id)$$;
revoke all on function api.billing_repair_customer_mapping(text,uuid,uuid) from public,anon,authenticated;
grant execute on function api.billing_repair_customer_mapping(text,uuid,uuid) to service_role;
commit;
