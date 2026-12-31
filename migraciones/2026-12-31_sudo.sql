-- SUDO: entra a todo Barra y todo Cocina, y nadie puede quitarle el acceso, bajarle el permiso ni cambiarle la contraseña.
-- Se ejecuta DESPUÉS de 2026-12-31_clientes.sql. No borra datos y se puede repetir. Si algún día se vuelve a ejecutar un archivo
-- anterior, hay que volver a ejecutar este.
--
--  * Hay un SUDO principal (el dueño del sistema). A él no lo puede quitar nadie, ni otro SUDO.
--  * Solo el principal nombra a otros SUDO y solo él se los puede quitar.
--  * SUDO incluye Control de precios y administrador en todas las cocinas, también en las que se creen después.
--  * Lo cuidan disparadores en las tablas: vale igual desde la pantalla, por la API o con cualquier otra función.
--
-- El principal es quien hoy tiene Control de precios. Si lo tienen varias personas, el archivo se detiene sin cambiar nada y dice
-- cuáles son: escribe el correo del principal entre las comillas de la línea "v_correo" y ejecútalo otra vez.

do $$ begin
  if to_regprocedure('public.cp_cli_lista()') is null then raise exception 'Falta 2026-12-31_clientes.sql (5_clientes.sql). Ejecútalo primero. No se cambió nada.'; end if;
end $$;

create table if not exists public.cp_sudo (
  user_id uuid primary key references auth.users(id) on delete restrict,
  principal boolean not null default false,
  creado timestamptz not null default now()
);
create unique index if not exists cp_sudo_un_principal on public.cp_sudo (principal) where principal;
alter table public.cp_sudo enable row level security;  -- sin políticas ni permisos: solo la usan las funciones
revoke all on public.cp_sudo from anon, authenticated;

do $$
declare v_correo text := '';   -- correo del SUDO principal; vacío = la única persona con Control de precios
  v_ids uuid[]; v_lista text;
begin
  if exists (select 1 from public.cp_sudo where principal) then return; end if;
  select array_agg(u.id), string_agg(u.email, ', ' order by u.email) into v_ids, v_lista from public.cp_duenos d join auth.users u on u.id = d.user_id
    where u.email_confirmed_at is not null and (trim(v_correo) = '' or lower(u.email) = lower(trim(v_correo)));
  if v_ids is null then raise exception 'Nadie con Control de precios tiene ese correo. No se cambió nada.'; end if;
  if cardinality(v_ids) > 1 then raise exception 'Varias personas tienen Control de precios: %. Escribe el correo del SUDO principal en la línea v_correo y ejecuta otra vez. No se cambió nada.', v_lista; end if;
  insert into public.cp_sudo (user_id, principal) values (v_ids[1], true);
end $$;

-- ---------- Quién es SUDO ----------
create or replace function public.cp_es_sudo(p_correo text) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.cp_sudo s join auth.users u on u.id = s.user_id where lower(u.email) = p_correo)
$$;
create or replace function public.cp_sudo_principal() returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.cp_sudo where user_id = auth.uid() and principal)
$$;

-- ---------- Lo que nadie puede hacerle a un SUDO ----------
create or replace function public.cp_proteger_sudo() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'cp_duenos' then
    if exists (select 1 from public.cp_sudo where user_id = old.user_id) and (tg_op = 'DELETE' or new.user_id is distinct from old.user_id)
    then raise exception 'Esta persona es SUDO: no se le puede quitar el acceso.'; end if;
  elsif tg_table_name = 'coc_accesos' then
    if tg_op = 'INSERT' then
      if public.cp_es_sudo(new.correo) then
        if exists (select 1 from public.coc_accesos where cocina_id = new.cocina_id and correo = new.correo) then return null; end if;  -- ya entra
        new.rol := 'admin';
      end if;
      return new;
    end if;
    if public.cp_es_sudo(old.correo) and exists (select 1 from public.coc_cocinas where id = old.cocina_id)
      and (tg_op = 'DELETE' or (new.cocina_id, new.correo, new.rol) is distinct from (old.cocina_id, old.correo, old.rol))
    then raise exception 'Esta persona es SUDO: no se le puede quitar ni cambiar el acceso.'; end if;
  else  -- cp_personas: su nombre
    if public.cp_es_sudo(old.correo) and old.correo is distinct from public.coc_correo() and not public.cp_sudo_principal()
      and (tg_op = 'DELETE' or new is distinct from old) then raise exception 'Esta persona es SUDO: solo ella puede cambiar sus datos.'; end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
