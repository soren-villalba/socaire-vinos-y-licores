-- Barra con tres permisos separados. Se ejecuta DESPUÉS de 2026-12-29_usuarios_barra_roles.sql. No borra datos y se puede repetir;
-- si algún día se vuelve a ejecutar un archivo anterior, hay que volver a ejecutar este.
--
--  * Operador (por sucursal): solo pesa las botellas que ya están en barra. Ya no da de alta, no cuenta y no recibe traspasos.
--  * Administrador (por sucursal): control por peso completo: alta de botellas (y del producto, si falta), pesajes contra Wansoft,
--    items y recetas, y los usuarios de su sucursal. No ve precios, compras, ventas ni inventario de botellas cerradas.
--  * Control de precios (cp_duenos, antes "administrador general"): todo lo demás, en todas las sucursales, y quién tiene este permiso.

do $$ begin
  if to_regclass('public.cp_capturas') is null or to_regprocedure('public.cp_ub_admin()') is null then raise exception 'Falta 2026-12-29_usuarios_barra_roles.sql. Ejecútalo primero.'; end if;
end $$;

-- ---------- Lo que ve cada quien ----------
create or replace function public.cp_suc_cargar(p_ubicacion bigint) returns jsonb language plpgsql stable security definer set search_path = '' as $$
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
  return jsonb_build_object('rol', 'admin',
    'capturas', coalesce((select jsonb_agg(jsonb_build_object('tipo', c.tipo, 'clave', c.clave, 'valor', c.valor, 'correo', c.correo, 'actualizado', c.actualizado)) from public.cp_capturas c where c.ubicacion_id = p_ubicacion and c.tipo = 'peso'), '[]'),
    'config', (select jsonb_build_object('shot_ml', c.shot_ml, 'peso_tolerancia', c.peso_tolerancia) from public.cp_config c where c.id = 1),
    'ubicaciones', (select jsonb_agg(jsonb_build_object('id', u.id, 'nombre', u.nombre, 'principal', u.principal, 'activa', true)) from public.cp_ubicaciones u where u.id = p_ubicacion),
    'productos', coalesce((select jsonb_agg(jsonb_build_object('sku', p.sku, 'producto', p.producto, 'categoria', p.categoria, 'marca', p.marca, 'presentacion_ml', p.presentacion_ml) order by p.orden, p.sku) from public.cp_productos p), '[]'),
    'codigos', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'sku', c.sku, 'codigo', c.codigo, 'tipo', c.tipo, 'unidades', c.unidades)) from public.cp_codigos c), '[]'),
    'densidades', coalesce((select jsonb_agg(jsonb_build_object('categoria', d.categoria, 'densidad', d.densidad)) from public.cp_densidades d), '[]'),
    'wansoft_items', coalesce((select jsonb_agg(jsonb_build_object('clave', w.clave, 'nombre', w.nombre, 'grupo', w.grupo, 'contar', w.contar) order by w.clave) from public.cp_wansoft_items w), '[]'),
    'wansoft_recetas', coalesce((select jsonb_agg(jsonb_build_object('clave', r.clave, 'sku', r.sku, 'ml', r.ml)) from public.cp_wansoft_recetas r), '[]'),
    -- Botellas con etiqueta: las que están aquí (para darlas de alta) y las que se pesan en esta barra
    'unidades', coalesce((select jsonb_agg(jsonb_build_object('id', u.id, 'serie', u.serie, 'sku', u.sku, 'estado', u.estado)) from public.cp_unidades u
      where (u.estado = 'en_almacen' and public.cp_ub(u.ubicacion_id) = p_ubicacion)
        or u.id in (select b.unidad_id from public.cp_botellas_peso b where public.cp_ub(b.ubicacion_id) = p_ubicacion)), '[]'),
    'botellas_peso', coalesce((select jsonb_agg(to_jsonb(b) - 'usuario' order by b.id) from public.cp_botellas_peso b where public.cp_ub(b.ubicacion_id) = p_ubicacion), '[]'),
    'pesajes', coalesce((select jsonb_agg(to_jsonb(x) - 'usuario' order by x.id) from public.cp_pesajes x join public.cp_botellas_peso b on b.id = x.botella_id where public.cp_ub(b.ubicacion_id) = p_ubicacion), '[]'));
end $$;

