-- Respaldo de funciones antes del paso A4 (2026-11-10). Ejecutar para regresar a la versión previa.
-- Estado de datos en ese momento: 1 botella (0001010000000046, en almacén), 1 anotación (alta), 0 ventas, 52 productos, 52 compras.
-- La bitácora y la salida con etiquetas están en migraciones/2026-11-10_bitacora_por_botella.sql y 2026-11-10_salida_con_etiquetas.sql.

CREATE OR REPLACE FUNCTION public.cp_reemplazar_todo(p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare cot jsonb; v_cot bigint;
begin
  if not public.cp_es_dueno() then raise exception 'Sin permiso'; end if;

  delete from cp_cotizacion_items where true;
  delete from cp_cotizaciones where true;
  delete from cp_lista_precios where true;
  delete from cp_ventas where true;
  delete from cp_compras where true;
  delete from cp_historial where true;
  delete from cp_cargas where true;
  delete from cp_productos where true;
  if p ? 'codigos' then delete from cp_codigos where true; end if;
  if p ? 'ajustes' then delete from cp_ajustes where true; end if;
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

  insert into cp_ventas (fecha, sku, cantidad, precio_unit, cliente_folio)
  select (x->>'fecha')::date, x->>'sku', (x->>'cantidad')::numeric, (x->>'precio_unit')::numeric, nullif(x->>'cliente_folio','')
  from jsonb_array_elements(coalesce(p->'ventas','[]')) with ordinality as t(x, n) order by n;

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

  return jsonb_build_object(
    'productos', (select count(*) from cp_productos), 'historial', (select count(*) from cp_historial),
    'compras', (select count(*) from cp_compras), 'ventas', (select count(*) from cp_ventas),
    'lista_precios', (select count(*) from cp_lista_precios), 'cotizaciones', (select count(*) from cp_cotizaciones));
end $function$;

-- cp_unidades_bitacora(): versión previa = la de migraciones/2026-11-10_bitacora_por_botella.sql (sin cp.restaurando ni cp.motivo).
