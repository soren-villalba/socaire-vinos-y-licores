-- Barra con los mismos permisos que Cocina: por sucursal, administrador u operador, y un permiso que se activa o desactiva.
-- Se ejecuta DESPUÉS de 2026-12-29_usuarios.sql. SOLO AGREGA: dos columnas en cp_accesos, la tabla cp_capturas y funciones. Se puede repetir.
--
--  * Administrador general (cp_duenos): igual que siempre, todas las sucursales, costos, precios y catálogo.
--  * Administrador de sucursal: existencias, conteo, mermas y usuarios de su sucursal. Los que ya estaban como encargados quedan aquí.
--  * Operador: solo captura pesos y conteos, da de alta botellas y recibe traspasos. La base nunca le manda existencias, pesajes
--    anteriores, ventas ni resultados: no puede saber cuánto debería haber.
--  * cp_capturas guarda lo que anota el operador hasta que un administrador lo compara (con el reporte de Wansoft o con la existencia).
--  * activo = false: la persona no entra a Barra, pero se conservan su sucursal y su tipo para volver a activarla.

do $$ begin
  if to_regclass('public.cp_accesos') is null or to_regprocedure('public.cp_usr_lista()') is null then raise exception 'Falta 2026-12-29_usuarios.sql. Ejecútalo primero.'; end if;
end $$;

alter table public.cp_accesos add column if not exists rol text not null default 'admin' check (rol in ('admin', 'operador'));
alter table public.cp_accesos alter column rol drop default;
alter table public.cp_accesos add column if not exists activo boolean not null default true;

create table if not exists public.cp_capturas (
  ubicacion_id bigint not null references public.cp_ubicaciones(id) on delete cascade,
  tipo text not null check (tipo in ('peso', 'conteo')),
  clave text not null,                 -- peso: id de la botella; conteo: sku
  valor numeric not null check (valor >= 0),
  correo text,
  actualizado timestamptz not null default now(),
  primary key (ubicacion_id, tipo, clave)
);
alter table public.cp_capturas enable row level security;
revoke all on public.cp_capturas from anon, authenticated;
grant select, delete on public.cp_capturas to authenticated;
drop policy if exists cp_capturas_dueno on public.cp_capturas;
create policy cp_capturas_dueno on public.cp_capturas for all to authenticated using (public.cp_es_dueno()) with check (public.cp_es_dueno());

-- ---------- Quién puede ----------
create or replace function public.cp_mis_ubicaciones() returns setof bigint language sql stable security definer set search_path = '' as $$
  select a.ubicacion_id from public.cp_accesos a join public.cp_ubicaciones u on u.id = a.ubicacion_id and u.activa
  where a.correo = public.coc_correo() and a.activo
$$;
create or replace function public.cp_ub_admin() returns setof bigint language sql stable security definer set search_path = '' as $$
  select u.id from public.cp_ubicaciones u where public.cp_es_dueno()
    or (u.activa and exists (select 1 from public.cp_accesos a where a.ubicacion_id = u.id and a.correo = public.coc_correo() and a.activo and a.rol = 'admin'))
$$;
create or replace function public.cp_suc_exigir_admin(p_ubicacion bigint) returns void language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.cp_suc_exigir(p_ubicacion);
  if p_ubicacion not in (select public.cp_ub_admin()) then raise exception 'Esto solo lo puede hacer un administrador de la sucursal.'; end if;
end $$;
create or replace function public.cp_mi_acceso() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('dueno', public.cp_es_dueno(), 'cocina', exists (select 1 from public.coc_mias()), 'ubicaciones', coalesce((select jsonb_agg(jsonb_build_object('id', u.id, 'nombre', u.nombre, 'rol', a.rol) order by u.orden, u.nombre)
    from public.cp_ubicaciones u join public.cp_accesos a on a.ubicacion_id = u.id and a.correo = public.coc_correo() where u.id in (select public.cp_mis_ubicaciones())), '[]'))
$$;

