-- Aviso de pago del sistema: al entrar, los administradores de un cliente ven el monto pendiente y su fecha de corte.
-- Se ejecuta DESPUÉS de 2026-12-31_sudo.sql. No borra datos y se puede repetir.
--
--  * No es automático: un SUDO pone monto y fecha de cada cliente, y el aviso se ve desde ese momento hasta que un SUDO lo quita.
--  * Solo avisa: no bloquea nada, ni cuando la fecha ya pasó.
--  * Lo ven los administradores de las tiendas del cliente, en Barra o en Cocina. El operador no recibe nada, ni por la API.
--  * SUDO y Control de precios no lo ven al entrar: son quienes cobran.

do $$ begin
  if to_regprocedure('public.cp_sudo_principal()') is null then raise exception 'Falta 2026-12-31_sudo.sql (6_sudo.sql). Ejecútalo primero. No se cambió nada.'; end if;
end $$;

create table if not exists public.cp_cobros (
  cliente_id bigint primary key references public.cp_clientes(id) on delete cascade,
  monto numeric(12,2) not null check (monto > 0),
  fecha_corte date not null,
  activo boolean not null default true,  -- false = ya pagó; se conserva el monto para la próxima vez
  actualizado timestamptz not null default now()
);
alter table public.cp_cobros enable row level security;  -- sin políticas ni permisos: solo la usan las funciones
revoke all on public.cp_cobros from anon, authenticated;

-- Los avisos de todos los clientes, para la pantalla Clientes. Regresa null a quien no es SUDO: así la pantalla no muestra esa parte.
create or replace function public.cp_cobro_lista() returns jsonb language sql stable security definer set search_path = '' as $$
  select case when exists (select 1 from public.cp_sudo where user_id = auth.uid()) then
    (select coalesce(jsonb_agg(jsonb_build_object('cliente_id', c.cliente_id, 'monto', c.monto, 'fecha_corte', c.fecha_corte, 'activo', c.activo,
      'dias', c.fecha_corte - (now() at time zone 'America/Mexico_City')::date)), '[]') from public.cp_cobros c) end
$$;

create or replace function public.cp_cobro_poner(p_cliente bigint, p_monto numeric, p_fecha date) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.cp_sudo where user_id = auth.uid()) then raise exception 'Solo un SUDO puede poner o quitar avisos de pago.'; end if;
  if not exists (select 1 from public.cp_clientes where id = p_cliente) then raise exception 'Ese cliente ya no existe.'; end if;
  if p_monto is null or p_monto < 0.01 or p_monto >= 10000000000 then raise exception 'Escribe el monto a pagar.'; end if;
  if p_fecha is null then raise exception 'Elige la fecha de corte.'; end if;
  insert into public.cp_cobros (cliente_id, monto, fecha_corte) values (p_cliente, p_monto, p_fecha)
    on conflict (cliente_id) do update set monto = excluded.monto, fecha_corte = excluded.fecha_corte, activo = true, actualizado = now();
  return public.cp_cobro_lista();
end $$;

create or replace function public.cp_cobro_quitar(p_cliente bigint) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.cp_sudo where user_id = auth.uid()) then raise exception 'Solo un SUDO puede poner o quitar avisos de pago.'; end if;
  update public.cp_cobros set activo = false, actualizado = now() where cliente_id = p_cliente;
  return public.cp_cobro_lista();
end $$;

-- Lo que ve quien entra: solo los avisos de los clientes donde es administrador de alguna tienda.
create or replace function public.cp_aviso_pago() returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('cliente', k.nombre, 'monto', c.monto, 'fecha_corte', c.fecha_corte,
    'dias', c.fecha_corte - (now() at time zone 'America/Mexico_City')::date) order by c.fecha_corte, k.nombre), '[]')
  from public.cp_cobros c join public.cp_clientes k on k.id = c.cliente_id
  where c.activo and not public.cp_es_dueno() and not exists (select 1 from public.cp_sudo where user_id = auth.uid())
    and (c.cliente_id in (select u.cliente_id from public.cp_ubicaciones u where u.id in (select public.cp_ub_admin()))
      or c.cliente_id in (select q.cliente_id from public.coc_cocinas q where q.id in (select public.coc_admin())))
$$;

revoke execute on function public.cp_cobro_lista(), public.cp_cobro_poner(bigint, numeric, date), public.cp_cobro_quitar(bigint), public.cp_aviso_pago() from public, anon;
grant execute on function public.cp_cobro_lista(), public.cp_cobro_poner(bigint, numeric, date), public.cp_cobro_quitar(bigint), public.cp_aviso_pago() to authenticated;

notify pgrst, 'reload schema';

-- Comprobación
select 'Aviso de pago listo' as resultado, (select count(*) from public.cp_cobros where activo) as avisos_activos;
