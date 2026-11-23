-- =====================================================================================================
-- PASO 1 · INVENTARIO (solo lectura). Correr en el proyecto VIEJO (socaire-pedidos) > SQL Editor > Run.
-- No cambia nada. Muestra todo lo que es de Socaire (prefijo cp_) y avisa si algo depende del otro sistema.
--
-- Cómo leer el resultado:
--   A..D  = lo que se va a copiar (tablas con sus filas, vistas, secuencias, funciones).
--   E.*   = ALERTAS. Lo normal es que solo aparezca "E1 cp_duenos -> auth.users" (se resuelve copiando
--           a los dueños). Si aparece cualquier otra fila E, PARA y mándasela a Claude antes de seguir.
--   F     = carpetas de archivos (Storage) del proyecto. La app de Socaire no usa ninguna; son del otro sistema.
--   G     = dueños de Socaire (quién puede entrar). Se copian con su misma contraseña.
--   H     = si ya se aplicó la migración de Control por peso en este proyecto.
-- =====================================================================================================
with
cp as (
  select c.oid, c.relname, c.relkind
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relname like 'cp\_%'
),
otras as (
  select c.oid, c.relname
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('r','p','v','m') and c.relname not like 'cp\_%'
),
fn as (
  select p.oid, p.proname, p.prosrc, p.prosecdef
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
),
r as (
  -- A. Tablas de Socaire y cuántas filas tienen
  select 'A. Tabla' as seccion, relname::text as objeto,
         (xpath('/row/n/text()', query_to_xml(format('select count(*) as n from public.%I', relname), false, true, '')))[1]::text || ' filas' as detalle
  from cp where relkind in ('r','p')
  union all
  -- B. Vistas
  select 'B. Vista', relname::text, '' from cp where relkind in ('v','m')
  union all
  -- C. Secuencias (contadores de folios y códigos)
  select 'C. Secuencia', relname::text,
         'va en ' || (xpath('/row/n/text()', query_to_xml(format('select last_value as n from public.%I', relname), false, true, '')))[1]::text
  from cp where relkind = 'S'
  union all
  -- D. Funciones
  select 'D. Funcion', f.proname || '(' || pg_get_function_identity_arguments(f.oid) || ')',
         case when f.prosecdef then 'permisos elevados' else '' end
  from fn f where f.proname like 'cp\_%'
  union all
  -- E1. Llaves de tablas cp_ hacia tablas que NO son cp_ (lo esperado: solo cp_duenos -> auth.users)
  select 'E1 ALERTA llave hacia fuera', t.relname::text, n2.nspname || '.' || t2.relname
  from pg_constraint k
  join pg_class t on t.oid = k.conrelid join pg_namespace n1 on n1.oid = t.relnamespace
  join pg_class t2 on t2.oid = k.confrelid join pg_namespace n2 on n2.oid = t2.relnamespace
  where k.contype = 'f' and n1.nspname = 'public' and t.relname like 'cp\_%'
    and not (n2.nspname = 'public' and t2.relname like 'cp\_%')
  union all
  -- E2. Tablas del otro sistema que apuntan a tablas cp_ (el otro sistema depende de Socaire)
  select 'E2 ALERTA otro sistema usa cp_', n1.nspname || '.' || t.relname, t2.relname::text
  from pg_constraint k
  join pg_class t on t.oid = k.conrelid join pg_namespace n1 on n1.oid = t.relnamespace
  join pg_class t2 on t2.oid = k.confrelid join pg_namespace n2 on n2.oid = t2.relnamespace
  where k.contype = 'f' and n2.nspname = 'public' and t2.relname like 'cp\_%'
    and not (n1.nspname = 'public' and t.relname like 'cp\_%')
  union all
  -- E3. Disparadores en tablas cp_ que llaman funciones sin prefijo cp_
  select 'E3 ALERTA disparador usa funcion ajena', c.relname || '.' || tg.tgname, p.proname::text
  from pg_trigger tg join cp c on c.oid = tg.tgrelid join pg_proc p on p.oid = tg.tgfoid
  where not tg.tgisinternal and p.proname not like 'cp\_%'
  union all
  -- E4. Disparadores en tablas del otro sistema que llaman funciones cp_
  select 'E4 ALERTA otro sistema usa funcion cp_', c.relname || '.' || tg.tgname, p.proname::text
  from pg_trigger tg join otras c on c.oid = tg.tgrelid join pg_proc p on p.oid = tg.tgfoid
  where not tg.tgisinternal and p.proname like 'cp\_%'
  union all
  -- E5. Funciones cp_ que usan tablas del otro sistema (sin contar textos entre comillas ni comentarios,
  --     p. ej. la clave 'productos' de un respaldo o el mensaje 'El traspaso no tiene productos')
  select 'E5 ALERTA funcion cp_ menciona tabla ajena', f.proname::text, o.relname::text
  from fn f join otras o
    on regexp_replace(f.prosrc, '--[^\n]*|''[^'']*''', ' ', 'g') ~ ('(?<![\w.])(public\.)?' || o.relname || '\M')
  where f.proname like 'cp\_%'
  union all
  -- E6. Funciones del otro sistema que mencionan tablas cp_
  select 'E6 ALERTA funcion ajena menciona cp_', f.proname::text, ''
  from fn f where f.proname not like 'cp\_%' and regexp_replace(f.prosrc, '--[^\n]*|''[^'']*''', ' ', 'g') ~ '\mcp_[a-z]'
  union all
  -- E7. Índices de tablas cp_ cuyo nombre no empieza con cp_ (no se copiarían solos)
  select 'E7 ALERTA indice sin prefijo', c.relname::text, i.relname::text
  from pg_index x join cp c on c.oid = x.indrelid join pg_class i on i.oid = x.indexrelid
  where i.relname not like 'cp\_%'
  union all
  -- E8. Tablas cp_ sin seguridad por fila (no debería haber ninguna)
  select 'E8 ALERTA tabla sin seguridad por fila', c.relname::text, ''
  from cp c join pg_class k on k.oid = c.oid where c.relkind in ('r','p') and not k.relrowsecurity
  union all
  -- E9. Disparadores de eventos o extensiones que usen funciones cp_ (no debería haber)
  select 'E9 ALERTA disparador de evento', e.evtname::text, p.proname::text
  from pg_event_trigger e join pg_proc p on p.oid = e.evtfoid where p.proname like 'cp\_%'
  union all
  -- F. Storage (archivos). La app de Socaire no usa Storage.
  select 'F. Storage (del otro sistema)', b.name::text, '' from storage.buckets b
  union all
  -- G. Dueños de Socaire
  select 'G. Dueno', d.user_id::text, coalesce(u.email, 'SIN USUARIO EN AUTH (avisar)')
  from public.cp_duenos d left join auth.users u on u.id = d.user_id
  union all
  -- H. ¿Ya está aplicada la migración de Control por peso?
  select 'H. Control por peso aplicado',
         case when exists (select 1 from cp where relname = 'cp_pesajes') then 'SI' else 'NO' end, ''
)
select * from r order by seccion, objeto;
