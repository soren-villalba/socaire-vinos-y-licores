-- Paso A4 (2026-11-10):
--  1. Deshacer la venta de UNA botella (cp_deshacer_venta_botella): regresa al almacén y la venta baja en 1 botella.
--  2. Merma o muestra de UNA botella (cp_baja_botella): la botella cambia de estado y se registra el ajuste de existencia.
--  3. Si se borra una venta completa en Ventas, sus botellas regresan solas al almacén (con anotación en la bitácora).
--     No se puede bajar la cantidad de una venta por debajo de las botellas con código que tiene, ni cambiarle el producto.
--  4. Restaurar respaldo (cp_reemplazar_todo): conserva el número de cada venta (para que las botellas sigan ligadas a ella),
--     y las botellas con código y su bitácora NUNCA se borran: solo se agregan las del respaldo que falten.
--     Si el respaldo no trae hojas de códigos o ajustes (respaldos viejos), se conservan los actuales
--     (antes fallaba por la llave de ajustes→productos y borraba los códigos en cascada).
-- Respaldo de lo anterior: _respaldos/base_pre-A4_2026-11-10.sql
-- Variables de sesión (solo dentro de la operación): cp.restaurando = 'on' apaga las anotaciones automáticas durante una
-- restauración; cp.motivo lleva el motivo escrito por el usuario a la anotación.

-- ---------- Bitácora automática: respeta restauración y motivo ----------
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
    else
      insert into public.cp_unidad_movs (unidad_id, serie, sku, tipo, nota)
      values (new.id, new.serie, new.sku, 'correccion', concat_ws('; ', 'Estado cambiado de ' || old.estado || ' a ' || new.estado, v_motivo));
    end if;
  end if;
  return new;
end $$;
revoke execute on function public.cp_unidades_bitacora() from public, anon, authenticated;

-- ---------- Ventas con botellas: borrar una venta regresa sus botellas; no se puede dejar con menos de las que tiene ----------
create or replace function public.cp_ventas_botellas()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare v_n int;
begin
  if current_setting('cp.restaurando', true) = 'on' then return coalesce(new, old); end if;
  if tg_op = 'DELETE' then
    if exists (select 1 from cp_unidades where venta_id = old.id and estado = 'vendida') then
      perform set_config('cp.motivo', coalesce(nullif(current_setting('cp.motivo', true), ''), 'Se borró la venta ' || old.id || ' en Ventas'), true);
      update cp_unidades set estado = 'en_almacen', fecha_venta = null, cliente_folio = null, precio_venta = null, venta_id = null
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
drop trigger if exists cp_ventas_botellas_upd on public.cp_ventas;
create trigger cp_ventas_botellas_upd before update on public.cp_ventas for each row execute function public.cp_ventas_botellas();
drop trigger if exists cp_ventas_botellas_del on public.cp_ventas;
create trigger cp_ventas_botellas_del after delete on public.cp_ventas for each row execute function public.cp_ventas_botellas();

-- ---------- Deshacer la venta de una botella ----------
create or replace function public.cp_deshacer_venta_botella(p_unidad bigint, p_motivo text default null)
returns public.cp_unidades language plpgsql security definer set search_path to 'public' as $$
declare u public.cp_unidades; v public.cp_ventas; v_venta bigint;
begin
  if not public.cp_es_dueno() then raise exception 'Sin permiso'; end if;
  select * into u from cp_unidades where id = p_unidad for update;
  if not found then raise exception 'La botella no existe'; end if;
  if u.estado <> 'vendida' then raise exception 'La botella % no está vendida (está %)', u.serie, u.estado; end if;
  v_venta := u.venta_id;
  perform set_config('cp.motivo', coalesce(nullif(trim(p_motivo), ''), 'Venta deshecha'), true);
  update cp_unidades set estado = 'en_almacen', fecha_venta = null, cliente_folio = null, precio_venta = null, venta_id = null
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

-- ---------- Merma o muestra de una botella ----------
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
  insert into cp_ajustes (fecha, sku, cantidad, tipo, motivo, lote)
  values (current_date, u.sku, -1, p_tipo, coalesce(nullif(trim(p_motivo), ''), initcap(p_tipo) || ' de botella'), u.serie);
  perform set_config('cp.motivo', '', true);
  return u;
end $$;
revoke execute on function public.cp_baja_botella(bigint, text, text) from public, anon;
grant execute on function public.cp_baja_botella(bigint, text, text) to authenticated;

