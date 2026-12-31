-- =====================================================================================================
-- INSTALADOR DE BARRA Y COCINA EN UN PROYECTO DE SUPABASE NUEVO Y VACÍO
--
-- Antes: crea tu cuenta en Supabase > Authentication > Users > Add user (con "Auto Confirm User").
-- 1. Cambia el correo de la línea de abajo por el de esa cuenta. Quedará como SUDO principal.
-- 2. Pega todo este archivo en SQL Editor y presiona Run.
--
-- Es todo o nada: si algo falla, no se guarda ningún cambio. No corre en una base que ya tenga Barra o Cocina.
-- Este archivo se arma solo con "node instalador/armar.mjs": no lo edites a mano, salvo el correo al usarlo.
-- =====================================================================================================
begin;

select set_config('socaire.sudo', 'ESCRIBE_AQUI_TU_CORREO', true);

do $$
declare v_correo text := lower(trim(current_setting('socaire.sudo')));
begin
  if exists (select 1 from pg_class c where c.relnamespace = 'public'::regnamespace and (c.relname like 'cp\_%' or c.relname like 'coc\_%')) then
    raise exception 'Este proyecto ya tiene Barra o Cocina. El instalador es solo para un proyecto vacío. No se cambió nada.';
  end if;
  if v_correo not like '%@%' then
    raise exception 'Falta tu correo: cambia ESCRIBE_AQUI_TU_CORREO al inicio del archivo. No se cambió nada.';
  end if;
  if not exists (select 1 from auth.users where lower(email) = v_correo and email_confirmed_at is not null) then
    raise exception 'No hay una cuenta confirmada con el correo %. Créala en Authentication > Users > Add user, con Auto Confirm User. No se cambió nada.', v_correo;
  end if;
end $$;
