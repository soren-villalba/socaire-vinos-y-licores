-- Clientes: un solo sistema para todos, con cliente -> tiendas -> usuarios (como Wansoft).
-- Se ejecuta DESPUÉS de 2026-12-29_usuarios_tres_permisos.sql. No borra datos y se puede repetir. Si algún día se vuelve a ejecutar
-- un archivo anterior, hay que volver a ejecutar este. Incluye la carga rápida de Cocina (2026-12-29_cocina_carga_rapida.sql).
--
--  * cp_clientes: cada empresa. Una tienda es una sucursal de Barra (cp_ubicaciones), una de Cocina (coc_cocinas) o las dos con el
--    mismo nombre; las dos tablas llevan cliente_id y ninguna se queda sin cliente.
--  * Quién ve qué lo siguen decidiendo los permisos por tienda (cp_accesos, coc_accesos). Lo único que se compartía entre sucursales,
--    los items y recetas de Wansoft en Barra, ahora es de cada cliente.
--  * El catálogo de botellas (nombre, categoría, ml y código de barras, sin precios) sigue siendo común a todos.
--  * Solo Control de precios (cp_duenos) da de alta clientes y tiendas.
--
-- Al instalar: las tiendas que están en Barra y en Cocina con el mismo nombre quedan como un cliente con ese nombre; lo demás
-- (almacén principal, cocina de pruebas) queda en "Socaire". Se corrige en la pantalla Clientes.

do $$ begin
  if to_regprocedure('public.cp_suc_producto(bigint,jsonb)') is null then raise exception 'Falta 2026-12-29_usuarios_tres_permisos.sql (4_tres_permisos.sql). Ejecútalo primero. No se cambió nada.'; end if;
end $$;

create table if not exists public.cp_clientes (
  id bigint generated always as identity primary key,
  nombre text not null check (length(trim(nombre)) > 0),
  creado timestamptz not null default now()
);
create unique index if not exists cp_clientes_nombre_uq on public.cp_clientes (lower(trim(nombre)));
alter table public.cp_clientes enable row level security;
revoke all on public.cp_clientes from anon, authenticated;
grant select on public.cp_clientes to authenticated;
drop policy if exists cp_clientes_dueno on public.cp_clientes;
create policy cp_clientes_dueno on public.cp_clientes for select to authenticated using (public.cp_es_dueno());

-- ---------- Cada tienda es de un cliente ----------
alter table public.cp_ubicaciones add column if not exists cliente_id bigint references public.cp_clientes(id) on delete restrict;
alter table public.coc_cocinas add column if not exists cliente_id bigint references public.cp_clientes(id) on delete restrict;
do $$
declare r record; v bigint; v_socaire bigint;
begin
  if not exists (select 1 from public.cp_clientes) then
    insert into public.cp_clientes (nombre) values ('Socaire') returning id into v_socaire;
    for r in select u.id, trim(u.nombre) nombre from public.cp_ubicaciones u where not u.principal and lower(trim(u.nombre)) <> 'socaire'
      and exists (select 1 from public.coc_cocinas c where lower(trim(c.nombre)) = lower(trim(u.nombre))) order by u.id loop
      insert into public.cp_clientes (nombre) values (r.nombre) returning id into v;
      update public.cp_ubicaciones set cliente_id = v where id = r.id;
      update public.coc_cocinas set cliente_id = v where lower(trim(nombre)) = lower(r.nombre);
    end loop;
    update public.cp_ubicaciones set cliente_id = v_socaire where cliente_id is null;
    update public.coc_cocinas set cliente_id = v_socaire where cliente_id is null;
  end if;
end $$;
alter table public.cp_ubicaciones alter column cliente_id set not null;
alter table public.coc_cocinas alter column cliente_id set not null;
create index if not exists cp_ubicaciones_cliente on public.cp_ubicaciones (cliente_id);
create index if not exists coc_cocinas_cliente on public.coc_cocinas (cliente_id);

