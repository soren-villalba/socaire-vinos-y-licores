-- Traspasos entre sucursales (idea 2). Parte 1: ubicaciones, traspasos y sus funciones.
-- SOLO AGREGA: tablas nuevas y columnas opcionales. Nada de lo que hay cambia: sin ubicación = ubicación principal.
--
-- Modelo:
--  * cp_ubicaciones: sucursales / almacenes. Hay una "principal" (donde cae todo lo que no dice ubicación).
--  * cp_compras, cp_ventas, cp_ajustes: columna opcional ubicacion_id (null = principal).
--  * cp_traspasos + cp_traspaso_items: documento que mueve botellas de una ubicación a otra.
--      En tránsito  -> salió del origen, aún no entra al destino (no cuenta en ninguna ubicación, sí en el total de la empresa)
--      Recibido     -> entró al destino. Si llegó menos, la diferencia queda como FALTANTE: se anota un ajuste (tipo correccion)
--                      en el destino con el folio del traspaso, y baja el total de la empresa
--      Cancelado    -> solo estando En tránsito; las botellas siguen en el origen
--  * El costo de cada renglón se congela al crear el traspaso (costo_unit) para valorar el movimiento en dinero.
-- La existencia total de la empresa (compras recibidas - ventas +/- ajustes) NO cambia con un traspaso.

create table if not exists public.cp_ubicaciones (
  id bigint generated always as identity primary key,
  nombre text not null,
  principal boolean not null default false,
  activa boolean not null default true,
  orden int not null default 0,
  creado timestamptz not null default now(),
  constraint cp_ubicaciones_nombre_check check (length(trim(nombre)) > 0)
);
create unique index if not exists cp_ubicaciones_nombre_uq on public.cp_ubicaciones (lower(trim(nombre)));
create unique index if not exists cp_ubicaciones_una_principal on public.cp_ubicaciones (principal) where principal;
insert into public.cp_ubicaciones (nombre, principal, orden)
select 'Almacén principal', true, 1 where not exists (select 1 from public.cp_ubicaciones);

alter table public.cp_compras add column if not exists ubicacion_id bigint references public.cp_ubicaciones(id) on delete restrict;
alter table public.cp_ventas  add column if not exists ubicacion_id bigint references public.cp_ubicaciones(id) on delete restrict;
alter table public.cp_ajustes add column if not exists ubicacion_id bigint references public.cp_ubicaciones(id) on delete restrict;

create sequence if not exists public.cp_traspasos_seq;
create table if not exists public.cp_traspasos (
  id bigint generated always as identity primary key,
  folio text not null unique,
  fecha date not null default current_date,
  origen_id bigint not null references public.cp_ubicaciones(id) on delete restrict,
  destino_id bigint not null references public.cp_ubicaciones(id) on delete restrict,
  estatus text not null default 'En tránsito',
  nota text,
  fecha_recibido date,
  nota_recibo text,
  creado timestamptz not null default now(),
  usuario uuid default auth.uid(),
  constraint cp_traspasos_estatus_check check (estatus in ('En tránsito', 'Recibido', 'Cancelado')),
  constraint cp_traspasos_distintas_check check (origen_id <> destino_id)
);
create table if not exists public.cp_traspaso_items (
  id bigint generated always as identity primary key,
  traspaso_id bigint not null references public.cp_traspasos(id) on delete cascade,
  sku text not null references public.cp_productos(sku) on update cascade on delete restrict,
  cantidad numeric not null check (cantidad > 0),
  cantidad_recibida numeric check (cantidad_recibida >= 0),
  costo_unit numeric check (costo_unit >= 0),
  precio_unit numeric check (precio_unit >= 0)
);
create index if not exists cp_traspaso_items_traspaso on public.cp_traspaso_items (traspaso_id);

alter table public.cp_ubicaciones enable row level security;
alter table public.cp_traspasos enable row level security;
alter table public.cp_traspaso_items enable row level security;
drop policy if exists cp_ubicaciones_dueno on public.cp_ubicaciones;
create policy cp_ubicaciones_dueno on public.cp_ubicaciones for all to authenticated using (public.cp_es_dueno()) with check (public.cp_es_dueno());
drop policy if exists cp_traspasos_dueno on public.cp_traspasos;
create policy cp_traspasos_dueno on public.cp_traspasos for all to authenticated using (public.cp_es_dueno()) with check (public.cp_es_dueno());
drop policy if exists cp_traspaso_items_dueno on public.cp_traspaso_items;
create policy cp_traspaso_items_dueno on public.cp_traspaso_items for all to authenticated using (public.cp_es_dueno()) with check (public.cp_es_dueno());

