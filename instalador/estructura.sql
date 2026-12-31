-- Radiografía de la estructura de Barra y Cocina. SOLO LEE: no cambia nada y no saca ventas, precios, correos ni ningún dato, solo cómo
-- están hechas las tablas, permisos y funciones. Sirve para comparar la base real con una recién instalada.
-- Supabase > SQL Editor > pegar > Run > Export > Download CSV.
with t as (
  select c.oid, c.relname::text as nombre, c.relrowsecurity, c.relacl from pg_class c
  where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') and (c.relname like 'cp\_%' or c.relname like 'coc\_%')
), f as (
  select p.oid, p.oid::regprocedure::text as nombre, p.proname, p.prosecdef, replace(p.prosrc, chr(13), '') as cuerpo from pg_proc p
  where p.pronamespace = 'public'::regnamespace and (p.proname like 'cp\_%' or p.proname like 'coc\_%')
)
select 'tabla' as tipo, t.nombre, jsonb_build_object(
  'rls', t.relrowsecurity,
  'columnas', (select jsonb_agg(concat_ws(' ', a.attname, format_type(a.atttypid, a.atttypmod), case when a.attnotnull then 'not null' end, case a.attidentity when 'a' then 'identity always' when 'd' then 'identity default' end, 'default ' || pg_get_expr(d.adbin, d.adrelid)) order by a.attname)
    from pg_attribute a left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum where a.attrelid = t.oid and a.attnum > 0 and not a.attisdropped),
  'restricciones', (select jsonb_agg(k.conname || ': ' || pg_get_constraintdef(k.oid) order by k.conname) from pg_constraint k where k.conrelid = t.oid and k.contype <> 'n'),
  'indices', (select jsonb_agg(pg_get_indexdef(i.indexrelid) order by pg_get_indexdef(i.indexrelid)) from pg_index i where i.indrelid = t.oid),
  'disparadores', (select jsonb_agg(pg_get_triggerdef(g.oid) order by g.tgname) from pg_trigger g where g.tgrelid = t.oid and not g.tgisinternal),
  'politicas', (select jsonb_agg(concat_ws(' | ', p.policyname, p.cmd, array_to_string(p.roles, ','), p.qual, p.with_check) order by p.policyname) from pg_policies p where p.schemaname = 'public' and p.tablename = t.nombre),
  'permisos', (select jsonb_agg(r || ': ' || v order by r, v) from unnest(array['anon', 'authenticated']) r, unnest(array['select', 'insert', 'update', 'delete']) v where has_table_privilege(r, t.oid, v))
)::text as detalle from t
union all
select 'funciones', 'todas', (select jsonb_object_agg(f.nombre, md5(f.cuerpo) || case when f.prosecdef then ' definer' else '' end
  || case when has_function_privilege('anon', f.oid, 'execute') then ' anon' else '' end || case when has_function_privilege('authenticated', f.oid, 'execute') then ' sesion' else '' end) from f)::text
union all
select 'funcion', f.nombre, replace(pg_get_functiondef(f.oid), chr(13), '') from f where f.proname in ('cp_es_dueno', 'cp_cargar_dia', 'cp_siguiente_folio', 'cp_ean13_interno')
union all
select 'otros', 'otras tablas y funciones en public', (select coalesce(jsonb_agg(n order by n), '[]') from (
  select c.relname::text n from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm', 'S') and c.relname !~ '^(cp|coc)_'
  union all select p.proname::text from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname !~ '^(cp|coc)_') x)::text
union all
select 'otros', 'contadores', (select coalesce(jsonb_agg(s.sequencename order by s.sequencename), '[]') from pg_sequences s where s.schemaname = 'public')::text
order by 1, 2
limit 500;
