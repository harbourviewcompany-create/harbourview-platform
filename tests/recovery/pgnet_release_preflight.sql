-- MANUAL release gate: read-only metadata checks, no secrets or request payloads.
-- Must pass on the target before any new Vault-backed pg_net caller is activated.
-- Do NOT attempt to alter extension ownership or blanket-revoke managed objects.
do $$
declare role_name text; relation_name text; permission_name text;
begin
  foreach role_name in array array['anon','authenticated'] loop
    foreach relation_name in array array['net.http_request_queue','net._http_response'] loop
      foreach permission_name in array array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE'] loop
        if has_schema_privilege(role_name,'net','USAGE')
           and has_table_privilege(role_name,relation_name,permission_name) then
          raise exception 'Release blocked: % has % on %',role_name,permission_name,relation_name;
        end if;
      end loop;
    end loop;
    if has_schema_privilege(role_name,'net','USAGE') and (
       has_function_privilege(role_name,'net.http_get(text,jsonb,jsonb,integer)','EXECUTE')
       or has_function_privilege(role_name,'net.http_post(text,jsonb,jsonb,jsonb,integer)','EXECUTE')) then
      raise exception 'Release blocked: % can dispatch direct pg_net requests',role_name;
    end if;
  end loop;
end $$;
