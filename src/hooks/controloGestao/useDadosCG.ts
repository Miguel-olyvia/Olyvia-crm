/**
 * Controlo de Gestão · lê em direto as RPCs `cg_*` da organização aberta e monta o objeto de dados da maquete.
 * Padrão de `useAtivos.ts`: sem novas tentativas, nunca mostra dados de outra organização, e classifica o erro.
 *
 * Ao vivo, como as Operações (`emylia/real/relerObrasPeriodico.ts`): com o separador à vista, e logo ao voltar à janela, pergunta
 * `cg_versao` (uma impressão leve do que o painel mostra). Só relê tudo quando a impressão muda.
 * 10/12 · de 20 em 20 s outra vez (esteve a 60 s durante o dia 10/12): a cg_versao volta a ser só da empresa aberta e rápida
 * (20270137000000: só recalcula as tabelas em que alguém escreveu, com uma cache por organização).
 * 10/12 · `dados.impressao`: uma impressão estável do objeto da maquete (sem a hora da leitura). A página só redesenha quando ela
 * muda: uma releitura que traz os mesmos números (ou a 2.ª fase sem novidades) não mexe no ecrã.
 * 09/12 · se essa releitura falhar, lembra a versão que falhou e só volta a tentar quando a versão mudar outra vez ou depois de uma
 * espera crescente (20 s, 40 s, 80 s… até 5 min); entretanto mostra os dados anteriores e diz, discretamente, que a atualização falhou.
 * 09/12 · a PRIMEIRA leitura (ainda sem dados no ecrã) já não desiste à primeira falha: um reinício da base ou a base ainda fria
 * (leituras acima dos 8 s) passam em segundos. Tenta de novo sozinha até 4 vezes (2 s, 5 s, 10 s, 20 s) e só depois mostra o erro.
 * Recusado e função em falta não se repetem (vêm como valor, não como erro). As releituras com dados continuam como acima.
 * 10/12 · leitura em duas fases. 1.ª: só o que o ecrã precisa para se desenhar (base + ofícios, funil, operação, compras, agentes, e a
 * impressão). Logo a seguir, sem prender o ecrã: Ligações (cg_ler_fontes), Saúde (cg_ler_saude) e equipamentos por obra
 * (cg_ler_equipamentos_obras) — sem elas o ecrã já mostrava «—» nessas secções; quando chegam, o painel atualiza-se. Antes as 10
 * leituras iam todas ao mesmo tempo e somavam-se na base (2 vCPU). Uma nova tentativa só repete as leituras que falharam (as que
 * já vieram ficam guardadas até a leitura completar).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { keepPreviousData, useQueries, useQuery } from "@tanstack/react-query";
import { useCompany } from "@/contexts/CompanyContext";
import { hrRpc } from "@/lib/hr/hrDb";
import { montarD, type BaseCG, type EquipObrasCG, type ExtraCG, type FontesCG, type LinhagemCG, type PrazosCG, type QualidadeCG, type SaudeCG } from "@/emylia/controloGestao/montarDados";
import linhagemApp from "@/emylia/controloGestao/linhagem.app.json";

export type EstadoCG = "a_carregar" | "ok" | "recusado" | "indisponivel" | "erro" | "sem_organizacao";

/** O que a 1.ª fase leu (ainda sem as leituras secundárias); o objeto da maquete monta-se à parte, quando chegam as secundárias. */
type Bruto = { base: BaseCG; extra: ExtraCG; geradoEm: string; versao: string | null; org: string };
type Lida = Bruto | "recusado" | "indisponivel";
export type DadosCG = { D: unknown; geradoEm: string; versao: string | null; org: string; /** impressão estável de D (ver impressaoDados) */ impressao: string };

/** De quanto em quanto tempo se pergunta a impressão (cg_versao) com o separador à vista. */
export const CG_INTERVALO_MS = 20_000;
/** Primeira espera depois de uma releitura falhar (depois duplica). */
export const CG_ESPERA_BASE_MS = 20_000;
/** Teto da espera entre tentativas depois de uma releitura falhar. */
export const CG_ESPERA_MAX_MS = 5 * 60_000;

