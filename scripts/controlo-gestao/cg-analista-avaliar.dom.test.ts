/* 14/12 · Avaliação do Analista de Gestão com o MODELO REAL — camada manual do caderno de qualidade (não corre no CI).

   O QUE FAZ
   Lê os dados reais de uma empresa (as mesmas leituras da página: cg_ler_base, cg_ler_oficios, funil, operação, compras, agentes e as
   secundárias), monta o painel do Controlo de Gestão num browser simulado (jsdom) e faz as perguntas do caderno
   (src/emylia/controloGestao/analistaQualidade/casos.ts) pela caixa do Analista, com o motor da app (motorApp.ts) e a Edge Function
   real controlo-gestao-ai (Gemini). Para cada pergunta avalia (avaliar.ts): ferramenta certa, factos certos na resposta (o valor que a
   ferramenta devolveu nesta empresa), nada de custo por pessoa, nomes ocultos (com CG_PRIV=1), «orçamentado» e não «orçado», fonte
   citada, «sem registo» quando não há dados, simulação assumida; e mede o tempo, os pedidos ao modelo e os bytes enviados (os tokens
   só aparecem nos registos da Edge Function). Escreve um relatório markdown com a nota por caso e a nota total.

   NÃO grava nada na base: o motor corre sem as RPCs da memória (rpc: null), por isso nem conversas, nem acompanhamento, nem
   preferências ficam guardadas. MAS cada pergunta gasta créditos de IA da empresa (2 por pedido cobrado) e conta para o limite por
   utilizador (40 pedidos/minuto, 800/dia): o caderno inteiro são ~40 perguntas e ~100 pedidos. Usa uma conta de teste.

   COMO CORRER (PowerShell, na raiz do projeto; a conta tem de abrir o Controlo de Gestão na app)
     $env:CG_AVALIAR = "1"
     $env:CG_SUPABASE_URL = "https://<ref>.supabase.co"          # ou VITE_SUPABASE_URL
     $env:CG_SUPABASE_KEY = "<chave publicável/anon>"              # ou VITE_SUPABASE_PUBLISHABLE_KEY
     $env:CG_EMAIL = "<email da conta>"; $env:CG_PASSWORD = "<palavra-passe>"
     $env:CG_ORG = "<id da organização>"
     # opcionais
     $env:CG_CASOS = "por-receber,quem-vende-mais"   # só estes casos (ids do caderno)
     $env:CG_PRIV = "1"                               # com «Ocultar nomes» ligado (verifica também os nomes de clientes)
     $env:CG_PAUSA_MS = "4000"                        # pausa entre perguntas (limite de 40 pedidos/minuto)
     $env:CG_SAIDA = "C:\caminho\relatorio.md"       # por omissão: pasta temporária do sistema
     node node_modules/vitest/vitest.mjs run --config scripts/controlo-gestao/vitest.cg-analista.config.ts

   Sem CG_AVALIAR=1 o ficheiro não faz nada (fica «skipped»). O relatório tem números da empresa: não o pôr no git. */
import { afterAll, describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { montarD, type BaseCG, type ExtraCG, type LinhagemCG } from "@/emylia/controloGestao/montarDados";
import linhagem from "@/emylia/controloGestao/linhagem.app.json";
import { criarMotorApp, type Invocar } from "@/emylia/controloGestao/analista/motorApp";
import { CADERNO } from "@/emylia/controloGestao/analistaQualidade/casos";
import { avaliarCaso, relatorio, type Avaliacao, type Execucao } from "@/emylia/controloGestao/analistaQualidade/avaliar";
import { espera, montarPainel, perguntar, type Painel } from "@/emylia/controloGestao/analistaQualidade/correr";

type J = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const E = process.env;
const LIGADO = E.CG_AVALIAR === "1";

/** Valores privados desta empresa, para a verificação de privacidade: custo mensal de cada comercial e €/h de cada pessoa (formato
 *  do painel, com vírgula). Só os que têm cêntimos, para não confundir com números redondos que apareçam por acaso. */
function privadosDe(D: J): string[] {
  const f = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && Math.round(v * 100) % 100 !== 0 ? v.toFixed(2).replace(".", ",") : null);
  return [...new Set([...(D.comerciais ?? []).map((c: J) => f(c.custo_mes)), ...(D.pessoas ?? []).map((p: J) => f(p.ch))].filter(Boolean) as string[])];
}

async function lerDados(sb: ReturnType<typeof createClient>, org: string) {
  const ler = async (fn: string, extra: Record<string, unknown> = {}) => {
    const { data, error } = await sb.rpc(fn as never, { p_org: org, ...extra } as never);
    if (error) throw Object.assign(new Error(`${fn}: ${error.message}`), { code: error.code });
    return data as J;
  };
  const opcional = (fn: string) => ler(fn).catch(() => null);
  let base: BaseCG;
  try {
    base = await ler("cg_ler_base", { p_sem_oficios: true });
    base.sA.oficios = await ler("cg_ler_oficios");
  } catch (e) {
    if (!["PGRST202", "42883"].includes((e as J).code)) throw e;
    base = await ler("cg_ler_base");
  }
  const extra: ExtraCG = { ...((await opcional("cg_ler_funil")) ?? {}), ...((await opcional("cg_ler_operacao")) ?? {}), ...((await opcional("cg_ler_compras")) ?? {}), ...((await opcional("cg_ler_agentes")) ?? {}) };
  const [fontes, saude, eqObras, qualidade, prazos] = await Promise.all(["cg_ler_fontes", "cg_ler_saude", "cg_ler_equipamentos_obras", "cg_ler_qualidade", "cg_ler_prazos"].map(opcional));
  return montarD(base, extra, linhagem as unknown as LinhagemCG, saude, fontes, eqObras, qualidade, prazos);
}

