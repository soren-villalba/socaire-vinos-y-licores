-- Guía de productos con revisión de los SUDO (pedido de Soren, 2027-01-02).
-- Se ejecuta DESPUÉS de 2026-12-31_altas_solo_control_de_precios.sql. No borra datos y se puede repetir.
--
-- El catálogo es una guía general para todos los clientes. Un producto nuevo lo usa de inmediato el cliente que lo dio de alta, pero
-- los demás no lo ven hasta que un SUDO lo agrega a la guía. Lo que da de alta un SUDO entra directo. Lo que ya existe se queda en la guía.
-- Control de precios sigue viendo todo el catálogo, porque lleva precios y compras.

-- Sin llave a cp_productos, igual que cp_botellas_peso: restaurar un Excel borra y vuelve a crear el catálogo, y esto no se debe perder.
create table if not exists public.cp_guia_productos (
  sku text primary key,
  estado text not null check (estado in ('general', 'pendiente', 'privado')),  -- privado: un SUDO decidió dejarlo solo a su cliente
  cliente_id bigint references public.cp_clientes(id) on delete set null,      -- quién lo usa mientras tanto; null = lo dio de alta Control de precios
  codigo text,  -- código de barras mientras no está en la guía: así no le estorba a otro cliente que tenga la misma botella
  correo text,
  creado timestamptz not null default now(),
  revisado timestamptz,
  reviso text
);
alter table public.cp_guia_productos enable row level security;
revoke all on public.cp_guia_productos from anon, authenticated;
grant select on public.cp_guia_productos to authenticated;  -- se cambia solo con las funciones de abajo
drop policy if exists cp_guia_productos_dueno on public.cp_guia_productos;
create policy cp_guia_productos_dueno on public.cp_guia_productos for select to authenticated using (public.cp_es_dueno());
insert into public.cp_guia_productos (sku, estado) select p.sku, 'general' from public.cp_productos p on conflict do nothing;

create or replace function public.cp_soy_sudo() returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.cp_sudo where user_id = auth.uid())
$$;

-- ---------- Qué ve cada cliente ----------
-- La guía, lo suyo y lo que ya se pesa en sus barras.
create or replace function public.cp_productos_de(p_cliente bigint) returns setof text language sql stable security definer set search_path = '' as $$
  select p.sku from public.cp_productos p left join public.cp_guia_productos g on g.sku = p.sku
  where coalesce(g.estado, 'general') = 'general' or g.cliente_id = p_cliente
    or p.sku in (select b.sku from public.cp_botellas_peso b join public.cp_ubicaciones u on u.id = public.cp_ub(b.ubicacion_id) where u.cliente_id = p_cliente)
$$;
create or replace function public.cp_codigos_de(p_cliente bigint) returns table (id bigint, sku text, codigo text, tipo text, unidades numeric) language sql stable security definer set search_path = '' as $$
  select null::bigint, g.sku, g.codigo, 'botella', 1::numeric from public.cp_guia_productos g where g.cliente_id = p_cliente and g.codigo is not null
  union all
  select c.id, c.sku, c.codigo, c.tipo, c.unidades from public.cp_codigos c where c.sku in (select public.cp_productos_de(p_cliente))
$$;

-- ---------- Altas, cambios de clave y borrados ----------
create or replace function public.cp_guia_alta() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  -- Si ya tiene renglón (lo puso cp_suc_producto, o se está restaurando un Excel), se respeta. Sin sesión es el SQL Editor.
  insert into public.cp_guia_productos (sku, estado, correo)
  values (new.sku, case when auth.uid() is null or public.cp_soy_sudo() then 'general' else 'pendiente' end, public.coc_correo()) on conflict do nothing;
  return null;
end $$;
drop trigger if exists cp_productos_guia on public.cp_productos;
create trigger cp_productos_guia after insert on public.cp_productos for each row execute function public.cp_guia_alta();

-- Las botellas en barra y las recetas guardan la clave: si cambiara, los shots vendidos ya no se descontarían de las botellas nuevas.
create or replace function public.cp_guia_clave() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.cp_botellas_peso where sku = old.sku) or exists (select 1 from public.cp_wansoft_recetas where sku = old.sku) then
    raise exception 'La clave % ya se usa en botellas de barra o en recetas: no se puede cambiar. Lo demás del producto sí.', old.sku;
  end if;
  update public.cp_guia_productos set sku = new.sku where sku = old.sku;
  return null;