-- ---------- Lo que ve cada quien ----------
create or replace function public.cp_suc_cargar(p_ubicacion bigint) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.cp_suc_exigir(p_ubicacion);
  if p_ubicacion not in (select public.cp_ub_admin()) then
    -- Operador: nada que diga cuánto hay o cuánto debería quedar. Por eso tampoco van las botellas con etiqueta del almacén.
    return jsonb_build_object('rol', 'operador',
    'config', (select jsonb_build_object('shot_ml', c.shot_ml, 'peso_tolerancia', c.peso_tolerancia) from public.cp_config c where c.id = 1),
    'ubicaciones', (select jsonb_agg(jsonb_build_object('id', u.id, 'nombre', u.nombre, 'principal', u.principal, 'activa', true)) from public.cp_ubicaciones u where u.id = p_ubicacion),
    'productos', coalesce((select jsonb_agg(jsonb_build_object('sku', p.sku, 'producto', p.producto, 'categoria', p.categoria, 'marca', p.marca, 'presentacion_ml', p.presentacion_ml) order by p.orden, p.sku) from public.cp_productos p), '[]'),
    'codigos', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'sku', c.sku, 'codigo', c.codigo, 'tipo', c.tipo, 'unidades', c.unidades)) from public.cp_codigos c), '[]'),
    'densidades', coalesce((select jsonb_agg(jsonb_build_object('categoria', d.categoria, 'densidad', d.densidad)) from public.cp_densidades d), '[]'),
    'capturas', coalesce((select jsonb_agg(jsonb_build_object('tipo', c.tipo, 'clave', c.clave, 'valor', c.valor, 'correo', c.correo, 'actualizado', c.actualizado)) from public.cp_capturas c where c.ubicacion_id = p_ubicacion), '[]'),
    -- Botellas con etiqueta: solo las que vienen en camino y las que se pesan en esta barra
    'unidades', coalesce((select jsonb_agg(jsonb_build_object('id', u.id, 'serie', u.serie, 'sku', u.sku, 'estado', u.estado)) from public.cp_unidades u
      where u.id in (select b.unidad_id from public.cp_botellas_peso b where public.cp_ub(b.ubicacion_id) = p_ubicacion)
        or u.id in (select tu.unidad_id from public.cp_traspaso_unidades tu join public.cp_traspasos t on t.id = tu.traspaso_id where t.destino_id = p_ubicacion and t.estatus = 'En tránsito')), '[]'),
    'botellas_peso', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'sku', b.sku, 'producto', b.producto, 'estado', b.estado, 'unidad_id', b.unidad_id, 'fecha_alta', b.fecha_alta) order by b.producto, b.id)
      from public.cp_botellas_peso b where b.estado = 'En barra' and public.cp_ub(b.ubicacion_id) = p_ubicacion), '[]'),
    'traspasos', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'folio', t.folio, 'fecha', t.fecha, 'estatus', t.estatus, 'nota', t.nota,
        'origen', (select nombre from public.cp_ubicaciones where id = t.origen_id),
        'items', (select jsonb_agg(jsonb_build_object('id', i.id, 'sku', i.sku, 'cantidad', i.cantidad) order by i.id) from public.cp_traspaso_items i where i.traspaso_id = t.id),
        'unidades', coalesce((select jsonb_agg(jsonb_build_object('id', tu.id, 'item_id', tu.item_id, 'unidad_id', tu.unidad_id) order by tu.id) from public.cp_traspaso_unidades tu where tu.traspaso_id = t.id), '[]')) order by t.id)
      from public.cp_traspasos t where t.destino_id = p_ubicacion and t.estatus = 'En tránsito'), '[]'));
  end if;
  return jsonb_build_object('rol', 'admin',
    'capturas', coalesce((select jsonb_agg(jsonb_build_object('tipo', c.tipo, 'clave', c.clave, 'valor', c.valor, 'correo', c.correo, 'actualizado', c.actualizado)) from public.cp_capturas c where c.ubicacion_id = p_ubicacion), '[]'),
    'config', (select jsonb_build_object('shot_ml', c.shot_ml, 'peso_tolerancia', c.peso_tolerancia) from public.cp_config c where c.id = 1),
    'ubicaciones', (select jsonb_agg(jsonb_build_object('id', u.id, 'nombre', u.nombre, 'principal', u.principal, 'activa', true)) from public.cp_ubicaciones u where u.id = p_ubicacion),
    'productos', coalesce((select jsonb_agg(jsonb_build_object('sku', p.sku, 'producto', p.producto, 'categoria', p.categoria, 'marca', p.marca, 'presentacion_ml', p.presentacion_ml) order by p.orden, p.sku) from public.cp_productos p), '[]'),
    'codigos', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'sku', c.sku, 'codigo', c.codigo, 'tipo', c.tipo, 'unidades', c.unidades)) from public.cp_codigos c), '[]'),
    'densidades', coalesce((select jsonb_agg(jsonb_build_object('categoria', d.categoria, 'densidad', d.densidad)) from public.cp_densidades d), '[]'),
    'wansoft_items', coalesce((select jsonb_agg(jsonb_build_object('clave', w.clave, 'nombre', w.nombre, 'grupo', w.grupo, 'contar', w.contar) order by w.clave) from public.cp_wansoft_items w), '[]'),
    'wansoft_recetas', coalesce((select jsonb_agg(jsonb_build_object('clave', r.clave, 'sku', r.sku, 'ml', r.ml)) from public.cp_wansoft_recetas r), '[]'),
    'existencias', coalesce((select jsonb_agg(jsonb_build_object('sku', e.sku, 'cantidad', e.cantidad)) from public.cp_suc_existencias(p_ubicacion) e), '[]'),
    -- Botellas con etiqueta: las que están aquí, las que vienen en camino y las que se pesan en esta barra
    'unidades', coalesce((select jsonb_agg(jsonb_build_object('id', u.id, 'serie', u.serie, 'sku', u.sku, 'estado', u.estado)) from public.cp_unidades u
      where (u.estado = 'en_almacen' and public.cp_ub(u.ubicacion_id) = p_ubicacion)
        or u.id in (select b.unidad_id from public.cp_botellas_peso b where public.cp_ub(b.ubicacion_id) = p_ubicacion)
        or u.id in (select tu.unidad_id from public.cp_traspaso_unidades tu join public.cp_traspasos t on t.id = tu.traspaso_id where t.destino_id = p_ubicacion and t.estatus = 'En tránsito')), '[]'),
    'botellas_peso', coalesce((select jsonb_agg(to_jsonb(b) - 'usuario' order by b.id) from public.cp_botellas_peso b where public.cp_ub(b.ubicacion_id) = p_ubicacion), '[]'),
    'pesajes', coalesce((select jsonb_agg(to_jsonb(x) - 'usuario' order by x.id) from public.cp_pesajes x join public.cp_botellas_peso b on b.id = x.botella_id where public.cp_ub(b.ubicacion_id) = p_ubicacion), '[]'),
    'traspasos', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'folio', t.folio, 'fecha', t.fecha, 'estatus', t.estatus, 'nota', t.nota,
        'origen', (select nombre from public.cp_ubicaciones where id = t.origen_id),
        'items', (select jsonb_agg(jsonb_build_object('id', i.id, 'sku', i.sku, 'cantidad', i.cantidad) order by i.id) from public.cp_traspaso_items i where i.traspaso_id = t.id),
        'unidades', coalesce((select jsonb_agg(jsonb_build_object('id', tu.id, 'item_id', tu.item_id, 'unidad_id', tu.unidad_id) order by tu.id) from public.cp_traspaso_unidades tu where tu.traspaso_id = t.id), '[]')) order by t.id)
      from public.cp_traspasos t where t.destino_id = p_ubicacion and t.estatus = 'En tránsito'), '[]'));