-- ---------- Restaurar respaldo ----------
create or replace function public.cp_reemplazar_todo(p jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare cot jsonb; v_cot bigint; v_agregadas int := 0; v_movs int := 0; v_series text[] := '{}'; v_huerfanas int;
  v_cod_prev jsonb; v_aju_prev jsonb; v_perdidos int := 0;
begin
  if not public.cp_es_dueno() then raise exception 'Sin permiso'; end if;
  perform set_config('cp.restaurando', 'on', true);
  -- Respaldos viejos sin hojas de códigos o ajustes: se conservan los actuales (se guardan aquí y se vuelven a poner)
  if not p ? 'codigos' then v_cod_prev := (select coalesce(jsonb_agg(to_jsonb(c)), '[]') from cp_codigos c); end if;
  if not p ? 'ajustes' then v_aju_prev := (select coalesce(jsonb_agg(to_jsonb(a)), '[]') from cp_ajustes a); end if;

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

  insert into cp_compras (fecha, sku, cantidad, precio_lista, proveedor_factura, estatus)
  select (x->>'fecha')::date, x->>'sku', (x->>'cantidad')::numeric, (x->>'precio_lista')::numeric, nullif(x->>'proveedor_factura',''), coalesce(nullif(x->>'estatus',''),'Recibido')
  from jsonb_array_elements(coalesce(p->'compras','[]')) with ordinality as t(x, n) order by n;

  -- Ventas: se conserva su número (id) cuando el respaldo lo trae, para que las botellas sigan ligadas a su venta
  insert into cp_ventas (id, fecha, sku, cantidad, precio_unit, cliente_folio) overriding system value
  select coalesce(nullif(x->>'id','')::bigint, nextval(pg_get_serial_sequence('public.cp_ventas', 'id'))),
    (x->>'fecha')::date, x->>'sku', (x->>'cantidad')::numeric, (x->>'precio_unit')::numeric, nullif(x->>'cliente_folio','')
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
    insert into cp_ajustes (fecha, sku, cantidad, tipo, motivo, lote)
    select (x->>'fecha')::date, x->>'sku', (x->>'cantidad')::numeric, x->>'tipo', nullif(x->>'motivo',''), nullif(x->>'lote','') from jsonb_array_elements(p->'ajustes') x;
  end if;
  if v_cod_prev is not null then
    insert into cp_codigos (sku, codigo, tipo, unidades)
    select x->>'sku', x->>'codigo', x->>'tipo', (x->>'unidades')::numeric from jsonb_array_elements(v_cod_prev) x
    where exists (select 1 from cp_productos pr where pr.sku = x->>'sku');
    v_perdidos := v_perdidos + jsonb_array_length(v_cod_prev) - (select count(*) from cp_codigos);
  end if;
  if v_aju_prev is not null then
    insert into cp_ajustes (fecha, sku, cantidad, tipo, motivo, lote)
    select (x->>'fecha')::date, x->>'sku', (x->>'cantidad')::numeric, x->>'tipo', x->>'motivo', x->>'lote' from jsonb_array_elements(v_aju_prev) x
    where exists (select 1 from cp_productos pr where pr.sku = x->>'sku');
    v_perdidos := v_perdidos + jsonb_array_length(v_aju_prev) - (select count(*) from cp_ajustes);
  end if;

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
      insert into cp_unidades (serie, sku, estado, fecha_alta, folio_compra, lote, impresa, fecha_venta, cliente_folio, precio_venta, venta_id, nota, creado)
      select x->>'serie', x->>'sku', coalesce(nullif(x->>'estado',''), 'en_almacen'), coalesce(nullif(x->>'fecha_alta','')::date, current_date),
        nullif(x->>'folio_compra',''), nullif(x->>'lote',''), coalesce((x->>'impresa')::boolean, false), nullif(x->>'fecha_venta','')::date,
        nullif(x->>'cliente_folio',''), nullif(x->>'precio_venta','')::numeric, nullif(x->>'venta_id','')::bigint, nullif(x->>'nota',''),
        coalesce(nullif(x->>'creado','')::timestamptz, now())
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
    'botellas_total', (select count(*) from cp_unidades), 'botellas_sin_venta', v_huerfanas,
    'codigos_ajustes_perdidos', v_perdidos);
end $$;
revoke execute on function public.cp_reemplazar_todo(jsonb) from public, anon;
grant execute on function public.cp_reemplazar_todo(jsonb) to authenticated;
