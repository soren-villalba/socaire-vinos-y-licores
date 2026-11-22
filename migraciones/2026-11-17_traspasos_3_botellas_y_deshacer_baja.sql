-- Botellas con código único dentro de los traspasos, ubicación por botella y deshacer merma/muestra.
-- Pasos: (1) estados nuevos de botella: en_transito y extraviada; ubicacion_id en cp_unidades.
--        (2) cp_traspaso_unidades: qué botellas con código viajan en cada traspaso y cuáles llegaron.
--        (3) bitácora de cada botella: traspaso enviado / recibido / faltante / cancelado y baja deshecha.
--        (4) crear/recibir/cancelar traspaso con botellas; recibir pide las botellas que llegaron (las que no, quedan extraviadas).
--        (5) Surtir solo vende botellas que están en la ubicación de la salida; deshacer venta y borrar venta regresan la botella a esa ubicación.
--        (6) cp_regresar_botella: deshace una merma, muestra o extravío (regresa al almacén con un ajuste de +1).
--        (7) restaurar respaldo conserva los vínculos de traspaso y la ubicación de las botellas.
-- Solo AGREGA columnas/tablas/funciones y cambia dos restricciones para permitir los estados y movimientos nuevos.

alter table public.cp_unidades add column if not exists ubicacion_id bigint references public.cp_ubicaciones(id) on delete restrict;
alter table public.cp_unidades drop constraint if exists cp_unidades_estado_check;
alter table public.cp_unidades add constraint cp_unidades_estado_check check (estado = any (array['en_almacen','vendida','merma','muestra','en_transito','extraviada']));
alter table public.cp_unidad_movs drop constraint if exists cp_unidad_movs_tipo_check;
alter table public.cp_unidad_movs add constraint cp_unidad_movs_tipo_check check (tipo = any (array['alta','impresion','venta','venta_deshecha','merma','muestra','conteo','no_encontrada','traspaso_enviado','traspaso_recibido','traspaso_faltante','traspaso_cancelado','baja_deshecha','apertura','lectura_peso','correccion']));

create table if not exists public.cp_traspaso_unidades (
  id bigint generated always as identity primary key,
  traspaso_id bigint not null references public.cp_traspasos(id) on delete cascade,
  item_id bigint not null references public.cp_traspaso_items(id) on delete cascade,
  unidad_id bigint not null references public.cp_unidades(id) on delete restrict,
  recibida boolean,
  unique (traspaso_id, unidad_id)
);
create index if not exists cp_traspaso_unidades_item on public.cp_traspaso_unidades (item_id);
alter table public.cp_traspaso_unidades enable row level security;
drop policy if exists cp_traspaso_unidades_dueno on public.cp_traspaso_unidades;
create policy cp_traspaso_unidades_dueno on public.cp_traspaso_unidades for all to authenticated using (public.cp_es_dueno()) with check (public.cp_es_dueno());

-- Nombre de una ubicación (sin ubicación = la principal)
create or replace function public.cp_ub_nombre(p_id bigint)
returns text language sql stable security definer set search_path to 'public' as $$
  select nombre from cp_ubicaciones where id = coalesce(p_id, (select id from cp_ubicaciones where principal limit 1));
$$;
revoke execute on function public.cp_ub_nombre(bigint) from public, anon, authenticated;


create or replace function public.cp_unidades_bitacora()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare v_sitio text; v_motivo text := nullif(current_setting('cp.motivo', true), '');
begin
  if current_setting('cp.restaurando', true) = 'on' then return new; end if;
  select cod_sitio into v_sitio from public.cp_config where id = 1;
  if tg_op = 'INSERT' then
    insert into public.cp_unidad_movs (unidad_id, serie, sku, tipo, fecha, hacia, documento, nota)
    values (new.id, new.serie, new.sku, 'alta', new.fecha_alta, v_sitio, new.folio_compra, new.nota);
    return new;
  end if;

  if new.serie is distinct from old.serie or new.sku is distinct from old.sku then
    insert into public.cp_unidad_movs (unidad_id, serie, sku, tipo, nota)
    values (new.id, new.serie, new.sku, 'correccion',
            concat_ws('; ', case when new.serie is distinct from old.serie then 'Código cambiado de ' || old.serie || ' a ' || new.serie end,
                            case when new.sku is distinct from old.sku then 'Producto cambiado de ' || old.sku || ' a ' || new.sku end, v_motivo));
  end if;

  if new.impresa and not old.impresa then
    insert into public.cp_unidad_movs (unidad_id, serie, sku, tipo, desde)
    values (new.id, new.serie, new.sku, 'impresion', v_sitio);
  end if;

  if new.estado is distinct from old.estado then
    if new.estado = 'vendida' then
      insert into public.cp_unidad_movs (unidad_id, serie, sku, tipo, fecha, desde, hacia, documento, venta_id, cliente, precio, nota)
      values (new.id, new.serie, new.sku, 'venta', coalesce(new.fecha_venta, current_date), v_sitio, 'cliente',
              case when new.venta_id is not null then 'Venta ' || new.venta_id end, new.venta_id, new.cliente_folio, new.precio_venta, v_motivo);
    elsif old.estado = 'vendida' and new.estado = 'en_almacen' then
      insert into public.cp_unidad_movs (unidad_id, serie, sku, tipo, desde, hacia, documento, venta_id, cliente, precio, nota)
      values (new.id, new.serie, new.sku, 'venta_deshecha', 'cliente', v_sitio,
              case when old.venta_id is not null then 'Venta ' || old.venta_id end, old.venta_id, old.cliente_folio, old.precio_venta, v_motivo);
    elsif new.estado in ('merma', 'muestra') then
      insert into public.cp_unidad_movs (unidad_id, serie, sku, tipo, desde, nota)
      values (new.id, new.serie, new.sku, new.estado, v_sitio, v_motivo);
    elsif new.estado = 'en_transito' then
      insert into public.cp_unidad_movs (unidad_id, serie, sku, tipo, desde, hacia, documento, nota)
      values (new.id, new.serie, new.sku, 'traspaso_enviado', nullif(current_setting('cp.desde', true), ''), nullif(current_setting('cp.hacia', true), ''), nullif(current_setting('cp.doc', true), ''), v_motivo);
    elsif old.estado = 'en_transito' and new.estado = 'en_almacen' then
      insert into public.cp_unidad_movs (unidad_id, serie, sku, tipo, desde, hacia, documento, nota)
      values (new.id, new.serie, new.sku, case when current_setting('cp.tipo_tr', true) = 'cancelado' then 'traspaso_cancelado' else 'traspaso_recibido' end,
              nullif(current_setting('cp.desde', true), ''), nullif(current_setting('cp.hacia', true), ''), nullif(current_setting('cp.doc', true), ''), v_motivo);
    elsif old.estado = 'en_transito' and new.estado = 'extraviada' then
      insert into public.cp_unidad_movs (unidad_id, serie, sku, tipo, desde, hacia, documento, nota)
      values (new.id, new.serie, new.sku, 'traspaso_faltante', nullif(current_setting('cp.desde', true), ''), nullif(current_setting('cp.hacia', true), ''), nullif(current_setting('cp.doc', true), ''), coalesce(v_motivo, 'No llegó con el traspaso'));
    elsif old.estado in ('merma', 'muestra', 'extraviada') and new.estado = 'en_almacen' then
      insert into public.cp_unidad_movs (unidad_id, serie, sku, tipo, hacia, nota)
      values (new.id, new.serie, new.sku, 'baja_deshecha', public.cp_ub_nombre(new.ubicacion_id), concat_ws('; ', 'Estaba como ' || old.estado, v_motivo));
    else
      insert into public.cp_unidad_movs (unidad_id, serie, sku, tipo, nota)
      values (new.id, new.serie, new.sku, 'correccion', concat_ws('; ', 'Estado cambiado de ' || old.estado || ' a ' || new.estado, v_motivo));
    end if;
  end if;
  return new;