drop trigger if exists cp_duenos_sudo on public.cp_duenos;
create trigger cp_duenos_sudo before update or delete on public.cp_duenos for each row execute function public.cp_proteger_sudo();
drop trigger if exists coc_accesos_sudo on public.coc_accesos;
create trigger coc_accesos_sudo before insert or update or delete on public.coc_accesos for each row execute function public.cp_proteger_sudo();
drop trigger if exists cp_personas_sudo on public.cp_personas;
create trigger cp_personas_sudo before update or delete on public.cp_personas for each row execute function public.cp_proteger_sudo();

-- ---------- SUDO entra a todo ----------
create or replace function public.cp_sudo_abrir() returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into public.cp_duenos (user_id) select s.user_id from public.cp_sudo s where not exists (select 1 from public.cp_duenos d where d.user_id = s.user_id);
  -- Si ya estaba como operador, primero sube a administrador.
  update public.coc_accesos a set rol = 'admin' where a.rol <> 'admin' and public.cp_es_sudo(a.correo);
  insert into public.coc_accesos (cocina_id, correo, rol) select c.id, lower(u.email), 'admin' from public.coc_cocinas c cross join public.cp_sudo s join auth.users u on u.id = s.user_id
    where not exists (select 1 from public.coc_accesos a where a.cocina_id = c.id and a.correo = lower(u.email));
end $$;
create or replace function public.cp_sudo_cocina_nueva() returns trigger language plpgsql security definer set search_path = '' as $$
begin perform public.cp_sudo_abrir(); return null; end $$;
drop trigger if exists coc_cocinas_sudo on public.coc_cocinas;
create trigger coc_cocinas_sudo after insert on public.coc_cocinas for each statement execute function public.cp_sudo_cocina_nueva();

-- Nombrar o quitar un SUDO: solo el principal. Al quitarlo conserva Control de precios y sus cocinas, ya como cualquier otra persona.
create or replace function public.cp_sudo_poner(p_correo text, p_sudo boolean) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_correo text := lower(trim(p_correo)); v_uid uuid;
begin
  if not public.cp_sudo_principal() then raise exception 'Solo el SUDO principal puede nombrar o quitar a otros SUDO.'; end if;
  select id into v_uid from auth.users where lower(email) = v_correo and email_confirmed_at is not null;
  if v_uid is null then raise exception 'Primero hay que crear la cuenta de esta persona.'; end if;
  if v_uid = auth.uid() then raise exception 'Eres el SUDO principal: tu acceso no se puede quitar.'; end if;
  if p_sudo then
    insert into public.cp_sudo (user_id) values (v_uid) on conflict do nothing;
    perform public.cp_sudo_abrir();
  else delete from public.cp_sudo where user_id = v_uid and not principal;
  end if;
  return public.cp_usr_lista();
end $$;

