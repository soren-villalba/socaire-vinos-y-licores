# Estado de la base antes del código de 16 dígitos (2026-11-10)

Proyecto Supabase `tmbwhtzvexwykoccngwu` (socaire-pedidos). Solo lectura; nada se modificó.
Respaldo del código correspondiente: `_respaldos/control-precios_pre-codigo16_2026-11-10/`.

## Conteo de filas
| Tabla | Filas |
|---|---|
| cp_productos | 52 |
| cp_historial | 52 |
| cp_compras | 52 |
| cp_ventas | 0 |
| cp_codigos | 1 |
| cp_ajustes | 0 |
| cp_unidades | 1 |

Secuencia `cp_unidades_seq`: last_value = 4.

## Única botella con código (de prueba, no impresa)
id 4 · serie `2900000000049` · sku `TEQDJA77M0070` · estado `en_almacen` · fecha_alta 2026-11-11 · impresa = false · sin folio, lote, venta ni nota.

## Columnas de cp_unidades
id bigint · serie text · sku text · estado text default 'en_almacen' · fecha_alta date default current_date · folio_compra text · lote text · impresa boolean default false · fecha_venta date · cliente_folio text · precio_venta numeric · venta_id bigint · nota text · creado timestamptz default now()

## Funciones vigentes (para poder restaurarlas)

```sql
CREATE OR REPLACE FUNCTION public.cp_ean13_interno(n bigint)
 RETURNS text LANGUAGE plpgsql IMMUTABLE SET search_path TO 'public'
AS $function$
declare base text := '29' || lpad(n::text, 10, '0'); s int := 0; i int;
begin
  for i in 1..12 loop s := s + substr(base, i, 1)::int * case when i % 2 = 1 then 1 else 3 end; end loop;
  return base || ((10 - s % 10) % 10)::text;
end $function$;

CREATE OR REPLACE FUNCTION public.cp_crear_unidades(p_sku text, p_cantidad integer, p_folio text DEFAULT NULL::text, p_lote text DEFAULT NULL::text, p_nota text DEFAULT NULL::text)
 RETURNS SETOF cp_unidades LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
begin
  if not public.cp_es_dueno() then raise exception 'Sin permiso'; end if;
  if p_cantidad is null or p_cantidad < 1 or p_cantidad > 500 then raise exception 'La cantidad debe estar entre 1 y 500'; end if;
  if not exists (select 1 from public.cp_productos where sku = p_sku) then raise exception 'El producto % no existe', p_sku; end if;
  return query
    insert into public.cp_unidades (serie, sku, folio_compra, lote, nota)
    select public.cp_ean13_interno(nextval('public.cp_unidades_seq')), p_sku, nullif(p_folio,''), nullif(p_lote,''), nullif(p_nota,'')
    from generate_series(1, p_cantidad)
    returning *;
end $function$;
```

`cp_reemplazar_todo(p jsonb)`: versión vigente borra/reinserta productos, historial, compras, ventas, lista de precios, cotizaciones, categorías, IEPS y (si vienen en el respaldo) códigos y ajustes. **No toca cp_unidades.**

Columnas de cp_config: id, iva_tasa, sumar_iva, sumar_ieps, margen, tolerancia, alerta_salto, dias_promedio, umbral_comprar, umbral_caro, min_registros, empresa, subtitulo, atiende, cot_vigencia_dias, cot_sumar_iva, cot_folio_prefijo, cot_folio_siguiente, cot_folio_digitos, cot_notas, actualizado, cap_usar_importe, cap_incluir_dudosos. (Aún no hay `cuenta` ni `sitio`.)