end $$;
revoke execute on function public.cp_unidades_bitacora() from public, anon, authenticated;


create or replace function public.cp_ventas_botellas()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare v_n int;
begin
  if current_setting('cp.restaurando', true) = 'on' then return coalesce(new, old); end if;
  if tg_op = 'DELETE' then
    if exists (select 1 from cp_unidades where venta_id = old.id and estado = 'vendida') then
      perform set_config('cp.motivo', coalesce(nullif(current_setting('cp.motivo', true), ''), 'Se borró la venta ' || old.id || ' en Ventas'), true);
      update cp_unidades set estado = 'en_almacen', fecha_venta = null, cliente_folio = null, precio_venta = null, venta_id = null,
         ubicacion_id = coalesce(old.ubicacion_id, ubicacion_id)
       where venta_id = old.id and estado = 'vendida';
    end if;
    return old;
  end if;
  select count(*) into v_n from cp_unidades where venta_id = old.id and estado = 'vendida';
  if v_n > 0 and new.sku is distinct from old.sku then
    raise exception 'Esta venta tiene % botellas con código; no se le puede cambiar el producto. Deshaz primero la venta de esas botellas o borra la venta.', v_n;
  end if;
  if v_n > 0 and new.cantidad < v_n then
    raise exception 'Esta venta tiene % botellas con código; la cantidad no puede ser menor. Deshaz primero la venta de las botellas que regresaron.', v_n;
  end if;
  return new;
end $$;
revoke execute on function public.cp_ventas_botellas() from public, anon, authenticated;


create or replace function public.cp_deshacer_venta_botella(p_unidad bigint, p_motivo text default null)
returns public.cp_unidades language plpgsql security definer set search_path to 'public' as $$
declare u public.cp_unidades; v public.cp_ventas; v_venta bigint; v_ub bigint;
begin
  if not public.cp_es_dueno() then raise exception 'Sin permiso'; end if;
  select * into u from cp_unidades where id = p_unidad for update;
  if not found then raise exception 'La botella no existe'; end if;
  if u.estado <> 'vendida' then raise exception 'La botella % no está vendida (está %)', u.serie, u.estado; end if;
  v_venta := u.venta_id;
  select ubicacion_id into v_ub from cp_ventas where id = v_venta;
  perform set_config('cp.motivo', coalesce(nullif(trim(p_motivo), ''), 'Venta deshecha'), true);
  update cp_unidades set estado = 'en_almacen', fecha_venta = null, cliente_folio = null, precio_venta = null, venta_id = null,
         ubicacion_id = coalesce(v_ub, ubicacion_id)
   where id = p_unidad returning * into u;
  -- La venta baja en 1 botella; si era la única, se borra
  if v_venta is not null then
    select * into v from cp_ventas where id = v_venta for update;
    if found then
      if v.cantidad > 1 then update cp_ventas set cantidad = cantidad - 1 where id = v.id;
      else delete from cp_ventas where id = v.id; end if;
    end if;
  end if;
  perform set_config('cp.motivo', '', true);
  return u;
end $$;
revoke execute on function public.cp_deshacer_venta_botella(bigint, text) from public, anon;
grant execute on function public.cp_deshacer_venta_botella(bigint, text) to authenticated;


create or replace function public.cp_baja_botella(p_unidad bigint, p_tipo text, p_motivo text default null)
returns public.cp_unidades language plpgsql security definer set search_path to 'public' as $$
declare u public.cp_unidades;
begin
  if not public.cp_es_dueno() then raise exception 'Sin permiso'; end if;
  if p_tipo not in ('merma', 'muestra') then raise exception 'Tipo inválido: %', p_tipo; end if;
  select * into u from cp_unidades where id = p_unidad for update;
  if not found then raise exception 'La botella no existe'; end if;
  if u.estado <> 'en_almacen' then raise exception 'La botella % no está en almacén (está %)', u.serie, u.estado; end if;
  perform set_config('cp.motivo', trim(coalesce(p_motivo, '')), true);
  update cp_unidades set estado = p_tipo where id = p_unidad returning * into u;
  insert into cp_ajustes (fecha, sku, cantidad, tipo, motivo, lote, ubicacion_id)
  values (current_date, u.sku, -1, p_tipo, coalesce(nullif(trim(p_motivo), ''), initcap(p_tipo) || ' de botella'), u.serie, u.ubicacion_id);
  perform set_config('cp.motivo', '', true);
  return u;
