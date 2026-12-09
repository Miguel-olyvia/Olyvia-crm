/**
 * Controlo de Gestão · lê em direto as RPCs `cg_*` da organização aberta e monta o objeto de dados da maquete.
 * Padrão de `useAtivos.ts`: sem novas tentativas, nunca mostra dados de outra organização, e classifica o erro.
 *
 * Ao vivo, como as Operações (`emylia/real/relerObrasPeriodico.ts`): de 20 em 20 s, só com o separador à vista, e logo ao voltar
 * à janela, pergunta `cg_versao` (uma impressão leve do que o painel mostra). Só relê tudo quando a impressão muda.
 * 09/12 · se essa releitura falhar, lembra a versão que falhou e só volta a tentar quando a versão mudar outra vez ou depois de uma
 * espera crescente (20 s, 40 s, 80 s… até 5 min); entretanto mostra os dados anteriores e diz, discretamente, que a atualização falhou.
 * 09/12 · a PRIMEIRA leitura (ainda sem dados no ecrã) já não desiste à primeira falha: um reinício da base ou a base ainda fria
 * (leituras acima dos 8 s) passam em segundos. Tenta de novo sozinha até 4 vezes (2 s, 5 s, 10 s, 20 s) e só depois mostra o erro.
 * Recusado e função em falta não se repetem (vêm como valor, não como erro). As releituras com dados continuam como acima.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useCompany } from "@/contexts/CompanyContext";
import { hrRpc } from "@/lib/hr/hrDb";
import { montarD, type BaseCG, type EquipObrasCG, type ExtraCG, type FontesCG, type LinhagemCG, type SaudeCG } from "@/emylia/controloGestao/montarDados";
import linhagemApp from "@/emylia/controloGestao/linhagem.app.json";

export type EstadoCG = "a_carregar" | "ok" | "recusado" | "indisponivel" | "erro" | "sem_organizacao";

type Lida = { D: unknown; geradoEm: string; versao: string | null; org: string } | "recusado" | "indisponivel";

/** O mesmo intervalo da releitura das obras nas Operações. */
export const CG_INTERVALO_MS = 20_000;
/** Teto da espera entre tentativas depois de uma releitura falhar. */
export const CG_ESPERA_MAX_MS = 5 * 60_000;

/** Espera antes de tentar de novo a mesma versão depois de `falhas` releituras falhadas seguidas: 20 s, 40 s, 80 s… até 5 min. */
export function esperaAposFalha(falhas: number): number {
  const n = Math.max(1, Math.floor(falhas));
  return Math.min(CG_ESPERA_MAX_MS, CG_INTERVALO_MS * 2 ** Math.min(n - 1, 20));
}

type Falha = { versao: string | null; n: number; proxima: number };

/** Esperas entre as novas tentativas da primeira leitura (ms): 4 tentativas, cerca de 37 s no total. */
export const CG_ESPERAS_1A_LEITURA = [2_000, 5_000, 10_000, 20_000] as const;
export const CG_TENTATIVAS_1A_LEITURA = CG_ESPERAS_1A_LEITURA.length;

const codigo = (e: unknown) => (e && typeof e === "object" && "code" in e ? String((e as { code?: unknown }).code) : "");

async function ler(fn: string, org: string, extra: Record<string, unknown> = {}) {
  const { data, error } = await hrRpc(fn, { p_org: org, ...extra });
  if (error) throw error;
  return data;
}

/** 07/12 (20270136000000): o €/h dos ofícios lê-se à parte (cg_ler_oficios), ao mesmo tempo que o resto da base: era metade do tempo
 *  de cg_ler_base. O valor é o mesmo (a mesma função do Catálogo, ao vivo). Base sem as funções novas: lê tudo de uma vez, como antes. */
async function lerBase(org: string): Promise<BaseCG> {
  try {
    const [base, oficios] = await Promise.all([ler("cg_ler_base", org, { p_sem_oficios: true }), ler("cg_ler_oficios", org)]);
    const b = base as BaseCG;
    b.sA.oficios = oficios;
    return b;
  } catch (e) {
    const c = codigo(e);
    if (c === "PGRST202" || c === "42883") return (await ler("cg_ler_base", org)) as BaseCG;
    throw e;
  }
}

/** A impressão do estado; null se a função ainda não existir nesta base (então não há releitura automática). */
async function lerVersao(org: string): Promise<string | null> {
  try {
    const v = await ler("cg_versao", org);
    return typeof v === "string" ? v : null;
  } catch {
    return null;
  }
}

export function useDadosCG() {
  const { activeCompany } = useCompany();
  const org = activeCompany?.id ?? null;
  // há dados desta empresa no ecrã? (lido dentro do retry: só a primeira leitura se repete sozinha)
  const temDados = useRef(false);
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
      try {
        const [versao, saude, fontes, base, funil, operacao, compras, agentes, eqObras] = await Promise.all([
          lerVersao(org!),
          // a Saúde das Ligações em direto; sem ela (função por instalar) ficam os estados da auditoria de 27/11
          ler("cg_ler_saude", org!).catch(() => null) as Promise<SaudeCG | null>,
          // registos e última alteração de cada tabela fonte (Ligações); sem ela (função por instalar) as fontes mostram «—»
          ler("cg_ler_fontes", org!).catch(() => null) as Promise<FontesCG | null>,
          lerBase(org!),
          ler("cg_ler_funil", org!),
          ler("cg_ler_operacao", org!),
          ler("cg_ler_compras", org!),
          ler("cg_ler_agentes", org!),
          // equipamentos ligados a cada obra (plano vivo); sem ela (função por instalar ou falha) as secções novas mostram «—»
          ler("cg_ler_equipamentos_obras", org!).catch(() => null) as Promise<EquipObrasCG | null>,
        ]);
        const extra: ExtraCG = { ...(funil || {}), ...(operacao || {}), ...(compras || {}), ...(agentes || {}) };
        const b = base as BaseCG;
        return { D: montarD(b, extra, linhagemApp as LinhagemCG, saude, fontes, eqObras), geradoEm: b.gerado_em, versao, org: org! };
      } catch (e) {
        const c = codigo(e);
        if (c === "42501") return "recusado";
        if (c === "PGRST202" || c === "42883") return "indisponivel";
        // sem captureFlowError: acrescentar um fluxo novo ao BusinessFlow seria mexer na observabilidade (outro módulo)
        console.error("controlo-gestao: falha ao ler", e);
        throw e;
      }
    },
  });
  const lida = consulta.data;
  const dados = lida && lida !== "recusado" && lida !== "indisponivel" ? lida : null;
  temDados.current = dados !== null && dados.org === org;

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
  const alvo = useRef<string | null>(null);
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

  // «Tentar de novo» à mão: esquece a espera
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
  };
}
