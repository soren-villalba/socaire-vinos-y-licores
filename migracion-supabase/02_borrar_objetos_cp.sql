-- =====================================================================================================
-- BORRAR LOS OBJETOS cp_ DE UN PROYECTO.  ¡CUIDADO! Lee antes de usar.
--
-- Sirve para dos cosas, y SOLO para estas dos:
--   1) Reintentar: si migrar.ps1 falló a medias, deja el proyecto NUEVO vacío para volver a correrlo.
--   2) Limpieza final: borrar lo de Socaire del proyecto VIEJO, y solo cuando ya llevas varias semanas
--      operando bien en el nuevo (sugerido: 30 días) y tienes el respaldo de la carpeta socaire-migracion-*.
--
-- Solo borra tablas, vistas, secuencias y funciones cuyo nombre empieza con cp_ en el esquema public.
-- No toca nada del otro sistema ni los usuarios de acceso: antes y después de borrar compara una "huella"
-- de todo lo ajeno (tablas, funciones, llaves, disparadores, reglas); si cambiara, cancela y no borra nada.
--
-- Por seguridad termina en ROLLBACK (no borra nada, solo muestra qué borraría en "Messages"/"Notices").
-- Para borrar de verdad: cambia la última línea "rollback;" por "commit;".
-- =====================================================================================================
begin;

do $$
declare l text; antes text[]; despues text[];
  -- "Huella" de todo lo que NO es de Socaire: tablas, vistas, funciones, llaves, disparadores y reglas
  -- del otro sistema. Si al borrar cambia en lo más mínimo, se cancela todo y no se borra nada.
  q_resto constant text := $q$
    select coalesce(array_agg(x order by x), '{}') from (
      select 'rel:' || n.nspname || '.' || c.relname || ':' || c.relkind::text as x from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname not in ('pg_catalog','information_schema') and n.nspname not like 'pg\_temp%' and n.nspname not like 'pg\_toast%'
          and not (n.nspname = 'public' and c.relname like 'cp\_%')
          and not exists (select 1 from pg_index i join pg_class t on t.oid = i.indrelid
                          where i.indexrelid = c.oid and t.relnamespace = 'public'::regnamespace and t.relname like 'cp\_%')
          and c.relkind <> 't'
      union all
      select 'fn:' || p.oid::regprocedure::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname not in ('pg_catalog','information_schema') and not (n.nspname = 'public' and p.proname like 'cp\_%')
      union all
      select 'con:' || k.conrelid::regclass::text || '.' || k.conname from pg_constraint k join pg_class t on t.oid = k.conrelid
        where not (t.relnamespace = 'public'::regnamespace and t.relname like 'cp\_%') and t.relnamespace not in ('pg_catalog'::regnamespace)
      union all
      select 'trg:' || g.tgrelid::regclass::text || '.' || g.tgname from pg_trigger g join pg_class t on t.oid = g.tgrelid
        where not g.tgisinternal and not (t.relnamespace = 'public'::regnamespace and t.relname like 'cp\_%')
      union all
      select 'pol:' || po.polrelid::regclass::text || '.' || po.polname from pg_policy po join pg_class t on t.oid = po.polrelid
        where not (t.relnamespace = 'public'::regnamespace and t.relname like 'cp\_%')
    ) z $q$;
begin
  raise notice 'Base: %', current_database();
  execute q_resto into antes;

  select string_agg(format('public.%I', c.relname), ', ') into l from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relname like 'cp\_%' and c.relkind in ('v','m');
  if l is not null then raise notice 'Vistas: %', l; execute 'drop view if exists ' || l || ' cascade'; end if;
  select string_agg(format('public.%I', c.relname), ', ') into l from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relname like 'cp\_%' and c.relkind in ('r','p');
  if l is not null then raise notice 'Tablas: %', l; execute 'drop table if exists ' || l || ' cascade'; end if;
  select string_agg(format('public.%I', c.relname), ', ') into l from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relname like 'cp\_%' and c.relkind = 'S';
  if l is not null then raise notice 'Secuencias: %', l; execute 'drop sequence if exists ' || l || ' cascade'; end if;
  select string_agg(p.oid::regprocedure::text, ', ') into l from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname like 'cp\_%';
  if l is not null then raise notice 'Funciones: %', l; execute 'drop function if exists ' || l || ' cascade'; end if;

  execute q_resto into despues;
  if antes is distinct from despues then
    select string_agg(x, ', ') into l from (select unnest(antes) except select unnest(despues)) d(x);
    raise exception 'CANCELADO: borrar lo de Socaire habría afectado algo del otro sistema (%). No se borró nada. Manda este mensaje a Claude.', l;
  end if;
  raise notice 'Listo, nada ajeno se tocó. Si la última línea del archivo es rollback; no se borró nada.';
end $$;

rollback;   -- <- cambiar a commit; solo cuando estés seguro
