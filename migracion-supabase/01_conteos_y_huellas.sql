-- =====================================================================================================
-- VERIFICACIÓN (solo lectura). Correr en el proyecto VIEJO y en el NUEVO, y comparar.
-- El script migrar.ps1 lo corre solo en los dos y compara línea por línea. También se puede pegar
-- en SQL Editor > Run de cada proyecto: basta comparar la última fila, "Z. TOTAL / huella global".
-- Si las dos huellas globales son iguales, la copia es idéntica (mismas filas, mismo contenido,
-- mismos contadores, funciones, disparadores, reglas de acceso e índices).
--
-- Compara ANTES de aplicar cualquier migración nueva en el proyecto nuevo (por ejemplo Control por peso).
-- =====================================================================================================
set timezone = 'UTC';
set extra_float_digits = 1;

with
cp as (
  select c.oid, c.relname, c.relkind, c.relrowsecurity
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relname like 'cp\_%'
),
r as (
  -- Filas por tabla
  select 'A. Filas' as tipo, relname::text as objeto,
         (xpath('/row/n/text()', query_to_xml(format('select count(*) as n from public.%I', relname), false, true, '')))[1]::text as valor
  from cp where relkind in ('r','p')
  union all
  -- Huella del contenido de cada tabla (cambia si cambia un solo dato)
  select 'B. Huella datos', relname::text,
         coalesce((xpath('/row/h/text()', query_to_xml(
           format('select md5(coalesce(string_agg(t::text, %L order by t::text), %L)) as h from public.%I t', chr(10), '', relname),
           false, true, '')))[1]::text, '')
  from cp where relkind in ('r','p')
  union all
  -- Contadores (folios, códigos de botella)
  select 'C. Secuencia', relname::text,
         (xpath('/row/n/text()', query_to_xml(format('select last_value || %L || is_called as n from public.%I', ' / ', relname), false, true, '')))[1]::text
  from cp where relkind = 'S'
  union all
  -- Seguridad por fila encendida
  select 'D. Seguridad por fila', relname::text, case when relrowsecurity then 'si' else 'NO' end
  from cp where relkind in ('r','p')
  union all
  -- Funciones (huella de su definición)
  select 'E. Funcion', p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')', md5(pg_get_functiondef(p.oid))
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname like 'cp\_%' and p.prokind in ('f','p')
  union all
  -- Disparadores
  select 'F. Disparador', c.relname || '.' || tg.tgname, md5(pg_get_triggerdef(tg.oid))
  from pg_trigger tg join cp c on c.oid = tg.tgrelid where not tg.tgisinternal
  union all
  -- Reglas de acceso (políticas RLS)
  select 'G. Regla de acceso', c.relname || '.' || po.polname,
         md5(po.polcmd::text || '|' || po.polpermissive::text || '|' ||
             coalesce((select string_agg(case when x = 0 then 'public' else pg_get_userbyid(x) end, ',' order by 1)
                       from unnest(po.polroles) x), '') || '|' ||
             coalesce(pg_get_expr(po.polqual, po.polrelid), '') || '|' ||
             coalesce(pg_get_expr(po.polwithcheck, po.polrelid), ''))
  from pg_policy po join cp c on c.oid = po.polrelid
  union all
  -- Índices
  select 'H. Indice', i.relname::text, md5(pg_get_indexdef(i.oid))
  from pg_index x join cp c on c.oid = x.indrelid join pg_class i on i.oid = x.indexrelid
  union all
  -- Restricciones (llaves, únicos, checks)
  select 'I. Restriccion', c.relname || '.' || k.conname, md5(pg_get_constraintdef(k.oid))
  from pg_constraint k join cp c on c.oid = k.conrelid
  union all
  -- Vistas
  select 'J. Vista', relname::text, md5(pg_get_viewdef(oid)) from cp where relkind in ('v','m')
  union all
  -- Dueños con su usuario de acceso (mismo id y correo en los dos proyectos)
  select 'K. Dueno', d.user_id::text, coalesce(u.email, 'SIN USUARIO')
  from public.cp_duenos d left join auth.users u on u.id = d.user_id
)
select tipo, objeto, valor from r
union all
select 'Z. TOTAL', 'huella global', md5(string_agg(tipo || '|' || objeto || '|' || valor, chr(10) order by tipo, objeto))
from r
order by 1, 2;
