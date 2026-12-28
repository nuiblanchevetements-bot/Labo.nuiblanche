// Guarda una sugerencia y avisa por correo a quien administra la app.
// Necesita el secreto RESEND_API_KEY. Sin él, la sugerencia se guarda igual y se ve en la app.
// Opcionales: SUGERENCIAS_DESTINO (otro correo de aviso) y SUGERENCIAS_REMITENTE (con dominio propio verificado).
import { createClient } from "npm:@supabase/supabase-js@2";
import { encodeBase64 } from "jsr:@std/encoding@1/base64";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const MAX_DIA = 20; // sugerencias por cuenta cada 24 horas
const responder = (estado: number, datos: unknown) =>
  new Response(JSON.stringify(datos), { status: estado, headers: { ...CORS, "Content-Type": "application/json" } });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return responder(405, { error: "metodo" });

  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // Solo cuentas con sesión: la función comprueba ella misma el token
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token) return responder(401, { error: "sesion" });
  const { data: quien, error: eQuien } = await sb.auth.getUser(token);
  if (eQuien || !quien?.user) return responder(401, { error: "sesion" });
  const user = quien.user;

  let cuerpo: { sobre?: unknown; texto?: unknown; fotos?: unknown; audio?: unknown } | null = null;
  try { cuerpo = await req.json(); } catch { /* no es JSON */ }
  const sobre = cuerpo?.sobre;
  const texto = typeof cuerpo?.texto === "string" ? cuerpo.texto.trim() : "";
  const fotos = (Array.isArray(cuerpo?.fotos) ? cuerpo.fotos : []) as unknown[];
  const audio = cuerpo?.audio ?? null;
  // solo archivos de la carpeta de esta misma cuenta
  const suya = (r: unknown, ext: string) => typeof r === "string" && r.startsWith(user.id + "/") && new RegExp(`^[a-z0-9]+\\.(${ext})$`).test(r.slice(user.id.length + 1));
  if ((sobre !== "app" && sobre !== "web") || texto.length > 2000 || (texto.length < 3 && !audio) ||
    fotos.length > 4 || !fotos.every((f) => suya(f, "jpg")) || (audio !== null && !suya(audio, "m4a|webm|ogg"))) {
    return responder(400, { error: "datos" });
  }

  const desde = new Date(Date.now() - 86400000).toISOString();
  const { count, error: eCuenta } = await sb.from("sugerencias").select("id", { count: "exact", head: true })
    .eq("user_id", user.id).gte("creado", desde);
  if (eCuenta) { console.error("contar", eCuenta.message); return responder(500, { error: "guardar" }); }
  if ((count ?? 0) >= MAX_DIA) return responder(429, { error: "limite" });

  const { data: fila, error: eGuardar } = await sb.from("sugerencias")
    .insert({ user_id: user.id, correo: user.email ?? "", sobre, texto, fotos, audio }).select("id").single();
  if (eGuardar) { console.error("guardar", eGuardar.message); return responder(500, { error: "guardar" }); }

  // A partir de aquí ya está guardada: si el correo falla, no se pierde nada
  let avisado = false;
  try {
    avisado = await avisar(sb, user.email ?? "", sobre, texto, fila.id, fotos as string[], audio as string | null);
    if (avisado) await sb.from("sugerencias").update({ avisado: true }).eq("id", fila.id);
  } catch (e) { console.error("correo", String(e)); }
  return responder(200, { ok: true, avisado });
});

// deno-lint-ignore no-explicit-any
async function avisar(sb: any, de: string, sobre: string, texto: string, id: string, fotos: string[], audio: string | null): Promise<boolean> {
  const clave = Deno.env.get("RESEND_API_KEY");
  if (!clave) { console.warn("Falta RESEND_API_KEY: no se manda el correo"); return false; }
  let destino = [Deno.env.get("SUGERENCIAS_DESTINO") ?? ""].filter(Boolean);
  if (!destino.length) {
    const { data } = await sb.from("administradores").select("user_id");
    for (const a of data ?? []) {
      const { data: u } = await sb.auth.admin.getUserById(a.user_id);
      if (u?.user?.email) destino.push(u.user.email);
    }
  }
  if (!destino.length) { console.warn("No hay administradores"); return false; }
  // capturas y audio van adjuntos; si alguno no se puede leer, el correo sale sin él
  const adjuntos: { filename: string; content: string }[] = [];
  for (const [i, ruta] of [...fotos, ...(audio ? [audio] : [])].entries()) {
    const { data, error } = await sb.storage.from("sugerencias").download(ruta);
    if (error || !data) { console.error("adjunto", error?.message); continue; }
    const ext = ruta.split(".").pop();
    adjuntos.push({ filename: ruta === audio ? `audio.${ext}` : `captura-${i + 1}.${ext}`, content: encodeBase64(await data.arrayBuffer()) });
  }
  const corto = texto.replace(/\s+/g, " ") || "nota de voz";
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${clave}`, "Content-Type": "application/json", "Idempotency-Key": id },
    signal: AbortSignal.timeout(20000),
    body: JSON.stringify({
      from: Deno.env.get("SUGERENCIAS_REMITENTE") ?? "nuiblanche <onboarding@resend.dev>",
      to: destino,
      ...(adjuntos.length ? { attachments: adjuntos } : {}),
      ...(de ? { reply_to: de } : {}),
      subject: `Sugerencia para la ${sobre}: ${corto.length > 60 ? corto.slice(0, 57) + "…" : corto}`,
      text: `Cambio pedido para la ${sobre}:\n\n${texto || "(Va en el audio)"}\n\n${adjuntos.length ? "Adjuntos: " + adjuntos.map((a) => a.filename).join(", ") + "\n\n" : ""}— ${de || "cuenta sin correo"}\n\nMárcalo como hecho en la app, en Sugerencias.`,
    }),
  });
  if (!r.ok) console.error("resend", r.status, await r.text());
  return r.ok;
}