-- Tienda creada sin decir de quién: en Barra es del cliente del almacén principal; en Cocina, del cliente de quien la crea.
create or replace function public.cp_poner_cliente() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_ids bigint[];
begin
  if new.cliente_id is not null then return new; end if;
  if tg_table_name = 'coc_cocinas' and auth.uid() is not null then
    select array_agg(distinct c.cliente_id) into v_ids from public.coc_cocinas c where c.id in (select public.coc_admin());
    if cardinality(v_ids) is distinct from 1 then raise exception 'Manejas cocinas de varios clientes. Crea la tienda en Barra, en Clientes, para elegir de quién es.'; end if;
    new.cliente_id := v_ids[1];
  else
    new.cliente_id := (select cliente_id from public.cp_ubicaciones where principal);
  end if;
  return new;
end $$;
drop trigger if exists cp_ubicaciones_cliente on public.cp_ubicaciones;
create trigger cp_ubicaciones_cliente before insert on public.cp_ubicaciones for each row execute function public.cp_poner_cliente();
drop trigger if exists coc_cocinas_cliente on public.coc_cocinas;
create trigger coc_cocinas_cliente before insert on public.coc_cocinas for each row execute function public.cp_poner_cliente();

-- ---------- Items y recetas de Wansoft: de cada cliente ----------
-- Lo que ya estaba configurado se copia a cada cliente con sucursal en Barra: nadie pierde lo que hoy ve, y desde aquí se separan.
do $$
begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'cp_wansoft_items' and column_name = 'cliente_id') then
    alter table public.cp_wansoft_recetas drop constraint if exists cp_wansoft_recetas_clave_fkey;
    alter table public.cp_wansoft_recetas drop constraint cp_wansoft_recetas_pkey;
    alter table public.cp_wansoft_items drop constraint cp_wansoft_items_pkey;
    alter table public.cp_wansoft_items add column cliente_id bigint references public.cp_clientes(id) on delete cascade;
    alter table public.cp_wansoft_recetas add column cliente_id bigint;
    insert into public.cp_wansoft_items (cliente_id, clave, nombre, grupo, contar, actualizado, usuario)
      select c.id, i.clave, i.nombre, i.grupo, i.contar, i.actualizado, i.usuario from public.cp_wansoft_items i
      cross join (select distinct cliente_id id from public.cp_ubicaciones) c where i.cliente_id is null;
    insert into public.cp_wansoft_recetas (cliente_id, clave, sku, ml)
      select c.id, r.clave, r.sku, r.ml from public.cp_wansoft_recetas r
      cross join (select distinct cliente_id id from public.cp_ubicaciones) c where r.cliente_id is null;
    delete from public.cp_wansoft_recetas where cliente_id is null;
    delete from public.cp_wansoft_items where cliente_id is null;
    alter table public.cp_wansoft_items add primary key (cliente_id, clave);
    alter table public.cp_wansoft_recetas add primary key (cliente_id, clave, sku);
    alter table public.cp_wansoft_recetas add constraint cp_wansoft_recetas_item_fkey foreign key (cliente_id, clave) references public.cp_wansoft_items(cliente_id, clave) on update cascade on delete cascade;
  end if;
end $$;

-- Sin cliente (página anterior, o quien solo maneja uno) se toma el único que administra; si son varios, no adivina.
drop function if exists public.cp_wansoft_guardar(jsonb);
create or replace function public.cp_wansoft_guardar(p_items jsonb, p_cliente bigint default null)
returns integer language plpgsql security definer set search_path to 'public' as $$
declare x jsonb; n integer := 0; v_mios bigint[]; v_c bigint := p_cliente;
begin
  select coalesce(array_agg(distinct u.cliente_id), '{}') into v_mios from cp_ubicaciones u where u.id in (select public.cp_ub_admin());
  if cardinality(v_mios) = 0 then raise exception 'Sin permiso'; end if;
  if v_c is null then
    if cardinality(v_mios) > 1 then raise exception 'La página se actualizó. Recárgala e inténtalo otra vez.'; end if;
    v_c := v_mios[1];
  end if;
  if v_c <> all(v_mios) then raise exception 'Sin permiso para este cliente.'; end if;
  for x in select * from jsonb_array_elements(p_items) loop
    insert into cp_wansoft_items (cliente_id, clave, nombre, grupo, contar)
    values (v_c, x->>'clave', x->>'nombre', x->>'grupo', (x->>'contar')::boolean)
    on conflict (cliente_id, clave) do update set nombre = excluded.nombre, grupo = excluded.grupo, contar = excluded.contar, actualizado = now(), usuario = auth.uid();
    if jsonb_typeof(x->'receta') = 'array' then
      delete from cp_wansoft_recetas where cliente_id = v_c and clave = x->>'clave';
      insert into cp_wansoft_recetas (cliente_id, clave, sku, ml)
      select v_c, x->>'clave', r->>'sku', (r->>'ml')::numeric from jsonb_array_elements(x->'receta') r;
    end if;
    n := n + 1;
  end loop;
  return n;