/** Espera antes de tentar de novo a mesma versão depois de `falhas` releituras falhadas seguidas: 20 s, 40 s, 80 s… até 5 min. */
export function esperaAposFalha(falhas: number): number {
  const n = Math.max(1, Math.floor(falhas));
  return Math.min(CG_ESPERA_MAX_MS, CG_ESPERA_BASE_MS * 2 ** Math.min(n - 1, 20));
}

type Falha = { versao: string | null; n: number; proxima: number };

/**
 * Impressão estável do objeto da maquete, para saber se uma leitura nova traz mesmo alguma coisa diferente do que está no ecrã.
 * Fica de fora só o que muda em todas as leituras sem mudar os números: a hora da leitura (`meta.hora`) e a parte da hora dos
 * carimbos `gerado_em` (fica o dia: a mudança de dia redesenha, porque o painel conta a partir de «hoje»).
 */
export function impressaoDados(D: unknown): string {
  const dia = (v: unknown): unknown =>
    typeof v === "string" ? v.slice(0, 10) : v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, dia(x)])) : v;
  const txt = JSON.stringify(D, (k, v) => (k === "hora" && typeof v === "string" ? undefined : k === "gerado_em" ? dia(v) : v)) ?? "";
  // cyrb53 (53 bits): basta para comparar duas leituras seguidas; o texto inteiro (~2 MB) não fica guardado
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < txt.length; i++) {
    const c = txt.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `${txt.length}:${(h2 >>> 0).toString(36)}${(h1 >>> 0).toString(36)}`;
}

/** Esperas entre as novas tentativas da primeira leitura (ms): 4 tentativas, cerca de 37 s no total. */
export const CG_ESPERAS_1A_LEITURA = [2_000, 5_000, 10_000, 20_000] as const;
export const CG_TENTATIVAS_1A_LEITURA = CG_ESPERAS_1A_LEITURA.length;

/** Leituras da 2.ª fase: cada uma tenta de novo sozinha até 2 vezes (3 s, 8 s); se mesmo assim falhar, a secção fica «—» e fica no log. */
// 11/12 · + cg_ler_qualidade (cartão «Qualidade dos dados» em Ligações: só contagens)
// 11/12 · + cg_ler_prazos (cartão «Prazos das obras»: prazo prometido ao cliente na proposta aceite)
export const CG_SECUNDARIAS = ["cg_ler_fontes", "cg_ler_saude", "cg_ler_equipamentos_obras", "cg_ler_qualidade", "cg_ler_prazos"] as const;
export type SecundariaCG = (typeof CG_SECUNDARIAS)[number];
export const CG_ESPERAS_SECUNDARIAS = [3_000, 8_000] as const;

const codigo = (e: unknown) => (e && typeof e === "object" && "code" in e ? String((e as { code?: unknown }).code) : "");
const emFalta = (e: unknown) => { const c = codigo(e); return c === "PGRST202" || c === "42883"; };

async function ler(fn: string, org: string, extra: Record<string, unknown> = {}) {
  const { data, error } = await hrRpc(fn, { p_org: org, ...extra });
  if (error) throw error;
  return data;
}

/** A impressão do estado; null se a função ainda não existir nesta base ou falhar (então não há releitura automática). */
async function lerVersao(org: string): Promise<string | null> {
  try {
    const v = await ler("cg_versao", org);
    return typeof v === "string" ? v : null;
  } catch {
    return null;
  }
}

/** Uma leitura da 2.ª fase. Função por instalar nesta base → null, como antes (a secção mostra «—»); outra falha → erro (tenta de novo). */
async function lerSecundaria(fn: SecundariaCG, org: string): Promise<unknown> {
  try {
    return await ler(fn, org);
  } catch (e) {
    if (emFalta(e)) return null;
    console.error(`controlo-gestao: falha ao ler ${fn} (a secção fica «—» até a próxima leitura correr bem)`, e);
    throw e;
  }
}