-- ---------- Pantalla de usuarios: igual que antes, y quién es SUDO ----------
create or replace function public.cp_usr_lista() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_dueno boolean := public.cp_es_dueno();
begin
  perform public.cp_usr_exigir();
  return jsonb_build_object('general', v_dueno, 'principal', public.cp_sudo_principal(),
    'clientes', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'nombre', c.nombre) order by c.nombre), '[]') from public.cp_clientes c
      where c.id in (select u.cliente_id from public.cp_ubicaciones u where u.id in (select public.cp_ub_admin())) or c.id in (select k.cliente_id from public.coc_cocinas k where k.id in (select public.coc_admin()))),
    'ubicaciones', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'nombre', nombre, 'cliente_id', cliente_id) order by orden, nombre), '[]') from public.cp_ubicaciones where activa and id in (select public.cp_ub_admin())),
    'cocinas', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'nombre', nombre, 'cliente_id', cliente_id) order by nombre), '[]') from public.coc_cocinas where id in (select public.coc_admin())),
    'personas', (select coalesce(jsonb_agg(jsonb_build_object('correo', c.correo,
        'nombre', coalesce((select nombre from public.cp_personas where correo = c.correo), (select max(nombre) from public.coc_accesos where correo = c.correo and cocina_id in (select public.coc_admin()))),
        'yo', c.correo = public.coc_correo(), 'sudo', public.cp_es_sudo(c.correo), 'cuenta', exists (select 1 from auth.users u where lower(u.email) = c.correo and u.email_confirmed_at is not null), 'otros', public.cp_usr_fuera(c.correo),
        'general', v_dueno and exists (select 1 from public.cp_duenos d join auth.users u on u.id = d.user_id where lower(u.email) = c.correo),
        'barra', (select coalesce(jsonb_agg(jsonb_build_object('id', ubicacion_id, 'rol', rol, 'activo', activo)), '[]') from public.cp_accesos where correo = c.correo and ubicacion_id in (select public.cp_ub_admin())),
        'cocinas', (select coalesce(jsonb_agg(jsonb_build_object('id', cocina_id, 'rol', rol)), '[]') from public.coc_accesos where correo = c.correo and cocina_id in (select public.coc_admin()))) order by c.correo), '[]')
      from (select correo from public.coc_accesos where cocina_id in (select public.coc_admin())
        union select correo from public.cp_accesos where ubicacion_id in (select public.cp_ub_admin())
        union select lower(u.email) from public.cp_duenos d join auth.users u on u.id = d.user_id where v_dueno) c));
end $$;

-- Igual que en 2026-12-29_usuarios.sql; ahora nadie más que el principal puede cambiar la contraseña de un SUDO.
create or replace function public.cp_usr_puede(p_correo text, p_accion text) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_correo text := lower(trim(p_correo)); v_uid uuid; v_conf boolean;
begin
  perform public.cp_usr_exigir();
  select id, email_confirmed_at is not null into v_uid, v_conf from auth.users where lower(email) = v_correo;
  if p_accion = 'clave' then
    if v_uid is null then raise exception 'Esa persona todavía no tiene cuenta.'; end if;
    if v_correo = public.coc_correo() then raise exception 'Tu propia contraseña se cambia en Mi contraseña.'; end if;
    if public.cp_es_sudo(v_correo) and not public.cp_sudo_principal() then raise exception 'Esta persona es SUDO: nadie más puede cambiar su contraseña.'; end if;
    if public.cp_usr_fuera(v_correo) then raise exception 'Esta persona también entra a algo que tú no administras. Solo quien administre todo puede cambiar su contraseña.'; end if;
    if not exists (select 1 from public.coc_accesos where correo = v_correo) and not exists (select 1 from public.cp_accesos where correo = v_correo) and not exists (select 1 from public.cp_duenos where user_id = v_uid)
    then raise exception 'Esa persona no está en tu lista de usuarios.'; end if;
  elsif p_accion is distinct from 'crear' then raise exception 'Acción inválida.'; end if;
  return jsonb_build_object('user_id', v_uid, 'confirmada', coalesce(v_conf, false));
end $$;

-- ---------- Permisos ----------
revoke execute on function public.cp_es_sudo(text), public.cp_sudo_principal(), public.cp_proteger_sudo(), public.cp_sudo_abrir(), public.cp_sudo_cocina_nueva() from public, anon, authenticated;
revoke execute on function public.cp_sudo_poner(text, boolean) from public, anon;
grant execute on function public.cp_sudo_poner(text, boolean) to authenticated;

select public.cp_sudo_abrir();
notify pgrst, 'reload schema';

-- Comprobación: quién quedó como SUDO y a cuántas cocinas entra
select u.email as sudo, s.principal, (select count(*) from public.coc_accesos a where a.correo = lower(u.email) and a.rol = 'admin') || ' de ' || (select count(*) from public.coc_cocinas) as cocinas
from public.cp_sudo s join auth.users u on u.id = s.user_id;
