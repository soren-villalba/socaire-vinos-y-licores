-- Traspasos entre sucursales. Parte 2: cp_registrar_salida acepta la ubicación de donde sale la venta, y
-- cp_reemplazar_todo (restaurar respaldo) conserva ubicaciones y traspasos. Las ubicaciones nunca se borran al restaurar.
-- Respaldos viejos (sin hoja de ubicaciones/traspasos): todo lo existente se queda como estaba; sin ubicación = principal.

create or replace function public.cp_registrar_salida(p jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare
  r jsonb; v_sku text; v_cant numeric; v_precio numeric; v_ids bigint[]; v_venta bigint; v_n int; v_nuevas int;
  v_fecha date := coalesce(nullif(p->>'fecha','')::date, current_date);
  v_cliente text := nullif(trim(p->>'cliente'), '');
  v_etiquetar boolean := coalesce((p->>'etiquetar')::boolean, false);
  v_ventas bigint[] := '{}'; v_todas bigint[] := '{}'; v_total_nuevas int := 0; v_malas text;
  v_ub bigint := nullif(p->>'ubicacion_id', '')::bigint;
begin
  if not public.cp_es_dueno() then raise exception 'Sin permiso'; end if;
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

    insert into cp_ventas (fecha, sku, cantidad, precio_unit, cliente_folio, ubicacion_id)
    values (v_fecha, v_sku, v_cant, v_precio, v_cliente, v_ub) returning id into v_venta;
    v_ventas := v_ventas || v_venta;

    -- Botellas sin código: se les crea uno (solo botellas completas)
    v_nuevas := case when v_etiquetar then greatest(floor(v_cant)::int - cardinality(v_ids), 0) else 0 end;
    v_total_nuevas := v_total_nuevas + v_nuevas;
    if v_total_nuevas > 500 then raise exception 'Son más de 500 etiquetas nuevas en una salida; divídela en partes'; end if;
    if v_nuevas > 0 then
      with nuevas as (
        insert into cp_unidades (serie, sku, nota)
        select cp_codigo_unico(nextval('cp_unidades_seq')), v_sku, 'Etiquetada al vender'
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

create or replace function public.cp_reemplazar_todo(p jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare cot jsonb; v_cot bigint; v_agregadas int := 0; v_movs int := 0; v_series text[] := '{}'; v_huerfanas int;
  v_cod_prev jsonb; v_aju_prev jsonb; v_perdidos int := 0; v_tr_prev jsonb; tr jsonb;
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
    'traspasos', (select count(*) from cp_traspasos), 'botellas_total', (select count(*) from cp_unidades), 'botellas_sin_venta', v_huerfanas,
    'codigos_ajustes_perdidos', v_perdidos);
end $$;
revoke execute on function public.cp_reemplazar_todo(jsonb) from public, anon;
grant execute on function public.cp_reemplazar_todo(jsonb) to authenticated;
