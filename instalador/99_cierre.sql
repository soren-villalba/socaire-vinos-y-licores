-- Los proyectos nuevos de Supabase ya no dan permisos solos (30/10/2026) y los anteriores daban de más. Aquí se dejan igual en los dos casos:
-- nadie sin sesión toca nada, y con sesión decide la seguridad por fila.
do $$
declare t text; f regprocedure;
begin
  for t in select c.relname from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and (c.relname like 'cp\_%' or c.relname like 'coc\_%') loop
    execute format('revoke all on public.%I from public, anon', t);
  end loop;
  foreach t in array array['cp_config','cp_ieps_tramos','cp_categorias','cp_palabras_categoria','cp_densidades','cp_productos','cp_cargas','cp_historial','cp_compras','cp_ventas','cp_lista_precios',
    'cp_cotizaciones','cp_cotizacion_items','cp_codigos','cp_ajustes','cp_unidades','cp_ubicaciones','cp_traspasos','cp_traspaso_items','cp_traspaso_unidades','cp_botellas_peso'] loop
    execute format('revoke all on public.%I from authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
  revoke all on public.cp_unidad_movs, public.cp_pesajes, public.cp_duenos from authenticated;
  grant select, insert on public.cp_unidad_movs, public.cp_pesajes to authenticated;  -- solo se agrega
  grant select on public.cp_duenos to authenticated;
  -- Funciones que quedaban abiertas a cualquiera
  revoke execute on function public.cp_es_dueno(), public.cp_cargar_dia(jsonb), public.cp_siguiente_folio(), public.cp_ean13_interno(bigint), public.cp_codigo_unico(bigint) from public, anon;
  grant execute on function public.cp_es_dueno(), public.cp_cargar_dia(jsonb), public.cp_siguiente_folio(), public.cp_ean13_interno(bigint), public.cp_codigo_unico(bigint) to authenticated;
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prorettype = 'trigger'::regtype and (p.proname like 'cp\_%' or p.proname like 'coc\_%') loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace and (p.proname like 'cp\_%' or p.proname like 'coc\_%') loop
    execute format('revoke execute on function %s from public, anon', f);
  end loop;
end $$;

-- La cocina de ejemplo no hace falta: las tiendas se dan de alta en Barra > Clientes.
delete from public.coc_cocinas where true;

-- Revisión final: si algo no quedó bien, se cancela todo.
do $$
declare v text;
begin
  select string_agg(c.relname, ', ') into v from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and (c.relname like 'cp\_%' or c.relname like 'coc\_%') and not c.relrowsecurity;
  if v is not null then raise exception 'Quedaron tablas sin seguridad por fila: %. No se cambió nada.', v; end if;
  select string_agg(p.proname, ', ') into v from pg_proc p where p.pronamespace = 'public'::regnamespace and (p.proname like 'cp\_%' or p.proname like 'coc\_%') and has_function_privilege('anon', p.oid, 'execute');
  if v is not null then raise exception 'Quedaron funciones abiertas sin sesión: %. No se cambió nada.', v; end if;
  if (select count(*) from public.cp_sudo where principal) <> 1 then raise exception 'No quedó un SUDO principal. No se cambió nada.'; end if;
end $$;

commit;

select 'Instalado' as resultado, (select u.email from public.cp_sudo s join auth.users u on u.id = s.user_id where s.principal) as sudo_principal,
  (select count(*) from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and (c.relname like 'cp\_%' or c.relname like 'coc\_%')) as tablas,
  (select count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace and (p.proname like 'cp\_%' or p.proname like 'coc\_%')) as funciones;
