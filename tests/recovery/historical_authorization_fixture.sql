-- Synthetic relations only, within the existing disconnected historical job.
-- Never use live Vault, hosted credentials, or a production database.
create schema vault;
revoke all on schema vault from public;
create table vault.decrypted_secrets(name text primary key, decrypted_secret text);
revoke all on vault.decrypted_secrets from public,anon,authenticated,service_role;
insert into vault.decrypted_secrets values
 ('gemini_api_key','fixture-google-a'),
 ('gemini_api_key_b','fixture-google-b'),
 ('hv_gemini_embed_key','fixture-google-c'),
 ('anthropic_api_key','fixture-anthropic'),
 ('openai_api_key','fixture-openai'),
 ('unrelated_secret','fixture-unrelated');
create role hv002_unprivileged_child;
grant authenticated to hv002_unprivileged_child;
create table public.jurisdiction_data_depth_adjudication_runs(id integer primary key);
create table public.jurisdiction_data_depth_gate_results(id integer primary key);
create table public.jurisdiction_data_depth_extraction_candidates(id integer primary key);
create table public.jurisdiction_data_depth_adjudications(id integer primary key);
do $setup$
declare t text;
begin
 foreach t in array array['jurisdiction_data_depth_adjudication_runs','jurisdiction_data_depth_gate_results','jurisdiction_data_depth_extraction_candidates','jurisdiction_data_depth_adjudications'] loop
  execute format('insert into public.%I values (1)',t);
  execute format('grant select,insert,update,delete on public.%I to anon,authenticated,service_role',t);
 end loop;
end
$setup$;
