// Edge Function hr-avisos-email (Deno), 29/12/2026: envia os avisos do RH por email, um só por pessoa e por dia.
// Quem a chama é o pg_cron (fn_hr_avisos_email_agendado, migration 20270179000000), com o token do Vault 'agentes_segredo'.
// No painel do Supabase: «Verify JWT» DESLIGADO (o token confere-se aqui). SITE_URL (opcional) dá as ligações do email.
// Responde com contas, sem nomes nem emails.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.80.0";
import { resolveOrganizationSmtp, sanitizeSmtpError, sendEmailViaSMTP } from "../_shared/smtp.ts";
import { enviarAvisos, type LoteDoEmail } from "./resumo.ts";

Deno.serve(async (req: Request): Promise<Response> => {
  const resp = (status: number, corpo: unknown) => new Response(JSON.stringify(corpo), { status, headers: { "Content-Type": "application/json" } });
  if (req.method !== "POST") return resp(405, { erro: "Método não permitido." });
  const url = Deno.env.get("SUPABASE_URL"), servico = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !servico) { console.error("hr-avisos-email: configuracao do ambiente incompleta"); return resp(500, { erro: "Serviço indisponível." }); }

  const token = /^Bearer\s+(\S+)\s*$/i.exec(req.headers.get("Authorization") ?? "")?.[1] ?? "";
  if (token.length < 32) return resp(401, { erro: "Sem autorização." });
  const admin = createClient(url, servico, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: certo, error: eToken } = await admin.rpc("fn_agentes_segredo_confere", { p_token: token });
  if (eToken) { console.error("hr-avisos-email: a verificacao do token falhou", eToken.code); return resp(500, { erro: "Não foi possível verificar o pedido." }); }
  if (certo !== true) return resp(401, { erro: "Sem autorização." });

  const endereco = Deno.env.get("SITE_URL")?.trim().replace(/\/+$/, "") ?? "";
  const site = /^https:\/\/[a-z0-9.-]+$/i.test(endereco) ? endereco : null;
  const hoje = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Lisbon" }).format(new Date());
  try {
    const resumo = await enviarAvisos({
      lote: async () => {
        const { data, error } = await admin.rpc("hr_avisos_email_lote");
        if (error) throw new Error(`ler os avisos: ${error.code}`);
        return (data ?? []) as LoteDoEmail[];
      },
      smtp: async (org) => (await resolveOrganizationSmtp(admin, org))?.smtp ?? null,
      enviar: async (smtp, para, email) => {
        try { await sendEmailViaSMTP(smtp, { to: para, subject: email.assunto, html: email.html, text: email.texto }); }
        catch (e) { throw new Error(sanitizeSmtpError(e)); }
      },
      marcar: async (ids, erro) => {
        const { error } = await admin.rpc("hr_avisos_email_marcar", { p_ids: ids, p_erro: erro });
        if (error) throw new Error(`gravar o envio: ${error.code}`);
      },
    }, hoje, site);
    if (resumo.erros.length > 0) console.error("hr-avisos-email: emails por enviar", resumo.falhas, resumo.erros.join(" | "));
    // O texto dos erros fica no registo: pode trazer endereços.
    return resp(resumo.falhas > 0 && resumo.emails === 0 ? 502 : 200, { emails: resumo.emails, falhas: resumo.falhas, avisos: resumo.avisos });
  } catch (e) {
    console.error("hr-avisos-email:", (e as Error).message);
    return resp(500, { erro: "A volta dos avisos falhou." });
  }
});
