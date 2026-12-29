-- Usuarios de Barra y Cocina en una sola pantalla, y encargados de sucursal en Barra. SOLO AGREGA: dos tablas y funciones nuevas.
-- La única función que ya existía y cambia es cp_recibir_traspaso: ahora también la puede usar el encargado de la sucursal que recibe.
-- Se puede ejecutar más de una vez. Necesita antes: traspasos (17/11), control por peso (22/11), items de Wansoft (28/12) y Cocina (29/12).
--
--  * Administrador de Barra = cp_duenos, como siempre: ve y cambia todas las sucursales.
--  * Encargado de sucursal = cp_accesos. NO se le abre ninguna tabla: las políticas de Barra siguen siendo solo para dueños.
--    Lee y guarda únicamente con las funciones cp_suc_*, que revisan que la sucursal sea suya y nunca regresan costos, precios ni clientes.
--  * Cada quien administra solo lo que administra: un administrador de una cocina no toca Barra ni otras cocinas.
--  * Una contraseña ajena solo se cambia si se administra TODO lo que esa persona puede abrir; si no, sería una forma de entrar como ella.

do $$ begin
  if to_regclass('public.cp_ubicaciones') is null or to_regclass('public.cp_botellas_peso') is null or to_regclass('public.cp_wansoft_items') is null or to_regclass('public.coc_accesos') is null
  then raise exception 'Falta una actualización anterior (traspasos, control por peso, items de Wansoft o Cocina). Aplícala primero.'; end if;
end $$;

create table if not exists public.cp_accesos (
  ubicacion_id bigint not null references public.cp_ubicaciones(id) on delete cascade,
  correo text not null check (correo = lower(trim(correo)) and correo like '%@%'),
  creado timestamptz not null default now(),
  primary key (ubicacion_id, correo)
);
create table if not exists public.cp_personas (
  correo text primary key check (correo = lower(trim(correo)) and correo like '%@%'),
  nombre text not null
);
-- Sin políticas ni permisos: solo se leen y cambian con las funciones de abajo.
alter table public.cp_accesos enable row level security;
alter table public.cp_personas enable row level security;
revoke all on public.cp_accesos, public.cp_personas from anon, authenticated;

-- ---------- Quién es y qué puede en Barra ----------
create or replace function public.cp_mis_ubicaciones() returns setof bigint language sql stable security definer set search_path = '' as $$
  select a.ubicacion_id from public.cp_accesos a join public.cp_ubicaciones u on u.id = a.ubicacion_id and u.activa
  where a.correo = public.coc_correo()
$$;
create or replace function public.cp_suc_exigir(p_ubicacion bigint) returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if p_ubicacion is null or not exists (select 1 from public.cp_mis_ubicaciones() x where x = p_ubicacion) then raise exception 'Sin permiso para esta sucursal.'; end if;
end $$;
-- Sin ubicación = la principal, igual que en la página.
create or replace function public.cp_ub(p bigint) returns bigint language sql stable security definer set search_path = '' as $$
  select coalesce(p, (select id from public.cp_ubicaciones where principal))
$$;
create or replace function public.cp_hoy() returns date language sql stable set search_path = '' as $$ select (now() at time zone 'America/Mexico_City')::date $$;

create or replace function public.cp_mi_acceso() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('dueno', public.cp_es_dueno(), 'ubicaciones', coalesce((select jsonb_agg(jsonb_build_object('id', u.id, 'nombre', u.nombre) order by u.orden, u.nombre)
    from public.cp_ubicaciones u where u.id in (select public.cp_mis_ubicaciones())), '[]'))
$$;

-- ---------- Lo que ve un encargado ----------
create or replace function public.cp_suc_existencias(p_ubicacion bigint) returns table (sku text, cantidad numeric) language sql stable security definer set search_path = '' as $$
  select x.sku, sum(x.n) from (
    select c.sku, c.cantidad n from public.cp_compras c where c.estatus is distinct from 'Por surtir' and public.cp_ub(c.ubicacion_id) = p_ubicacion
    union all select v.sku, -v.cantidad from public.cp_ventas v where public.cp_ub(v.ubicacion_id) = p_ubicacion
    union all select a.sku, a.cantidad from public.cp_ajustes a where public.cp_ub(a.ubicacion_id) = p_ubicacion
    union all select i.sku, -i.cantidad from public.cp_traspaso_items i join public.cp_traspasos t on t.id = i.traspaso_id where t.estatus <> 'Cancelado' and t.origen_id = p_ubicacion
    union all select i.sku, i.cantidad from public.cp_traspaso_items i join public.cp_traspasos t on t.id = i.traspaso_id where t.estatus = 'Recibido' and t.destino_id = p_ubicacion
  ) x group by x.sku having sum(x.n) <> 0
