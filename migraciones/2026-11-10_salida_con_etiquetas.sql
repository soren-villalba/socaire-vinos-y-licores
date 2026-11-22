-- Paso A3: etiquetar al vender. Registra una salida (Surtir) en UNA sola operación:
--   1. una venta (cp_ventas) por producto,
--   2. las botellas escaneadas que ya tenían código único pasan a "vendida" con esa venta,
--   3. (si p.etiquetar) las botellas sin código (EAN de fábrica, caja o cantidad tecleada) reciben un código nuevo
--      y quedan vendidas en la misma venta, listas para imprimir su etiqueta.
-- Si algo falla (botella ya vendida, producto inexistente, etc.), no se guarda nada.
-- La bitácora (cp_unidad_movs) se llena sola por el disparador: alta + venta para las nuevas, venta para las que ya tenían código.
--
-- p = { fecha: 'AAAA-MM-DD', cliente: 'texto', etiquetar: true|false,
--       renglones: [ { sku, cantidad, precio, unidades: [ids de cp_unidades escaneadas] } ] }
-- Regresa { ventas: [filas de cp_ventas], unidades: [filas de cp_unidades vendidas en esta salida] }

create or replace function public.cp_registrar_salida(p jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare
  r jsonb; v_sku text; v_cant numeric; v_precio numeric; v_ids bigint[]; v_venta bigint; v_n int; v_nuevas int;
  v_fecha date := coalesce(nullif(p->>'fecha','')::date, current_date);
  v_cliente text := nullif(trim(p->>'cliente'), '');
  v_etiquetar boolean := coalesce((p->>'etiquetar')::boolean, false);
  v_ventas bigint[] := '{}'; v_todas bigint[] := '{}'; v_total_nuevas int := 0; v_malas text;
begin
  if not public.cp_es_dueno() then raise exception 'Sin permiso'; end if;
  if v_cliente is null then raise exception 'Escribe el cliente o folio del pedido'; end if;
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

    insert into cp_ventas (fecha, sku, cantidad, precio_unit, cliente_folio)
    values (v_fecha, v_sku, v_cant, v_precio, v_cliente) returning id into v_venta;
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