end $$;
drop trigger if exists cp_productos_clave on public.cp_productos;
create trigger cp_productos_clave after update of sku on public.cp_productos for each row when (old.sku is distinct from new.sku) execute function public.cp_guia_clave();

-- Se revisa al terminar la operación: al restaurar un Excel el producto se borra y vuelve, y conserva su lugar.
create or replace function public.cp_guia_baja() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from public.cp_guia_productos g where g.sku = old.sku and not exists (select 1 from public.cp_productos p where p.sku = old.sku);
  return null;
end $$;
drop trigger if exists cp_productos_guia_baja on public.cp_productos;
create constraint trigger cp_productos_guia_baja after delete on public.cp_productos deferrable initially deferred for each row execute function public.cp_guia_baja();

-- ---------- Revisión: solo SUDO ----------
create or replace function public.cp_guia_revisar(p_sku text, p_agregar boolean, p_nombre text default null) returns void language plpgsql security definer set search_path = '' as $$
declare v_g public.cp_guia_productos; v_p public.cp_productos; v_nombre text := nullif(trim(p_nombre), ''); v_otro text;
begin
  if not public.cp_soy_sudo() then raise exception 'Solo un SUDO puede revisar los productos nuevos.'; end if;
  if p_agregar is null then raise exception 'Falta decir si se agrega a la guía.'; end if;
  perform pg_advisory_xact_lock(hashtext('cp_suc_producto'));
  select * into v_p from public.cp_productos where sku = p_sku;
  select * into v_g from public.cp_guia_productos where sku = p_sku for update;
  if v_p.sku is null or v_g.sku is null then raise exception 'Ese producto ya no está en el Catálogo.'; end if;
  if v_g.estado = 'general' then raise exception 'Ese producto ya está en la guía.'; end if;
  if v_nombre is not null and length(v_nombre) not between 3 and 120 then raise exception 'Escribe el nombre del producto.'; end if;
  v_nombre := coalesce(v_nombre, v_p.producto);
  if p_agregar then
    select p.sku into v_otro from public.cp_productos p left join public.cp_guia_productos g on g.sku = p.sku
      where p.sku <> p_sku and coalesce(g.estado, 'general') = 'general' and lower(trim(p.producto)) = lower(v_nombre) and p.presentacion_ml is not distinct from v_p.presentacion_ml limit 1;
    if v_otro is not null then raise exception 'Ese producto ya está en la guía con la clave %. Deja este fuera de la guía.', v_otro; end if;
    if v_g.codigo is not null then
      select p.producto into v_otro from public.cp_codigos c join public.cp_productos p on p.sku = c.sku where c.codigo = v_g.codigo and c.sku <> p_sku;
      if v_otro is not null then raise exception 'Su código de barras ya es de "%". Deja este fuera de la guía.', v_otro; end if;
      insert into public.cp_codigos (sku, codigo, tipo, unidades) values (p_sku, v_g.codigo, 'botella', 1) on conflict (codigo) do nothing;
    end if;
  end if;
  if v_nombre is distinct from v_p.producto then update public.cp_productos set producto = v_nombre where sku = p_sku; end if;
  update public.cp_guia_productos set estado = case when p_agregar then 'general' else 'privado' end, codigo = case when p_agregar then null else codigo end,
    revisado = now(), reviso = public.coc_correo() where sku = p_sku;
end $$;