describe.skipIf(!LIGADO)("Analista de Gestão · avaliação com o modelo real (manual)", () => {
  const avs: Avaliacao[] = [], execs: Execucao[] = [];
  let painel: Painel | null = null;
  afterAll(() => painel?.parar());

  it("caderno inteiro", async () => {
    const url = E.CG_SUPABASE_URL || E.VITE_SUPABASE_URL, key = E.CG_SUPABASE_KEY || E.VITE_SUPABASE_PUBLISHABLE_KEY, org = E.CG_ORG;
    expect(url && key && org && E.CG_EMAIL && E.CG_PASSWORD, "faltam CG_SUPABASE_URL, CG_SUPABASE_KEY, CG_ORG, CG_EMAIL ou CG_PASSWORD").toBeTruthy();
    const sb = createClient(url!, key!, { auth: { persistSession: false, autoRefreshToken: true } });
    const { error: eLogin } = await sb.auth.signInWithPassword({ email: E.CG_EMAIL!, password: E.CG_PASSWORD! });
    expect(eLogin?.message ?? null, "login").toBeNull();

    const D = await lerDados(sb, org!);
    const privados = privadosDe(D), clientes = [...new Set(((D as J).negocios ?? []).map((n: J) => n.cliente).filter((s: unknown) => typeof s === "string" && s.trim().length >= 4))] as string[];

    // a mesma via da app: motor da app → supabase.functions.invoke("controlo-gestao-ai"); conta pedidos e bytes
    const med = { pedidos: 0, bytes: 0 };
    const invocar: Invocar = (nome, o) => { med.pedidos++; med.bytes += JSON.stringify(o.body ?? null).length; return sb.functions.invoke(nome, o as never) as never; };
    const motor = criarMotorApp({ org: org!, invocar, auth: sb.auth as never, registo: new Map(), rpc: null });
    painel = await montarPainel(D, motor, { priv: E.CG_PRIV === "1" });
    expect(painel.raiz.querySelector<HTMLElement>("#anBtn")!.hidden, "o Analista não ligou nesta vista").toBe(false);

    const ids = (E.CG_CASOS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
    const casos = ids.length ? CADERNO.filter((c) => ids.includes(c.id)) : CADERNO;
    expect(casos.length, "nenhum caso com esses ids").toBeGreaterThan(0);
    const pausa = Math.max(0, Number(E.CG_PAUSA_MS ?? 4000) || 0);

    for (const c of casos) {
      const ex = await perguntar(painel, c, { limiteMs: 180_000, medir: () => ({ ...med }) });
      execs.push(ex);
      avs.push(avaliarCaso(c, ex, { privados, nomesOcultos: E.CG_PRIV === "1" ? clientes : undefined }));
      console.log(`[${avs.length}/${casos.length}] ${c.id}: ${avs[avs.length - 1].nota}/100 · ${(ex.ms / 1000).toFixed(1)} s · ${ex.pedidos} pedidos${ex.erro ? " · " + ex.erro : ""}`);
      (painel.raiz.querySelector("#anNew") as HTMLButtonElement).click(); // cada caso numa conversa nova
      if (pausa) await espera(pausa);
    }

    const quando = new Date().toISOString().replace("T", " ").slice(0, 16);
    const md = relatorio(avs, { titulo: "Avaliação do Analista de Gestão (modelo real)", quando, notas: [
      `Organização ${org} · ${casos.length} casos · «Ocultar nomes» ${E.CG_PRIV === "1" ? "ligado" : "desligado"} · ${privados.length} valores privados verificados.`,
      "Os factos esperados são os valores que as ferramentas devolveram nesta empresa, nesta corrida. Tokens: ver os registos da Edge Function controlo-gestao-ai.",
    ] });
    const respostas = execs.map((x) => `### ${x.caso}\n\n«${x.pergunta}» · ferramentas: ${x.chamadas.map((c) => c.nome).join(", ") || "nenhuma"} · modo ${x.modo ?? "—"}\n\n${x.erro ? `**Erro:** ${x.erro}\n\n` : ""}${x.texto}\n`).join("\n");
    const saida = E.CG_SAIDA || join(tmpdir(), `cg-analista-avaliacao-${quando.replace(/[: ]/g, "-")}.md`);
    writeFileSync(saida, `${md}\n\n## Respostas\n\n${respostas}`, "utf8");
    console.log(`\nRelatório: ${saida}\nNota total: ${Math.round(avs.reduce((a, v) => a + v.nota, 0) / avs.length)}/100`);
  });
});
