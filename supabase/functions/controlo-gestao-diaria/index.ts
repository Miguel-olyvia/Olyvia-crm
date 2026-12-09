// controlo-gestao-diaria — ligação do Deno.serve às dependências reais. A lógica está em diaria.ts (testável sem rede).
// Chamada só pelo pg_cron (cg_an_diaria_disparar, migração 20270136300000) com o token do Vault 'cg_diaria_segredo';
// verify_jwt = false (o token confere-se em cg_an_diaria_segredo_confere, só com o service_role).
import { createClient } from "npm:@supabase/supabase-js@2.45.0";
import { initSentry, captureError } from "../_shared/sentry.ts";
import { checkAndConsumeAiCredits } from "../_shared/aiCredits.ts";
import { getAiGatewayKey } from "../_shared/aiGateway.ts";
import { resolveOrganizationSmtp, sendEmailViaSMTP } from "../_shared/smtp.ts";
import { tratarDiaria } from "./diaria.ts";
import { comPainel } from "./painel.ts";

initSentry();

const GEMINI = "https://generativelanguage.googleapis.com/v1beta";

Deno.serve(async (req) => {
  try {
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const tabela = () => admin.from("cg_analista_analises");
    return await tratarDiaria(req, {
      segredoConfere: async (token) => {
        const { data, error } = await admin.rpc("cg_an_diaria_segredo_confere", { p_token: token });
        return !error && data === true;
      },
      agora: () => new Date(),
      lerAnalise: async (org, user, dia) => {
        const { data } = await tabela().select("estado, criado_em, erro").eq("org_id", org).eq("user_id", user).eq("dia", dia).maybeSingle();
        return data ?? null;
      },
      // 09/12: a hora da reserva (criado_em) é a marca desta execução; uma linha 'feita' nunca é reservada outra vez
      reservar: async (org, user, dia, semNomes) => {
        const marca = new Date().toISOString();
        const linha = {
          org_id: org, user_id: user, dia, estado: "a_gerar", sem_nomes: semNomes, criado_em: marca,
          erro: null, texto: null, numeros: null, feito_em: null, email_enviado: false,
        };
        const novo = await tabela().upsert(linha, { onConflict: "org_id,user_id,dia", ignoreDuplicates: true });
        if (novo.error) throw new Error("reserva_falhou");
        const { data, error } = await tabela().update(linha).eq("org_id", org).eq("user_id", user).eq("dia", dia).neq("estado", "feita").select("id");
        if (error) throw new Error("reserva_falhou");
        return data && data.length > 0 ? marca : null;
      },
      concluir: async (org, user, dia, reserva, campos) => {
        const { data, error } = await tabela().update(campos).eq("org_id", org).eq("user_id", user).eq("dia", dia)
          .eq("estado", "a_gerar").eq("criado_em", reserva).select("id");
        if (error) throw new Error("conclusao_falhou");
        return !!data && data.length > 0;
      },
      anterior: async (org, user, dia) => {
        const { data } = await tabela().select("dia, numeros").eq("org_id", org).eq("user_id", user).eq("estado", "feita").lt("dia", dia)
          .order("dia", { ascending: false }).limit(1).maybeSingle();
        return data && data.numeros ? { dia: data.dia, numeros: data.numeros } : null;
      },
      terminar: async (org, user, dia, campos) => {
        await tabela().update(campos).eq("org_id", org).eq("user_id", user).eq("dia", dia);
      },
      ler: async (fn, org, user, args) => {
        const { data, error } = await admin.rpc("cg_servidor_ler", { p_fn: fn, p_org: org, p_user: user, p_args: args ?? {} });
        if (error) throw Object.assign(new Error("leitura"), { code: error.code });
        return data;
      },
      // 09/12: cobra-se só no fim, com a análise gravada (diaria.ts): já não há créditos a devolver
      cobrar: (org, n) => checkAndConsumeAiCredits(admin, org, n),
      emailDe: async (user) => {
        const { data } = await admin.auth.admin.getUserById(user);
        return data?.user?.email ?? null;
      },
      // direto pelo SMTP da organização (como o convite de admissão): nada do corpo fica em email_logs
      enviar: async (org, msg) => {
        try {
          const r = await resolveOrganizationSmtp(admin, org);
          if (!r) return "smtp_nao_configurado";
          await sendEmailViaSMTP(r.smtp, msg);
          return "enviado";
        } catch {
          return "smtp_falhou";
        }
      },
      chamarModelo: async (modelo, corpo, sinal) => {
        const r = await fetch(`${GEMINI}/models/${encodeURIComponent(modelo)}:generateContent`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": getAiGatewayKey() },
          body: JSON.stringify(corpo),
          signal: sinal,
        });
        if (!r.ok) {
          await r.body?.cancel();
          return { status: r.status };
        }
        return { status: r.status, json: await r.json() };
      },
      modelos: {
        principal: Deno.env.get("CONTROLO_GESTAO_MODELO") ?? "gemini-3.8-flash",
        reserva: Deno.env.get("CONTROLO_GESTAO_MODELO_RESERVA") ?? "gemini-3.5-flash",
      },
      comPainel,
      registar: (m) => console.log(JSON.stringify(m)),
    });
  } catch (e) {
    console.error("controlo-gestao-diaria: erro inesperado", e instanceof Error ? e.name : typeof e);
    await captureError(e, { function: "controlo-gestao-diaria" });
    return new Response(JSON.stringify({ erro: "Erro interno." }), { status: 500, headers: { "Content-Type": "application/json" } });
  }
});
