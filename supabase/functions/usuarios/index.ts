// Crea la cuenta de una persona o le pone una contraseña nueva, desde la pantalla Usuarios de Barra y Cocina.
// Qué puede hacer quien llama lo decide la base (cp_usr_puede), con su propia sesión. La llave secreta la pone Supabase
// al ejecutar la función: no está en este archivo ni llega a la página.
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const resp = (status: number, datos: unknown) => new Response(JSON.stringify(datos), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

function secreta(): string {
  try {
    const llaves = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}');
    const k = llaves.default || Object.values(llaves)[0];
    if (k) return String(k);
  } catch { /* proyecto con las llaves anteriores */ }
  return Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    const URL_BASE = Deno.env.get('SUPABASE_URL'), sesion = req.headers.get('authorization') || '', apikey = req.headers.get('apikey') || '';
    if (!/^Bearer \S+$/i.test(sesion)) return resp(401, { error: 'Entra de nuevo a la página.' });
    const { accion, correo, clave, nombre } = await req.json();
    if (accion !== 'crear' && accion !== 'clave') return resp(400, { error: 'Acción inválida.' });
    if (typeof correo !== 'string' || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(correo.trim())) return resp(400, { error: 'Escribe un correo válido.' });
    if (typeof clave !== 'string' || clave.length < 8 || clave.length > 72) return resp(400, { error: 'La contraseña debe tener de 8 a 72 caracteres.' });

    // La base valida la sesión y el permiso.
    const p = await fetch(`${URL_BASE}/rest/v1/rpc/cp_usr_puede`, { method: 'POST', headers: { apikey, authorization: sesion, 'content-type': 'application/json' }, body: JSON.stringify({ p_correo: correo, p_accion: accion }) });
    const puede = await p.json();
    if (!p.ok) return resp(p.status === 401 ? 401 : 403, { error: p.status === 401 ? 'Tu sesión venció. Sal y vuelve a entrar.' : puede.message || 'Sin permiso.' });
    // Una cuenta que ya funciona conserva su contraseña: aquí solo se le dará el acceso.
    if (accion === 'crear' && puede.user_id && puede.confirmada) return resp(200, { ya_existia: true });

    const llave = secreta();
    if (!llave) return resp(500, { error: 'A la función le falta la llave secreta del proyecto.' });
    const r = await fetch(`${URL_BASE}/auth/v1/admin/users${puede.user_id ? '/' + puede.user_id : ''}`, {
      method: puede.user_id ? 'PUT' : 'POST', headers: { apikey: llave, authorization: `Bearer ${llave}`, 'content-type': 'application/json' },
      body: JSON.stringify({ ...(puede.user_id ? {} : { email: correo.trim().toLowerCase() }), password: clave, email_confirm: true, user_metadata: { cambiar_clave: true, ...(nombre ? { nombre } : {}) } }),
    });
    if (!r.ok) {
      const e = await r.json().catch(() => ({}));
      console.error('auth', r.status, e.error_code || e.code || '');
      return resp(400, { error: /weak|password/i.test(`${e.error_code} ${e.msg}`) ? 'Supabase no aceptó esa contraseña: usa una más larga.' : 'Supabase no pudo guardar la cuenta. Intenta de nuevo.' });
    }
    return resp(200, { ya_existia: false });
  } catch (e) {
    console.error(e);
    return resp(500, { error: 'No se pudo completar. Intenta de nuevo.' });
  }
});
