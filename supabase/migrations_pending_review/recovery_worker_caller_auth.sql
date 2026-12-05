-- PENDING REVIEW. No activation until managed pg_net reachability, secret configuration,
-- caller inventory, full schema integration, and cutover are approved.
-- Current production definitions captured read-only and modified only at the caller boundary.
begin;
create schema hv_worker_internal;
revoke all on schema hv_worker_internal from public, anon, authenticated, service_role;
create function hv_worker_internal.caller_headers(p_worker text)
returns jsonb language plpgsql security invoker set search_path = ''
as $$
declare secret_name text; caller_secret text; gateway_key text;
begin
  secret_name := case p_worker when 'classify' then 'hv_classify_cron_secret'
    when 'embed' then 'hv_embed_cron_secret'
    when 'discovery' then 'hv_discovery_cron_secret' else null end;
  if secret_name is null then raise exception 'unknown worker'; end if;
  select decrypted_secret into strict caller_secret from vault.decrypted_secrets where name=secret_name;
  select decrypted_secret into strict gateway_key from vault.decrypted_secrets where name='hv_edge_anon_key';
  if caller_secret is null or length(caller_secret)<32 or gateway_key is null or length(gateway_key)=0 then
    raise exception 'worker credentials not configured';
  end if;
  return jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||gateway_key,
    'x-harbourview-cron-secret',caller_secret);
end $$;
revoke all on function hv_worker_internal.caller_headers(text) from public, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.hv_classify_corpus_dispatch(p_limit integer DEFAULT 100, p_scope_days integer DEFAULT 120)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'public', 'api', 'signals', 'regulatory_signals', 'auth', 'storage', 'vault', 'extensions', 'net', 'cron'
AS $function$
declare r record; v_rid bigint; n int:=0; v_ids text[]; c_max_attempts constant int := 5;
  v_gate record; v_local_resolved int := 0;
begin
  p_limit := least(greatest(coalesce(p_limit, 100), 1), 150);
  p_scope_days := least(greatest(coalesce(p_scope_days, 120), 1), 400);

  insert into public.intel_classify_review_queue (signal_id, headline, summary, reason)
  select s.id,
         coalesce(s.title_en, s.headline),
         coalesce(s.summary_en, left(s.summary,1000), s.title_en, s.headline),
         'classify_failed_after_' || c_max_attempts || '_attempts'
  from public.signals s
  where s.quality_label is null
    and s.reviewed is distinct from true
    and s.headline is not null
    and s.created_at > now() - (p_scope_days||' days')::interval
    and (
      select count(*) from public.hv_classify_jobs k
      where k.signal_id = s.id and k.outcome is not null and k.outcome <> 'ok'
    ) >= c_max_attempts
  on conflict (signal_id) do nothing;

  select array_agg(s.id order by s.created_at desc) into v_ids
  from (
    select s.id, s.created_at
    from public.signals s
    where s.quality_label is null
      and s.reviewed is distinct from true
      and s.headline is not null
      and s.created_at > now() - (p_scope_days||' days')::interval
      and not exists (select 1 from public.hv_classify_jobs j where j.signal_id=s.id and not j.harvested)
      and not exists (select 1 from public.intel_classify_review_queue q where q.signal_id=s.id and not q.resolved)
    order by s.created_at desc
    limit p_limit
  ) s;

  if v_ids is null then return 0; end if;

  for r in
    select s.id, s.embedding_gemini_1024 as emb
    from public.signals s
    where s.id = any(v_ids) and s.embedding_gemini_1024 is not null
  loop
    select * into v_gate from public.hv_local_classify_gate(r.emb);
    if v_gate.quality_label is not null then
      update public.signals
      set quality_label = v_gate.quality_label,
          content_type = 'noise',
          impact = 'low',
          quality_confidence = 0.85,
          classifier_version = 'local-centroid-v1'
      where id = r.id;
      v_ids := array_remove(v_ids, r.id);
      v_local_resolved := v_local_resolved + 1;
    end if;
  end loop;

  if v_ids is null or array_length(v_ids,1) = 0 then return v_local_resolved; end if;

  p_limit := public.hv_consume_dispatch_budget('classify', array_length(v_ids,1));
  if p_limit <= 0 then return v_local_resolved; end if;
  v_ids := v_ids[1:p_limit];

  for r in
    select s.id, coalesce(s.title_en, s.headline) as h, coalesce(s.summary_en, left(s.summary,1000), s.title_en, s.headline) as sm
    from public.signals s
    where s.id = any(v_ids)
    order by s.created_at desc
  loop
    select net.http_post(
      url:='https://zvxdgdkukjrrwamdpqrg.supabase.co/functions/v1/hv-classify',
      headers:=hv_worker_internal.caller_headers('classify'),
      body:=jsonb_build_object('text', jsonb_build_object('headline', r.h, 'summary', r.sm)),
      timeout_milliseconds:=30000
    ) into v_rid;
    insert into public.hv_classify_jobs(request_id, signal_id) values (v_rid, r.id) on conflict do nothing;
    n:=n+1;
    perform pg_sleep(0.4);
  end loop;
  return n + v_local_resolved;
