// =============================================================================================
// bmg-portal — Portal do cliente BMG-Services (Fase 5). SÓ para a base de RH até à promoção.
// =============================================================================================
// Ações (POST JSON, sempre com o JWT de quem chama no Authorization):
//
//  · convidar        { action, utilizador_id, login_url?, nova_password? }   — quem convida: colaborador com bmg.portal.gerir
//      1. bmg_portal_preparar_convite (com o JWT de quem chama: a permissão é verificada na BD) → email, nome, empresa…
//      2. procura a conta pelo email (get_auth_user_id_by_email); se não existir, cria-a (service role) com password
//         temporária, email confirmado e user_metadata.admin_created = 'true' (o gatilho handle_new_user NÃO cria
//         anew_users nem ficha: o cliente do portal não é utilizador do CRM).
//      3. bmg_portal_ligar_conta (com o JWT de quem chama) → recusa contas de colaboradores e emails diferentes.
//      4. envia o email (SMTP do utilizador/empresa, como create-client-portal-access).
//      Conta que já existia: a password NÃO muda (pode ser usada noutro portal), salvo nova_password = true e a conta ter
//      sido criada por esta função (user_metadata.bmg_portal = true). A password só volta na resposta com nova_password e
//      o email enviado (entrega manual deliberada, mesma regra BASE-USR-012 da Mudelar); nunca quando o SMTP falha.
//
//  · enviar_codigo   { action, estimativa_id }                               — quem pede: o cliente do portal
//      bmg_portal_otp_alvo (com o JWT do cliente: confirma acesso, «pode aprovar», estimativa enviada e telemóvel) →
//      máximo 3 códigos por estimativa em 10 minutos → ENVIOS_SO_PARA → grava em sms_otp_codes (5 minutos, ligado a esta
//      conta) → SMS pela SMSAPI.
//
//  · verificar_codigo { action, estimativa_id, codigo }                      — o cliente do portal
//      Marca o código como verificado (no máximo 3 tentativas). Depois o ecrã chama a RPC
//      bmg_portal_decidir_estimativa(estimativa, aprovada, nota) nos 10 minutos seguintes; a RPC consome o código.
//
//  · publicar_proposta { action, oportunidade_id, login_url? }                — quem publica: comercial com bmg.comercial.editar
//      (F2d) 1. bmg_publicar_proposta_portal (JWT de quem chama): só com a proposta apresentada na R2 e válida; cria ou
//      reutiliza (pelo email da lead) o acesso de PROSPECT e a publicação. Idempotente: repetir = reenviar o convite.
//      2. bmg_portal_preparar_convite_prospect → 3. conta: a mesma lógica de «convidar» (procura pelo email; se não existir,
//      cria com password temporária e admin_created) → 4. bmg_portal_ligar_conta_prospect → 5. email «a sua proposta está
//      no portal». Uma conta que já existia (p. ex. cliente de outro edifício) entra com a password que já tem. Nunca devolve
//      a password na resposta.
//
//  · enviar_codigo_proposta    { action, publicacao_id }                     — o prospect (F2d)
//  · verificar_codigo_proposta { action, publicacao_id, codigo }             — o prospect (F2d)
//      Iguais a enviar_codigo/verificar_codigo, com bmg_portal_proposta_otp_alvo e sms_otp_codes reference_type
//      'bmg_proposta' / purpose 'bmg_proposta_aceitar' / reference_id = publicação. Depois o ecrã chama
//      bmg_portal_aceitar_proposta(publicacao, pacote) nos 10 minutos seguintes; a RPC consome o código.
//
// Login do cliente: o mesmo da Mudelar (portal-login, email + password). Segredos usados: SUPABASE_URL,
// SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY, SMSAPI_TOKEN, SITE_URL, ENVIOS_SO_PARA (opcional).
//
// Deploy (NÃO feito; só com aprovação, só no ramo RH):
//   supabase functions deploy bmg-portal --project-ref uetjghdkwbywbftedtth --use-api
// =============================================================================================
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { z } from "npm:zod";
import { getCorsHeaders } from "../_shared/cors.ts";
import { initSentry, captureError } from "../_shared/sentry.ts";
import { resolveSmtpForAuthenticatedUser, sendEmailViaSMTP, sanitizeSmtpError, smtpNotFoundMessage } from "../_shared/smtp.ts";
import { lerListaEnvios, MENSAGEM_BLOQUEIO, telefonePermitido } from "../_shared/enviosPermitidos.ts";
import { detectClientIp, detectUserAgent } from "../_shared/clientIp.ts";