end $$;

-- Igual que en 2026-12-29_usuarios_tres_permisos.sql; solo cambia que los items y recetas son los del cliente de la sucursal.
create or replace function public.cp_suc_cargar(p_ubicacion bigint) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_cliente bigint := (select u.cliente_id from public.cp_ubicaciones u where u.id = p_ubicacion);
begin
  perform public.cp_suc_exigir(p_ubicacion);
  if p_ubicacion not in (select public.cp_ub_admin()) then
    -- Operador: solo las botellas que se pesan aquí, sin nada que diga cuánto hay o cuánto debería quedar.
    return jsonb_build_object('rol', 'operador',
    'config', (select jsonb_build_object('shot_ml', c.shot_ml, 'peso_tolerancia', c.peso_tolerancia) from public.cp_config c where c.id = 1),
    'ubicaciones', (select jsonb_agg(jsonb_build_object('id', u.id, 'nombre', u.nombre, 'principal', u.principal, 'activa', true)) from public.cp_ubicaciones u where u.id = p_ubicacion),
    'productos', coalesce((select jsonb_agg(jsonb_build_object('sku', p.sku, 'producto', p.producto, 'categoria', p.categoria, 'marca', p.marca, 'presentacion_ml', p.presentacion_ml) order by p.orden, p.sku) from public.cp_productos p where p.sku in (select b.sku from public.cp_botellas_peso b where b.estado = 'En barra' and public.cp_ub(b.ubicacion_id) = p_ubicacion)), '[]'),
    'codigos', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'sku', c.sku, 'codigo', c.codigo, 'tipo', c.tipo, 'unidades', c.unidades)) from public.cp_codigos c where c.sku in (select b.sku from public.cp_botellas_peso b where b.estado = 'En barra' and public.cp_ub(b.ubicacion_id) = p_ubicacion)), '[]'),
    'capturas', coalesce((select jsonb_agg(jsonb_build_object('tipo', c.tipo, 'clave', c.clave, 'valor', c.valor, 'correo', c.correo, 'actualizado', c.actualizado)) from public.cp_capturas c where c.ubicacion_id = p_ubicacion and c.tipo = 'peso'), '[]'),
    'unidades', coalesce((select jsonb_agg(jsonb_build_object('id', u.id, 'serie', u.serie, 'sku', u.sku, 'estado', u.estado)) from public.cp_unidades u
      where u.id in (select b.unidad_id from public.cp_botellas_peso b where b.estado = 'En barra' and public.cp_ub(b.ubicacion_id) = p_ubicacion)), '[]'),
    'botellas_peso', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'sku', b.sku, 'producto', b.producto, 'estado', b.estado, 'unidad_id', b.unidad_id, 'fecha_alta', b.fecha_alta) order by b.producto, b.id)
      from public.cp_botellas_peso b where b.estado = 'En barra' and public.cp_ub(b.ubicacion_id) = p_ubicacion), '[]'));
  end if;
  return jsonb_build_object('rol', 'admin', 'cliente_id', v_cliente,
    'capturas', coalesce((select jsonb_agg(jsonb_build_object('tipo', c.tipo, 'clave', c.clave, 'valor', c.valor, 'correo', c.correo, 'actualizado', c.actualizado)) from public.cp_capturas c where c.ubicacion_id = p_ubicacion and c.tipo = 'peso'), '[]'),
    'config', (select jsonb_build_object('shot_ml', c.shot_ml, 'peso_tolerancia', c.peso_tolerancia) from public.cp_config c where c.id = 1),
    'ubicaciones', (select jsonb_agg(jsonb_build_object('id', u.id, 'nombre', u.nombre, 'principal', u.principal, 'activa', true)) from public.cp_ubicaciones u where u.id = p_ubicacion),
    'productos', coalesce((select jsonb_agg(jsonb_build_object('sku', p.sku, 'producto', p.producto, 'categoria', p.categoria, 'marca', p.marca, 'presentacion_ml', p.presentacion_ml) order by p.orden, p.sku) from public.cp_productos p), '[]'),
    'codigos', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'sku', c.sku, 'codigo', c.codigo, 'tipo', c.tipo, 'unidades', c.unidades)) from public.cp_codigos c), '[]'),
    'densidades', coalesce((select jsonb_agg(jsonb_build_object('categoria', d.categoria, 'densidad', d.densidad)) from public.cp_densidades d), '[]'),
    'wansoft_items', coalesce((select jsonb_agg(jsonb_build_object('clave', w.clave, 'nombre', w.nombre, 'grupo', w.grupo, 'contar', w.contar) order by w.clave) from public.cp_wansoft_items w where w.cliente_id = v_cliente), '[]'),
    'wansoft_recetas', coalesce((select jsonb_agg(jsonb_build_object('clave', r.clave, 'sku', r.sku, 'ml', r.ml)) from public.cp_wansoft_recetas r where r.cliente_id = v_cliente), '[]'),
    -- Botellas con etiqueta: las que están aquí (para darlas de alta) y las que se pesan en esta barra
    'unidades', coalesce((select jsonb_agg(jsonb_build_object('id', u.id, 'serie', u.serie, 'sku', u.sku, 'estado', u.estado)) from public.cp_unidades u
      where (u.estado = 'en_almacen' and public.cp_ub(u.ubicacion_id) = p_ubicacion)
        or u.id in (select b.unidad_id from public.cp_botellas_peso b where public.cp_ub(b.ubicacion_id) = p_ubicacion)), '[]'),
    'botellas_peso', coalesce((select jsonb_agg(to_jsonb(b) - 'usuario' order by b.id) from public.cp_botellas_peso b where public.cp_ub(b.ubicacion_id) = p_ubicacion), '[]'),
    'pesajes', coalesce((select jsonb_agg(to_jsonb(x) - 'usuario' order by x.id) from public.cp_pesajes x join public.cp_botellas_peso b on b.id = x.botella_id where public.cp_ub(b.ubicacion_id) = p_ubicacion), '[]'));