end $$;

-- Etiqueta escaneada por el operador: qué producto es y si esa botella está aquí. Una por una, para no revelar cuántas hay.
create or replace function public.cp_suc_etiqueta(p_ubicacion bigint, p_serie text) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.cp_suc_exigir(p_ubicacion);
  return (select jsonb_build_object('id', u.id, 'serie', u.serie, 'sku', u.sku, 'estado', u.estado) from public.cp_unidades u where u.serie = p_serie and public.cp_ub(u.ubicacion_id) = p_ubicacion);
end $$;

-- ---------- Captura del operador ----------
-- Sin valor = borrar lo anotado. Se rechazan errores de dedo evidentes, sin decir cuánto se esperaba.
create or replace function public.cp_suc_capturar(p_ubicacion bigint, p_tipo text, p_clave text, p_valor numeric) returns void language plpgsql security definer set search_path = '' as $$
declare b public.cp_botellas_peso;
begin
  perform public.cp_suc_exigir(p_ubicacion);
  if p_tipo = 'peso' then
    select * into b from public.cp_botellas_peso x where x.id::text = p_clave and x.estado = 'En barra' and public.cp_ub(x.ubicacion_id) = p_ubicacion;
    if not found then raise exception 'Esa botella ya no está en barra en esta sucursal.'; end if;
    if p_valor < b.tara_g * 0.9 or p_valor > b.peso_lleno_g * 1.1 then raise exception 'Ese peso no puede ser de esta botella. Revisa la báscula y que sea la botella correcta.'; end if;
  elsif p_tipo = 'conteo' then
    if not exists (select 1 from public.cp_productos where sku = p_clave) then raise exception 'Ese producto no está en el Catálogo.'; end if;
    if p_valor < 0 then raise exception 'La cantidad no puede ser negativa.'; end if;
  else raise exception 'Captura inválida.'; end if;
  if p_valor is null then delete from public.cp_capturas where ubicacion_id = p_ubicacion and tipo = p_tipo and clave = p_clave;
  else insert into public.cp_capturas (ubicacion_id, tipo, clave, valor, correo) values (p_ubicacion, p_tipo, p_clave, p_valor, public.coc_correo())
    on conflict (ubicacion_id, tipo, clave) do update set valor = excluded.valor, correo = excluded.correo, actualizado = now();
  end if;
