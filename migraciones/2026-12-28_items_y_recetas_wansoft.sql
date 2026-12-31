-- Items del menú de Wansoft que se cuentan (o no) en el control por peso, y sus recetas. SOLO AGREGA: dos tablas y una función.
-- Nada de lo que ya existe cambia. Se puede ejecutar más de una vez.
--
--  * cp_wansoft_items: un renglón por platillo o bebida de Wansoft (su clave). contar: true = se descuenta su receta;
--    false = no se cuenta; null = falta decidir.
--  * cp_wansoft_recetas: qué lleva cada item. ml null = un shot, del tamaño de la botella que está en barra.
--  * cp_wansoft_guardar: guarda items con sus recetas en una sola operación (todo o nada).

create table if not exists public.cp_wansoft_items (
  clave text primary key,
  nombre text not null,
  grupo text,
  contar boolean,
  actualizado timestamptz not null default now(),
  usuario uuid default auth.uid()
);
create table if not exists public.cp_wansoft_recetas (
  clave text not null references public.cp_wansoft_items(clave) on update cascade on delete cascade,
  sku text not null,                       -- sin llave a cp_productos: restaurar un respaldo borra y recrea el catálogo
  ml numeric check (ml > 0 and ml <= 1000),
  primary key (clave, sku)
);

alter table public.cp_wansoft_items enable row level security;
alter table public.cp_wansoft_recetas enable row level security;
drop policy if exists cp_wansoft_items_dueno on public.cp_wansoft_items;
create policy cp_wansoft_items_dueno on public.cp_wansoft_items for all to authenticated using (public.cp_es_dueno()) with check (public.cp_es_dueno());
drop policy if exists cp_wansoft_recetas_dueno on public.cp_wansoft_recetas;
create policy cp_wansoft_recetas_dueno on public.cp_wansoft_recetas for all to authenticated using (public.cp_es_dueno()) with check (public.cp_es_dueno());

-- p_items: [{ clave, nombre, grupo, contar, receta: [{ sku, ml }] }]. Sin "receta", la que tenga se conserva.
create or replace function public.cp_wansoft_guardar(p_items jsonb)
returns integer language plpgsql set search_path to 'public' as $$
declare x jsonb; n integer := 0;
begin
  if not public.cp_es_dueno() then raise exception 'Sin permiso'; end if;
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
-- Desde el 30/10/2026 Supabase ya no da acceso solo a las tablas nuevas: hay que otorgarlo. Qué filas se ven lo sigue decidiendo RLS.
grant select, insert, update, delete on public.cp_wansoft_items, public.cp_wansoft_recetas to authenticated;
revoke execute on function public.cp_wansoft_guardar(jsonb) from public, anon;
grant execute on function public.cp_wansoft_guardar(jsonb) to authenticated;

-- Que la API reconozca las tablas y la función nuevas sin esperar.
notify pgrst, 'reload schema';