end $$;

-- ---------- Cocina: de qué cliente es cada una ----------
create or replace function public.coc_cliente(p_cocina bigint) returns text language sql stable security definer set search_path = '' as $$
  select k.nombre from public.coc_cocinas c join public.cp_clientes k on k.id = c.cliente_id where c.id = p_cocina and c.id in (select public.coc_mias())
$$;
-- Igual que en 2026-12-29_cocina_carga_rapida.sql, con el nombre del cliente en cada cocina.
create or replace function public.coc_cargar(p_cocina bigint default null) returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare cs jsonb; c bigint; abiertas bigint[]; ultimas bigint[];
begin
  select coalesce(jsonb_agg(to_jsonb(m) || jsonb_build_object('cliente', public.coc_cliente(m.id))), '[]') into cs from public.coc_mis_cocinas() m;
  select (x->>'id')::bigint into c from jsonb_array_elements(cs) with ordinality t(x, n) order by (x->>'id')::bigint is distinct from p_cocina, n limit 1;
  if c is null then return jsonb_build_object('cocinas', cs); end if;
  -- El detalle solo hace falta de las semanas abiertas; el conteo, también de la anterior a cada una (de ahí sale el inicial).
  select coalesce(array_agg(id) filter (where estado = 'abierta'), '{}'), coalesce(array_agg(id) filter (where n <= 4), '{}') into abiertas, ultimas
  from (select id, estado, row_number() over (order by lunes desc) n from public.coc_semanas where cocina_id = c) s;
  return jsonb_build_object('cocinas', cs, 'cocina_id', c,
    'insumos', (select coalesce(jsonb_agg(to_jsonb(x) order by x.orden, x.id), '[]') from public.coc_insumos x where x.cocina_id = c),
    'semanas', (select coalesce(jsonb_agg(to_jsonb(x) order by x.lunes), '[]') from public.coc_semanas x where x.cocina_id = c),
    'movimientos', (select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]') from public.coc_movimientos x where x.cocina_id = c and x.semana_id = any(abiertas)),
    'conteos', (select coalesce(jsonb_agg(to_jsonb(x) order by x.semana_id, x.insumo_id), '[]') from public.coc_conteos x where x.cocina_id = c and x.semana_id = any(ultimas)),
    'ventas', (select coalesce(jsonb_agg(to_jsonb(x) order by x.semana_id, x.platillo_id), '[]') from public.coc_ventas x where x.cocina_id = c and x.semana_id = any(abiertas)),
    'precios', (select coalesce(jsonb_agg(to_jsonb(x) order by x.insumo_id, x.desde), '[]') from public.coc_precios x where x.cocina_id = c),
    'platillos', (select coalesce(jsonb_agg(to_jsonb(x) order by x.nombre, x.id), '[]') from public.coc_platillos x where x.cocina_id = c),
    'recetas', (select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]') from public.coc_recetas x where x.cocina_id = c),
    'items', (select coalesce(jsonb_agg(to_jsonb(x) order by x.receta_id, x.insumo_id), '[]') from public.coc_receta_items x where x.cocina_id = c),
    'cierres', (select coalesce(jsonb_agg(to_jsonb(x) order by x.semana_id, x.insumo_id), '[]') from public.coc_cierres x where x.cocina_id = c),
    'accesos', (select coalesce(jsonb_agg(to_jsonb(x) order by x.correo), '[]') from public.coc_accesos x where x.cocina_id = c));