/**
 * Leituras guardadas da tentativa em curso: numa nova tentativa só se repetem as que falharam. Valem para a mesma organização e o
 * mesmo «alvo» (a 1.ª leitura, ou a releitura de uma dada versão) e esquecem-se quando a leitura completa. Cada uma lembra em que
 * tentativa veio (t), para a impressão nunca ficar mais nova do que a leitura mais antiga.
 */
type Guardadas = { org: string; alvo: string; tentativa: number; vals: Map<string, { v: unknown; t: number }> };

export function useDadosCG() {
  const { activeCompany } = useCompany();
  const org = activeCompany?.id ?? null;
  // há dados desta empresa no ecrã? (lido dentro do retry: só a primeira leitura se repete sozinha)
  const temDados = useRef(false);
  const guardadas = useRef<Guardadas | null>(null);
  const alvo = useRef<string | null>(null);
  const consulta = useQuery({
    queryKey: ["cg", "dados", org],
    enabled: org !== null,
    retry: (falhas) => !temDados.current && falhas < CG_TENTATIVAS_1A_LEITURA,
    retryDelay: (i) => CG_ESPERAS_1A_LEITURA[Math.min(i, CG_TENTATIVAS_1A_LEITURA - 1)],
    // a releitura é decidida pela impressão (abaixo), não pelo relógio do react-query
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    placeholderData: (anterior, consultaAnterior) => (consultaAnterior?.queryKey[2] === org ? keepPreviousData(anterior) : undefined),
    queryFn: async (): Promise<Lida> => {
      const o = org!;
      const chave = temDados.current ? `r:${alvo.current ?? ""}` : "1a";
      let G = guardadas.current;
      if (!G || G.org !== o || G.alvo !== chave) G = guardadas.current = { org: o, alvo: chave, tentativa: 0, vals: new Map() };
      const t = ++G.tentativa;
      const vals = G.vals;
      // cada leitura: a guardada (de uma tentativa anterior) ou uma nova; as que vierem ficam guardadas mesmo que outra falhe
      const uma = (k: string, f: () => Promise<unknown>): Promise<unknown> =>
        vals.has(k) ? Promise.resolve(vals.get(k)!.v) : f().then((v) => { vals.set(k, { v, t }); return v; });
      try {
        const r = await Promise.allSettled([
          // 07/12 (20270136000000): o €/h dos ofícios lê-se à parte (cg_ler_oficios), ao mesmo tempo que o resto da base; o valor é o
          // mesmo (a mesma função do Catálogo, ao vivo)
          uma("base", () => ler("cg_ler_base", o, { p_sem_oficios: true })),
          uma("oficios", () => ler("cg_ler_oficios", o)),
          uma("funil", () => ler("cg_ler_funil", o)),
          uma("operacao", () => ler("cg_ler_operacao", o)),
          uma("compras", () => ler("cg_ler_compras", o)),
          uma("agentes", () => ler("cg_ler_agentes", o)),
          // a impressão só se guarda se veio (null = falhou ou a função não existe: tenta-se outra vez na próxima tentativa)
          vals.has("versao") ? Promise.resolve(vals.get("versao")!.v) : lerVersao(o).then((v) => { if (v !== null) vals.set("versao", { v, t }); return v; }),
        ]);
        const erro = (i: number) => (r[i].status === "rejected" ? (r[i] as PromiseRejectedResult).reason : null);
        // base sem as funções novas (cg_ler_oficios / p_sem_oficios): lê a base inteira de uma vez, como antes
        const semNovas = [0, 1].some((i) => emFalta(erro(i))) && [0, 1].every((i) => erro(i) === null || emFalta(erro(i)));
        if (semNovas) await uma("base_inteira", () => ler("cg_ler_base", o));
        const falhas = r.map((_, i) => erro(i)).filter((e, i) => e !== null && !(semNovas && i < 2));
        if (falhas.length) throw falhas.find((e) => codigo(e) === "42501") ?? falhas.find(emFalta) ?? falhas[0];
        let b: BaseCG;
        if (semNovas) b = vals.get("base_inteira")!.v as BaseCG;
        else { b = vals.get("base")!.v as BaseCG; b.sA.oficios = vals.get("oficios")!.v as BaseCG["sA"]["oficios"]; }
        const x = (k: string) => ((vals.get(k)?.v as ExtraCG | null) || {}) as ExtraCG;
        const extra: ExtraCG = { ...x("funil"), ...x("operacao"), ...x("compras"), ...x("agentes") };
        // a impressão tem de ser tão antiga como a leitura mais antiga: se veio numa tentativa depois de alguma das outras, fica
        // marcada («~»), para a próxima pergunta à cg_versao dar «mudou» e reler uma vez (nunca perder uma alteração pelo meio)
        const ve = vals.get("versao");
        const maisAntiga = Math.min(...[...vals.entries()].filter(([k]) => k !== "versao").map(([, e]) => e.t));
        const versao = ve ? (ve.t > maisAntiga ? `~${String(ve.v)}` : String(ve.v)) : null;
        guardadas.current = null; // leitura completa: a próxima começa do zero
        return { base: b, extra, geradoEm: b.gerado_em, versao, org: o };
      } catch (e) {
        const c = codigo(e);
        if (c === "42501") { guardadas.current = null; return "recusado"; }
        if (c === "PGRST202" || c === "42883") { guardadas.current = null; return "indisponivel"; }
        // sem captureFlowError: acrescentar um fluxo novo ao BusinessFlow seria mexer na observabilidade (outro módulo)
        console.error("controlo-gestao: falha ao ler", e);
        throw e;
      }
    },
  });
  const lida = consulta.data;
  const bruto = lida && lida !== "recusado" && lida !== "indisponivel" ? lida : null;
  temDados.current = bruto !== null && bruto.org === org;

  // 2.ª fase: depois de cada leitura completa da 1.ª fase (chave = quando chegou), sem prender o ecrã
  const ciclo = bruto && bruto.org === org ? consulta.dataUpdatedAt : 0;
  const secundarias = useQueries({
    queries: CG_SECUNDARIAS.map((fn) => ({
      queryKey: ["cg", "secundaria", fn, org, ciclo],
      enabled: org !== null && ciclo !== 0,
      retry: CG_ESPERAS_SECUNDARIAS.length,
      retryDelay: (i: number) => CG_ESPERAS_SECUNDARIAS[Math.min(i, CG_ESPERAS_SECUNDARIAS.length - 1)],
      staleTime: Infinity,
      gcTime: 60_000,
      refetchOnWindowFocus: false,
      queryFn: () => lerSecundaria(fn, org!),
    })),
  });
  // só se juntam ao painel quando as três acabaram (bem ou mal): uma só atualização do ecrã, não três. Até lá ficam as da leitura
  // anterior da mesma empresa (ou nada, na primeira: «—», como quando faltavam).
  const assentes = ciclo !== 0 && secundarias.every((q) => q.status !== "pending" && !q.isFetching);
  const [sec, setSec] = useState<{ org: string; ciclo: number; v: (unknown | null)[] } | null>(null);
  const valoresSec = secundarias.map((q) => (q.status === "success" ? q.data ?? null : null));
  const chaveSec = assentes ? valoresSec.map((_, i) => `${secundarias[i].dataUpdatedAt}:${secundarias[i].errorUpdatedAt}`).join("|") : null;
  useEffect(() => {
    if (assentes && org) setSec({ org, ciclo, v: valoresSec });
    // valoresSec muda de identidade a cada render; chaveSec diz quando mudaram de facto
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [assentes, chaveSec, org, ciclo]);
  const falhasSecundarias = assentes ? CG_SECUNDARIAS.filter((_, i) => secundarias[i].status === "error") : [];

  const secOrg = sec && sec.org === org ? sec.v : null;
  const dados = useMemo<DadosCG | null>(() => {
    if (!bruto) return null;
    const [fontes, saude, eqObras, qualidade, prazos] = secOrg ?? [null, null, null, null, null];
    const D = montarD(bruto.base, bruto.extra, linhagemApp as LinhagemCG, saude as SaudeCG | null, fontes as FontesCG | null, eqObras as EquipObrasCG | null, (qualidade ?? null) as QualidadeCG | null, (prazos ?? null) as PrazosCG | null);
    return { D, geradoEm: bruto.geradoEm, versao: bruto.versao, org: bruto.org, impressao: impressaoDados(D) };
  }, [bruto, secOrg]);

  // de 20 em 20 s com o separador à vista (o react-query pára com a janela escondida) e logo ao voltar à janela
  const versao = useQuery({
    queryKey: ["cg", "versao", org],
    enabled: org !== null && dados !== null && dados.versao !== null,
    retry: false,
    staleTime: 0,
    refetchInterval: CG_INTERVALO_MS,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    queryFn: () => lerVersao(org!),
  });
  const versaoAgora = versao.data ?? null;
  const { refetch, isFetching, isRefetchError, errorUpdatedAt, dataUpdatedAt } = consulta;
  // a última leitura falhou depois de já haver dados (a consulta guarda os anteriores): é uma releitura falhada
  const falhouAtualizar = dados !== null && isRefetchError && errorUpdatedAt > dataUpdatedAt;
  const falha = useRef<Falha | null>(null);
  const erroVisto = useRef(0);
  const [relogio, setRelogio] = useState(0);
  // leitura bem-sucedida: esquece as falhas (antes do efeito abaixo, que corre a seguir no mesmo render)
  useEffect(() => { falha.current = null; }, [dataUpdatedAt, org]);
  useEffect(() => {
    // 1. uma releitura acabou de falhar: lembra a versão que se ia buscar e quando se pode tentar de novo
    if (falhouAtualizar && errorUpdatedAt !== erroVisto.current) {
      erroVisto.current = errorUpdatedAt;
      const n = (falha.current?.n ?? 0) + 1;
      falha.current = { versao: alvo.current, n, proxima: Date.now() + esperaAposFalha(n) };
    }
    // 2. a versão mudou: relê, a não ser que seja a mesma versão que falhou e a espera ainda não tenha passado
    if (!dados || !versaoAgora || !dados.versao || versaoAgora === dados.versao || isFetching) return;
    const f = falha.current;
    if (f && f.versao === versaoAgora) {
      const falta = f.proxima - Date.now();
      if (falta > 0) {
        const t = window.setTimeout(() => setRelogio((x) => x + 1), falta);
        return () => window.clearTimeout(t);
      }
    }
    alvo.current = versaoAgora;
    void refetch();
  }, [dados, versaoAgora, isFetching, refetch, falhouAtualizar, errorUpdatedAt, relogio]);

  // «Tentar de novo» à mão: esquece a espera (as leituras que já vieram nesta tentativa continuam guardadas)
  const refazer = useCallback(() => { falha.current = null; return refetch(); }, [refetch]);

  const estado: EstadoCG = org === null ? "sem_organizacao"
    : lida === "recusado" ? "recusado"
    : lida === "indisponivel" ? "indisponivel"
    : dados ? "ok" : consulta.error ? "erro" : "a_carregar";
  return {
    estado, dados, org, aAtualizar: consulta.isFetching, refazer,
    /** primeira leitura: quantas tentativas já falharam (0 = a primeira ainda a decorrer); o ecrã diz que está a tentar de novo */
    tentativasFalhadas: estado === "a_carregar" ? consulta.failureCount : 0,
    tentativasMax: CG_TENTATIVAS_1A_LEITURA,
    /** a última atualização ao vivo falhou: o ecrã continua com os dados anteriores (lidos a `dados.geradoEm`) */
    falhouAtualizar,
    /** leituras da 2.ª fase que falharam mesmo depois das novas tentativas (a secção mostra «—»; o erro fica no log da consola) */
    falhasSecundarias,
  };
}
