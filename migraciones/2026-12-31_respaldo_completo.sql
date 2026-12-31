-- Respaldo completo de Barra y Cocina en un archivo, y su restauración en una instalación nueva.
-- Se ejecuta DESPUÉS de 2026-12-31_sudo.sql. Solo agrega funciones: no cambia ni borra datos, y se puede repetir.
--
--  * El Excel de Datos y respaldo solo trae la parte de precios e inventario de Barra. Este archivo trae TODAS las tablas cp_ y coc_
--    (también las que se agreguen después): clientes, tiendas, permisos, botellas de barra, pesajes, items, recetas y todo Cocina.
--  * Solo lo descarga un SUDO, porque trae los datos de todos los clientes. No trae contraseñas: esas cuentas son de Supabase.
--  * Restaurar es solo para el SUDO principal y solo en una instalación recién hecha. Si ya hay datos, se detiene: nunca reemplaza.
--  * Va como texto, no como JSON, para que el navegador no redondee ningún número.

do $$ begin
  if to_regprocedure('public.cp_sudo_principal()') is null then raise exception 'Falta 2026-12-31_sudo.sql (6_sudo.sql). Ejecútalo primero. No se cambió nada.'; end if;
end $$;

-- Tablas de los dos sistemas, cada una después de las que necesita.
create or replace function public.cp_resp_tablas() returns text[] language plpgsql stable security definer set search_path = '' as $$
declare v_todas text[]; v_orden text[] := '{}'; v_sig text[];
begin
  select array_agg(c.relname::text order by c.relname) into v_todas from pg_catalog.pg_class c
    where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and (c.relname like 'cp\_%' or c.relname like 'coc\_%');
  loop
    select array_agg(t order by t) into v_sig from unnest(v_todas) t where t <> all(v_orden) and not exists (
      select 1 from pg_catalog.pg_constraint k join pg_catalog.pg_class d on d.oid = k.confrelid
      where k.contype = 'f' and k.conrelid = format('public.%I', t)::regclass and k.confrelid <> k.conrelid
        and d.relnamespace = 'public'::regnamespace and d.relname::text <> all(v_orden));
    exit when v_sig is null;
    v_orden := v_orden || v_sig;
  end loop;
  if cardinality(v_orden) <> cardinality(v_todas) then raise exception 'Hay tablas que dependen unas de otras en círculo.'; end if;
  return v_orden;
end $$;

-- Recién instalada: solo lo que pone el instalador (configuración, almacén principal y quien instaló).
create or replace function public.cp_resp_vacia() returns boolean language plpgsql stable security definer set search_path = '' as $$
declare t text; v boolean;
begin
  foreach t in array public.cp_resp_tablas() loop
    continue when t in ('cp_config', 'cp_ieps_tramos', 'cp_categorias', 'cp_palabras_categoria', 'cp_densidades', 'cp_personas');
    execute format('select count(*) > %s from public.%I', case when t in ('cp_ubicaciones', 'cp_clientes', 'cp_duenos', 'cp_sudo') then 1 else 0 end, t) into v;
    if v then return false; end if;
  end loop;
  return true;
end $$;

create or replace function public.cp_respaldo_estado() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('sudo', exists (select 1 from public.cp_sudo where user_id = auth.uid()), 'restaurar', public.cp_sudo_principal() and public.cp_resp_vacia())
$$;

create or replace function public.cp_respaldo_completo() returns text language plpgsql stable security definer set search_path = '' set statement_timeout = '120s' as $$
declare t text; v_filas jsonb; v_tablas jsonb := '{}';
begin
  if not exists (select 1 from public.cp_sudo where user_id = auth.uid()) then raise exception 'Solo un SUDO puede descargar el respaldo completo.'; end if;
  foreach t in array public.cp_resp_tablas() loop
    execute format('select coalesce(jsonb_agg(to_jsonb(x)), ''[]'') from public.%I x', t) into v_filas;
    v_tablas := v_tablas || jsonb_build_object(t, v_filas);
  end loop;
  return jsonb_build_object('formato', 'socaire-respaldo-completo', 'version', 1, 'generado', now(), 'tablas', v_tablas,
    'contadores', (select coalesce(jsonb_object_agg(s.sequencename, s.last_value), '{}') from pg_catalog.pg_sequences s
      where s.schemaname = 'public' and (s.sequencename like 'cp\_%' or s.sequencename like 'coc\_%') and s.last_value is not null),
    -- Quién es cada cuenta, para reconocerla en otro proyecto. Sin contraseñas.
    'cuentas', (select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'correo', lower(u.email))), '[]') from auth.users u
      where u.id in (select user_id from public.cp_duenos) or lower(u.email) in (select correo from public.cp_accesos union select correo from public.coc_accesos union select correo from public.cp_personas)))::text;
end $$;