end $$;
revoke execute on function public.cp_baja_botella(bigint, text, text) from public, anon;
grant execute on function public.cp_baja_botella(bigint, text, text) to authenticated;


drop function if exists public.cp_crear_unidades(text, integer, text, text, text);
create or replace function public.cp_crear_unidades(p_sku text, p_cantidad integer, p_folio text default null, p_lote text default null, p_nota text default null, p_ubicacion bigint default null)
returns setof public.cp_unidades language plpgsql security definer set search_path to 'public' as $$
begin
  if not public.cp_es_dueno() then raise exception 'Sin permiso'; end if;
  if p_cantidad is null or p_cantidad < 1 or p_cantidad > 500 then raise exception 'La cantidad debe estar entre 1 y 500'; end if;
  if not exists (select 1 from public.cp_productos where sku = p_sku) then raise exception 'El producto % no existe', p_sku; end if;
  if p_ubicacion is not null and not exists (select 1 from public.cp_ubicaciones where id = p_ubicacion) then raise exception 'La ubicación no existe'; end if;
  return query
    insert into public.cp_unidades (serie, sku, folio_compra, lote, nota, ubicacion_id)
    select public.cp_codigo_unico(nextval('public.cp_unidades_seq')), p_sku, nullif(p_folio,''), nullif(p_lote,''), nullif(p_nota,''), p_ubicacion
    from generate_series(1, p_cantidad)
    returning *;
end $$;
revoke execute on function public.cp_crear_unidades(text, integer, text, text, text, bigint) from public, anon;
grant execute on function public.cp_crear_unidades(text, integer, text, text, text, bigint) to authenticated;


