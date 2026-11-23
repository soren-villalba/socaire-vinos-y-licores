-- Borra TODOS los datos de operación del control de precios (tablas cp_) para empezar en limpio en producción.
-- Úsalo en Supabase > proyecto de Socaire (ref pggmxujnqazylkmankar) > SQL Editor.
-- NO toca la configuración (cp_config, cp_categorias, cp_palabras_categoria, cp_ieps_tramos), ni a los dueños (cp_duenos),
-- ni ninguna tabla de la app de pedidos (las que no empiezan con cp_).
-- Después: entra a la app > Datos y respaldo > Importar o restaurar, con el Excel v9.
-- Actualizado 2026-11-10: incluye inventario (códigos, ajustes) y, aparte, las botellas con código.

begin;
delete from public.cp_cotizacion_items;
delete from public.cp_cotizaciones;
delete from public.cp_ventas;            -- las botellas vendidas regresan solas al almacén (queda en su historial)
delete from public.cp_compras;
delete from public.cp_historial;
delete from public.cp_cargas;
delete from public.cp_lista_precios;
delete from public.cp_codigos;          -- antes que productos (tienen llave hacia productos)
delete from public.cp_ajustes;
delete from public.cp_productos;
update public.cp_config set cot_folio_siguiente = 1 where id = 1;
commit;

-- ---------------------------------------------------------------------------------------------------------
-- OPCIONAL, SOLO ANTES DE EMPEZAR A OPERAR: borrar las botellas de prueba con código y su historial.
-- La bitácora está protegida para que nadie la borre; este bloque apaga esa protección un momento, borra y la vuelve
-- a encender, todo en una sola operación. NO lo uses cuando ya haya botellas reales: su historial se perdería.
-- Antes de correrlo, revisa qué botellas hay:   select serie, sku, estado from public.cp_unidades order by id;
-- ---------------------------------------------------------------------------------------------------------
-- begin;
-- alter table public.cp_unidad_movs disable trigger cp_unidad_movs_inmutable;
-- delete from public.cp_unidad_movs;
-- delete from public.cp_unidades;
-- alter table public.cp_unidad_movs enable trigger cp_unidad_movs_inmutable;
-- select setval('public.cp_unidades_seq', 1, false);   -- el siguiente código vuelve a ser el consecutivo 1
-- commit;