-- ---------- Operador: solo pesos ----------
create or replace function public.cp_suc_capturar(p_ubicacion bigint, p_tipo text, p_clave text, p_valor numeric) returns void language plpgsql security definer set search_path = '' as $$
declare b public.cp_botellas_peso;
begin
  perform public.cp_suc_exigir(p_ubicacion);
  if p_tipo = 'peso' then
    select * into b from public.cp_botellas_peso x where x.id::text = p_clave and x.estado = 'En barra' and public.cp_ub(x.ubicacion_id) = p_ubicacion;
    if not found then raise exception 'Esa botella ya no está en barra en esta sucursal.'; end if;
    if p_valor < b.tara_g * 0.9 or p_valor > b.peso_lleno_g * 1.1 then raise exception 'Ese peso no puede ser de esta botella. Revisa la báscula y que sea la botella correcta.'; end if;
  else raise exception 'Captura inválida.'; end if;
  if p_valor is null then delete from public.cp_capturas where ubicacion_id = p_ubicacion and tipo = p_tipo and clave = p_clave;
  else insert into public.cp_capturas (ubicacion_id, tipo, clave, valor, correo) values (p_ubicacion, p_tipo, p_clave, p_valor, public.coc_correo())
    on conflict (ubicacion_id, tipo, clave) do update set valor = excluded.valor, correo = excluded.correo, actualizado = now();
  end if;
end $$;

-- ---------- Administrador de sucursal ----------
create or replace function public.cp_suc_alta(p_ubicacion bigint, p jsonb) returns setof public.cp_botellas_peso language plpgsql security definer set search_path = '' as $$
declare v_p public.cp_productos; v_dens numeric; v_unidad bigint := (p->>'unidad_id')::bigint;
begin
  perform public.cp_suc_exigir_admin(p_ubicacion);
  select * into v_p from public.cp_productos where sku = p->>'sku';
  if not found then raise exception 'Ese producto no está en el Catálogo. Dalo de alta primero.'; end if;
  select densidad into v_dens from public.cp_densidades where categoria = v_p.categoria;
  if v_dens is null or v_p.presentacion_ml is null then raise exception 'A ese producto le falta la presentación o la densidad de su categoría. Pide a quien lleva Control de precios que lo complete.'; end if;
  if v_unidad is not null and not exists (select 1 from public.cp_unidades u where u.id = v_unidad and u.sku = v_p.sku and public.cp_ub(u.ubicacion_id) = p_ubicacion) then raise exception 'Esa botella no está en esta sucursal.'; end if;
  return query insert into public.cp_botellas_peso (sku, producto, categoria, unidad_id, ubicacion_id, presentacion_ml, densidad, peso_lleno_g, shot_ml, sellada, fecha_alta, nota)
    values (v_p.sku, v_p.producto, v_p.categoria, v_unidad, p_ubicacion, v_p.presentacion_ml, v_dens, (p->>'peso_lleno_g')::numeric,
      (select c.shot_ml from public.cp_config c where c.id = 1), coalesce((p->>'sellada')::boolean, false), public.cp_hoy(), nullif(trim(p->>'nota'), '')) returning *;