$$;

create or replace function public.cp_suc_cargar(p_ubicacion bigint) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.cp_suc_exigir(p_ubicacion);
  return jsonb_build_object(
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

-- ---------- Lo que guarda un encargado ----------
-- La densidad y el tamaño del shot salen de la configuración, no de lo que mande la página.
create or replace function public.cp_suc_alta(p_ubicacion bigint, p jsonb) returns setof public.cp_botellas_peso language plpgsql security definer set search_path = '' as $$
declare v_p public.cp_productos; v_dens numeric; v_unidad bigint := (p->>'unidad_id')::bigint;
begin
  perform public.cp_suc_exigir(p_ubicacion);
  select * into v_p from public.cp_productos where sku = p->>'sku';
  if not found then raise exception 'Ese producto no está en el Catálogo. Pide a un administrador que lo dé de alta.'; end if;
  select densidad into v_dens from public.cp_densidades where categoria = v_p.categoria;
  if v_dens is null or v_p.presentacion_ml is null then raise exception 'A ese producto le falta la presentación o la densidad de su categoría. Pide a un administrador que lo complete.'; end if;
  if v_unidad is not null and not exists (select 1 from public.cp_unidades u where u.id = v_unidad and u.sku = v_p.sku and public.cp_ub(u.ubicacion_id) = p_ubicacion) then raise exception 'Esa botella no está en esta sucursal.'; end if;
  return query insert into public.cp_botellas_peso (sku, producto, categoria, unidad_id, ubicacion_id, presentacion_ml, densidad, peso_lleno_g, shot_ml, sellada, fecha_alta, nota)
    values (v_p.sku, v_p.producto, v_p.categoria, v_unidad, p_ubicacion, v_p.presentacion_ml, v_dens, (p->>'peso_lleno_g')::numeric,
      (select c.shot_ml from public.cp_config c where c.id = 1), coalesce((p->>'sellada')::boolean, false), public.cp_hoy(), nullif(trim(p->>'nota'), '')) returning *;
end $$;
create or replace function public.cp_suc_pesar(p_ubicacion bigint, p jsonb) returns setof public.cp_pesajes language plpgsql security definer set search_path = '' as $$
begin
  perform public.cp_suc_exigir(p_ubicacion);
  if exists (select 1 from jsonb_array_elements(p) e where not exists (select 1 from public.cp_botellas_peso b where b.id = (e->>'botella_id')::bigint and public.cp_ub(b.ubicacion_id) = p_ubicacion))
  then raise exception 'Esa botella no es de esta sucursal.'; end if;
  if exists (select 1 from jsonb_array_elements(p) e where (e->>'fecha')::date > public.cp_hoy()) then raise exception 'La fecha del pesaje no puede ser futura.'; end if;
  return query insert into public.cp_pesajes (botella_id, fecha, peso_bruto_g, shots_vendidos, folio_wansoft, nota)
    select (e->>'botella_id')::bigint, coalesce((e->>'fecha')::date, public.cp_hoy()), (e->>'peso_bruto_g')::numeric, (e->>'shots_vendidos')::numeric, nullif(trim(e->>'folio_wansoft'), ''), nullif(trim(e->>'nota'), '')
    from jsonb_array_elements(p) e returning *;
end $$;
create or replace function public.cp_suc_terminar(p_ubicacion bigint, p_id bigint) returns setof public.cp_botellas_peso language plpgsql security definer set search_path = '' as $$
begin
  perform public.cp_suc_exigir(p_ubicacion);
  return query update public.cp_botellas_peso b set estado = 'Terminada', fecha_fin = public.cp_hoy() where b.id = p_id and b.estado = 'En barra' and public.cp_ub(b.ubicacion_id) = p_ubicacion returning *;
  if not found then raise exception 'Esa botella ya no está en barra en esta sucursal.'; end if;
end $$;
create or replace function public.cp_suc_borrar_alta(p_ubicacion bigint, p_id bigint) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.cp_suc_exigir(p_ubicacion);
  if exists (select 1 from public.cp_pesajes where botella_id = p_id) then raise exception 'Esa botella ya tiene pesajes: su alta no se borra.'; end if;
  delete from public.cp_botellas_peso b where b.id = p_id and public.cp_ub(b.ubicacion_id) = p_ubicacion;
  if not found then raise exception 'Esa botella no es de esta sucursal.'; end if;
end $$;
-- Conteo físico: la base calcula la diferencia. p = [{ sku, contado, sistema }]; "sistema" es lo que la persona tenía en pantalla.
create or replace function public.cp_suc_contar(p_ubicacion bigint, p jsonb) returns integer language plpgsql security definer set search_path = '' as $$
declare r record; n integer := 0; v_lote text := 'CONTEO ' || to_char(now() at time zone 'America/Mexico_City', 'YYYY-MM-DD HH24:MI');
begin
  perform public.cp_suc_exigir(p_ubicacion);
  perform pg_advisory_xact_lock(hashtext('cp_suc_contar'), p_ubicacion::int);  -- dos personas aplicando a la vez no ajustan doble
  for r in select e->>'sku' sku, (e->>'contado')::numeric contado, (e->>'sistema')::numeric sistema, coalesce(x.cantidad, 0) hay
    from jsonb_array_elements(p) e left join public.cp_suc_existencias(p_ubicacion) x on x.sku = e->>'sku' loop
    if r.contado is null or r.contado < 0 then raise exception 'Cantidad inválida en %.', r.sku; end if;
    if r.sistema is distinct from r.hay then raise exception 'La existencia de % cambió mientras contabas. Se actualizó la pantalla: revisa y vuelve a aplicar.', r.sku; end if;
    if r.contado <> r.hay then
      insert into public.cp_ajustes (fecha, sku, cantidad, tipo, motivo, lote, ubicacion_id)
      values (public.cp_hoy(), r.sku, r.contado - r.hay, 'conteo', 'Conteo físico · ' || (select nombre from public.cp_ubicaciones where id = p_ubicacion) || ' · ' || public.coc_correo(), v_lote, p_ubicacion);
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;

-- Igual que en 2026-11-17_traspasos_3; solo cambia quién puede y que al encargado no se le regresan costos.
create or replace function public.cp_recibir_traspaso(p_id bigint, p_recibidas jsonb default null, p_nota text default null, p_unidades_recibidas bigint[] default null)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare
  t cp_traspasos; i cp_traspaso_items; v_rec numeric; v_dado jsonb; v_todas bigint[]; v_llegaron bigint[]; v_faltan bigint[]; v_cod int; v_cod_ok int;
begin
  select * into t from cp_traspasos where id = p_id for update;
  if not public.cp_es_dueno() and (t.id is null or t.destino_id not in (select public.cp_mis_ubicaciones())) then raise exception 'Sin permiso'; end if;
  if t.id is null then raise exception 'El traspaso no existe'; end if;
  if t.estatus <> 'En tránsito' then raise exception 'El traspaso % ya está %', t.folio, lower(t.estatus); end if;
  v_todas := coalesce((select array_agg(unidad_id) from cp_traspaso_unidades where traspaso_id = p_id), '{}');
  if p_unidades_recibidas is null then v_llegaron := v_todas;
  else
    v_llegaron := coalesce((select array_agg(distinct e) from unnest(p_unidades_recibidas) e), '{}');
    if exists (select 1 from unnest(v_llegaron) e where e <> all(v_todas)) then raise exception 'Alguna botella escaneada no pertenece a este traspaso'; end if;
  end if;
  v_faltan := coalesce((select array_agg(e) from unnest(v_todas) e where e <> all(v_llegaron)), '{}');

  for i in select * from cp_traspaso_items where traspaso_id = p_id order by id loop
    v_dado := (select e from jsonb_array_elements(coalesce(p_recibidas, '[]')) e where (e->>'item_id')::bigint = i.id limit 1);
    v_cod := (select count(*) from cp_traspaso_unidades where item_id = i.id);
    v_cod_ok := (select count(*) from cp_traspaso_unidades where item_id = i.id and unidad_id = any(v_llegaron));
    v_rec := case when v_dado is null then i.cantidad - (v_cod - v_cod_ok) else (v_dado->>'cantidad')::numeric end;
    if v_rec is null or v_rec < 0 then raise exception 'Cantidad recibida inválida en %', i.sku; end if;
    if v_rec > i.cantidad then raise exception 'No se puede recibir más de lo enviado en % (enviado %, recibido %)', i.sku, i.cantidad, v_rec; end if;
    if v_rec < v_cod_ok then raise exception 'En % se escanearon % botellas con código, pero la cantidad recibida es %', i.sku, v_cod_ok, v_rec; end if;
    if v_rec > i.cantidad - (v_cod - v_cod_ok) then raise exception 'En % faltan % botellas con código; no pueden llegar % de %', i.sku, v_cod - v_cod_ok, v_rec, i.cantidad; end if;
    update cp_traspaso_items set cantidad_recibida = v_rec where id = i.id;
    if v_rec < i.cantidad then
      insert into cp_ajustes (fecha, sku, cantidad, tipo, motivo, lote, ubicacion_id)
      values (current_date, i.sku, v_rec - i.cantidad, 'correccion', 'Faltante en traspaso ' || t.folio, t.folio, t.destino_id);
    end if;
  end loop;

  if cardinality(v_todas) > 0 then
    perform set_config('cp.doc', t.folio, true);
    perform set_config('cp.desde', public.cp_ub_nombre(t.origen_id), true);
    perform set_config('cp.hacia', public.cp_ub_nombre(t.destino_id), true);
    update cp_traspaso_unidades set recibida = (unidad_id = any(v_llegaron)) where traspaso_id = p_id;
    update cp_unidades set estado = 'en_almacen', ubicacion_id = t.destino_id where id = any(v_llegaron);
    update cp_unidades set estado = 'extraviada', ubicacion_id = t.destino_id where id = any(v_faltan);
    perform set_config('cp.doc', '', true); perform set_config('cp.desde', '', true); perform set_config('cp.hacia', '', true);
  end if;
  update cp_traspasos set estatus = 'Recibido', fecha_recibido = current_date, nota_recibo = nullif(trim(p_nota), '') where id = p_id;
  if not public.cp_es_dueno() then return jsonb_build_object('id', t.id, 'folio', t.folio); end if;  -- sin costos
  return public.cp_traspaso_json(p_id);
end $$;

-- ---------- Pantalla de usuarios ----------
-- ¿Esta persona puede abrir algo que quien pregunta no administra?
create or replace function public.cp_usr_fuera(p_correo text) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.coc_accesos a where a.correo = p_correo and a.cocina_id not in (select public.coc_admin()))
    or (not public.cp_es_dueno() and (exists (select 1 from public.cp_accesos a where a.correo = p_correo)
      or exists (select 1 from public.cp_duenos d join auth.users u on u.id = d.user_id where lower(u.email) = p_correo)))