end $$;
-- Al guardar el pesaje (desde la sucursal o desde Barra), queda anotado quién pesó y la captura deja de estar pendiente.
create or replace function public.cp_pesajes_captura() returns trigger language plpgsql security definer set search_path = '' as $$
declare c public.cp_capturas;
begin
  delete from public.cp_capturas where tipo = 'peso' and clave = new.botella_id::text returning * into c;
  if c.valor = new.peso_bruto_g then new.nota := concat_ws(' · ', new.nota, 'Pesó ' || c.correo); end if;
  return new;
end $$;
drop trigger if exists cp_pesajes_captura on public.cp_pesajes;
create trigger cp_pesajes_captura before insert on public.cp_pesajes for each row execute function public.cp_pesajes_captura();

-- ---------- Lo que ahora es solo del administrador (mismas funciones de 2026-12-29_usuarios.sql) ----------
create or replace function public.cp_suc_pesar(p_ubicacion bigint, p jsonb) returns setof public.cp_pesajes language plpgsql security definer set search_path = '' as $$
begin
  perform public.cp_suc_exigir_admin(p_ubicacion);
  if exists (select 1 from jsonb_array_elements(p) e where not exists (select 1 from public.cp_botellas_peso b where b.id = (e->>'botella_id')::bigint and public.cp_ub(b.ubicacion_id) = p_ubicacion))
  then raise exception 'Esa botella no es de esta sucursal.'; end if;
  if exists (select 1 from jsonb_array_elements(p) e where (e->>'fecha')::date > public.cp_hoy()) then raise exception 'La fecha del pesaje no puede ser futura.'; end if;
  return query insert into public.cp_pesajes (botella_id, fecha, peso_bruto_g, shots_vendidos, folio_wansoft, nota)
    select (e->>'botella_id')::bigint, coalesce((e->>'fecha')::date, public.cp_hoy()), (e->>'peso_bruto_g')::numeric, (e->>'shots_vendidos')::numeric, nullif(trim(e->>'folio_wansoft'), ''), nullif(trim(e->>'nota'), '')
    from jsonb_array_elements(p) e returning *;
end $$;
create or replace function public.cp_suc_terminar(p_ubicacion bigint, p_id bigint) returns setof public.cp_botellas_peso language plpgsql security definer set search_path = '' as $$
begin
  perform public.cp_suc_exigir_admin(p_ubicacion);
  return query update public.cp_botellas_peso b set estado = 'Terminada', fecha_fin = public.cp_hoy() where b.id = p_id and b.estado = 'En barra' and public.cp_ub(b.ubicacion_id) = p_ubicacion returning *;
  if not found then raise exception 'Esa botella ya no está en barra en esta sucursal.'; end if;