end $$;
revoke execute on function public.coc_cargar(bigint) from public, anon;
grant execute on function public.coc_cargar(bigint) to authenticated;

-- ---------- Pantalla de usuarios: igual que antes, y de qué cliente es cada tienda ----------
create or replace function public.cp_usr_lista() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_dueno boolean := public.cp_es_dueno();
begin
  perform public.cp_usr_exigir();
  return jsonb_build_object('general', v_dueno,
    'clientes', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'nombre', c.nombre) order by c.nombre), '[]') from public.cp_clientes c
      where c.id in (select u.cliente_id from public.cp_ubicaciones u where u.id in (select public.cp_ub_admin())) or c.id in (select k.cliente_id from public.coc_cocinas k where k.id in (select public.coc_admin()))),
    'ubicaciones', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'nombre', nombre, 'cliente_id', cliente_id) order by orden, nombre), '[]') from public.cp_ubicaciones where activa and id in (select public.cp_ub_admin())),
    'cocinas', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'nombre', nombre, 'cliente_id', cliente_id) order by nombre), '[]') from public.coc_cocinas where id in (select public.coc_admin())),
    'personas', (select coalesce(jsonb_agg(jsonb_build_object('correo', c.correo,
        'nombre', coalesce((select nombre from public.cp_personas where correo = c.correo), (select max(nombre) from public.coc_accesos where correo = c.correo and cocina_id in (select public.coc_admin()))),
        'yo', c.correo = public.coc_correo(), 'cuenta', exists (select 1 from auth.users u where lower(u.email) = c.correo and u.email_confirmed_at is not null), 'otros', public.cp_usr_fuera(c.correo),
        'general', v_dueno and exists (select 1 from public.cp_duenos d join auth.users u on u.id = d.user_id where lower(u.email) = c.correo),
        'barra', (select coalesce(jsonb_agg(jsonb_build_object('id', ubicacion_id, 'rol', rol, 'activo', activo)), '[]') from public.cp_accesos where correo = c.correo and ubicacion_id in (select public.cp_ub_admin())),
        'cocinas', (select coalesce(jsonb_agg(jsonb_build_object('id', cocina_id, 'rol', rol)), '[]') from public.coc_accesos where correo = c.correo and cocina_id in (select public.coc_admin()))) order by c.correo), '[]')
      from (select correo from public.coc_accesos where cocina_id in (select public.coc_admin())
        union select correo from public.cp_accesos where ubicacion_id in (select public.cp_ub_admin())
        union select lower(u.email) from public.cp_duenos d join auth.users u on u.id = d.user_id where v_dueno) c));