initSentry();

const OTP_PURPOSE = "bmg_estimativa_decisao";
const OTP_REF_TYPE = "bmg_estimativa";
const OTP_PURPOSE_PROPOSTA = "bmg_proposta_aceitar";
const OTP_REF_TYPE_PROPOSTA = "bmg_proposta";

const uuid = z.string().uuid();
const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("convidar"), utilizador_id: uuid, login_url: z.string().url().max(300).optional(), nova_password: z.boolean().optional() }),
  z.object({ action: z.literal("enviar_codigo"), estimativa_id: uuid }),
  z.object({ action: z.literal("verificar_codigo"), estimativa_id: uuid, codigo: z.string().regex(/^\s*\d{6}\s*$/) }),
  z.object({ action: z.literal("publicar_proposta"), oportunidade_id: uuid, login_url: z.string().url().max(300).optional() }),
  z.object({ action: z.literal("enviar_codigo_proposta"), publicacao_id: uuid }),
  z.object({ action: z.literal("verificar_codigo_proposta"), publicacao_id: uuid, codigo: z.string().regex(/^\s*\d{6}\s*$/) }),
]);

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((_, reject) => setTimeout(() => reject(new Error(`${label}_timeout`)), ms)),
  ]);
}

function gerarPassword(length = 10): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";
  const arr = new Uint8Array(length);
  crypto.getRandomValues(arr);
  let r = "";
  for (let i = 0; i < length; i++) r += chars[arr[i] % chars.length];
  return r;
}

function escapeHtml(s: string): string {
  return String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#x27;");
}

// "+351 910 000 301" / "910000301" → "351910000301" (formato da SMSAPI)
function telefoneSms(t: string): string {
  let d = String(t || "").replace(/[^0-9]/g, "");
  if (d.length === 9) d = "351" + d;
  return d;
}

// Erros da BD com código BMGnnn → mensagem legível, sem detalhes internos
function erroBd(err: any): { status: number; body: Record<string, unknown> } {
  const msg = String(err?.message || "");
  const m = msg.match(/^(BMG\d{3}):\s*(.*)$/s);
  if (m) {
    const status = m[1] === "BMG002" || m[1] === "BMG075" ? 403 : m[1] === "BMG004" ? 404 : 400;
    return { status, body: { error: m[1], message: m[2] } };
  }
  return { status: 500, body: { error: "erro_bd", message: "Não foi possível concluir. Tente novamente." } };
}

