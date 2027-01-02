-- Pesar botella solo guarda el peso (pedido de Soren, 2027-01-02): ni shots vendidos ni folio. Los shots salen del reporte de Wansoft.
-- Se ejecuta DESPUÉS de 2026-12-29_usuarios_tres_permisos.sql. No borra datos y se puede repetir.
--
-- Igual que en 2026-12-29_usuarios_tres_permisos.sql, y ahora también la usa Control de precios en cualquier barra. Antes solo la
-- gente de la barra podía dejar un peso por comparar.
create or replace function public.cp_suc_capturar(p_ubicacion bigint, p_tipo text, p_clave text, p_valor numeric) returns void language plpgsql security definer set search_path = '' as $$
declare b public.cp_botellas_peso;
begin
  if not public.cp_es_dueno() then perform public.cp_suc_exigir(p_ubicacion); end if;
  if p_tipo = 'peso' then
    select * into b from public.cp_botellas_peso x where x.id::text = p_clave and x.estado = 'En barra' and public.cp_ub(x.ubicacion_id) = p_ubicacion;
    if not found then raise exception 'Esa botella ya no está en barra en esta sucursal.'; end if;
    if p_valor < b.tara_g * 0.9 or p_valor > b.peso_lleno_g * 1.1 then raise exception 'Ese peso no puede ser de esta botella. Revisa la báscula y que sea la botella correcta.'; end if;
  else raise exception 'Captura inválida.'; end if;
  if p_valor is null then delete from public.cp_capturas where ubicacion_id = p_ubicacion and tipo = p_tipo and clave = p_clave;
  else insert into public.cp_capturas (ubicacion_id, tipo, clave, valor, correo) values (p_ubicacion, p_tipo, p_clave, p_valor, public.coc_correo())
    on conflict (ubicacion_id, tipo, clave) do update set valor = excluded.valor, correo = excluded.correo, actualizado = now();
  end if;
end $$;
revoke execute on function public.cp_suc_capturar(bigint, text, text, numeric) from public, anon;
grant execute on function public.cp_suc_capturar(bigint, text, text, numeric) to authenticated;
notify pgrst, 'reload schema';

-- Comprobación
select 'Pesar botella, listo' as resultado;
