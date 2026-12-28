// Edge Function bmg-toconline (Deno), 28/12/2026: as cobranças da BMG Services no TOConline. A ligação (os quatro valores do Dados API)
// grava-se pela erp-toconline, ação «configurar», a mesma da Mudelar. Ações (POST { acao, … }), todas com a sessão de quem pede:
//   · series { organizacao_id }: a ligação responde? As séries e se estão comunicadas à AT. Só lê.
//   · compras { organizacao_id }: o que falta pagar aos fornecedores. Só lê.
//   · testar { fatura_id }: um rascunho sem valor fiscal, lido e apagado.
//   · emitir { fatura_id, total }: a fatura da cobrança. FICA CERTIFICADA. Nunca saem duas (bmg_beta_toc_documentos).
//   · pdf { fatura_id }: o PDF da fatura dessa cobrança.
// Quem pode é a base que o diz (bmg_beta_toc_pode, com a sessão da pessoa). O pago lê-o a erp-verificar-pagamentos, de 10 em 10 minutos.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.80.0";
import { getCorsHeaders } from "../_shared/cors.ts";
import { ErroToc } from "../_shared/toconline.ts";
import { abrir, lerSeries, pdf, Recusa, type Sb } from "../_shared/toconlineServidor.ts";
import { comprasPorPagar, Duvida, emitir, Saiu, erroDaBase, testar, type DadosCobranca } from "../_shared/bmgToconline.ts";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const POR_LIGAR = "A BMG Services ainda não está ligada ao TOConline.";
const ACOES = ["series", "compras", "testar", "emitir", "pdf"];

Deno.serve(async (req: Request): Promise<Response> => {
  const cors = getCorsHeaders(req);
  const resp = (status: number, corpo: unknown) => new Response(JSON.stringify(corpo), { status, headers: { ...cors, "Content-Type": "application/json" } });
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return resp(405, { erro: "Método não permitido." });

  const url = Deno.env.get("SUPABASE_URL"), anon = Deno.env.get("SUPABASE_ANON_KEY"), chave = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anon || !chave) return resp(500, { erro: "Serviço indisponível. Tenta mais tarde." });
  const token = /^Bearer\s+(\S+)\s*$/i.exec(req.headers.get("Authorization") ?? "")?.[1];
  if (!token) return resp(401, { erro: "Sessão em falta. Volta a entrar." });
  const eu = createClient(url, anon, { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false, autoRefreshToken: false } });
  const { data: sessao, error: eSessao } = await eu.auth.getUser(token);
  if (eSessao || !sessao?.user) return resp(401, { erro: "Sessão inválida ou expirada. Volta a entrar." });

  let corpo: Record<string, unknown> | null = null;
  try { corpo = await req.json(); } catch { corpo = null; }
  const acao = typeof corpo?.acao === "string" ? corpo.acao : "", fatura = corpo?.fatura_id;
  if (!ACOES.includes(acao)) return resp(400, { erro: "Ação desconhecida." });
  const daFatura = acao === "testar" || acao === "emitir" || acao === "pdf", alvo = daFatura ? fatura : corpo?.organizacao_id;
  if (typeof alvo !== "string" || !UUID_RE.test(alvo)) return resp(400, { erro: "Pedido inválido." });

  const sb = createClient(url, chave, { auth: { persistSession: false, autoRefreshToken: false } }) as unknown as Sb;
  let org: string | null = null;
  try {
    // a permissão vem da base, com a sessão da pessoa: sem ela, nada do que está em baixo corre
    let dados: DadosCobranca | null = null;
    if (daFatura) {
      const { data, error } = await eu.rpc("bmg_beta_toc_dados", { p_fatura: alvo });
      if (error) throw erroDaBase(error);
      dados = data as DadosCobranca | null;
      if (!dados?.org) throw new Recusa("Esta cobrança não existe.", 404);
      org = dados.org;
    } else {
      const { data, error } = await eu.rpc("bmg_beta_toc_pode", { p_org: alvo });
      if (error) throw erroDaBase(error);
      if (data !== true) throw new Recusa("Sem permissão para faturar nesta empresa.", 403);
      org = alvo;
    }
    const ctx = await abrir(sb, org, POR_LIGAR);
    if ("erro" in ctx) return resp(409, { erro: ctx.erro, codigo: "por_ligar" });

    let r: Record<string, unknown>;
    if (acao === "series") r = { series: await lerSeries(ctx.toc.pedir) };
    else if (acao === "compras") r = { ...(await comprasPorPagar(ctx.toc.pedir)) };
    else if (acao === "testar") r = { ...(await testar(ctx, dados!)) };
    else if (acao === "emitir") r = { ...(await emitir(sb, ctx, dados!, corpo?.total, sessao.user.id)) };
    else {
      const { data: doc, error } = await sb.from("bmg_beta_toc_documentos").select("erp_id").eq("fatura_id", alvo).eq("estado", "emitido").maybeSingle();
      if (error) throw erroDaBase(error);
      if (!doc?.erp_id) throw new Recusa("O PDF aparece depois de a fatura ser lida no TOConline.", 409);
      r = await pdf(ctx, doc.erp_id);
    }
    // o TOConline respondeu: um erro antigo deixa de estar à vista
    if (ctx.ligacao.ultimo_erro || ctx.ligacao.estado === "erro") {
      const { error } = await sb.from("erp_ligacoes").update({ estado: "ligado", ultimo_erro: null, ultimo_erro_em: null }).eq("organization_id", org);
      if (error) console.error("bmg-toconline: o erro antigo não se limpou", error.code);
    }
    return resp(200, { ok: true, ...r });
  } catch (e) {
    if (e instanceof Recusa) return resp(e.status, { erro: e.message, ...(e instanceof Duvida ? { codigo: e.codigo } : e instanceof Saiu ? { codigo: e.codigo, numero: e.numero } : {}) });
    if (e instanceof ErroToc) {
      // sem o corpo da resposta: pode trazer o nome ou o NIF do cliente
      console.error("bmg-toconline: o TOConline respondeu com erro", acao, e.status);
      if (org) {
        const { error } = await sb.from("erp_ligacoes").update({ ultimo_erro: e.message.slice(0, 500), ultimo_erro_em: new Date().toISOString() }).eq("organization_id", org);
        if (error) console.error("bmg-toconline: o erro não ficou anotado", error.code);
      }
      return resp(502, { erro: e.message });
    }
    console.error("bmg-toconline: erro", acao, e instanceof Error ? e.message : e);
    return resp(500, { erro: "Não foi possível falar com o TOConline. Tenta outra vez daqui a pouco." });
  }
});