end $$;

-- ---------- Pantalla de clientes (solo Control de precios) ----------
create or replace function public.cp_cli_lista() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.cp_es_dueno() then raise exception 'Solo quien tiene Control de precios puede ver y cambiar clientes.'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', k.id, 'nombre', k.nombre, 'tiendas', (
      select coalesce(jsonb_agg(jsonb_build_object('nombre', coalesce(u.nombre, c.nombre), 'ubicacion_id', u.id, 'cocina_id', c.id, 'principal', coalesce(u.principal, false), 'activa', coalesce(u.activa, true)) order by coalesce(u.nombre, c.nombre)), '[]')
      from (select * from public.cp_ubicaciones where cliente_id = k.id) u full join (select * from public.coc_cocinas where cliente_id = k.id) c on lower(trim(c.nombre)) = lower(trim(u.nombre)))) order by k.nombre), '[]')
    from public.cp_clientes k);
end $$;
-- p = { id?, nombre }. Sin id, lo crea. Regresa la lista y el id.
create or replace function public.cp_cli_guardar(p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_id bigint := (p->>'id')::bigint; v_nombre text := trim(p->>'nombre');
begin
  if not public.cp_es_dueno() then raise exception 'Solo quien tiene Control de precios puede ver y cambiar clientes.'; end if;
  if coalesce(v_nombre, '') = '' then raise exception 'Escribe el nombre del cliente.'; end if;
  if exists (select 1 from public.cp_clientes where lower(trim(nombre)) = lower(v_nombre) and id is distinct from v_id) then raise exception 'Ya hay un cliente con ese nombre.'; end if;
  if v_id is null then insert into public.cp_clientes (nombre) values (v_nombre) returning id into v_id;
  else
    update public.cp_clientes set nombre = v_nombre where id = v_id;
    if not found then raise exception 'Ese cliente ya no existe.'; end if;
  end if;
  return jsonb_build_object('id', v_id, 'clientes', public.cp_cli_lista());
end $$;
-- p = { cliente_id, nombre, barra, cocina }. Si la tienda ya está en uno de los dos sistemas, le agrega el otro.
create or replace function public.cp_cli_tienda(p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_c bigint := (p->>'cliente_id')::bigint; v_nombre text := trim(p->>'nombre'); v_barra boolean := coalesce((p->>'barra')::boolean, false); v_cocina boolean := coalesce((p->>'cocina')::boolean, false); v_de bigint; v_k bigint;
begin
  if not public.cp_es_dueno() then raise exception 'Solo quien tiene Control de precios puede ver y cambiar clientes.'; end if;
  perform 1 from public.cp_clientes where id = v_c for update;
  if not found then raise exception 'Ese cliente ya no existe.'; end if;
  if coalesce(v_nombre, '') = '' then raise exception 'Escribe el nombre de la tienda.'; end if;
  if not v_barra and not v_cocina then raise exception 'Elige Barra, Cocina o las dos.'; end if;
  if v_barra then
    select cliente_id into v_de from public.cp_ubicaciones where lower(trim(nombre)) = lower(v_nombre);
    if v_de = v_c then raise exception 'Este cliente ya tiene esa tienda en Barra.'; end if;
    if found then raise exception 'Otro cliente ya tiene en Barra una tienda con ese nombre. Agrégale el del cliente, por ejemplo: % %.', (select nombre from public.cp_clientes where id = v_c), v_nombre; end if;
    insert into public.cp_ubicaciones (nombre, orden, cliente_id) select v_nombre, coalesce(max(orden), 0) + 1, v_c from public.cp_ubicaciones;
  end if;
  if v_cocina then
    if exists (select 1 from public.coc_cocinas where cliente_id = v_c and lower(trim(nombre)) = lower(v_nombre)) then raise exception 'Este cliente ya tiene esa tienda en Cocina.'; end if;
    insert into public.coc_cocinas (nombre, cliente_id) values (v_nombre, v_c) returning id into v_k;
    insert into public.coc_accesos (cocina_id, correo, rol) values (v_k, public.coc_correo(), 'admin');
  end if;
  return public.cp_cli_lista();
end $$;
-- Pasa una tienda a otro cliente. Sus botellas, semanas y usuarios se van con ella; los items y recetas de Barra son del cliente y se quedan.
create or replace function public.cp_cli_mover(p_ubicacion bigint, p_cocina bigint, p_cliente bigint) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_nombre text := coalesce((select nombre from public.cp_ubicaciones where id = p_ubicacion), (select nombre from public.coc_cocinas where id = p_cocina));
begin
  if not public.cp_es_dueno() then raise exception 'Solo quien tiene Control de precios puede ver y cambiar clientes.'; end if;
  if v_nombre is null then raise exception 'Esa tienda ya no existe.'; end if;
  if not exists (select 1 from public.cp_clientes where id = p_cliente) then raise exception 'Ese cliente ya no existe.'; end if;
  if exists (select 1 from public.cp_ubicaciones where id = p_ubicacion and principal) then raise exception 'El almacén principal no se puede pasar a otro cliente.'; end if;
  if exists (select 1 from public.coc_cocinas where cliente_id = p_cliente and p_cocina is not null and id <> p_cocina and lower(trim(nombre)) = lower(trim(v_nombre))) then raise exception 'Ese cliente ya tiene una tienda con ese nombre en Cocina.'; end if;
  update public.cp_ubicaciones set cliente_id = p_cliente where id = p_ubicacion;
  update public.coc_cocinas set cliente_id = p_cliente where id = p_cocina;
  return public.cp_cli_lista();
end $$;
create or replace function public.cp_cli_borrar(p_id bigint) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not public.cp_es_dueno() then raise exception 'Solo quien tiene Control de precios puede ver y cambiar clientes.'; end if;
  if exists (select 1 from public.cp_ubicaciones where cliente_id = p_id) or exists (select 1 from public.coc_cocinas where cliente_id = p_id) then raise exception 'Este cliente tiene tiendas. Pásalas antes a otro cliente.'; end if;
  delete from public.cp_clientes where id = p_id;
  return public.cp_cli_lista();
end $$;

-- ---------- Permisos ----------
revoke execute on function public.cp_poner_cliente() from public, anon, authenticated;
revoke execute on function public.cp_wansoft_guardar(jsonb, bigint), public.coc_cliente(bigint), public.cp_cli_lista(), public.cp_cli_guardar(jsonb), public.cp_cli_tienda(jsonb), public.cp_cli_mover(bigint, bigint, bigint), public.cp_cli_borrar(bigint) from public, anon;
grant execute on function public.cp_wansoft_guardar(jsonb, bigint), public.coc_cliente(bigint), public.cp_cli_lista(), public.cp_cli_guardar(jsonb), public.cp_cli_tienda(jsonb), public.cp_cli_mover(bigint, bigint, bigint), public.cp_cli_borrar(bigint) to authenticated;

notify pgrst, 'reload schema';

-- Comprobación: cada tienda con su cliente
select k.nombre as cliente, 'Barra' as sistema, u.nombre as tienda from public.cp_ubicaciones u join public.cp_clientes k on k.id = u.cliente_id
union all select k.nombre, 'Cocina', c.nombre from public.coc_cocinas c join public.cp_clientes k on k.id = c.cliente_id order by 1, 3, 2;
