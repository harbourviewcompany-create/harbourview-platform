-- Disposable PostgreSQL fixture only. No real identity data.
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create schema auth;
create schema extensions;
create extension pgcrypto with schema extensions;
create table auth.users (id uuid primary key, email text not null);
create function auth.uid() returns uuid language sql stable
set search_path = '' as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
grant usage on schema auth to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;
insert into auth.users(id,email) values
('00000000-0000-4000-8000-000000000001','owner@fixture.invalid'),
('00000000-0000-4000-8000-000000000002','invitee@fixture.invalid'),
('00000000-0000-4000-8000-000000000003','outsider@fixture.invalid');
