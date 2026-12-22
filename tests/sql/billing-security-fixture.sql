-- Disposable PostgreSQL only. Never run fixture against production.
create role anon; create role authenticated; create role service_role bypassrls;
create schema api; grant usage on schema api to anon,authenticated,service_role;
create schema auth;
create table auth.users(id uuid primary key,raw_app_meta_data jsonb);
insert into auth.users values('00000000-0000-0000-0000-000000000001','{"unrelated":"preserved"}');
create function auth.role() returns text language sql as $$select current_setting('request.jwt.claim.role',true)$$;
create function auth.uid() returns uuid language sql as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
grant usage on schema auth to authenticated,service_role;
grant execute on function auth.uid() to authenticated;
create table public.user_profiles(id uuid primary key, email text,full_name text,company text,role text,tier text default 'free',stripe_customer_id text unique,updated_at timestamptz);
alter table public.user_profiles enable row level security;
create policy "Users can update own profile" on public.user_profiles for update to authenticated using(auth.uid()=id);
create policy "Users can view own profile" on public.user_profiles for select to authenticated using(auth.uid()=id);
grant all on public.user_profiles to anon,authenticated,service_role;
create table public.subscriptions(id text primary key,user_id uuid,stripe_customer_id text,status text,price_id text,current_period_start timestamptz,current_period_end timestamptz,cancel_at_period_end boolean,updated_at timestamptz);
grant all on public.subscriptions to service_role;
insert into public.user_profiles(id,tier,stripe_customer_id) values('00000000-0000-0000-0000-000000000001','free','cus_fixture');