end $$;
-- Producto que falta en el Catálogo: solo lo necesario para pesarlo. El precio y lo demás los completa Control de precios.
create or replace function public.cp_suc_producto(p_ubicacion bigint, p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_nombre text := trim(p->>'producto'); v_ml numeric := (p->>'presentacion_ml')::numeric; v_cod text := nullif(regexp_replace(coalesce(p->>'codigo', ''), '[\s-]', '', 'g'), ''); v_sku text;
begin
  perform public.cp_suc_exigir_admin(p_ubicacion);
  if v_nombre is null or length(v_nombre) < 3 or length(v_nombre) > 120 then raise exception 'Escribe el nombre del producto.'; end if;
  if v_ml is null or v_ml <= 0 or v_ml > 20000 then raise exception 'Escribe la presentación en ml.'; end if;
  if not exists (select 1 from public.cp_densidades where categoria = p->>'categoria') then raise exception 'Elige una categoría de la lista.'; end if;
  perform pg_advisory_xact_lock(hashtext('cp_suc_producto'));  -- dos altas a la vez no toman la misma clave
  if exists (select 1 from public.cp_productos where lower(trim(producto)) = lower(v_nombre) and presentacion_ml = v_ml) then raise exception 'Ese producto ya está en el Catálogo. Elígelo en la lista.'; end if;
  if v_cod is not null and exists (select 1 from public.cp_codigos where codigo = v_cod) then raise exception 'Ese código de barras ya es de otro producto.'; end if;
  v_sku := 'PESO-' || lpad((select coalesce(max(substring(sku from '(?i)^PESO-(\d{1,9})$')::bigint), 0) + 1 from public.cp_productos)::text, 4, '0');
  insert into public.cp_productos (sku, producto, categoria, presentacion_ml, notas)
  values (v_sku, v_nombre, p->>'categoria', v_ml, 'Alta desde Control por peso (' || public.cp_hoy() || ', ' || public.coc_correo() || '). Completar precio y datos en Catálogo.');
  if v_cod is not null then insert into public.cp_codigos (sku, codigo, tipo, unidades) values (v_sku, v_cod, 'botella', 1); end if;
  return jsonb_build_object('sku', v_sku, 'producto', v_nombre, 'categoria', p->>'categoria', 'presentacion_ml', v_ml);
end $$;
-- Items y recetas de Wansoft: los comparten todas las sucursales. La tabla sigue cerrada; un administrador guarda por aquí.
create or replace function public.cp_wansoft_guardar(p_items jsonb)
returns integer language plpgsql security definer set search_path to 'public' as $$
declare x jsonb; n integer := 0;
begin
  if not exists (select 1 from public.cp_ub_admin()) then raise exception 'Sin permiso'; end if;
  for x in select * from jsonb_array_elements(p_items) loop
    insert into cp_wansoft_items (clave, nombre, grupo, contar)
    values (x->>'clave', x->>'nombre', x->>'grupo', (x->>'contar')::boolean)
    on conflict (clave) do update set nombre = excluded.nombre, grupo = excluded.grupo, contar = excluded.contar, actualizado = now(), usuario = auth.uid();
    if jsonb_typeof(x->'receta') = 'array' then
      delete from cp_wansoft_recetas where clave = x->>'clave';
      insert into cp_wansoft_recetas (clave, sku, ml)
      select x->>'clave', r->>'sku', (r->>'ml')::numeric from jsonb_array_elements(x->'receta') r;
    end if;
    n := n + 1;
  end loop;
  return n;
end $$;

-- ---------- Botellas cerradas: ahora solo con Control de precios ----------
create or replace function public.cp_recibir_traspaso(p_id bigint, p_recibidas jsonb default null, p_nota text default null, p_unidades_recibidas bigint[] default null)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare
  t cp_traspasos; i cp_traspaso_items; v_rec numeric; v_dado jsonb; v_todas bigint[]; v_llegaron bigint[]; v_faltan bigint[]; v_cod int; v_cod_ok int;
begin
  select * into t from cp_traspasos where id = p_id for update;
  if not public.cp_es_dueno() then raise exception 'Sin permiso'; end if;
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
  return public.cp_traspaso_json(p_id);
end $$;

revoke execute on function public.cp_suc_contar(bigint, jsonb), public.cp_suc_etiqueta(bigint, text) from public, anon, authenticated;

-- ---------- Pantalla de usuarios (solo cambian los mensajes) ----------
create or replace function public.cp_usr_guardar(p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_correo text := lower(trim(p->>'correo')); v_nombre text := nullif(trim(p->>'nombre'), ''); v_yo boolean; v_uid uuid; x jsonb; v_c bigint; v_rol text;
begin
  perform public.cp_usr_exigir();
  if v_correo is null or v_correo !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Escribe un correo válido.'; end if;
  v_yo := v_correo = public.coc_correo();
  select id into v_uid from auth.users where lower(email) = v_correo and email_confirmed_at is not null;

  if p ? 'ubicaciones' or jsonb_typeof(p->'barra') is distinct from 'array' and p ? 'barra' then raise exception 'La página se actualizó. Recárgala e inténtalo otra vez.'; end if;
  if p ? 'general' then
    if not public.cp_es_dueno() then raise exception 'Solo quien tiene Control de precios puede darlo o quitarlo.'; end if;
    lock table public.cp_duenos in share row exclusive mode;
    if (p->>'general')::boolean then
      if v_uid is null then raise exception 'Primero hay que crear la cuenta de esta persona.'; end if;
      insert into public.cp_duenos (user_id) select v_uid where not exists (select 1 from public.cp_duenos where user_id = v_uid);
    elsif exists (select 1 from public.cp_duenos where user_id = v_uid) then
      if v_yo then raise exception 'No puedes quitarte a ti mismo Control de precios. Pídeselo a otra persona que lo tenga.'; end if;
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
revoke execute on function public.cp_suc_producto(bigint, jsonb), public.cp_wansoft_guardar(jsonb) from public, anon;
grant execute on function public.cp_suc_producto(bigint, jsonb), public.cp_wansoft_guardar(jsonb) to authenticated;

notify pgrst, 'reload schema';