$$;
create or replace function public.cp_usr_exigir() returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.cp_es_dueno() and not exists (select 1 from public.coc_admin()) then raise exception 'Solo un administrador puede ver y cambiar usuarios.'; end if;
end $$;

create or replace function public.cp_usr_lista() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_dueno boolean := public.cp_es_dueno();
begin
  perform public.cp_usr_exigir();
  return jsonb_build_object('barra', v_dueno,
    'ubicaciones', case when v_dueno then (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'nombre', nombre) order by orden, nombre), '[]') from public.cp_ubicaciones where activa) else '[]' end,
    'cocinas', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'nombre', nombre) order by nombre), '[]') from public.coc_cocinas where id in (select public.coc_admin())),
    'personas', (select coalesce(jsonb_agg(jsonb_build_object('correo', c.correo,
        'nombre', coalesce((select nombre from public.cp_personas where correo = c.correo), (select max(nombre) from public.coc_accesos where correo = c.correo and cocina_id in (select public.coc_admin()))),
        'yo', c.correo = public.coc_correo(), 'cuenta', exists (select 1 from auth.users u where lower(u.email) = c.correo and u.email_confirmed_at is not null), 'otros', public.cp_usr_fuera(c.correo),
        'barra', case when not v_dueno then null when exists (select 1 from public.cp_duenos d join auth.users u on u.id = d.user_id where lower(u.email) = c.correo) then 'dueno'
          when exists (select 1 from public.cp_accesos where correo = c.correo) then 'sucursal' end,
        'ubicaciones', case when v_dueno then (select coalesce(jsonb_agg(ubicacion_id), '[]') from public.cp_accesos where correo = c.correo) else '[]' end,
        'cocinas', (select coalesce(jsonb_agg(jsonb_build_object('id', cocina_id, 'rol', rol)), '[]') from public.coc_accesos where correo = c.correo and cocina_id in (select public.coc_admin()))) order by c.correo), '[]')
      from (select correo from public.coc_accesos where cocina_id in (select public.coc_admin())
        union select correo from public.cp_accesos where v_dueno
        union select lower(u.email) from public.cp_duenos d join auth.users u on u.id = d.user_id where v_dueno) c));