-- ---------- Sucursal ----------
-- Producto que falta: lo usa su cliente desde ya. Solo se compara con lo que ese cliente puede ver.
create or replace function public.cp_suc_producto(p_ubicacion bigint, p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_nombre text := trim(p->>'producto'); v_ml numeric := (p->>'presentacion_ml')::numeric; v_cod text := nullif(regexp_replace(coalesce(p->>'codigo', ''), '[\s-]', '', 'g'), ''); v_sku text;
  v_cliente bigint := (select u.cliente_id from public.cp_ubicaciones u where u.id = p_ubicacion); v_general boolean := public.cp_soy_sudo();
begin
  perform public.cp_suc_exigir_admin(p_ubicacion);
  if v_nombre is null or length(v_nombre) < 3 or length(v_nombre) > 120 then raise exception 'Escribe el nombre del producto.'; end if;
  if v_ml is null or v_ml <= 0 or v_ml > 20000 then raise exception 'Escribe la presentación en ml.'; end if;
  if not exists (select 1 from public.cp_densidades where categoria = p->>'categoria') then raise exception 'Elige una categoría de la lista.'; end if;
  perform pg_advisory_xact_lock(hashtext('cp_suc_producto'));  -- dos altas a la vez no toman la misma clave
  if exists (select 1 from public.cp_productos where lower(trim(producto)) = lower(v_nombre) and presentacion_ml = v_ml and sku in (select public.cp_productos_de(v_cliente))) then raise exception 'Ese producto ya está en el Catálogo. Elígelo en la lista.'; end if;
  if v_cod is not null and exists (select 1 from public.cp_codigos_de(v_cliente) c where c.codigo = v_cod) then raise exception 'Ese código de barras ya es de otro producto.'; end if;
  v_sku := 'PESO-' || lpad((select coalesce(max(substring(sku from '(?i)^PESO-(\d{1,9})$')::bigint), 0) + 1 from public.cp_productos)::text, 4, '0');
  insert into public.cp_guia_productos (sku, estado, cliente_id, codigo, correo)
  values (v_sku, case when v_general then 'general' else 'pendiente' end, v_cliente, case when v_general then null else v_cod end, public.coc_correo());
  insert into public.cp_productos (sku, producto, categoria, presentacion_ml, notas)
  values (v_sku, v_nombre, p->>'categoria', v_ml, 'Alta desde Control por peso (' || public.cp_hoy() || ', ' || public.coc_correo() || '). Completar precio y datos en Catálogo.');
  if v_general and v_cod is not null then insert into public.cp_codigos (sku, codigo, tipo, unidades) values (v_sku, v_cod, 'botella', 1); end if;
  return jsonb_build_object('sku', v_sku, 'producto', v_nombre, 'categoria', p->>'categoria', 'presentacion_ml', v_ml);
end $$;
-- Igual que en 2026-12-31_configuracion_de_barra.sql; el producto debe ser uno que este cliente puede ver.
create or replace function public.cp_suc_alta(p_ubicacion bigint, p jsonb) returns setof public.cp_botellas_peso language plpgsql security definer set search_path = '' as $$
declare v_p public.cp_productos; v_dens numeric; v_unidad bigint := (p->>'unidad_id')::bigint;
begin
  perform public.cp_suc_exigir_admin(p_ubicacion);
  select * into v_p from public.cp_productos where sku = p->>'sku' and sku in (select public.cp_productos_de((select u.cliente_id from public.cp_ubicaciones u where u.id = p_ubicacion)));
  if not found then raise exception 'Ese producto no está en el Catálogo. Dalo de alta primero.'; end if;
  select densidad into v_dens from public.cp_densidades where categoria = v_p.categoria;
  if v_dens is null or v_p.presentacion_ml is null then raise exception 'A ese producto le falta la presentación o la densidad de su categoría. Pide a quien lleva Control de precios que lo complete.'; end if;
  if v_unidad is not null and not exists (select 1 from public.cp_unidades u where u.id = v_unidad and u.sku = v_p.sku and public.cp_ub(u.ubicacion_id) = p_ubicacion) then raise exception 'Esa botella no está en esta sucursal.'; end if;
  return query insert into public.cp_botellas_peso (sku, producto, categoria, unidad_id, ubicacion_id, presentacion_ml, densidad, peso_lleno_g, shot_ml, sellada, fecha_alta, nota)
    values (v_p.sku, v_p.producto, v_p.categoria, v_unidad, p_ubicacion, v_p.presentacion_ml, v_dens, (p->>'peso_lleno_g')::numeric,
      (select u.shot_ml from public.cp_ubicaciones u where u.id = p_ubicacion), coalesce((p->>'sellada')::boolean, false), public.cp_hoy(), nullif(trim(p->>'nota'), '')) returning *;
end $$;
-- Igual que en 2026-12-31_configuracion_de_barra.sql; los productos y códigos son solo los que este cliente puede ver.
create or replace function public.cp_suc_cargar(p_ubicacion bigint) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_cliente bigint := (select u.cliente_id from public.cp_ubicaciones u where u.id = p_ubicacion);
begin
  perform public.cp_suc_exigir(p_ubicacion);
  if p_ubicacion not in (select public.cp_ub_admin()) then
    -- Operador: solo las botellas que se pesan aquí, sin nada que diga cuánto hay o cuánto debería quedar.
    return jsonb_build_object('rol', 'operador',
    'config', (select jsonb_build_object('shot_ml', u.shot_ml, 'peso_tolerancia', u.peso_tolerancia) from public.cp_ubicaciones u where u.id = p_ubicacion),
    'ubicaciones', (select jsonb_agg(jsonb_build_object('id', u.id, 'nombre', u.nombre, 'principal', u.principal, 'activa', true)) from public.cp_ubicaciones u where u.id = p_ubicacion),
    'productos', coalesce((select jsonb_agg(jsonb_build_object('sku', p.sku, 'producto', p.producto, 'categoria', p.categoria, 'marca', p.marca, 'presentacion_ml', p.presentacion_ml) order by p.orden, p.sku) from public.cp_productos p where p.sku in (select b.sku from public.cp_botellas_peso b where b.estado = 'En barra' and public.cp_ub(b.ubicacion_id) = p_ubicacion)), '[]'),
    'codigos', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'sku', c.sku, 'codigo', c.codigo, 'tipo', c.tipo, 'unidades', c.unidades)) from public.cp_codigos_de(v_cliente) c where c.sku in (select b.sku from public.cp_botellas_peso b where b.estado = 'En barra' and public.cp_ub(b.ubicacion_id) = p_ubicacion)), '[]'),
    'capturas', coalesce((select jsonb_agg(jsonb_build_object('tipo', c.tipo, 'clave', c.clave, 'valor', c.valor, 'correo', c.correo, 'actualizado', c.actualizado)) from public.cp_capturas c where c.ubicacion_id = p_ubicacion and c.tipo = 'peso'), '[]'),
    'unidades', coalesce((select jsonb_agg(jsonb_build_object('id', u.id, 'serie', u.serie, 'sku', u.sku, 'estado', u.estado)) from public.cp_unidades u
      where u.id in (select b.unidad_id from public.cp_botellas_peso b where b.estado = 'En barra' and public.cp_ub(b.ubicacion_id) = p_ubicacion)), '[]'),
    'botellas_peso', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'sku', b.sku, 'producto', b.producto, 'estado', b.estado, 'unidad_id', b.unidad_id, 'fecha_alta', b.fecha_alta) order by b.producto, b.id)
      from public.cp_botellas_peso b where b.estado = 'En barra' and public.cp_ub(b.ubicacion_id) = p_ubicacion), '[]'));
  end if;
  return jsonb_build_object('rol', 'admin', 'configura', true, 'cliente_id', v_cliente,
    'capturas', coalesce((select jsonb_agg(jsonb_build_object('tipo', c.tipo, 'clave', c.clave, 'valor', c.valor, 'correo', c.correo, 'actualizado', c.actualizado)) from public.cp_capturas c where c.ubicacion_id = p_ubicacion and c.tipo = 'peso'), '[]'),
    'config', (select jsonb_build_object('shot_ml', u.shot_ml, 'peso_tolerancia', u.peso_tolerancia) from public.cp_ubicaciones u where u.id = p_ubicacion),
    'ubicaciones', (select jsonb_agg(jsonb_build_object('id', u.id, 'nombre', u.nombre, 'principal', u.principal, 'activa', true)) from public.cp_ubicaciones u where u.id = p_ubicacion),
    'productos', coalesce((select jsonb_agg(jsonb_build_object('sku', p.sku, 'producto', p.producto, 'categoria', p.categoria, 'marca', p.marca, 'presentacion_ml', p.presentacion_ml) order by p.orden, p.sku) from public.cp_productos p where p.sku in (select public.cp_productos_de(v_cliente))), '[]'),
    'codigos', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'sku', c.sku, 'codigo', c.codigo, 'tipo', c.tipo, 'unidades', c.unidades)) from public.cp_codigos_de(v_cliente) c), '[]'),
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

-- ---------- Permisos ----------
revoke execute on function public.cp_guia_alta(), public.cp_guia_clave(), public.cp_guia_baja(), public.cp_productos_de(bigint), public.cp_codigos_de(bigint) from public, anon, authenticated;
revoke execute on function public.cp_soy_sudo(), public.cp_guia_revisar(text, boolean, text) from public, anon;
grant execute on function public.cp_soy_sudo(), public.cp_guia_revisar(text, boolean, text) to authenticated;

notify pgrst, 'reload schema';

-- Comprobación: todo lo que ya existía debe salir como "general"
select estado, count(*) as productos from public.cp_guia_productos group by estado order by estado;
