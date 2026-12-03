// Edge Function erp-verificar-pagamentos (Deno), 12/11/2026: a verificação automática do pagamento no ERP, sem ninguém com a página aberta.
// Quem a chama é o pg_cron, de 10 em 10 minutos (fn_erp_verificar_agendado, migration 20270115400000), com o token do Vault
// 'erp_verificar_segredo'. Não há sessão: confere-se o token na base (fn_erp_verificar_segredo_confere) e trabalha-se com o service_role.
// 03/12/2026: a Eticadata sai e entra o TOConline. As organizações ligadas ao TOConline (erp_ligacoes) leem lá, pela API; as outras
// ainda pela ponte do Eticadata, se estiver configurada (ERP_PONTE_URL, ERP_PONTE_TOKEN; ERP_PONTE_ORGS limita as organizações).
// Ordem: só POST -> token -> as faturas por pagar (neg_erp_por_verificar) -> cada uma no ERP dela -> neg_erp_registar_leitura (paga
// no ERP, com o NIF e o total certos: valida o pagamento com o recibo do ERP, como o «Verificar no ERP» do browser).
// Responde com o resumo da volta: as contas e os números das faturas validadas (sem nomes de clientes nem NIF).
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.80.0";
import { configPonte, lerNaPonte, orgsDaPonte, verificarPagamentos, type Pendente, type Registo, type Resumo } from "../_shared/erpVerificar.ts";
import { leitorToc, orgsDoToconline } from "../_shared/toconlineLigacao.ts";

const LIMITE = 60;
type PendenteOrg = Pendente & { organization_id: string };

Deno.serve(async (req: Request): Promise<Response> => {
  const resp = (status: number, corpo: unknown) =>
    new Response(JSON.stringify(corpo), { status, headers: { "Content-Type": "application/json" } });
  if (req.method !== "POST") return resp(405, { erro: "Método não permitido." });

  const url = Deno.env.get("SUPABASE_URL"), chave = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !chave) {
    console.error("erp-verificar-pagamentos: configuracao do ambiente incompleta");
    return resp(500, { erro: "Serviço indisponível." });
  }
  const token = /^Bearer\s+(\S+)\s*$/i.exec(req.headers.get("Authorization") ?? "")?.[1] ?? "";
  if (token.length < 32) return resp(401, { erro: "Sem autorização." });

  const sb = createClient(url, chave, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: certo, error: eToken } = await sb.rpc("fn_erp_verificar_segredo_confere", { p_token: token });
  if (eToken) {
    console.error("erp-verificar-pagamentos: a verificacao do token falhou", eToken.code);
    return resp(500, { erro: "Não foi possível verificar o pedido." });
  }
  if (certo !== true) return resp(401, { erro: "Sem autorização." });

  const registar = async (faturaId: string, leitura: Record<string, unknown>): Promise<Registo> => {
    const { data, error } = await sb.rpc("neg_erp_registar_leitura", { p_fatura: faturaId, p_erp: leitura });
    if (error) {
      console.error("erp-verificar-pagamentos: registar a leitura falhou", error.code);
      return { acao: "erro" };
    }
    return (data ?? {}) as Registo;
  };

  const voltas: Record<string, Resumo> = {};
  // 1. o TOConline, organização a organização (cada uma com o seu cliente da API)
  const toc = await orgsDoToconline(sb);
  for (const org of toc) {
    const ler = await leitorToc(sb, org);
    if (!ler) continue;
    const { data: lista, error } = await sb.rpc("neg_erp_por_verificar", { p_orgs: [org], p_limite: LIMITE });
    if (error) { console.error("erp-verificar-pagamentos: a lista das faturas falhou", error.code); continue; }
    if (!lista?.length) continue;
    voltas[`toconline:${org.slice(0, 8)}`] = await verificarPagamentos({ pendentes: lista as Pendente[], ler, registar, intervaloMs: 300 });
  }

  // 2. a ponte do Eticadata (as organizações que ainda não passaram para o TOConline)
  const ponte = configPonte((k) => Deno.env.get(k));
  if (ponte) {
    const { data: lista, error } = await sb.rpc("neg_erp_por_verificar", { p_orgs: orgsDaPonte(Deno.env.get("ERP_PONTE_ORGS")), p_limite: LIMITE });
    if (error) console.error("erp-verificar-pagamentos: a lista das faturas falhou", error.code);
    const resto = ((lista ?? []) as PendenteOrg[]).filter((p) => !toc.includes(p.organization_id));
    if (resto.length) voltas.eticadata = await verificarPagamentos({ pendentes: resto, ler: (numero) => lerNaPonte(ponte, numero), registar });
  }

  if (!toc.length && !ponte) return resp(503, { erro: "Nenhum ERP configurado (TOConline ou a ponte do Eticadata)." });
  const resumo = Object.fromEntries(Object.entries(voltas).map(([k, r]) => { const { pagas, ...contas } = r; return [k, { ...contas, pagas: pagas.length }]; }));
  console.log("erp-verificar-pagamentos", JSON.stringify(resumo));
  return resp(200, voltas);
});