end
$function$;

CREATE OR REPLACE FUNCTION public.hv_reclassify_dispatch(p_run text, p_limit integer DEFAULT 200)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'public', 'api', 'signals', 'regulatory_signals', 'auth', 'storage', 'vault', 'extensions', 'net', 'cron'
AS $function$
declare r record; v_rid bigint; n int:=0;
begin
  p_limit := least(greatest(coalesce(p_limit,200),1),200);
  for r in
    select e.signal_id, s.title_en, coalesce(s.summary_en, s.title_en) as summ
    from public.intel_eval_set e join public.signals s on s.id=e.signal_id
    where e.quality_label is not null and s.title_en is not null
      and coalesce(e.lang_at_sample,'en')<>'en'
      and not exists (select 1 from public.hv_reclassify_jobs j where j.signal_id=e.signal_id and j.run_id=p_run)
    limit p_limit
  loop
    select net.http_post(
      url:='https://zvxdgdkukjrrwamdpqrg.supabase.co/functions/v1/hv-classify',
      headers:=hv_worker_internal.caller_headers('classify'),
      body:=jsonb_build_object('text', jsonb_build_object('headline', r.title_en, 'summary', r.summ)),
      timeout_milliseconds:=30000
    ) into v_rid;
    insert into public.hv_reclassify_jobs(request_id, signal_id, run_id) values (v_rid, r.signal_id, p_run) on conflict do nothing;
    n:=n+1;
  end loop;
  return n;
end$function$;

CREATE OR REPLACE FUNCTION public.hv_title_dispatch_tick(p_limit integer DEFAULT 25)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'api', 'extensions', 'net', 'vault'
AS $function$
declare v_rid bigint;
begin
  select net.http_post(
    url := 'https://zvxdgdkukjrrwamdpqrg.supabase.co/functions/v1/hv-classify',
    headers := hv_worker_internal.caller_headers('classify'),
    body := jsonb_build_object('mode','titles','limit', p_limit),
    timeout_milliseconds := 55000
  ) into v_rid;
  return v_rid;
end$function$;

CREATE OR REPLACE FUNCTION public.hv_trigger_embed()
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'public', 'api', 'signals', 'regulatory_signals', 'auth', 'storage', 'vault', 'extensions', 'net', 'cron'
AS $function$
  SELECT net.http_post(
    url     := 'https://zvxdgdkukjrrwamdpqrg.supabase.co/functions/v1/hv-embed-worker',
    headers := hv_worker_internal.caller_headers('embed'),
    body    := '{}'::jsonb,
    timeout_milliseconds := 25000
  );
$function$;

CREATE OR REPLACE FUNCTION public.intel_pipeline_tick()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'public', 'api', 'signals', 'regulatory_signals', 'auth', 'storage', 'vault', 'extensions', 'net', 'cron'
AS $function$
declare hdr jsonb := hv_worker_internal.caller_headers('classify');
    url text := 'https://zvxdgdkukjrrwamdpqrg.supabase.co/functions/v1/hv-classify';
begin
  -- self-clean the dead-letter: anything now classified or published is resolved
  update public.intel_classify_review_queue r set resolved=true
  where not coalesce(r.resolved,false)
    and (exists (select 1 from public.signal_classifications c where c.signal_id=r.signal_id)
         or exists (select 1 from public.signals s where s.id=r.signal_id and s.reviewed=true));
  perform api.promote_classified_signals(0.65, false);
  perform public.dedup_promoted_feed();
  perform net.http_post(url, jsonb_build_object('mode','titles','limit',12), '{}'::jsonb, hdr, 150000);
  perform net.http_post(url, jsonb_build_object('mode','pool','limit',15), '{}'::jsonb, hdr, 150000);
end$function$;

revoke execute on function public.hv_classify_corpus_dispatch(integer,integer), public.hv_reclassify_dispatch(text,integer),
  public.hv_title_dispatch_tick(integer), public.hv_trigger_embed(), public.intel_pipeline_tick()
  from public, anon, authenticated;
create function hv_worker_internal.dispatch_discovery()
returns bigint language sql security invoker set search_path = ''
as $$
  select net.http_post(
    url := 'https://zvxdgdkukjrrwamdpqrg.supabase.co/functions/v1/source-discovery-engine',
    headers := hv_worker_internal.caller_headers('discovery'),
    body := jsonb_build_object('batchSize',15)
  );
$$;
revoke all on function hv_worker_internal.dispatch_discovery() from public, anon, authenticated, service_role;
commit;
-- APPROVAL REQUIRED: separately rewire source_discovery_engine_10min to
-- select hv_worker_internal.dispatch_discovery(); using cron.alter_job.
-- Do not schedule until secret and endpoint cutover are validated.
