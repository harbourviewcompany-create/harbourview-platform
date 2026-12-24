do $do$
declare
  v_def text;
  v_old text;
  v_new text;
begin
  select pg_get_functiondef('public.run_signal_counterparty_extraction()'::regprocedure) into v_def;

  if position('(select provider from parsed)' in v_def) = 0 then
    if position($ok$    return jsonb_build_object('ok', true, 'phase', 'collect', 'counterparties_touched', coalesce(v_inserted,0));$ok$ in v_def) = 0 then
      raise exception 'counterparty extraction CTE-scope fix: unrecognized function body -- it is neither the drifted production body nor the committed repository body, so this migration refuses to record itself as applied. Inspect pg_get_functiondef(''public.run_signal_counterparty_extraction()''::regprocedure) and reconcile before retrying.';
    end if;
    raise notice 'run_signal_counterparty_extraction: committed repository body confirmed; collect-phase return has no out-of-scope CTE reference; nothing to fix';
    return;
  end if;

  v_old := $old$  v_provider text; v_attempts int; v_failures int;$old$;
  v_new := $new$  v_provider text; v_attempts int; v_failures int;
  v_collect_provider text;$new$;
  if position(v_old in v_def) = 0 then
    raise exception 'counterparty extraction CTE-scope fix: declare anchor not found';
  end if;
  v_def := replace(v_def, v_old, v_new);

  v_old := $old$    select count(*) from ins into v_inserted;

    return jsonb_build_object('ok', true, 'phase', 'collect', 'provider', (select provider from parsed), 'counterparties_touched', coalesce(v_inserted,0));$old$;
  v_new := $new$    select (select count(*) from ins), (select provider from parsed)
      into v_inserted, v_collect_provider;

    return jsonb_build_object('ok', true, 'phase', 'collect', 'provider', v_collect_provider, 'counterparties_touched', coalesce(v_inserted,0));$new$;
  if position(v_old in v_def) = 0 then
    raise exception 'counterparty extraction CTE-scope fix: collect-phase return anchor not found';
  end if;
  v_def := replace(v_def, v_old, v_new);

  execute v_def;
end;
$do$;