-- ---------- Crear un traspaso ----------
-- p = { fecha, origen_id, destino_id, nota, recibir_ya: bool, items: [ { sku, cantidad, costo_unit, precio_unit } ] }
-- Regresa el traspaso con sus renglones. Con recibir_ya entra completo al destino en el mismo momento.
create or replace function public.cp_crear_traspaso(p jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare
  v_id bigint; v_folio text; x jsonb; v_sku text; v_cant numeric;
  v_origen bigint := (p->>'origen_id')::bigint; v_destino bigint := (p->>'destino_id')::bigint;
begin
  if not public.cp_es_dueno() then raise exception 'Sin permiso'; end if;
  if v_origen is null or v_destino is null then raise exception 'Elige de dónde sale y a dónde llega'; end if;
  if v_origen = v_destino then raise exception 'El origen y el destino son la misma ubicación'; end if;
  if not exists (select 1 from cp_ubicaciones where id = v_origen) then raise exception 'La ubicación de origen no existe'; end if;
  if not exists (select 1 from cp_ubicaciones where id = v_destino and activa) then raise exception 'La ubicación de destino no existe o está desactivada'; end if;
  if jsonb_typeof(p->'items') is distinct from 'array' or jsonb_array_length(p->'items') = 0 then raise exception 'El traspaso no tiene productos'; end if;

  v_folio := 'TRP-' || lpad(nextval('public.cp_traspasos_seq')::text, 4, '0');
  insert into cp_traspasos (folio, fecha, origen_id, destino_id, nota)
  values (v_folio, coalesce(nullif(p->>'fecha', '')::date, current_date), v_origen, v_destino, nullif(trim(p->>'nota'), ''))
  returning id into v_id;

  for x in select i from jsonb_array_elements(p->'items') i loop
    v_sku := x->>'sku'; v_cant := (x->>'cantidad')::numeric;
    if not exists (select 1 from cp_productos where sku = v_sku) then raise exception 'El producto % no existe', v_sku; end if;
    if v_cant is null or v_cant <= 0 then raise exception 'Cantidad inválida en %', v_sku; end if;
    insert into cp_traspaso_items (traspaso_id, sku, cantidad, costo_unit, precio_unit)
    values (v_id, v_sku, v_cant, nullif(x->>'costo_unit', '')::numeric, nullif(x->>'precio_unit', '')::numeric);
  end loop;

  if coalesce((p->>'recibir_ya')::boolean, false) then
    perform public.cp_recibir_traspaso(v_id, null, null);
  end if;
  return public.cp_traspaso_json(v_id);
end $$;

-- ---------- Recibir un traspaso ----------
-- p_recibidas = [ { item_id, cantidad } ]: lo que de verdad llegó. Renglones que no se mencionan = llegaron completos.
-- Nunca se recibe más de lo enviado (el sobrante se registra aparte). La diferencia es un faltante: ajuste en el destino.
create or replace function public.cp_recibir_traspaso(p_id bigint, p_recibidas jsonb default null, p_nota text default null)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare t cp_traspasos; i cp_traspaso_items; v_rec numeric; v_dado jsonb;
begin
  if not public.cp_es_dueno() then raise exception 'Sin permiso'; end if;
  select * into t from cp_traspasos where id = p_id for update;
  if not found then raise exception 'El traspaso no existe'; end if;
  if t.estatus <> 'En tránsito' then raise exception 'El traspaso % ya está %', t.folio, lower(t.estatus); end if;
  for i in select * from cp_traspaso_items where traspaso_id = p_id order by id loop
    v_dado := (select e from jsonb_array_elements(coalesce(p_recibidas, '[]')) e where (e->>'item_id')::bigint = i.id limit 1);
    v_rec := case when v_dado is null then i.cantidad else (v_dado->>'cantidad')::numeric end;
    if v_rec is null or v_rec < 0 then raise exception 'Cantidad recibida inválida en %', i.sku; end if;
    if v_rec > i.cantidad then raise exception 'No se puede recibir más de lo enviado en % (enviado %, recibido %)', i.sku, i.cantidad, v_rec; end if;
    update cp_traspaso_items set cantidad_recibida = v_rec where id = i.id;
    if v_rec < i.cantidad then
      insert into cp_ajustes (fecha, sku, cantidad, tipo, motivo, lote, ubicacion_id)
      values (current_date, i.sku, v_rec - i.cantidad, 'correccion', 'Faltante en traspaso ' || t.folio, t.folio, t.destino_id);
    end if;
  end loop;
  update cp_traspasos set estatus = 'Recibido', fecha_recibido = current_date, nota_recibo = nullif(trim(p_nota), '') where id = p_id;
  return public.cp_traspaso_json(p_id);
end $$;

-- ---------- Cancelar un traspaso (solo si sigue en tránsito) ----------
create or replace function public.cp_cancelar_traspaso(p_id bigint, p_motivo text default null)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare t cp_traspasos;
begin
  if not public.cp_es_dueno() then raise exception 'Sin permiso'; end if;
  select * into t from cp_traspasos where id = p_id for update;
  if not found then raise exception 'El traspaso no existe'; end if;
  if t.estatus <> 'En tránsito' then raise exception 'Solo se puede cancelar un traspaso en tránsito (este está %)', lower(t.estatus); end if;
  update cp_traspasos set estatus = 'Cancelado', nota_recibo = nullif(trim(p_motivo), '') where id = p_id;
  return public.cp_traspaso_json(p_id);
end $$;

-- Traspaso con sus renglones, en JSON (para las funciones de arriba)
create or replace function public.cp_traspaso_json(p_id bigint)
returns jsonb language sql stable security definer set search_path to 'public' as $$
  select to_jsonb(t) || jsonb_build_object('items', coalesce((select jsonb_agg(to_jsonb(i) order by i.id) from cp_traspaso_items i where i.traspaso_id = t.id), '[]'))
  from cp_traspasos t where t.id = p_id;
$$;

revoke execute on function public.cp_crear_traspaso(jsonb) from public, anon;
revoke execute on function public.cp_recibir_traspaso(bigint, jsonb, text) from public, anon;
revoke execute on function public.cp_cancelar_traspaso(bigint, text) from public, anon;
revoke execute on function public.cp_traspaso_json(bigint) from public, anon, authenticated;
grant execute on function public.cp_crear_traspaso(jsonb) to authenticated;
grant execute on function public.cp_recibir_traspaso(bigint, jsonb, text) to authenticated;
grant execute on function public.cp_cancelar_traspaso(bigint, text) to authenticated;