end $$;
create or replace function public.cp_suc_borrar_alta(p_ubicacion bigint, p_id bigint) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.cp_suc_exigir_admin(p_ubicacion);
  if exists (select 1 from public.cp_pesajes where botella_id = p_id) then raise exception 'Esa botella ya tiene pesajes: su alta no se borra.'; end if;
  delete from public.cp_botellas_peso b where b.id = p_id and public.cp_ub(b.ubicacion_id) = p_ubicacion;
  if not found then raise exception 'Esa botella no es de esta sucursal.'; end if;
end $$;
create or replace function public.cp_suc_contar(p_ubicacion bigint, p jsonb) returns integer language plpgsql security definer set search_path = '' as $$
declare r record; n integer := 0; v_lote text := 'CONTEO ' || to_char(now() at time zone 'America/Mexico_City', 'YYYY-MM-DD HH24:MI');
begin
  perform public.cp_suc_exigir_admin(p_ubicacion);
  perform pg_advisory_xact_lock(hashtext('cp_suc_contar'), p_ubicacion::int);  -- dos personas aplicando a la vez no ajustan doble
  for r in select e->>'sku' sku, (e->>'contado')::numeric contado, (e->>'sistema')::numeric sistema, coalesce(x.cantidad, 0) hay
    from jsonb_array_elements(p) e left join public.cp_suc_existencias(p_ubicacion) x on x.sku = e->>'sku' loop
    if r.contado is null or r.contado < 0 then raise exception 'Cantidad inválida en %.', r.sku; end if;
    if r.sistema is distinct from r.hay then raise exception 'La existencia de % cambió mientras contabas. Se actualizó la pantalla: revisa y vuelve a aplicar.', r.sku; end if;
    if r.contado <> r.hay then
      insert into public.cp_ajustes (fecha, sku, cantidad, tipo, motivo, lote, ubicacion_id)
      values (public.cp_hoy(), r.sku, r.contado - r.hay, 'conteo', 'Conteo físico · ' || (select nombre from public.cp_ubicaciones where id = p_ubicacion) || ' · ' || coalesce((select c.correo from public.cp_capturas c where c.ubicacion_id = p_ubicacion and c.tipo = 'conteo' and c.clave = r.sku and c.valor = r.contado), public.coc_correo()), v_lote, p_ubicacion);
      n := n + 1;
    end if;
    delete from public.cp_capturas where ubicacion_id = p_ubicacion and tipo = 'conteo' and clave = r.sku;
  end loop;
  return n;
end $$;

-- ---------- Pantalla de usuarios ----------
create or replace function public.cp_usr_fuera(p_correo text) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.coc_accesos a where a.correo = p_correo and a.cocina_id not in (select public.coc_admin()))
    or exists (select 1 from public.cp_accesos a where a.correo = p_correo and a.ubicacion_id not in (select public.cp_ub_admin()))
    or (not public.cp_es_dueno() and exists (select 1 from public.cp_duenos d join auth.users u on u.id = d.user_id where lower(u.email) = p_correo))
