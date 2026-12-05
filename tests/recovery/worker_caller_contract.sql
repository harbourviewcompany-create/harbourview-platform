-- Run against the synthetic caller fixture only. No real network/provider access.
begin;
insert into vault.decrypted_secrets values
 ('hv_edge_anon_key','fixture-gateway'),
 ('hv_classify_cron_secret',repeat('c',32)),
 ('hv_embed_cron_secret',repeat('e',32)),
 ('hv_discovery_cron_secret',repeat('d',32)),
 ('hv_sms_cron_secret',repeat('s',32));
do $$
declare result jsonb; f regprocedure;
begin
  foreach f in array array[
    'public.hv_title_dispatch_tick(integer)'::regprocedure,
    'public.hv_classify_corpus_dispatch(integer,integer)'::regprocedure,
    'public.hv_reclassify_dispatch(text,integer)'::regprocedure,
    'public.hv_trigger_embed()'::regprocedure,
    'public.intel_pipeline_tick()'::regprocedure,
    'public.hv_alert_tick()'::regprocedure,
    'public.hv_gemini_embed_backfill_tick(integer)'::regprocedure,
    'public.prune_net_http_response()'::regprocedure
  ] loop
    if has_function_privilege('anon',f,'EXECUTE') or has_function_privilege('authenticated',f,'EXECUTE') then
      raise exception 'Untrusted caller grant: %',f;
    end if;
  end loop;
  if has_schema_privilege('anon','hv_worker_internal','USAGE') or has_schema_privilege('authenticated','hv_worker_internal','USAGE') or has_schema_privilege('service_role','hv_worker_internal','USAGE') then
    raise exception 'Worker credential schema accessible';
  end if;
  if hv_worker_internal.caller_headers('classify')->>'x-harbourview-cron-secret' <> repeat('c',32) then raise exception 'wrong worker credential'; end if;
  delete from vault.decrypted_secrets where name='hv_embed_cron_secret';
  begin
    perform public.hv_trigger_embed();
    raise exception 'Missing secret accepted' using errcode='XX001';
  exception when no_data_found then null;
  end;
  if exists(select 1 from net.fixture_posts) then raise exception 'Missing secret dispatched'; end if;
  insert into vault.decrypted_secrets values('hv_embed_cron_secret',repeat('e',32));
  perform public.hv_title_dispatch_tick(2);
  perform public.hv_trigger_embed();
  perform hv_worker_internal.dispatch_discovery();
  insert into public.signals(id,title_en,headline,summary) values('fixture-signal','Fixture title','Fixture headline','Fixture summary');
  if public.hv_classify_corpus_dispatch(1,30)<>1 then raise exception 'Corpus dispatch failed'; end if;
  insert into public.intel_eval_set values('fixture-signal','relevant','fr');
  if public.hv_reclassify_dispatch('fixture-run',1)<>1 then raise exception 'Reclassification dispatch failed'; end if;
  perform public.intel_pipeline_tick();
  if (select count(*) from net.fixture_posts where url like '%/hv-classify' and headers->>'x-harbourview-cron-secret'=repeat('c',32))<>5 then raise exception 'Classification caller credentials or count wrong'; end if;
  if (select count(*) from net.fixture_posts where url like '%/hv-embed-worker' and headers->>'x-harbourview-cron-secret'=repeat('e',32))<>1 then raise exception 'Embedding caller credentials wrong'; end if;
  if (select count(*) from net.fixture_posts where url like '%/source-discovery-engine' and headers->>'x-harbourview-cron-secret'=repeat('d',32))<>1 then raise exception 'Discovery caller credentials wrong'; end if;
  if exists(select 1 from net.fixture_posts where headers->>'Authorization' is distinct from 'Bearer fixture-gateway') then raise exception 'Gateway credential mismatch'; end if;
  insert into public.fixture_alerts values('fixture-alert','critical',repeat('x',1800),'fixture');
  result:=public.hv_alert_tick();
  if (select count(*) from net.fixture_posts where url like '%/hv-send-sms' and headers->>'x-harbourview-cron-secret'=repeat('s',32) and length(body->>'body')<=1500)<>1 then raise exception 'SMS caller credentials or payload wrong'; end if;
  perform public.hv_alert_tick();
  if (select count(*) from net.fixture_posts where url like '%/hv-send-sms')<>1 then raise exception 'Duplicate SMS dispatch'; end if;
  delete from vault.decrypted_secrets where name='hv_sms_cron_secret';
  insert into public.fixture_alerts values('fixture-alert-2','critical','value','fixture');
  perform public.hv_alert_tick();
  if (select count(*) from net.fixture_posts where url like '%/hv-send-sms')<>1 then raise exception 'SMS dispatched without secret'; end if;
end $$;
rollback;