create or replace function public.cp_restaurar_completo(p text) returns jsonb language plpgsql security definer set search_path = '' set statement_timeout = '120s' as $$
declare r jsonb; v_orden text[]; t text; v_cols text; v_malas text; c record; n bigint; v_total bigint := 0; v_pendientes jsonb;
begin
  if not public.cp_sudo_principal() then raise exception 'Solo el SUDO principal puede restaurar un respaldo completo.'; end if;
  perform pg_advisory_xact_lock(hashtext('cp_restaurar_completo'));
  if not public.cp_resp_vacia() then raise exception 'Este sistema ya tiene datos. El respaldo completo solo se restaura en una instalación nueva. No se cambió nada.'; end if;
  begin r := p::jsonb; exception when others then raise exception 'El archivo está incompleto o dañado. No se cambió nada.'; end;
  if r->>'formato' is distinct from 'socaire-respaldo-completo' or r->>'version' is distinct from '1' then raise exception 'Este archivo no es un respaldo completo de Barra y Cocina.'; end if;
  -- Las cuentas que ya existen aquí con el mismo correo tienen otro número: se cambia en todo el respaldo.
  for c in select x->>'id' antes, u.id::text ahora from jsonb_array_elements(r->'cuentas') x join auth.users u on lower(u.email) = x->>'correo' and u.email_confirmed_at is not null where u.id::text <> x->>'id' loop
    p := replace(p, c.antes, c.ahora);
  end loop;
  r := p::jsonb;

  v_orden := public.cp_resp_tablas();
  select string_agg(k, ', ') into v_malas from jsonb_object_keys(r->'tablas') k where k <> all(v_orden);
  if v_malas is not null then raise exception 'El respaldo es de una versión más nueva (trae %). Instala primero esa versión. No se cambió nada.', v_malas; end if;
  foreach t in array v_orden loop execute format('alter table public.%I disable trigger user', t); end loop;
  for i in reverse cardinality(v_orden)..1 loop
    continue when v_orden[i] in ('cp_duenos', 'cp_sudo');
    execute format('delete from public.%I where true', v_orden[i]);  -- Supabase no acepta por la API un delete sin where
  end loop;
  foreach t in array v_orden loop
    continue when t in ('cp_duenos', 'cp_sudo') or not r->'tablas' ? t or jsonb_array_length(r->'tablas'->t) = 0;
    select string_agg(k, ', ') into v_malas from jsonb_object_keys(r->'tablas'->t->0) k
      where not exists (select 1 from pg_catalog.pg_attribute a where a.attrelid = format('public.%I', t)::regclass and a.attname = k and a.attnum > 0 and not a.attisdropped);
    if v_malas is not null then raise exception 'El respaldo es de una versión más nueva (% trae %). Instala primero esa versión. No se cambió nada.', t, v_malas; end if;
    select string_agg(quote_ident(k), ', ') into v_cols from jsonb_object_keys(r->'tablas'->t->0) k;
    execute format('insert into public.%1$I (%2$s) overriding system value select %2$s from jsonb_populate_recordset(null::public.%1$I, $1)', t, v_cols) using r->'tablas'->t;
    get diagnostics n = row_count;
    if n <> jsonb_array_length(r->'tablas'->t) then raise exception 'No entraron todos los renglones de %. No se cambió nada.', t; end if;
    v_total := v_total + n;
  end loop;
  foreach t in array v_orden loop execute format('alter table public.%I enable trigger user', t); end loop;
  for c in select key, value::bigint v from jsonb_each_text(r->'contadores') loop
    if to_regclass(format('public.%I', c.key)) is not null then perform setval(format('public.%I', c.key)::regclass, c.v, true); end if;
  end loop;

  -- Control de precios y SUDO: solo quien ya tiene cuenta aquí. El principal sigue siendo quien instaló.
  insert into public.cp_duenos (user_id) select u.id from jsonb_array_elements(r->'tablas'->'cp_duenos') x join auth.users u on u.id::text = x->>'user_id' and u.email_confirmed_at is not null on conflict do nothing;
  insert into public.cp_sudo (user_id) select u.id from jsonb_array_elements(r->'tablas'->'cp_sudo') x join auth.users u on u.id::text = x->>'user_id' and u.email_confirmed_at is not null on conflict do nothing;
  perform public.cp_sudo_abrir();
  select coalesce(jsonb_agg(x->>'correo' order by x->>'correo'), '[]') into v_pendientes from jsonb_array_elements(r->'cuentas') x
    where not exists (select 1 from auth.users u where lower(u.email) = x->>'correo' and u.email_confirmed_at is not null);
  return jsonb_build_object('renglones', v_total, 'generado', r->>'generado', 'sin_cuenta', v_pendientes);
end $$;

revoke execute on function public.cp_resp_tablas(), public.cp_resp_vacia() from public, anon, authenticated;
revoke execute on function public.cp_respaldo_estado(), public.cp_respaldo_completo(), public.cp_restaurar_completo(text) from public, anon;
grant execute on function public.cp_respaldo_estado(), public.cp_respaldo_completo(), public.cp_restaurar_completo(text) to authenticated;

notify pgrst, 'reload schema';
