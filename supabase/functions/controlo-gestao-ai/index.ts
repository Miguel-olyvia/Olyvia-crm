// controlo-gestao-ai — ligação do Deno.serve às dependências reais. A lógica está em handler.ts (testável sem rede).
import { createClient } from "npm:@supabase/supabase-js@2.45.0";
import { getCorsHeaders } from "../_shared/cors.ts";
import { initSentry, captureError } from "../_shared/sentry.ts";
import { checkRateLimit, recordRateLimitAttempt } from "../_shared/rateLimit.ts";
import { checkAndConsumeAiCredits, refundAiCredits } from "../_shared/aiCredits.ts";
import { getAiGatewayKey } from "../_shared/aiGateway.ts";
import { LIMITE_DIA, LIMITE_MINUTO, tratarPedido } from "./handler.ts";

initSentry();

const GEMINI = "https://generativelanguage.googleapis.com/v1beta";

const MODELOS = {
  principal: Deno.env.get("CONTROLO_GESTAO_MODELO") ?? "gemini-3.8-flash",
  reserva: Deno.env.get("CONTROLO_GESTAO_MODELO_RESERVA") ?? "gemini-3.5-flash",
  // o modelo leve que a app já usa nas respostas rápidas (ai-assistant, chat-widget-ai, ...)
  rapido: Deno.env.get("CONTROLO_GESTAO_MODELO_RAPIDO") ?? "gemini-3.5-flash-lite",
};

Deno.serve(async (req) => {
  const cors = getCorsHeaders(req);
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });

  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
    const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    return await tratarPedido(req, {
      admin,
      clienteUtilizador: (authHeader) =>
        createClient(url, anon, {
          global: { headers: { Authorization: authHeader } },
          auth: { autoRefreshToken: false, persistSession: false },
        }),
      // 07/12: regista a tentativa ANTES de contar (antes contava e só depois registava: pedidos em paralelo passavam todos).
      // A contagem já inclui esta tentativa, por isso o máximo sobe 1 para o limite continuar o mesmo.
      limitar: async (utilizador) => {
        await Promise.all([
          recordRateLimitAttempt(admin, LIMITE_MINUTO.bucket, utilizador),
          recordRateLimitAttempt(admin, LIMITE_DIA.bucket, utilizador),
        ]);
        for (const l of [LIMITE_MINUTO, LIMITE_DIA]) {
          const r = await checkRateLimit(admin, { ...l, maxAttempts: l.maxAttempts + 1, identifier: utilizador });
          if (!r.allowed) return r;
        }
        return { allowed: true, retryAfterSeconds: 0 };
      },
      cobrar: (org, n) => checkAndConsumeAiCredits(admin, org, n),
      reembolsar: (org, n) => refundAiCredits(admin, org, n),
      chamarModelo: async (modelo, corpo, sinal) => {
        const r = await fetch(`${GEMINI}/models/${encodeURIComponent(modelo)}:generateContent`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": getAiGatewayKey() },
          body: JSON.stringify(corpo),
          signal: sinal,
        });
        // o corpo do erro não se regista (pode ecoar partes do pedido); só o estado
        if (!r.ok) {
          await r.body?.cancel();
          return { status: r.status };
        }
        return { status: r.status, json: await r.json() };
      },
      modelos: MODELOS,
      // a chave do selo das chamadas (selo.ts): uma própria se existir, senão derivada da service role (nunca sai daqui)
      segredoSelo: Deno.env.get("CONTROLO_GESTAO_SELO") ?? `cg-selo:${Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")}`,
      cors,
      registar: (m) => console.log(JSON.stringify(m)),
    });
  } catch (e) {
    // só o tipo do erro; nunca o pedido
    console.error("controlo-gestao-ai: erro inesperado", e instanceof Error ? e.name : typeof e);
    await captureError(e, { function: "controlo-gestao-ai" });
    return new Response(JSON.stringify({ erro: "Erro interno.", codigo: "modelo_indisponivel" }), {
      status: 503,
      headers: { ...cors, "Content-Type": "application/json" },
    });
  }
});