create or replace function public.cp_registrar_salida(p jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare
  r jsonb; v_sku text; v_cant numeric; v_precio numeric; v_ids bigint[]; v_venta bigint; v_n int; v_nuevas int;
  v_fecha date := coalesce(nullif(p->>'fecha','')::date, current_date);
  v_cliente text := nullif(trim(p->>'cliente'), '');
  v_etiquetar boolean := coalesce((p->>'etiquetar')::boolean, false);
  v_ventas bigint[] := '{}'; v_todas bigint[] := '{}'; v_total_nuevas int := 0; v_malas text;
  v_ub bigint := nullif(p->>'ubicacion_id', '')::bigint; v_princ bigint; v_otra text;
begin
  if not public.cp_es_dueno() then raise exception 'Sin permiso'; end if;
  select id into v_princ from cp_ubicaciones where principal;
  if v_cliente is null then raise exception 'Escribe el cliente o folio del pedido'; end if;
  if v_ub is not null and not exists (select 1 from cp_ubicaciones where id = v_ub) then raise exception 'La ubicación de la salida no existe'; end if;
  if jsonb_typeof(p->'renglones') is distinct from 'array' or jsonb_array_length(p->'renglones') = 0 then raise exception 'La salida no tiene productos'; end if;

  for r in select x from jsonb_array_elements(p->'renglones') x loop
    v_sku := r->>'sku';
    v_cant := (r->>'cantidad')::numeric;
    v_precio := (r->>'precio')::numeric;
    v_ids := coalesce((select array_agg(distinct (e)::bigint) from jsonb_array_elements_text(coalesce(r->'unidades','[]')) e), '{}');
    if not exists (select 1 from cp_productos where sku = v_sku) then raise exception 'El producto % no existe', v_sku; end if;
    if v_cant is null or v_cant <= 0 then raise exception 'Cantidad inválida en %', v_sku; end if;
    if v_precio is null or v_precio < 0 then raise exception 'Falta el precio de %', v_sku; end if;
    if cardinality(v_ids) > v_cant then raise exception 'Hay más botellas escaneadas (%) que cantidad surtida (%) de %', cardinality(v_ids), v_cant, v_sku; end if;

    -- Las botellas con código deben ser de ese producto y estar en almacén (se bloquean para que nadie las venda a la vez)
    perform 1 from cp_unidades where id = any(v_ids) for update;
    select string_agg(serie || ' (' || estado || ')', ', ') into v_malas
      from cp_unidades where id = any(v_ids) and (sku <> v_sku or estado <> 'en_almacen');
    if v_malas is not null then raise exception 'Estas botellas no se pueden surtir: %', v_malas; end if;
    if (select count(*) from cp_unidades where id = any(v_ids)) <> cardinality(v_ids) then raise exception 'Alguna botella escaneada ya no existe'; end if;
    if v_ub is not null then
      select string_agg(serie || ' (está en ' || public.cp_ub_nombre(ubicacion_id) || ')', ', ') into v_otra
        from cp_unidades where id = any(v_ids) and coalesce(ubicacion_id, v_princ) <> v_ub;
      if v_otra is not null then raise exception 'Estas botellas no están en %: %', public.cp_ub_nombre(v_ub), v_otra; end if;
    end if;

    insert into cp_ventas (fecha, sku, cantidad, precio_unit, cliente_folio, ubicacion_id)
    values (v_fecha, v_sku, v_cant, v_precio, v_cliente, v_ub) returning id into v_venta;
    v_ventas := v_ventas || v_venta;

    -- Botellas sin código: se les crea uno (solo botellas completas)
    v_nuevas := case when v_etiquetar then greatest(floor(v_cant)::int - cardinality(v_ids), 0) else 0 end;
    v_total_nuevas := v_total_nuevas + v_nuevas;
    if v_total_nuevas > 500 then raise exception 'Son más de 500 etiquetas nuevas en una salida; divídela en partes'; end if;
    if v_nuevas > 0 then
      with nuevas as (
        insert into cp_unidades (serie, sku, nota, ubicacion_id)
        select cp_codigo_unico(nextval('cp_unidades_seq')), v_sku, 'Etiquetada al vender', v_ub
        from generate_series(1, v_nuevas)
        returning id)
      select v_ids || coalesce(array_agg(id), '{}') into v_ids from nuevas;
    end if;

    update cp_unidades set estado = 'vendida', fecha_venta = v_fecha, cliente_folio = v_cliente, precio_venta = v_precio, venta_id = v_venta
     where id = any(v_ids);
    v_todas := v_todas || v_ids;
  end loop;

  return jsonb_build_object(
    'ventas', coalesce((select jsonb_agg(to_jsonb(v) order by v.id) from cp_ventas v where v.id = any(v_ventas)), '[]'),
    'unidades', coalesce((select jsonb_agg(to_jsonb(u) order by u.id) from cp_unidades u where u.id = any(v_todas)), '[]'));
end $$;
revoke execute on function public.cp_registrar_salida(jsonb) from public, anon;
grant execute on function public.cp_registrar_salida(jsonb) to authenticated;


drop function if exists public.cp_recibir_traspaso(bigint, jsonb, text);

create or replace function public.cp_crear_traspaso(p jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare
  v_id bigint; v_folio text; x jsonb; v_sku text; v_cant numeric; v_item bigint; v_ids bigint[]; v_malas text; v_princ bigint;
  v_origen bigint := (p->>'origen_id')::bigint; v_destino bigint := (p->>'destino_id')::bigint;
begin
  if not public.cp_es_dueno() then raise exception 'Sin permiso'; end if;
  if v_origen is null or v_destino is null then raise exception 'Elige de dónde sale y a dónde llega'; end if;
  if v_origen = v_destino then raise exception 'El origen y el destino son la misma ubicación'; end if;
  if not exists (select 1 from cp_ubicaciones where id = v_origen) then raise exception 'La ubicación de origen no existe'; end if;
  if not exists (select 1 from cp_ubicaciones where id = v_destino and activa) then raise exception 'La ubicación de destino no existe o está desactivada'; end if;
  if jsonb_typeof(p->'items') is distinct from 'array' or jsonb_array_length(p->'items') = 0 then raise exception 'El traspaso no tiene productos'; end if;
  select id into v_princ from cp_ubicaciones where principal;

  v_folio := 'TRP-' || lpad(nextval('public.cp_traspasos_seq')::text, 4, '0');
  insert into cp_traspasos (folio, fecha, origen_id, destino_id, nota)
  values (v_folio, coalesce(nullif(p->>'fecha', '')::date, current_date), v_origen, v_destino, nullif(trim(p->>'nota'), ''))
  returning id into v_id;
  perform set_config('cp.doc', v_folio, true);
  perform set_config('cp.desde', public.cp_ub_nombre(v_origen), true);
  perform set_config('cp.hacia', public.cp_ub_nombre(v_destino), true);

  for x in select i from jsonb_array_elements(p->'items') i loop
    v_sku := x->>'sku'; v_cant := (x->>'cantidad')::numeric;
    if not exists (select 1 from cp_productos where sku = v_sku) then raise exception 'El producto % no existe', v_sku; end if;
    if v_cant is null or v_cant <= 0 then raise exception 'Cantidad inválida en %', v_sku; end if;
    insert into cp_traspaso_items (traspaso_id, sku, cantidad, costo_unit, precio_unit)
    values (v_id, v_sku, v_cant, nullif(x->>'costo_unit', '')::numeric, nullif(x->>'precio_unit', '')::numeric)
    returning id into v_item;

    -- Botellas con código que viajan en este renglón (opcional)
    v_ids := coalesce((select array_agg(distinct (e)::bigint) from jsonb_array_elements_text(coalesce(x->'unidades', '[]')) e), '{}');
    if cardinality(v_ids) > v_cant then raise exception 'Hay más botellas con código (%) que cantidad enviada (%) de %', cardinality(v_ids), v_cant, v_sku; end if;
    if cardinality(v_ids) > 0 then
      perform 1 from cp_unidades where id = any(v_ids) for update;
      if (select count(*) from cp_unidades where id = any(v_ids)) <> cardinality(v_ids) then raise exception 'Alguna botella escaneada ya no existe'; end if;
      select string_agg(serie || ' (' || estado || ')', ', ') into v_malas from cp_unidades where id = any(v_ids) and (sku <> v_sku or estado <> 'en_almacen');
      if v_malas is not null then raise exception 'Estas botellas no se pueden enviar: %', v_malas; end if;
      select string_agg(serie || ' (está en ' || public.cp_ub_nombre(ubicacion_id) || ')', ', ') into v_malas from cp_unidades where id = any(v_ids) and coalesce(ubicacion_id, v_princ) <> v_origen;
      if v_malas is not null then raise exception 'Estas botellas no están en %: %', public.cp_ub_nombre(v_origen), v_malas; end if;
      insert into cp_traspaso_unidades (traspaso_id, item_id, unidad_id) select v_id, v_item, unnest(v_ids);
      update cp_unidades set estado = 'en_transito' where id = any(v_ids);
    end if;
  end loop;
  perform set_config('cp.doc', '', true); perform set_config('cp.desde', '', true); perform set_config('cp.hacia', '', true);

  if coalesce((p->>'recibir_ya')::boolean, false) then
    perform public.cp_recibir_traspaso(v_id, null, null, null);
  end if;
  return public.cp_traspaso_json(v_id);
end $$;

-- p_recibidas = [ { item_id, cantidad } ]: cuántas botellas llegaron por renglón (por omisión, todas menos las con código que no se escanearon).
-- p_unidades_recibidas: botellas con código que se escanearon al llegar; las que no, quedan EXTRAVIADAS (estado propio, con su historial).
-- Sin p_unidades_recibidas se entiende que todas las botellas con código llegaron.
create or replace function public.cp_recibir_traspaso(p_id bigint, p_recibidas jsonb default null, p_nota text default null, p_unidades_recibidas bigint[] default null)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare
  t cp_traspasos; i cp_traspaso_items; v_rec numeric; v_dado jsonb; v_todas bigint[]; v_llegaron bigint[]; v_faltan bigint[]; v_cod int; v_cod_ok int;
begin
  if not public.cp_es_dueno() then raise exception 'Sin permiso'; end if;
  select * into t from cp_traspasos where id = p_id for update;
  if not found then raise exception 'El traspaso no existe'; end if;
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

create or replace function public.cp_cancelar_traspaso(p_id bigint, p_motivo text default null)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare t cp_traspasos;
begin
  if not public.cp_es_dueno() then raise exception 'Sin permiso'; end if;
  select * into t from cp_traspasos where id = p_id for update;
  if not found then raise exception 'El traspaso no existe'; end if;
  if t.estatus <> 'En tránsito' then raise exception 'Solo se puede cancelar un traspaso en tránsito (este está %)', lower(t.estatus); end if;
  perform set_config('cp.doc', t.folio, true);
  perform set_config('cp.desde', public.cp_ub_nombre(t.destino_id), true);
  perform set_config('cp.hacia', public.cp_ub_nombre(t.origen_id), true);
  perform set_config('cp.tipo_tr', 'cancelado', true);
  perform set_config('cp.motivo', coalesce(nullif(trim(p_motivo), ''), 'Traspaso cancelado'), true);
  update cp_unidades set estado = 'en_almacen' where id in (select unidad_id from cp_traspaso_unidades where traspaso_id = p_id) and estado = 'en_transito';
  perform set_config('cp.doc', '', true); perform set_config('cp.desde', '', true); perform set_config('cp.hacia', '', true);
  perform set_config('cp.tipo_tr', '', true); perform set_config('cp.motivo', '', true);
  update cp_traspasos set estatus = 'Cancelado', nota_recibo = nullif(trim(p_motivo), '') where id = p_id;
  return public.cp_traspaso_json(p_id);
end $$;

-- Deshace una merma, una muestra o un extravío: la botella vuelve al almacén (a su ubicación) y se anota un ajuste de +1.
create or replace function public.cp_regresar_botella(p_unidad bigint, p_motivo text default null)
returns public.cp_unidades language plpgsql security definer set search_path to 'public' as $$
declare u public.cp_unidades; v_antes text;
begin
  if not public.cp_es_dueno() then raise exception 'Sin permiso'; end if;
  select * into u from cp_unidades where id = p_unidad for update;
  if not found then raise exception 'La botella no existe'; end if;
  if u.estado not in ('merma', 'muestra', 'extraviada') then raise exception 'La botella % no está dada de baja (está %)', u.serie, u.estado; end if;
  v_antes := u.estado;
  perform set_config('cp.motivo', trim(coalesce(p_motivo, '')), true);
  update cp_unidades set estado = 'en_almacen' where id = p_unidad returning * into u;
  insert into cp_ajustes (fecha, sku, cantidad, tipo, motivo, lote, ubicacion_id)
  values (current_date, u.sku, 1, 'correccion', coalesce(nullif(trim(p_motivo), ''), 'Botella regresada al almacén') || ' (estaba como ' || v_antes || ')', u.serie, u.ubicacion_id);
  perform set_config('cp.motivo', '', true);
  return u;
end $$;

revoke execute on function public.cp_crear_traspaso(jsonb) from public, anon;
grant execute on function public.cp_crear_traspaso(jsonb) to authenticated;
revoke execute on function public.cp_recibir_traspaso(bigint, jsonb, text, bigint[]) from public, anon;
grant execute on function public.cp_recibir_traspaso(bigint, jsonb, text, bigint[]) to authenticated;
revoke execute on function public.cp_cancelar_traspaso(bigint, text) from public, anon;
grant execute on function public.cp_cancelar_traspaso(bigint, text) to authenticated;
revoke execute on function public.cp_regresar_botella(bigint, text) from public, anon;
grant execute on function public.cp_regresar_botella(bigint, text) to authenticated;


create or replace function public.cp_reemplazar_todo(p jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare cot jsonb; v_cot bigint; v_agregadas int := 0; v_movs int := 0; v_series text[] := '{}'; v_huerfanas int;
  v_cod_prev jsonb; v_aju_prev jsonb; v_perdidos int := 0; v_tr_prev jsonb; v_tu_prev jsonb; tr jsonb;
begin
  if not public.cp_es_dueno() then raise exception 'Sin permiso'; end if;
  perform set_config('cp.restaurando', 'on', true);
  -- Respaldos viejos sin hojas de códigos o ajustes: se conservan los actuales (se guardan aquí y se vuelven a poner)
  if not p ? 'codigos' then v_cod_prev := (select coalesce(jsonb_agg(to_jsonb(c)), '[]') from cp_codigos c); end if;
  if not p ? 'ajustes' then v_aju_prev := (select coalesce(jsonb_agg(to_jsonb(a)), '[]') from cp_ajustes a); end if;

  -- Traspasos: si el respaldo no los trae (respaldos viejos) se conservan los actuales
  if not p ? 'traspasos' then
    v_tr_prev := (select coalesce(jsonb_agg(to_jsonb(t0) || jsonb_build_object('items', (select coalesce(jsonb_agg(to_jsonb(i0)), '[]') from cp_traspaso_items i0 where i0.traspaso_id = t0.id))), '[]') from cp_traspasos t0);
  end if;
  -- Las ubicaciones nunca se borran: solo se agregan las que falten (por nombre)
  insert into cp_ubicaciones (nombre, activa, orden)
  select trim(x->>'nombre'), coalesce((x->>'activa')::boolean, true), coalesce((x->>'orden')::int, 0)
  from jsonb_array_elements(coalesce(p->'ubicaciones', '[]')) x
  where nullif(trim(x->>'nombre'), '') is not null and not exists (select 1 from cp_ubicaciones u where lower(trim(u.nombre)) = lower(trim(x->>'nombre')));
  -- Vínculos botella-traspaso: se guardan por folio y código para volver a ligarlos al final
  v_tu_prev := (select coalesce(jsonb_agg(jsonb_build_object('folio', t0.folio, 'serie', u0.serie, 'sku', i0.sku, 'recibida', l0.recibida)), '[]')
    from cp_traspaso_unidades l0 join cp_traspasos t0 on t0.id = l0.traspaso_id join cp_traspaso_items i0 on i0.id = l0.item_id join cp_unidades u0 on u0.id = l0.unidad_id);
  delete from cp_traspaso_items where true;
  delete from cp_traspasos where true;
  delete from cp_cotizacion_items where true;
  delete from cp_cotizaciones where true;
  delete from cp_lista_precios where true;
  delete from cp_ventas where true;
  delete from cp_compras where true;
  delete from cp_historial where true;
  delete from cp_cargas where true;
  delete from cp_codigos where true;
  delete from cp_ajustes where true;
  delete from cp_productos where true;  -- después de códigos y ajustes (tienen llave hacia productos)
  delete from cp_palabras_categoria where true;
  delete from cp_categorias where true;
  delete from cp_ieps_tramos where true;

  if p ? 'config' then
    update cp_config c set
      iva_tasa = coalesce((p->'config'->>'iva_tasa')::numeric, c.iva_tasa),
      sumar_iva = coalesce((p->'config'->>'sumar_iva')::boolean, c.sumar_iva),
      sumar_ieps = coalesce((p->'config'->>'sumar_ieps')::boolean, c.sumar_ieps),
      margen = coalesce((p->'config'->>'margen')::numeric, c.margen),
      tolerancia = coalesce((p->'config'->>'tolerancia')::numeric, c.tolerancia),
      alerta_salto = coalesce((p->'config'->>'alerta_salto')::numeric, c.alerta_salto),
      dias_promedio = coalesce((p->'config'->>'dias_promedio')::int, c.dias_promedio),
      umbral_comprar = coalesce((p->'config'->>'umbral_comprar')::numeric, c.umbral_comprar),
      umbral_caro = coalesce((p->'config'->>'umbral_caro')::numeric, c.umbral_caro),
      min_registros = coalesce((p->'config'->>'min_registros')::int, c.min_registros),
      empresa = coalesce(p->'config'->>'empresa', c.empresa),
      subtitulo = coalesce(p->'config'->>'subtitulo', c.subtitulo),
      atiende = coalesce(p->'config'->>'atiende', c.atiende),
      cot_vigencia_dias = coalesce((p->'config'->>'cot_vigencia_dias')::int, c.cot_vigencia_dias),
      cot_sumar_iva = coalesce((p->'config'->>'cot_sumar_iva')::boolean, c.cot_sumar_iva),
      cot_folio_prefijo = coalesce(p->'config'->>'cot_folio_prefijo', c.cot_folio_prefijo),
      cot_folio_siguiente = coalesce((p->'config'->>'cot_folio_siguiente')::int, c.cot_folio_siguiente),
      cot_folio_digitos = coalesce((p->'config'->>'cot_folio_digitos')::int, c.cot_folio_digitos),
      cot_notas = coalesce(p->'config'->>'cot_notas', c.cot_notas),
      cod_cuenta = coalesce(nullif(p->'config'->>'cod_cuenta', ''), c.cod_cuenta),
      cod_sitio = coalesce(nullif(p->'config'->>'cod_sitio', ''), c.cod_sitio),
      actualizado = now()
    where id = 1;
  end if;

  insert into cp_ieps_tramos (grado_desde, tasa, rango)
  select (x->>'grado_desde')::numeric, (x->>'tasa')::numeric, coalesce(x->>'rango','') from jsonb_array_elements(coalesce(p->'ieps_tramos','[]')) x;
  insert into cp_categorias (nombre, orden)
  select x->>'nombre', coalesce((x->>'orden')::int,0) from jsonb_array_elements(coalesce(p->'categorias','[]')) x;
  insert into cp_palabras_categoria (palabra, categoria, orden)
  select x->>'palabra', x->>'categoria', coalesce((x->>'orden')::int,0) from jsonb_array_elements(coalesce(p->'palabras_categoria','[]')) x;

  insert into cp_productos (sku, producto, categoria, marca, presentacion_ml, grado_alc, precio_ref_con_iva, fecha_ref, stock_min, stock_max, notas, codigo_proveedor, palabra_distintiva)
  select x->>'sku', x->>'producto', coalesce(nullif(x->>'categoria',''),'Otro'), nullif(x->>'marca',''),
    nullif(x->>'presentacion_ml','')::numeric, nullif(x->>'grado_alc','')::numeric, nullif(x->>'precio_ref_con_iva','')::numeric,
    nullif(x->>'fecha_ref','')::date, nullif(x->>'stock_min','')::numeric, nullif(x->>'stock_max','')::numeric,
    nullif(x->>'notas',''), nullif(x->>'codigo_proveedor',''), nullif(x->>'palabra_distintiva','')
  from jsonb_array_elements(coalesce(p->'productos','[]')) with ordinality as t(x, n) order by n;

  insert into cp_historial (fecha, sku, precio)
  select (x->>'fecha')::date, x->>'sku', (x->>'precio')::numeric from jsonb_array_elements(coalesce(p->'historial','[]')) x
  on conflict (sku, fecha) do nothing;

  insert into cp_compras (fecha, sku, cantidad, precio_lista, proveedor_factura, estatus, ubicacion_id)
  select (x->>'fecha')::date, x->>'sku', (x->>'cantidad')::numeric, (x->>'precio_lista')::numeric, nullif(x->>'proveedor_factura',''), coalesce(nullif(x->>'estatus',''),'Recibido'),
    (select u.id from cp_ubicaciones u where lower(trim(u.nombre)) = lower(trim(x->>'ubicacion')))
  from jsonb_array_elements(coalesce(p->'compras','[]')) with ordinality as t(x, n) order by n;

  -- Ventas: se conserva su número (id) cuando el respaldo lo trae, para que las botellas sigan ligadas a su venta
  insert into cp_ventas (id, fecha, sku, cantidad, precio_unit, cliente_folio, ubicacion_id) overriding system value
  select coalesce(nullif(x->>'id','')::bigint, nextval(pg_get_serial_sequence('public.cp_ventas', 'id'))),
    (x->>'fecha')::date, x->>'sku', (x->>'cantidad')::numeric, (x->>'precio_unit')::numeric, nullif(x->>'cliente_folio',''),
    (select u.id from cp_ubicaciones u where lower(trim(u.nombre)) = lower(trim(x->>'ubicacion')))
  from jsonb_array_elements(coalesce(p->'ventas','[]')) with ordinality as t(x, n) order by n;
  -- el contador de ventas nunca retrocede (así una venta nueva no reutiliza el número de otra)
  perform setval(pg_get_serial_sequence('public.cp_ventas', 'id'),
    greatest((select coalesce(max(id), 1) from cp_ventas), (select last_value from cp_ventas_id_seq)), true);

  insert into cp_lista_precios (grupo, descripcion, tipo, precio_sin_iva, precio_con_iva, sku, enlace)
  select nullif(x->>'grupo',''), x->>'descripcion', nullif(x->>'tipo',''), nullif(x->>'precio_sin_iva','')::numeric, nullif(x->>'precio_con_iva','')::numeric,
    nullif(x->>'sku',''), nullif(x->>'enlace','')
  from jsonb_array_elements(coalesce(p->'lista_precios','[]')) with ordinality as t(x, n) order by n;

  if p ? 'codigos' then
    insert into cp_codigos (sku, codigo, tipo, unidades)
    select x->>'sku', x->>'codigo', coalesce(nullif(x->>'tipo',''),'botella'), coalesce(nullif(x->>'unidades','')::numeric,1) from jsonb_array_elements(p->'codigos') x;
  end if;
  if p ? 'ajustes' then
    insert into cp_ajustes (fecha, sku, cantidad, tipo, motivo, lote, ubicacion_id)
    select (x->>'fecha')::date, x->>'sku', (x->>'cantidad')::numeric, x->>'tipo', nullif(x->>'motivo',''), nullif(x->>'lote',''),
      (select u.id from cp_ubicaciones u where lower(trim(u.nombre)) = lower(trim(x->>'ubicacion'))) from jsonb_array_elements(p->'ajustes') x;
  end if;
  if v_cod_prev is not null then
    insert into cp_codigos (sku, codigo, tipo, unidades)
    select x->>'sku', x->>'codigo', x->>'tipo', (x->>'unidades')::numeric from jsonb_array_elements(v_cod_prev) x
    where exists (select 1 from cp_productos pr where pr.sku = x->>'sku');
    v_perdidos := v_perdidos + jsonb_array_length(v_cod_prev) - (select count(*) from cp_codigos);
  end if;
  if v_aju_prev is not null then
    insert into cp_ajustes (fecha, sku, cantidad, tipo, motivo, lote, ubicacion_id)
    select (x->>'fecha')::date, x->>'sku', (x->>'cantidad')::numeric, x->>'tipo', x->>'motivo', x->>'lote', nullif(x->>'ubicacion_id','')::bigint from jsonb_array_elements(v_aju_prev) x
    where exists (select 1 from cp_productos pr where pr.sku = x->>'sku');
    v_perdidos := v_perdidos + jsonb_array_length(v_aju_prev) - (select count(*) from cp_ajustes);
  end if;

  -- Traspasos con sus renglones. Del respaldo: ubicaciones por nombre. Los conservados ya traen sus ids.
  if p ? 'traspasos' then
    for tr in select x from jsonb_array_elements(p->'traspasos') x loop
      declare v_t bigint; v_o bigint; v_d bigint;
      begin
        select u.id into v_o from cp_ubicaciones u where lower(trim(u.nombre)) = lower(trim(tr->>'origen'));
        select u.id into v_d from cp_ubicaciones u where lower(trim(u.nombre)) = lower(trim(tr->>'destino'));
        if v_o is null or v_d is null or v_o = v_d then continue; end if;
        insert into cp_traspasos (folio, fecha, origen_id, destino_id, estatus, nota, fecha_recibido, nota_recibo)
        values (tr->>'folio', coalesce(nullif(tr->>'fecha','')::date, current_date), v_o, v_d, coalesce(nullif(tr->>'estatus',''), 'En tránsito'),
          nullif(tr->>'nota',''), nullif(tr->>'fecha_recibido','')::date, nullif(tr->>'nota_recibo','')) returning id into v_t;
        insert into cp_traspaso_items (traspaso_id, sku, cantidad, cantidad_recibida, costo_unit, precio_unit)
        select v_t, i->>'sku', (i->>'cantidad')::numeric, nullif(i->>'cantidad_recibida','')::numeric, nullif(i->>'costo_unit','')::numeric, nullif(i->>'precio_unit','')::numeric
        from jsonb_array_elements(coalesce(tr->'items','[]')) i where exists (select 1 from cp_productos pr where pr.sku = i->>'sku');
      end;
    end loop;
  elsif v_tr_prev is not null then
    for tr in select x from jsonb_array_elements(v_tr_prev) x loop
      declare v_t bigint;
      begin
        insert into cp_traspasos (folio, fecha, origen_id, destino_id, estatus, nota, fecha_recibido, nota_recibo)
        values (tr->>'folio', coalesce(nullif(tr->>'fecha','')::date, current_date), (tr->>'origen_id')::bigint, (tr->>'destino_id')::bigint, coalesce(nullif(tr->>'estatus',''), 'En tránsito'),
          nullif(tr->>'nota',''), nullif(tr->>'fecha_recibido','')::date, nullif(tr->>'nota_recibo','')) returning id into v_t;
        insert into cp_traspaso_items (traspaso_id, sku, cantidad, cantidad_recibida, costo_unit, precio_unit)
        select v_t, i->>'sku', (i->>'cantidad')::numeric, nullif(i->>'cantidad_recibida','')::numeric, nullif(i->>'costo_unit','')::numeric, nullif(i->>'precio_unit','')::numeric
        from jsonb_array_elements(coalesce(tr->'items','[]')) i where exists (select 1 from cp_productos pr where pr.sku = i->>'sku');
      end;
    end loop;
  end if;
  -- El consecutivo de traspasos nunca retrocede
  perform setval('public.cp_traspasos_seq', greatest((select last_value from cp_traspasos_seq),
    coalesce((select max(substr(folio, 5)::bigint) from cp_traspasos where folio ~ '^TRP-[0-9]+$'), 1)), true);

  for cot in select x from jsonb_array_elements(coalesce(p->'cotizaciones','[]')) x loop
    insert into cp_cotizaciones (folio, fecha, cliente, contacto, entrega, forma_pago, vigencia_dias, sumar_iva, iva_tasa, notas)
    values (cot->>'folio', (cot->>'fecha')::date, cot->>'cliente', cot->>'contacto', cot->>'entrega', cot->>'forma_pago',
      coalesce((cot->>'vigencia_dias')::int,3), coalesce((cot->>'sumar_iva')::boolean,true), coalesce((cot->>'iva_tasa')::numeric,0.16), cot->>'notas')
    returning id into v_cot;
    insert into cp_cotizacion_items (cotizacion_id, orden, sku, producto, marca, cantidad, precio_unit, descuento, precio_manual)
    select v_cot, coalesce((i->>'orden')::int,0), nullif(i->>'sku',''), i->>'producto', i->>'marca', (i->>'cantidad')::numeric,
      (i->>'precio_unit')::numeric, coalesce((i->>'descuento')::numeric,0), coalesce((i->>'precio_manual')::boolean,false)
    from jsonb_array_elements(coalesce(cot->'items','[]')) i;
  end loop;

  -- Botellas con código: nunca se borran. Solo se agregan las del respaldo cuyo código no existe ya, con su bitácora.
  if p ? 'botellas' then
    with nuevas as (
      insert into cp_unidades (serie, sku, estado, fecha_alta, folio_compra, lote, impresa, fecha_venta, cliente_folio, precio_venta, venta_id, nota, creado, ubicacion_id)
      select x->>'serie', x->>'sku', coalesce(nullif(x->>'estado',''), 'en_almacen'), coalesce(nullif(x->>'fecha_alta','')::date, current_date),
        nullif(x->>'folio_compra',''), nullif(x->>'lote',''), coalesce((x->>'impresa')::boolean, false), nullif(x->>'fecha_venta','')::date,
        nullif(x->>'cliente_folio',''), nullif(x->>'precio_venta','')::numeric, nullif(x->>'venta_id','')::bigint, nullif(x->>'nota',''),
        coalesce(nullif(x->>'creado','')::timestamptz, now()),
        (select u.id from cp_ubicaciones u where lower(trim(u.nombre)) = lower(trim(x->>'ubicacion')))
      from jsonb_array_elements(p->'botellas') x
      where nullif(x->>'serie','') is not null and not exists (select 1 from cp_unidades u where u.serie = x->>'serie')
      on conflict (serie) do nothing
      returning serie)
    select coalesce(array_agg(serie), '{}') into v_series from nuevas;
    v_agregadas := cardinality(v_series);

    if p ? 'bitacora_botellas' and v_agregadas > 0 then
      insert into cp_unidad_movs (unidad_id, serie, sku, tipo, fecha, creado, usuario, desde, hacia, documento, venta_id, cliente, precio, peso_g, evidencia_url, nota)
      select u.id, x->>'serie', coalesce(nullif(x->>'sku',''), u.sku), x->>'tipo', coalesce(nullif(x->>'fecha','')::date, current_date),
        coalesce(nullif(x->>'creado','')::timestamptz, now()), nullif(x->>'usuario','')::uuid, nullif(x->>'desde',''), nullif(x->>'hacia',''),
        nullif(x->>'documento',''), nullif(x->>'venta_id','')::bigint, nullif(x->>'cliente',''), nullif(x->>'precio','')::numeric,
        nullif(x->>'peso_g','')::numeric, nullif(x->>'evidencia_url',''), nullif(x->>'nota','')
      from jsonb_array_elements(p->'bitacora_botellas') with ordinality as t(x, n)
      join cp_unidades u on u.serie = x->>'serie'
      where x->>'serie' = any(v_series)
      order by n;
      get diagnostics v_movs = row_count;
    end if;
    -- Botellas agregadas sin ninguna anotación en el respaldo: al menos su alta
    insert into cp_unidad_movs (unidad_id, serie, sku, tipo, fecha, creado, hacia, documento, nota)
    select u.id, u.serie, u.sku, 'alta', u.fecha_alta, u.creado, (select cod_sitio from cp_config where id = 1), u.folio_compra, 'Restaurada de un respaldo'
    from cp_unidades u where u.serie = any(v_series) and not exists (select 1 from cp_unidad_movs m where m.unidad_id = u.id);
  end if;
  -- Botellas que viajan en traspasos: se vuelven a ligar (las guardadas y las del respaldo), por folio y código
  insert into cp_traspaso_unidades (traspaso_id, item_id, unidad_id, recibida)
  select t.id, i.id, u.id, nullif(x->>'recibida', '')::boolean
  from jsonb_array_elements(v_tu_prev || coalesce(p->'traspaso_unidades', '[]')) x
  join cp_traspasos t on t.folio = x->>'folio'
  join cp_unidades u on u.serie = x->>'serie'
  join lateral (select id from cp_traspaso_items where traspaso_id = t.id and sku = x->>'sku' order by id limit 1) i on true
  on conflict (traspaso_id, unidad_id) do nothing;
  -- El consecutivo de códigos nunca retrocede
  perform setval('public.cp_unidades_seq', greatest((select last_value from cp_unidades_seq),
    coalesce((select max(substr(serie, 7, 9)::bigint) from cp_unidades where serie ~ '^[0-9]{16}$'), 1)), true);

  select count(*) into v_huerfanas from cp_unidades u where u.estado = 'vendida' and u.venta_id is not null
    and not exists (select 1 from cp_ventas v where v.id = u.venta_id);
  perform set_config('cp.restaurando', 'off', true);

  return jsonb_build_object(
    'productos', (select count(*) from cp_productos), 'historial', (select count(*) from cp_historial),
    'compras', (select count(*) from cp_compras), 'ventas', (select count(*) from cp_ventas),
    'lista_precios', (select count(*) from cp_lista_precios), 'cotizaciones', (select count(*) from cp_cotizaciones),
    'botellas_agregadas', v_agregadas, 'anotaciones_agregadas', v_movs,
    'traspasos', (select count(*) from cp_traspasos), 'botellas_total', (select count(*) from cp_unidades), 'botellas_sin_venta', v_huerfanas,
    'codigos_ajustes_perdidos', v_perdidos);
end $$;
revoke execute on function public.cp_reemplazar_todo(jsonb) from public, anon;
grant execute on function public.cp_reemplazar_todo(jsonb) to authenticated;

