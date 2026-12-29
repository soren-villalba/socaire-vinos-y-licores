-- Cocina: todo lo que la pantalla necesita, en una sola consulta (antes eran unas 10, en tres tandas).
-- Ejecutar después de 2026-12-29_cocina.sql. Solo agrega una función; se puede ejecutar más de una vez.
-- Corre con los permisos de quien entra: la seguridad por fila sigue decidiendo qué ve. Al operador las tablas del administrador le llegan vacías.
create or replace function public.coc_cargar(p_cocina bigint default null) returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare cs jsonb; c bigint; abiertas bigint[]; ultimas bigint[];
begin
  select coalesce(jsonb_agg(to_jsonb(m)), '[]') into cs from public.coc_mis_cocinas() m;
  select (x->>'id')::bigint into c from jsonb_array_elements(cs) with ordinality t(x, n) order by (x->>'id')::bigint is distinct from p_cocina, n limit 1;
  if c is null then return jsonb_build_object('cocinas', cs); end if;
  -- El detalle solo hace falta de las semanas abiertas; el conteo, también de la anterior a cada una (de ahí sale el inicial).
  select coalesce(array_agg(id) filter (where estado = 'abierta'), '{}'), coalesce(array_agg(id) filter (where n <= 4), '{}') into abiertas, ultimas
  from (select id, estado, row_number() over (order by lunes desc) n from public.coc_semanas where cocina_id = c) s;
  return jsonb_build_object('cocinas', cs, 'cocina_id', c,
    'insumos', (select coalesce(jsonb_agg(to_jsonb(x) order by x.orden, x.id), '[]') from public.coc_insumos x where x.cocina_id = c),
    'semanas', (select coalesce(jsonb_agg(to_jsonb(x) order by x.lunes), '[]') from public.coc_semanas x where x.cocina_id = c),
    'movimientos', (select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]') from public.coc_movimientos x where x.cocina_id = c and x.semana_id = any(abiertas)),
    'conteos', (select coalesce(jsonb_agg(to_jsonb(x) order by x.semana_id, x.insumo_id), '[]') from public.coc_conteos x where x.cocina_id = c and x.semana_id = any(ultimas)),
    'ventas', (select coalesce(jsonb_agg(to_jsonb(x) order by x.semana_id, x.platillo_id), '[]') from public.coc_ventas x where x.cocina_id = c and x.semana_id = any(abiertas)),
    'precios', (select coalesce(jsonb_agg(to_jsonb(x) order by x.insumo_id, x.desde), '[]') from public.coc_precios x where x.cocina_id = c),
    'platillos', (select coalesce(jsonb_agg(to_jsonb(x) order by x.nombre, x.id), '[]') from public.coc_platillos x where x.cocina_id = c),
    'recetas', (select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]') from public.coc_recetas x where x.cocina_id = c),
    'items', (select coalesce(jsonb_agg(to_jsonb(x) order by x.receta_id, x.insumo_id), '[]') from public.coc_receta_items x where x.cocina_id = c),
    'cierres', (select coalesce(jsonb_agg(to_jsonb(x) order by x.semana_id, x.insumo_id), '[]') from public.coc_cierres x where x.cocina_id = c),
    'accesos', (select coalesce(jsonb_agg(to_jsonb(x) order by x.correo), '[]') from public.coc_accesos x where x.cocina_id = c));
end $$;
revoke execute on function public.coc_cargar(bigint) from public, anon;
grant execute on function public.coc_cargar(bigint) to authenticated;
notify pgrst, 'reload schema';