end $$;

-- p = { correo, nombre, barra: 'dueno' | 'sucursal' | null, ubicaciones: [id], cocinas: [{ id, rol: 'admin' | 'operador' | null }] }.
-- Solo cambia lo que administra quien guarda; una cocina que no venga en la lista se queda como está.
create or replace function public.cp_usr_guardar(p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_correo text := lower(trim(p->>'correo')); v_nombre text := nullif(trim(p->>'nombre'), ''); v_yo boolean; v_uid uuid; v_barra text := p->>'barra'; x jsonb; v_c bigint; v_rol text;
begin
  perform public.cp_usr_exigir();
  if v_correo is null or v_correo !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Escribe un correo válido.'; end if;
  v_yo := v_correo = public.coc_correo();
  select id into v_uid from auth.users where lower(email) = v_correo and email_confirmed_at is not null;

  if public.cp_es_dueno() and p ? 'barra' then
    if v_barra is not null and v_barra not in ('dueno', 'sucursal') then raise exception 'Tipo de usuario inválido.'; end if;
    lock table public.cp_duenos in share row exclusive mode;
    if v_barra = 'dueno' then
      if v_uid is null then raise exception 'Primero hay que crear la cuenta de esta persona.'; end if;
      insert into public.cp_duenos (user_id) select v_uid where not exists (select 1 from public.cp_duenos where user_id = v_uid);
    elsif exists (select 1 from public.cp_duenos where user_id = v_uid) then
      if v_yo then raise exception 'No puedes quitarte a ti mismo como administrador de Barra. Pídeselo a otro administrador.'; end if;
      delete from public.cp_duenos where user_id = v_uid;
    end if;
    delete from public.cp_accesos where correo = v_correo;
    if v_barra = 'sucursal' then
      insert into public.cp_accesos (ubicacion_id, correo) select distinct e::bigint, v_correo from jsonb_array_elements_text(coalesce(p->'ubicaciones', '[]')) e;
      if not found then raise exception 'Elige al menos una sucursal.'; end if;
    end if;
  end if;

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

-- La consulta la función "usuarios" de Supabase, con la sesión de quien la llama, antes de crear una cuenta o cambiar una contraseña.
-- Regresa { user_id, confirmada }: sin user_id, la cuenta no existe.
create or replace function public.cp_usr_puede(p_correo text, p_accion text) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_correo text := lower(trim(p_correo)); v_uid uuid; v_conf boolean;
begin
  perform public.cp_usr_exigir();
  select id, email_confirmed_at is not null into v_uid, v_conf from auth.users where lower(email) = v_correo;
  if p_accion = 'clave' then
    if v_uid is null then raise exception 'Esa persona todavía no tiene cuenta.'; end if;
    if v_correo = public.coc_correo() then raise exception 'Tu propia contraseña se cambia en Mi contraseña.'; end if;
    if public.cp_usr_fuera(v_correo) then raise exception 'Esta persona también entra a algo que tú no administras. Solo quien administre todo puede cambiar su contraseña.'; end if;
    if not exists (select 1 from public.coc_accesos where correo = v_correo) and not exists (select 1 from public.cp_accesos where correo = v_correo) and not exists (select 1 from public.cp_duenos where user_id = v_uid)
    then raise exception 'Esa persona no está en tu lista de usuarios.'; end if;
  elsif p_accion is distinct from 'crear' then raise exception 'Acción inválida.'; end if;
  return jsonb_build_object('user_id', v_uid, 'confirmada', coalesce(v_conf, false));
end $$;

-- ---------- Permisos ----------
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'
    and (p.proname like 'cp\_suc\_%' or p.proname like 'cp\_usr\_%' or p.proname in ('cp_mis_ubicaciones', 'cp_mi_acceso', 'cp_ub', 'cp_hoy')) loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;
end $$;
grant execute on function public.cp_mi_acceso(), public.cp_suc_cargar(bigint), public.cp_suc_alta(bigint, jsonb), public.cp_suc_pesar(bigint, jsonb), public.cp_suc_terminar(bigint, bigint),
  public.cp_suc_borrar_alta(bigint, bigint), public.cp_suc_contar(bigint, jsonb), public.cp_usr_lista(), public.cp_usr_guardar(jsonb), public.cp_usr_puede(text, text) to authenticated;
revoke execute on function public.cp_recibir_traspaso(bigint, jsonb, text, bigint[]) from public, anon;
grant execute on function public.cp_recibir_traspaso(bigint, jsonb, text, bigint[]) to authenticated;

notify pgrst, 'reload schema';
