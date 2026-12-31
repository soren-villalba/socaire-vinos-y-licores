-- Los administradores ya no crean barras ni cocinas: solo quien tiene Control de precios (los SUDO lo tienen), en la pantalla Clientes.
-- Se ejecuta DESPUÉS de 2026-12-31_configuracion_de_barra.sql. No borra datos y se puede repetir.
--
-- Lo cuida un disparador en las dos tablas, no cada función: vale igual desde la pantalla, por la API o si se repite un archivo anterior.
-- Las barras y cocinas que ya existen, y sus administradores, no cambian.

create or replace function public.cp_exigir_alta() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  -- Sin sesión es el SQL Editor de Supabase o el instalador.
  if auth.uid() is not null and not public.cp_es_dueno() then raise exception 'Los administradores no pueden crear barras ni cocinas. Pídela a soporte.'; end if;
  return new;
end $$;
drop trigger if exists cp_ubicaciones_alta on public.cp_ubicaciones;
create trigger cp_ubicaciones_alta before insert on public.cp_ubicaciones for each row execute function public.cp_exigir_alta();
drop trigger if exists coc_cocinas_alta on public.coc_cocinas;
create trigger coc_cocinas_alta before insert on public.coc_cocinas for each row execute function public.cp_exigir_alta();
revoke execute on function public.cp_exigir_alta() from public, anon, authenticated;

-- Comprobación: deben salir dos renglones
select tgrelid::regclass as tabla, 'Solo Control de precios y SUDO' as quien_puede_crear from pg_trigger where tgname in ('cp_ubicaciones_alta', 'coc_cocinas_alta') order by 1;