$$;
create or replace function public.cp_usr_exigir() returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.cp_es_dueno() and not exists (select 1 from public.coc_admin()) and not exists (select 1 from public.cp_ub_admin()) then raise exception 'Solo un administrador puede ver y cambiar usuarios.'; end if;
end $$;
create or replace function public.cp_usr_lista() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_dueno boolean := public.cp_es_dueno();
begin
  perform public.cp_usr_exigir();
  return jsonb_build_object('general', v_dueno,
    'ubicaciones', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'nombre', nombre) order by orden, nombre), '[]') from public.cp_ubicaciones where activa and id in (select public.cp_ub_admin())),
    'cocinas', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'nombre', nombre) order by nombre), '[]') from public.coc_cocinas where id in (select public.coc_admin())),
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
-- p = { correo, nombre, general?: true|false, barra?: [{ id, rol: 'admin' | 'operador' | null, activo }], cocinas?: [{ id, rol }] }.
-- Solo cambia lo que administra quien guarda; una sucursal o cocina que no venga en la lista se queda como está.
create or replace function public.cp_usr_guardar(p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_correo text := lower(trim(p->>'correo')); v_nombre text := nullif(trim(p->>'nombre'), ''); v_yo boolean; v_uid uuid; x jsonb; v_c bigint; v_rol text;
begin
  perform public.cp_usr_exigir();
  if v_correo is null or v_correo !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Escribe un correo válido.'; end if;
  v_yo := v_correo = public.coc_correo();
  select id into v_uid from auth.users where lower(email) = v_correo and email_confirmed_at is not null;

  if p ? 'ubicaciones' or jsonb_typeof(p->'barra') is distinct from 'array' and p ? 'barra' then raise exception 'La página se actualizó. Recárgala e inténtalo otra vez.'; end if;
  if p ? 'general' then
    if not public.cp_es_dueno() then raise exception 'Solo un administrador general puede dar o quitar ese permiso.'; end if;
    lock table public.cp_duenos in share row exclusive mode;
    if (p->>'general')::boolean then
      if v_uid is null then raise exception 'Primero hay que crear la cuenta de esta persona.'; end if;
      insert into public.cp_duenos (user_id) select v_uid where not exists (select 1 from public.cp_duenos where user_id = v_uid);
    elsif exists (select 1 from public.cp_duenos where user_id = v_uid) then
      if v_yo then raise exception 'No puedes quitarte a ti mismo como administrador de Barra. Pídeselo a otro administrador.'; end if;
      delete from public.cp_duenos where user_id = v_uid;
    end if;
  end if;
  for x in select * from jsonb_array_elements(coalesce(p->'barra', '[]')) loop
    v_c := (x->>'id')::bigint; v_rol := x->>'rol';
    if v_c is null or v_c not in (select public.cp_ub_admin()) then raise exception 'Sin permiso para esta sucursal.'; end if;
    if v_yo and not public.cp_es_dueno() and (v_rol is distinct from 'admin' or not coalesce((x->>'activo')::boolean, true)) then raise exception 'No puedes quitarte a ti mismo como administrador de una sucursal. Pídeselo a otro administrador.'; end if;
    if v_rol is null then delete from public.cp_accesos where ubicacion_id = v_c and correo = v_correo;
    else insert into public.cp_accesos (ubicacion_id, correo, rol, activo) values (v_c, v_correo, v_rol, coalesce((x->>'activo')::boolean, true))
      on conflict (ubicacion_id, correo) do update set rol = excluded.rol, activo = excluded.activo;
    end if;
  end loop;

  for x in select * from jsonb_array_elements(coalesce(p->'cocinas', '[]')) loop
    v_c := (x->>'id')::bigint; v_rol := x->>'rol';
    perform public.coc_exigir(v_c, true);
    if v_yo and v_rol is distinct from 'admin' then raise exception 'No puedes quitarte a ti mismo como administrador de una cocina. Pídeselo a otro administrador.'; end if;
    if v_rol is null then delete from public.coc_accesos where cocina_id = v_c and correo = v_correo;
    else insert into public.coc_accesos (cocina_id, correo, rol, nombre) values (v_c, v_correo, v_rol, v_nombre)
      on conflict (cocina_id, correo) do update set rol = excluded.rol, nombre = coalesce(excluded.nombre, public.coc_accesos.nombre);
    end if;
  end loop;
  if v_nombre is not null and not public.cp_usr_fuera(v_correo) then
    insert into public.cp_personas (correo, nombre) values (v_correo, v_nombre) on conflict (correo) do update set nombre = excluded.nombre;
  end if;
  return public.cp_usr_lista();
end $$;

-- ---------- Permisos ----------
revoke execute on function public.cp_mis_ubicaciones(), public.cp_ub_admin(), public.cp_suc_exigir_admin(bigint), public.cp_pesajes_captura(), public.cp_usr_fuera(text), public.cp_usr_exigir() from public, anon, authenticated;
revoke execute on function public.cp_suc_etiqueta(bigint, text), public.cp_suc_capturar(bigint, text, text, numeric) from public, anon;
grant execute on function public.cp_suc_etiqueta(bigint, text), public.cp_suc_capturar(bigint, text, text, numeric) to authenticated;

notify pgrst, 'reload schema';
