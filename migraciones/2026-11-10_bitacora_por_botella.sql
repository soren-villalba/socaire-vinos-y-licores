-- Bitácora por botella (paso A2): cada movimiento de una botella con código único queda anotado y no se puede
-- editar ni borrar. Solo agrega cosas; no cambia datos existentes salvo anotar el "alta" de las botellas que ya hay.
-- Las anotaciones de alta, impresión, venta, merma y muestra las escribe la base sola (disparador en cp_unidades),
-- en la misma operación que el cambio: si el cambio se guarda, la anotación también; si falla, ninguno.
-- Conteo (vista / no encontrada) la escribe la pantalla de Conteo físico.
-- Espacio reservado para fases siguientes: traspasos (desde/hacia), apertura y lectura de peso (peso_g, evidencia_url).

create table if not exists public.cp_unidad_movs (
  id            bigint generated always as identity primary key,
  unidad_id     bigint not null references public.cp_unidades(id) on delete restrict,
  serie         text not null,
  sku           text not null,
  tipo          text not null check (tipo in ('alta','impresion','venta','venta_deshecha','merma','muestra','conteo','no_encontrada',
                                              'traspaso_enviado','traspaso_recibido','apertura','lectura_peso','correccion')),
  fecha         date not null default current_date,
  creado        timestamptz not null default now(),
  usuario       uuid default auth.uid(),
  desde         text,             -- ubicación de origen (sitio), o null
  hacia         text,             -- ubicación de destino (sitio o 'cliente'), o null
  documento     text,             -- folio de pedido, venta, conteo o traspaso
  venta_id      bigint,
  cliente       text,
  precio        numeric,
  peso_g        numeric check (peso_g is null or peso_g > 0),
  evidencia_url text,
  nota          text
);
create index if not exists cp_unidad_movs_unidad_idx on public.cp_unidad_movs (unidad_id, creado);

-- Seguridad: solo el dueño ve y anota; nadie edita ni borra (no hay política de update/delete y además un disparador lo impide).
alter table public.cp_unidad_movs enable row level security;
drop policy if exists cp_unidad_movs_ver on public.cp_unidad_movs;
create policy cp_unidad_movs_ver on public.cp_unidad_movs for select to authenticated using (public.cp_es_dueno());
drop policy if exists cp_unidad_movs_anotar on public.cp_unidad_movs;
create policy cp_unidad_movs_anotar on public.cp_unidad_movs for insert to authenticated with check (public.cp_es_dueno());

create or replace function public.cp_unidad_movs_inmutable()
returns trigger language plpgsql set search_path to 'public' as $$
begin
  raise exception 'La bitácora de botellas no se puede modificar ni borrar';
end $$;
drop trigger if exists cp_unidad_movs_inmutable on public.cp_unidad_movs;
create trigger cp_unidad_movs_inmutable before update or delete on public.cp_unidad_movs
  for each row execute function public.cp_unidad_movs_inmutable();

-- Anotación automática al crear o cambiar una botella
create or replace function public.cp_unidades_bitacora()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare v_sitio text;
begin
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
                            case when new.sku is distinct from old.sku then 'Producto cambiado de ' || old.sku || ' a ' || new.sku end));
  end if;

  if new.impresa and not old.impresa then
    insert into public.cp_unidad_movs (unidad_id, serie, sku, tipo, desde)
    values (new.id, new.serie, new.sku, 'impresion', v_sitio);
  end if;

  if new.estado is distinct from old.estado then
    if new.estado = 'vendida' then
      insert into public.cp_unidad_movs (unidad_id, serie, sku, tipo, fecha, desde, hacia, documento, venta_id, cliente, precio)
      values (new.id, new.serie, new.sku, 'venta', coalesce(new.fecha_venta, current_date), v_sitio, 'cliente',
              case when new.venta_id is not null then 'Venta ' || new.venta_id end, new.venta_id, new.cliente_folio, new.precio_venta);
    elsif old.estado = 'vendida' and new.estado = 'en_almacen' then
      insert into public.cp_unidad_movs (unidad_id, serie, sku, tipo, desde, hacia, documento, venta_id, cliente, precio, nota)
      values (new.id, new.serie, new.sku, 'venta_deshecha', 'cliente', v_sitio,
              case when old.venta_id is not null then 'Venta ' || old.venta_id end, old.venta_id, old.cliente_folio, old.precio_venta, new.nota);
    elsif new.estado in ('merma', 'muestra') then
      insert into public.cp_unidad_movs (unidad_id, serie, sku, tipo, desde, nota)
      values (new.id, new.serie, new.sku, new.estado, v_sitio, new.nota);
    else
      insert into public.cp_unidad_movs (unidad_id, serie, sku, tipo, nota)
      values (new.id, new.serie, new.sku, 'correccion', 'Estado cambiado de ' || old.estado || ' a ' || new.estado);
    end if;
  end if;
  return new;
end $$;
drop trigger if exists cp_unidades_bitacora on public.cp_unidades;
create trigger cp_unidades_bitacora after insert or update on public.cp_unidades
  for each row execute function public.cp_unidades_bitacora();

-- Las botellas que ya existen reciben su anotación de alta (solo si aún no tienen ninguna)
insert into public.cp_unidad_movs (unidad_id, serie, sku, tipo, fecha, creado, usuario, hacia, documento, nota)
select u.id, u.serie, u.sku, 'alta', u.fecha_alta, u.creado, null, (select cod_sitio from public.cp_config where id = 1), u.folio_compra, u.nota
from public.cp_unidades u
where not exists (select 1 from public.cp_unidad_movs m where m.unidad_id = u.id);

-- Aplicado aparte (migración cp_bitacora_revocar_rpc): las funciones de disparador no se pueden llamar desde la API.
revoke execute on function public.cp_unidades_bitacora() from public, anon, authenticated;
revoke execute on function public.cp_unidad_movs_inmutable() from public, anon, authenticated;