serve(async (req) => {
  const cors = getCorsHeaders(req);
  const json = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" });

  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

    const authHeader = req.headers.get("Authorization") || "";
    if (!authHeader.startsWith("Bearer ")) return json(401, { error: "Unauthorized" });
    // cliente com o JWT de quem chama: as RPC verificam permissões e auth.uid() na BD
    const caller = createClient(url, anonKey, { global: { headers: { Authorization: authHeader } } });
    let user: any;
    try {
      const { data, error } = await withTimeout(caller.auth.getUser(authHeader.slice(7)), 5000, "auth_getUser");
      if (error || !data?.user) return json(401, { error: "Unauthorized" });
      user = data.user;
    } catch {
      return json(503, { error: "auth_unavailable", message: "Serviço de autenticação indisponível. Tente novamente." });
    }

    const parsed = schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return json(400, { error: "invalid_request", details: parsed.error.issues });
    const body = parsed.data;

    // ------------------------------------------------------------------------------------------ convidar
    if (body.action === "convidar") {
      const { data: conv, error: convErr } = await caller.rpc("bmg_portal_preparar_convite", { p_id: body.utilizador_id });
      if (convErr) { const e = erroBd(convErr); return json(e.status, e.body); }
      const email = String(conv.email).toLowerCase();
      const nome = String(conv.nome || "");
      const empresa = String(conv.empresa || "BMG-Services");

      let authUserId: string | null = conv.auth_user_id ?? null;
      if (authUserId) {
        const { data: u } = await admin.auth.admin.getUserById(authUserId);
        if (!u?.user) authUserId = null;
      }
      if (!authUserId) {
        const { data: porEmail } = await admin.rpc("get_auth_user_id_by_email", { p_email: email });
        authUserId = porEmail ? String(porEmail) : null;
      }

      let password: string | null = null;
      let contaNova = false;
      if (!authUserId) {
        password = gerarPassword();
        const { data: novo, error: criarErr } = await admin.auth.admin.createUser({
          email,
          password,
          email_confirm: true,
          // admin_created: o gatilho handle_new_user não cria anew_users/ficha (o cliente do portal não é do CRM)
          user_metadata: { admin_created: "true", full_name: nome, bmg_portal: true },
        });
        if (criarErr || !novo?.user) {
          console.error("[bmg-portal] createUser:", criarErr?.message);
          return json(500, { error: "criar_conta", message: "Não foi possível criar a conta do portal." });
        }
        authUserId = novo.user.id;
        contaNova = true;
      } else if (body.nova_password) {
        const { data: u } = await admin.auth.admin.getUserById(authUserId);
        if (u?.user?.user_metadata?.bmg_portal !== true) {
          return json(400, { error: "conta_partilhada", message: "Esta conta não foi criada pelo portal BMG: a password não é alterada aqui." });
        }
      }

      const { error: ligErr } = await caller.rpc("bmg_portal_ligar_conta", { p_id: body.utilizador_id, p_auth_user: authUserId });
      if (ligErr) {
        if (contaNova) { try { await admin.auth.admin.deleteUser(authUserId!); } catch { /* limpeza best-effort */ } }
        const e = erroBd(ligErr); return json(e.status, e.body);
      }
      if (!contaNova && body.nova_password) {
        password = gerarPassword();
        const { error: pErr } = await admin.auth.admin.updateUserById(authUserId!, { password });
        if (pErr) return json(500, { error: "password", message: "Não foi possível definir a nova password." });
      }

      const site = Deno.env.get("SITE_URL")?.replace(/\/$/, "") || "https://www.olyvia-ai.com";
      const loginUrl = body.login_url || `${site}/auth`;
      const smtp = await resolveSmtpForAuthenticatedUser(admin, { authUserId: user.id, organizationId: conv.organization_id });
      const base = { success: true, conta_nova: contaNova, email, login_url: loginUrl };
      if (!smtp) {
        return json(200, { ...base, smtp_status: "not_found", smtp_warning: true, message: `Acesso ligado a ${email}. ${smtpNotFoundMessage()}` });
      }
      const edificios = Array.isArray(conv.edificios) ? conv.edificios.map((e: any) => escapeHtml(e?.nome ?? e)).join(", ") : "";
      const html = `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
          <h2 style="color:#333;">Ol&aacute;, ${escapeHtml(nome)}!</h2>
          <p>A <strong>${escapeHtml(empresa)}</strong> deu-lhe acesso ao portal do cliente${edificios ? ` para: <strong>${edificios}</strong>` : ""}.</p>
          <p>No portal acompanha as ocorr&ecirc;ncias e os pedidos do edif&iacute;cio, os contratos, as faturas e o relat&oacute;rio mensal.</p>
          <div style="background:#f5f5f5;border-radius:8px;padding:16px;margin:20px 0;">
            <p style="margin:0 0 4px;"><a href="${escapeHtml(loginUrl)}" style="color:#2563eb;">${escapeHtml(loginUrl)}</a></p>
            <p style="margin:0 0 4px;"><strong>Email:</strong> ${escapeHtml(email)}</p>
            ${password ? `<p style="margin:0;"><strong>Password tempor&aacute;ria:</strong> ${escapeHtml(password)}</p>`
                       : `<p style="margin:0;">Entre com a password que j&aacute; usa nesta conta.</p>`}
          </div>
          ${password ? `<p style="color:#666;font-size:14px;">Recomendamos que altere a password no primeiro acesso.</p>` : ""}
          <p style="color:#999;font-size:12px;">Tratamos apenas o nome, email, telefone e cargo para lhe dar acesso. Pode pedir a remo&ccedil;&atilde;o do acesso ao seu gestor.</p>
        </div>`;
      try {
        await sendEmailViaSMTP(smtp.smtp, { to: email, subject: `Acesso ao portal do cliente — ${escapeHtml(empresa)}`, html });
      } catch (err) {
        return json(200, { ...base, smtp_status: "send_failed", smtp_warning: true, smtp_error_safe: sanitizeSmtpError(err),
          message: `Acesso ligado a ${email}, mas o email não foi enviado.` });
      }
      const resp: Record<string, unknown> = { ...base, smtp_status: "sent", message: `Convite enviado para ${email}.` };
      if (body.nova_password && password) { resp.temp_password = password; resp.credentials_for_manual_delivery = true; }
      return json(200, resp);
    }

    // ------------------------------------------------------------------------------------------ publicar a proposta (F2d)
    if (body.action === "publicar_proposta") {
      const { data: pub, error: pubErr } = await caller.rpc("bmg_publicar_proposta_portal", { p_id: body.oportunidade_id });
      if (pubErr) { const e = erroBd(pubErr); return json(e.status, e.body); }
      const publicacaoId = String(pub.publicacao_id);
      const { data: conv, error: convErr } = await caller.rpc("bmg_portal_preparar_convite_prospect", { p_publicacao: publicacaoId });
      if (convErr) { const e = erroBd(convErr); return json(e.status, e.body); }
      const email = String(conv.email).toLowerCase();
      const nome = String(conv.nome || "");
      const empresa = String(conv.empresa || "BMG-Services");

      let authUserId: string | null = conv.auth_user_id ?? null;
      if (authUserId) {
        const { data: u } = await admin.auth.admin.getUserById(authUserId);
        if (!u?.user) authUserId = null;
      }
      if (!authUserId) {
        const { data: porEmail } = await admin.rpc("get_auth_user_id_by_email", { p_email: email });
        authUserId = porEmail ? String(porEmail) : null;
      }
      let password: string | null = null;
      let contaNova = false;
      if (!authUserId) {
        password = gerarPassword();
        const { data: novo, error: criarErr } = await admin.auth.admin.createUser({
          email,
          password,
          email_confirm: true,
          // admin_created: o gatilho handle_new_user não cria anew_users/ficha (o prospect não é do CRM)
          user_metadata: { admin_created: "true", full_name: nome, bmg_portal: true },
        });
        if (criarErr || !novo?.user) {
          console.error("[bmg-portal] createUser (prospect):", criarErr?.message);
          return json(500, { error: "criar_conta", message: "Não foi possível criar a conta do portal.", publicacao_id: publicacaoId });
        }
        authUserId = novo.user.id;
        contaNova = true;
      }
      const { error: ligErr } = await caller.rpc("bmg_portal_ligar_conta_prospect", { p_publicacao: publicacaoId, p_auth_user: authUserId });
      if (ligErr) {
        if (contaNova) { try { await admin.auth.admin.deleteUser(authUserId!); } catch { /* limpeza best-effort */ } }
        const e = erroBd(ligErr); return json(e.status, { ...e.body, publicacao_id: publicacaoId });
      }

      const site = Deno.env.get("SITE_URL")?.replace(/\/$/, "") || "https://www.olyvia-ai.com";
      const loginUrl = body.login_url || `${site}/auth`;
      const base = { success: true, publicacao_id: publicacaoId, ja_publicada: !!pub.ja_publicada, conta_nova: contaNova, email, login_url: loginUrl };
      const smtp = await resolveSmtpForAuthenticatedUser(admin, { authUserId: user.id, organizationId: conv.organization_id });
      if (!smtp) {
        return json(200, { ...base, smtp_status: "not_found", smtp_warning: true, message: `Proposta publicada para ${email}. ${smtpNotFoundMessage()}` });
      }
      const validade = conv.valida_ate ? new Date(conv.valida_ate + "T00:00:00").toLocaleDateString("pt-PT") : "";
      const html = `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
          <h2 style="color:#333;">Ol&aacute;, ${escapeHtml(nome)}!</h2>
          <p>A <strong>${escapeHtml(empresa)}</strong> deixou no portal do cliente a proposta que lhe apresent&aacute;mos para
             <strong>${escapeHtml(String(conv.lead_nome || ""))}</strong>${validade ? `, v&aacute;lida at&eacute; <strong>${escapeHtml(validade)}</strong>` : ""}.</p>
          <p>No portal pode rever a proposta, escolher o pacote e aceit&aacute;-la com um c&oacute;digo enviado por SMS.</p>
          <div style="background:#f5f5f5;border-radius:8px;padding:16px;margin:20px 0;">
            <p style="margin:0 0 4px;"><a href="${escapeHtml(loginUrl)}" style="color:#2563eb;">${escapeHtml(loginUrl)}</a></p>
            <p style="margin:0 0 4px;"><strong>Email:</strong> ${escapeHtml(email)}</p>
            ${password ? `<p style="margin:0;"><strong>Password tempor&aacute;ria:</strong> ${escapeHtml(password)}</p>`
                       : `<p style="margin:0;">Entre com a password que j&aacute; usa nesta conta.</p>`}
          </div>
          ${password ? `<p style="color:#666;font-size:14px;">Recomendamos que altere a password no primeiro acesso.</p>` : ""}
          <p style="color:#999;font-size:12px;">Tratamos apenas o nome, email e telefone para lhe dar acesso &agrave; proposta. O acesso termina quando a proposta deixa de ser v&aacute;lida ou a pedido.</p>
        </div>`;
      try {
        await sendEmailViaSMTP(smtp.smtp, { to: email, subject: `A sua proposta ${escapeHtml(empresa)} está no portal do cliente`, html });
      } catch (err) {
        return json(200, { ...base, smtp_status: "send_failed", smtp_warning: true, smtp_error_safe: sanitizeSmtpError(err),
          message: `Proposta publicada para ${email}, mas o email não foi enviado.` });
      }
      return json(200, { ...base, smtp_status: "sent", message: `Proposta publicada e convite enviado para ${email}.` });
    }

    // ------------------------------------------------------------------------------------------ código SMS
    // estimativa (F5) ou proposta (F2d): muda só a RPC de alvo, a referência e o texto do SMS
    const daProposta = body.action === "enviar_codigo_proposta" || body.action === "verificar_codigo_proposta";
    const refId: string = daProposta ? (body as any).publicacao_id : (body as any).estimativa_id;
    const refType = daProposta ? OTP_REF_TYPE_PROPOSTA : OTP_REF_TYPE;
    const purpose = daProposta ? OTP_PURPOSE_PROPOSTA : OTP_PURPOSE;
    const { data: alvo, error: alvoErr } = daProposta
      ? await caller.rpc("bmg_portal_proposta_otp_alvo", { p_publicacao: refId })
      : await caller.rpc("bmg_portal_otp_alvo", { p_estimativa: refId });
    if (alvoErr) { const e = erroBd(alvoErr); return json(e.status, e.body); }

    if (body.action === "enviar_codigo" || body.action === "enviar_codigo_proposta") {
      const tel = telefoneSms(alvo.telefone);
      const dezMin = new Date(Date.now() - 10 * 60 * 1000).toISOString();
      const { count } = await admin.from("sms_otp_codes").select("id", { count: "exact", head: true })
        .eq("reference_id", refId).eq("reference_type", refType).eq("purpose", purpose).gte("created_at", dezMin);
      if ((count || 0) >= 3) return json(429, { error: "rate_limit", message: "Demasiados pedidos. Aguarde alguns minutos." });
      if (!telefonePermitido("+" + tel, lerListaEnvios(Deno.env.get("ENVIOS_SO_PARA")))) {
        return json(200, { error: "sms_bloqueado_teste", message: MENSAGEM_BLOQUEIO });
      }
      const smsToken = Deno.env.get("SMSAPI_TOKEN");
      if (!smsToken) return json(500, { error: "sms_nao_configurado", message: "Envio de SMS não configurado." });

      const a = new Uint32Array(1);
      crypto.getRandomValues(a);
      const codigo = String(a[0] % 900000 + 100000);
      const { error: insErr } = await admin.from("sms_otp_codes").insert({
        phone_number: "+" + tel, code: codigo, purpose, reference_id: refId, reference_type: refType,
        auth_user_id: user.id, expires_at: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
        ip_address: detectClientIp(req), user_agent: detectUserAgent(req),
      });
      if (insErr) return json(500, { error: "otp", message: "Não foi possível gerar o código." });

      const valor = Number(alvo.valor || 0).toLocaleString("pt-PT", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      const mensagem = daProposta
        ? `Código para aceitar a proposta BMG-Services: ${codigo}. Válido 5 minutos.`
        : `Código para decidir a estimativa de ${valor} EUR: ${codigo}. Válido 5 minutos.`;
      const smsRes = await fetch("https://api.smsapi.com/sms.do", {
        method: "POST",
        headers: { Authorization: `Bearer ${smsToken}`, "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ to: tel, message: mensagem,
          format: "json", encoding: "utf-8" }),
      });
      const r = await smsRes.json().catch(() => ({ error: true }));
      if (r?.error) {
        console.error("[bmg-portal] SMSAPI erro:", r?.error, r?.message);
        return json(502, { error: "sms_failed", message: "Falha ao enviar o SMS. Tente novamente." });
      }
      return json(200, { success: true, telefone_mascarado: "*".repeat(Math.max(tel.length - 4, 0)) + tel.slice(-4) });
    }

    // verificar_codigo / verificar_codigo_proposta
    const codigoDigitado = String((body as any).codigo);
    const { data: otp } = await admin.from("sms_otp_codes").select("id, code, attempts, max_attempts")
      .eq("reference_id", refId).eq("reference_type", refType).eq("purpose", purpose)
      .eq("auth_user_id", user.id).is("verified_at", null).is("consumed_at", null).gte("expires_at", new Date().toISOString())
      .order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (!otp) return json(400, { error: "expired", message: "Código expirado ou inválido. Peça um novo código." });
    if (otp.attempts >= otp.max_attempts) return json(400, { error: "max_attempts", message: "Tentativas esgotadas. Peça um novo código." });
    // incremento condicional (evita duas tentativas em paralelo contarem como uma)
    const { data: inc } = await admin.from("sms_otp_codes").update({ attempts: otp.attempts + 1 })
      .eq("id", otp.id).eq("attempts", otp.attempts).select("id").maybeSingle();
    if (!inc) return json(409, { error: "tente_novamente", message: "Tente novamente." });
    if (otp.code !== codigoDigitado.trim()) {
      const resto = otp.max_attempts - otp.attempts - 1;
      return json(400, { error: "invalid_code", message: resto > 0 ? `Código incorreto. Restam ${resto} tentativas.` : "Código incorreto. Peça um novo código." });
    }
    await admin.from("sms_otp_codes").update({ verified_at: new Date().toISOString() }).eq("id", otp.id);
    return json(200, { success: true, verified: true, valido_ate: new Date(Date.now() + 10 * 60 * 1000).toISOString() });
  } catch (err: any) {
    console.error("[bmg-portal] erro:", sanitizeSmtpError(err));
    await captureError(err, { function: "bmg-portal" });
    return json(500, { error: "internal_error", message: "Erro interno. Tente novamente." });
  }
});
