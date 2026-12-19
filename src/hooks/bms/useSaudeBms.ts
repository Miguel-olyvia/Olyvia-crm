// BMLar Beta (18/12/2026): os dados da saúde do edifício e das pontuações (especificação, secção 20.5). As regras estão em
// components/bms/jogo/regrasSaude.ts; aqui só se lê e se calcula no browser (useMemo), com o «agora» arredondado para a conta não
// se refazer a cada render.
// Leituras: ativos, rotinas ativas, tarefas dos últimos 189 dias (mais as concluídas das rotinas longas até 400 dias, para uma
// rotina anual não parecer atrasada) e pedidos (as avarias todas, os outros dos últimos 189 dias). A liga lê tudo de uma vez e
// agrupa por edifício no browser: nunca uma leitura por edifício. As chaves começam por ["bms", org, …]: gravar um ativo, uma
// tarefa ou um pedido (useGravar e useEscreverBms) refaz a saúde.
// Âmbito como nos outros hooks: a mãe pela organização; uma subempresa pelo que lhe está entregue (e sem pedidos, que a RLS não
// lhe deixa ler). Avaliações: só a mãe lê e escreve (tabela bmg_beta_avaliacoes, migração 20270168300000; pode ainda não existir).
// Nunca há pontuação por técnico: nenhuma leitura daqui pede o técnico.
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { mensagemErro, useEdificios, useEscopoBms, useSubempresas } from "@/hooks/bms/useBms";
import { CHAVE_BMS, dbBms, lerBms } from "@/hooks/bms/useOperacao";
import { useAgora } from "@/hooks/bms/usePulseBms";
import type { Servico } from "@/lib/bms/tipos";
import {
  calcularSaude, ordenarLiga, pontuacaoPorEmpresa,
  type AtivoSaude, type LinhaLiga, type PontuacaoEmpresa, type RotinaSaude, type SaudeEdificio,
} from "@/components/bms/jogo/regrasSaude";
import {
  agruparPorEdificio, arredondarAgora, emPedacos, juntarPorId, nomeSemBeta, tarefasDosPedidosEmFalta,
  type DadosDoEdificio, type PedidoLido, type TarefaLida,
} from "@/components/bms/jogo/regrasLiga";
import { tabelaEmFalta } from "@/components/bms/tresd/regrasPlanta";

/* ================================================================== colunas e janelas ================================================================== */

const COL_ATIVO = "id, edificio_id, nome, tipo, estado, criticidade, piso, espaco_id, pos_x, categoria, marca, modelo, uso, area_m2, tipo_posto, horario";
const COL_ROTINA = "id, edificio_id, ativo_id, servico, frequencia, dias_semana, data_inicio, data_fim, ativa";
const COL_TAREFA = "id, edificio_id, ativo_id, rotina_id, pedido_id, servico, estado, checkout_em, empresa_responsavel_id, inicio_previsto";
const COL_PEDIDO = "id, edificio_id, ativo_id, tipo, titulo, estado, origem, pre_visualizacao, tarefa_id, respondido_em, resposta_pre_visualizacao, created_at, updated_at";

const DIA_MS = 86_400_000;
/** A janela do histórico (182 dias) mais uma semana, para a primeira semana da sequência ter os dias todos. */
export const DIAS_LEITURA = 189;
/** Até onde se vai buscar a última conclusão das rotinas trimestrais, semestrais e anuais. */
export const DIAS_ROTINAS_LONGAS = 400;
/** A pontuação das subempresas conta os últimos 30 dias. */
export const DIAS_PONTUACAO = 30;
/** Linhas por página (o PostgREST pode cortar acima de 1000) e o máximo total por tabela. */
const PAGINA = 1000;
const MAXIMO_LINHAS = 20_000;
/** A conta do edifício refaz-se de 10 em 10 minutos; a da liga de hora a hora (é mais pesada). */
const PASSO_EDIFICIO_MS = 10 * 60_000;
const PASSO_LIGA_MS = 60 * 60_000;

/* ================================================================== leitura ================================================================== */

interface Escopo {
  org: string;
  ehMae: boolean;
}

/** O que uma leitura deixou de fora: as tabelas cortadas no máximo de linhas. Vazio = leu tudo. */
type Cortadas = string[];

/**
 * Lê todas as páginas de uma consulta (até MAXIMO_LINHAS). `fazer` tem de dar uma consulta nova a cada chamada. Avança pelo que
 * o servidor devolveu de facto (um servidor com o limite de linhas abaixo de PAGINA devolve páginas curtas sem ter acabado): só
 * pára numa página vazia, ou numa curta que não seja um número redondo. Se chegar ao máximo, regista a tabela em `cortadas`: quem
 * mostra a conta tem de dizer que os dados são parciais.
 */
async function lerPaginas<T>(nome: string, fazer: () => { range: (de: number, ate: number) => PromiseLike<{ data: T[] | null; error: unknown }> }, cortadas?: Cortadas): Promise<T[]> {
  const res: T[] = [];
  while (res.length < MAXIMO_LINHAS) {
    const pagina = (await lerBms<T[]>(fazer().range(res.length, res.length + PAGINA - 1))) ?? [];
    res.push(...pagina);
    if (pagina.length === 0 || (pagina.length < PAGINA && pagina.length % 50 !== 0)) return res;
  }
  console.warn(`[saude] ${nome}: mais de ${MAXIMO_LINHAS} linhas; a conta fica só com as primeiras.`);
  cortadas?.push(nome);
  return res;
}

/** Só para as tabelas do jogo (avaliações), que podem ainda não existir numa base: lêem-se como vazias. Outro erro sobe. */
async function tolerante<T>(p: Promise<T[]>): Promise<T[]> {
  try {
    return await p;
  } catch (e) {
    if (tabelaEmFalta(e)) return [];
    throw e;
  }
}

export interface LinhasSaude {
  ativos: AtivoSaude[];
  rotinas: RotinaSaude[];
  tarefas: TarefaLida[];
  pedidos: PedidoLido[];
  /** As tabelas que passaram do máximo de linhas: a conta está feita com dados parciais. */
  cortadas?: string[];
  /** Os pedidos não foram lidos (uma subempresa não os vê): os problemas contam só pelo estado dos equipamentos. */
  semPedidos?: boolean;
}

/**
 * Lê as linhas da saúde de um conjunto de edifícios (`null` = todos os que a empresa vê). Quatro a seis consultas no total,
 * qualquer que seja o número de edifícios.
 */
async function lerLinhasSaude({ org, ehMae }: Escopo, edificioIds: readonly string[] | null, agora: number): Promise<LinhasSaude> {
  if (edificioIds && edificioIds.length === 0) return { ativos: [], rotinas: [], tarefas: [], pedidos: [], cortadas: [], semPedidos: !ehMae };
  const cortadas: Cortadas = [];
  const desde = new Date(agora - DIAS_LEITURA * DIA_MS).toISOString();
  const ate = new Date(agora + DIA_MS).toISOString();
  const campoEscopo = ehMae ? "organization_id" : "empresa_responsavel_id";
  const base = (tabela: string, colunas: string, escopo = true): any => {
    let q = dbBms.from(tabela).select(colunas).is("deleted_at", null);
    if (escopo) q = q.eq(campoEscopo, org);
    if (edificioIds) q = q.in("edificio_id", edificioIds as string[]);
    return q;
  };

  const [ativos, rotinas, tarefas, pedidos] = await Promise.all([
    // Sem tolerância a tabelas em falta: uma saúde calculada sem rotinas, tarefas ou pedidos seria um número errado. O erro sobe.
    lerPaginas<AtivoSaude>("equipamentos", () => base("bmg_beta_ativos", COL_ATIVO).order("id"), cortadas),
    lerPaginas<RotinaSaude>("rotinas", () => base("bmg_beta_rotinas", COL_ROTINA).eq("ativa", true).order("id"), cortadas),
    lerPaginas<TarefaLida>("tarefas", () => base("bmg_beta_tarefas", COL_TAREFA).gte("inicio_previsto", desde).lt("inicio_previsto", ate).order("id"), cortadas),
    // os pedidos só a mãe lê (RLS); as avarias todas (uma antiga por resolver continua a pesar), os outros da janela
    ehMae
      ? lerPaginas<PedidoLido>("pedidos", () =>
          base("bmg_beta_pedidos", COL_PEDIDO, false).eq("organization_id", org).or(`tipo.eq.avaria,created_at.gte."${desde}"`).order("id"), cortadas)
      : Promise.resolve([] as PedidoLido[]),
  ]);

  // As rotinas longas: a última conclusão pode ser mais antiga do que a janela.
  const longas = rotinas.filter((r) => r.frequencia === "trimestral" || r.frequencia === "semestral" || r.frequencia === "anual").map((r) => r.id);
  const desdeLongas = new Date(agora - DIAS_ROTINAS_LONGAS * DIA_MS).toISOString();
  // um pedaço de cada vez: muitas rotinas longas não disparam dezenas de consultas ao mesmo tempo
  const antigas: TarefaLida[] = [];
  for (const ids of emPedacos(longas, 100)) {
    antigas.push(...(await lerPaginas<TarefaLida>("tarefas das rotinas longas", () =>
      base("bmg_beta_tarefas", COL_TAREFA, true).in("rotina_id", ids).eq("estado", "concluida").gte("inicio_previsto", desdeLongas).lt("inicio_previsto", desde).order("id"), cortadas)));
  }

  // As tarefas dos pedidos de avaria que ficaram fora da janela: sem elas o problema contava como aberto para sempre.
  let juntas = juntarPorId(tarefas, antigas);
  const faltam = tarefasDosPedidosEmFalta(pedidos, juntas);
  if (faltam.length) {
    const extra: TarefaLida[] = [];
    for (const ids of emPedacos(faltam, 100)) {
      extra.push(...((await lerBms<TarefaLida[]>(dbBms.from("bmg_beta_tarefas").select(COL_TAREFA).is("deleted_at", null).eq(campoEscopo, org).in("id", ids))) ?? []));
    }
    juntas = juntarPorId(juntas, extra);
  }
  return { ativos, rotinas, tarefas: juntas, pedidos, cortadas, semPedidos: !ehMae };
}

function calcular(d: DadosDoEdificio | LinhasSaude, agora: number): SaudeEdificio {
  return calcularSaude({ agora: new Date(agora), ativos: d.ativos, rotinas: d.rotinas, tarefas: d.tarefas, pedidos: d.pedidos });
}

/* ================================================================== a conta, aos poucos ================================================================== */

export interface Progresso {
  feitos: number;
  total: number;
}

const SEM_FALHAS: Map<string, unknown> = new Map();

/** O aviso de dados parciais, por palavras (ou null se a leitura veio inteira). */
export function avisoDeDadosParciais(cortadas: readonly string[] | undefined): string | null {
  if (!cortadas || cortadas.length === 0) return null;
  return `Dados parciais: há ${[...new Set(cortadas)].join(", ")} a mais para ler de uma vez. Os números podem estar enganados.`;
}

/**
 * Faz a conta de cada edifício FORA do render, um edifício de cada vez (com uma pausa entre eles), para o ecrã não congelar: a
 * conta de um edifício com 100 ativos demora perto de meio segundo (182 dias de histórico). Recomeça quando os dados ou o «agora»
 * mudam. `porEdificio` só chega quando estão todos feitos (a liga não salta enquanto se ordena).
 */
function useCalculoAosPoucos(grupos: Map<string, DadosDoEdificio> | null, agora: number): {
  porEdificio: Map<string, SaudeEdificio> | null;
  /** Os edifícios em que a conta rebentou (dados que as regras não aceitam), com o erro. Só chega no fim, com `porEdificio`. */
  falhas: Map<string, unknown>;
  progresso: Progresso;
} {
  const [estado, setEstado] = useState<{ grupos: Map<string, DadosDoEdificio> | null; agora: number; feitos: number; res: Map<string, SaudeEdificio> | null; falhas: Map<string, unknown> }>(
    { grupos: null, agora: 0, feitos: 0, res: null, falhas: SEM_FALHAS },
  );
  useEffect(() => {
    if (!grupos) return;
    const ids = [...grupos.keys()];
    const res = new Map<string, SaudeEdificio>();
    const falhas = new Map<string, unknown>();
    let i = 0;
    let vivo = true;
    let espera = 0;
    setEstado({ grupos, agora, feitos: 0, res: ids.length === 0 ? res : null, falhas: SEM_FALHAS });
    if (ids.length === 0) return;
    const passo = () => {
      if (!vivo) return;
      const limite = performance.now() + 40;
      do {
        const id = ids[i++]!;
        try {
          res.set(id, calcular(grupos.get(id)!, agora));
        } catch (e) {
          // um edifício com dados que a conta não aceita não deita a liga abaixo: fica registado e o ecrã diz que falhou
          console.error("[saude] a conta falhou neste edifício:", id, e);
          falhas.set(id, e);
        }
      } while (i < ids.length && performance.now() < limite);
      if (!vivo) return;
      if (i < ids.length) {
        setEstado((x) => (x.grupos === grupos && x.agora === agora ? { ...x, feitos: i } : x));
        espera = window.setTimeout(passo, 0);
      } else {
        setEstado({ grupos, agora, feitos: i, res, falhas });
      }
    };
    espera = window.setTimeout(passo, 0);
    return () => {
      vivo = false;
      window.clearTimeout(espera);
    };
  }, [grupos, agora]);
  const atual = estado.grupos === grupos && estado.agora === agora;
  return {
    porEdificio: atual ? estado.res : null,
    falhas: atual ? estado.falhas : SEM_FALHAS,
    progresso: { feitos: atual ? estado.feitos : 0, total: grupos?.size ?? 0 },
  };
}

/* ================================================================== saúde de um edifício ================================================================== */

/** A saúde de um edifício (barras, estrelas, conquistas, sugestões e histórico de 30 dias). */
export function useSaudeDoEdificio(edificioId: string | null | undefined): {
  saude: SaudeEdificio | null;
  isLoading: boolean;
  error: unknown;
  /** A leitura foi cortada: o texto do aviso a mostrar junto dos números (não se festejam conquistas com dados parciais). */
  parcial: string | null;
  /** Os pedidos não entram na conta (uma subempresa não os lê). */
  semPedidos: boolean;
} {
  const { org, ehMae, pronto } = useEscopoBms();
  const q = useQuery({
    queryKey: [CHAVE_BMS, org, "saude", ehMae, "edificio", edificioId ?? null],
    enabled: pronto && !!edificioId,
    staleTime: 60_000,
    queryFn: () => lerLinhasSaude({ org: org!, ehMae }, [edificioId!], Date.now()),
  });
  const agora = arredondarAgora(useAgora(60_000), PASSO_EDIFICIO_MS);
  const grupos = useMemo(() => (q.data && edificioId ? new Map([[edificioId, q.data as DadosDoEdificio]]) : null), [q.data, edificioId]);
  const { porEdificio, falhas } = useCalculoAosPoucos(grupos, agora);
  // Enquanto a conta nova não acaba (dados novos ou o «agora» a mudar), fica a última conta deste edifício: não volta ao esqueleto.
  const [ultima, setUltima] = useState<{ id: string; saude: SaudeEdificio } | null>(null);
  const nova = edificioId ? porEdificio?.get(edificioId) ?? null : null;
  useEffect(() => {
    if (nova && edificioId) setUltima({ id: edificioId, saude: nova });
  }, [nova, edificioId]);
  // a conta deste edifício rebentou: é um erro à vista (e não um esqueleto para sempre nem a conta antiga a fazer de atual)
  const falha = edificioId && falhas.has(edificioId) ? new Error("Não foi possível calcular a saúde deste edifício: há dados que a conta não aceita.") : null;
  const saude = falha ? null : nova ?? (ultima && ultima.id === edificioId ? ultima.saude : null);
  const aCalcular = !!q.data && !saude && !q.error && !falha;
  return {
    saude,
    isLoading: !!edificioId && (q.isLoading || (!pronto && !q.data) || aCalcular),
    error: q.error ?? falha ?? null,
    parcial: avisoDeDadosParciais(q.data?.cortadas),
    semPedidos: q.data?.semPedidos ?? !ehMae,
  };
}

/**
 * A saúde de vários edifícios de uma vez (para as medalhas das listas: portal do cliente e ficha do cliente). Uma leitura para
 * todos. Com a lista vazia não lê nada.
 */
export function useSaudeDosEdificios(edificioIds: readonly string[]): { porEdificio: Map<string, SaudeEdificio>; isLoading: boolean; error: unknown } {
  const { org, ehMae, pronto } = useEscopoBms();
  const chave = [...new Set(edificioIds)].sort().join(",");
  const ids = useMemo(() => (chave ? chave.split(",") : []), [chave]);
  const q = useQuery({
    queryKey: [CHAVE_BMS, org, "saude", ehMae, "edificios", chave],
    enabled: pronto && ids.length > 0,
    staleTime: 60_000,
    queryFn: () => lerLinhasSaude({ org: org!, ehMae }, ids, Date.now()),
  });
  const agora = arredondarAgora(useAgora(60_000), PASSO_LIGA_MS);
  const grupos = useMemo(() => (q.data && ids.length ? agruparPorEdificio(ids, q.data) : null), [q.data, ids]);
  const { porEdificio } = useCalculoAosPoucos(grupos, agora);
  const vazio = useMemo(() => new Map<string, SaudeEdificio>(), []);
  return { porEdificio: porEdificio ?? vazio, isLoading: ids.length > 0 && (q.isLoading || (!!q.data && !porEdificio && !q.error)), error: q.error ?? null };
}

/* ================================================================== liga dos edifícios e subempresas ================================================================== */

interface DadosLiga extends LinhasSaude {
  avaliacoes: { tarefa_id: string; estrelas: number }[];
}

/** Os nomes dos clientes pela RPC (uma subempresa não lê a ficha dos clientes, só os nomes dos que serve). */
async function nomesClientes(ids: readonly string[]): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  try {
    const linhas = await lerBms<{ id: string; nome: string }[] | null>(dbBms.rpc("bmg_beta_clientes_nomes", { p_ids: ids }));
    return new Map((linhas ?? []).map((l) => [l.id, l.nome]));
  } catch (e) {
    // só se tolera a função ainda não existir nesta base; qualquer outro erro sobe e a liga avisa que não leu os nomes
    const codigo = (e as { code?: string } | null)?.code;
    if (codigo === "PGRST202" || codigo === "42883") return new Map();
    throw e;
  }
}

/**
 * A liga: todos os edifícios que a empresa ativa vê, pela saúde, os piores em cima; e a pontuação de cada subempresa (tarefas a
 * horas e avaliação média dos últimos 30 dias). Nunca por técnico.
 */
export function useLigaDaSaude(): {
  linhas: LinhaLiga[];
  empresas: (PontuacaoEmpresa & { nome: string })[];
  isLoading: boolean;
  error: unknown;
  /** Quantos edifícios já têm a conta feita (a conta corre aos poucos). */
  progresso: Progresso;
  /** Os edifícios em que a conta falhou: aparecem na liga sem número, com o aviso. */
  semCalculo: { id: string; nome: string }[];
  /** Avisos a mostrar junto da liga (dados parciais, nomes que não se leram). Vazio = tudo lido. */
  avisos: string[];
} {
  const { org, ehMae, pronto } = useEscopoBms();
  const edificios = useEdificios();
  const subempresas = useSubempresas();
  const idsClientes = useMemo(() => [...new Set((edificios.data ?? []).map((e) => e.cliente_id))].sort(), [edificios.data]);

  const dados = useQuery({
    queryKey: [CHAVE_BMS, org, "saude", ehMae, "liga"],
    enabled: pronto,
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<DadosLiga> => {
      const agora = Date.now();
      const cortadasAval: string[] = [];
      const [linhas, avaliacoes] = await Promise.all([
        lerLinhasSaude({ org: org!, ehMae }, null, agora),
        ehMae
          ? tolerante(lerPaginas<{ tarefa_id: string; estrelas: number }>("avaliações", () =>
              dbBms.from("bmg_beta_avaliacoes").select("tarefa_id, estrelas").eq("organization_id", org)
                .gte("created_at", new Date(agora - DIAS_LEITURA * DIA_MS).toISOString()).order("tarefa_id"), cortadasAval))
          : Promise.resolve([]),
      ]);
      return { ...linhas, cortadas: [...(linhas.cortadas ?? []), ...cortadasAval], avaliacoes };
    },
  });
  const clientes = useQuery({
    queryKey: [CHAVE_BMS, org, "saude", "clientes-nomes", idsClientes.join(",")],
    enabled: !!org && idsClientes.length > 0,
    staleTime: 10 * 60_000,
    queryFn: () => nomesClientes(idsClientes),
  });

  const agora = arredondarAgora(useAgora(60_000), PASSO_LIGA_MS);

  const grupos = useMemo(
    () => (dados.data && edificios.data ? agruparPorEdificio(edificios.data.map((e) => e.id), dados.data) : null),
    [dados.data, edificios.data],
  );
  const { porEdificio, falhas, progresso } = useCalculoAosPoucos(grupos, agora);

  const semCalculo = useMemo(
    () => (edificios.data ?? []).filter((e) => falhas.has(e.id)).map((e) => ({ id: e.id, nome: e.nome })),
    [edificios.data, falhas],
  );
  const avisos = useMemo(() => {
    const a: string[] = [];
    const parcial = avisoDeDadosParciais(dados.data?.cortadas);
    if (parcial) a.push(parcial);
    if (clientes.error) a.push("Não foi possível ler os nomes dos clientes.");
    if (subempresas.error) a.push("Não foi possível ler as empresas do grupo: a pontuação por empresa não aparece.");
    return a;
  }, [dados.data?.cortadas, clientes.error, subempresas.error]);

  const linhas = useMemo(() => {
    if (!porEdificio || !edificios.data) return [];
    return ordenarLiga(
      edificios.data
        .filter((e) => porEdificio.has(e.id))
        .map((e) => ({ id: e.id, nome: e.nome, cliente: clientes.data?.get(e.cliente_id) ?? "Cliente", saude: porEdificio.get(e.id)! })),
    );
  }, [porEdificio, edificios.data, clientes.data]);

  const empresas = useMemo(() => {
    if (!dados.data) return [];
    const desde = agora - DIAS_PONTUACAO * DIA_MS;
    const recentes = dados.data.tarefas.filter((t) => {
      const ini = new Date(t.inicio_previsto).getTime();
      return Number.isFinite(ini) && ini >= desde;
    });
    const nomes = new Map((subempresas.data ?? []).map((s) => [s.id, nomeSemBeta(s.nome)]));
    return pontuacaoPorEmpresa(recentes, new Date(agora), dados.data.avaliacoes)
      // só as subempresas do grupo (a mãe não presta o serviço); numa subempresa, só ela própria
      .filter((p) => nomes.has(p.empresaId))
      .map((p) => ({ ...p, nome: nomes.get(p.empresaId)! }));
  }, [dados.data, subempresas.data, agora]);

  return {
    linhas,
    empresas,
    isLoading: !pronto || edificios.isLoading || dados.isLoading || subempresas.isLoading || (!!grupos && !porEdificio && !dados.error),
    error: edificios.error ?? dados.error ?? null,
    progresso,
    semCalculo,
    avisos,
  };
}

/* ================================================================== avaliações do serviço ================================================================== */

/** As estrelas dadas às tarefas de um edifício. Só a mãe lê; a tabela pode ainda não existir (`semTabela`). */
export function useAvaliacoes(edificioId: string | null | undefined): {
  porTarefa: Record<string, { estrelas: number; comentario: string | null }>;
  semTabela: boolean;
  isLoading: boolean;
  /** A leitura falhou: não se sabe se a tarefa já tem estrelas (o ecrã não deve deixar avaliar por cima às cegas). */
  error: unknown;
} {
  const { org, ehMae, pronto } = useEscopoBms();
  const q = useQuery({
    queryKey: [CHAVE_BMS, org, "avaliacoes", edificioId ?? null],
    enabled: pronto && ehMae && !!edificioId,
    staleTime: 60_000,
    retry: 1,
    queryFn: async (): Promise<{ porTarefa: Record<string, { estrelas: number; comentario: string | null }>; semTabela: boolean }> => {
      try {
        const linhas = await lerPaginas<{ tarefa_id: string; estrelas: number; comentario: string | null }>("avaliações do edifício", () =>
          dbBms.from("bmg_beta_avaliacoes").select("tarefa_id, estrelas, comentario").eq("organization_id", org).eq("edificio_id", edificioId).order("tarefa_id"));
        const porTarefa: Record<string, { estrelas: number; comentario: string | null }> = {};
        for (const l of linhas) if (Number.isInteger(l.estrelas) && l.estrelas >= 1 && l.estrelas <= 5) porTarefa[l.tarefa_id] = { estrelas: l.estrelas, comentario: l.comentario ?? null };
        return { porTarefa, semTabela: false };
      } catch (e) {
        if (tabelaEmFalta(e)) return { porTarefa: {}, semTabela: true };
        throw e;
      }
    },
  });
  return { porTarefa: q.data?.porTarefa ?? {}, semTabela: q.data?.semTabela ?? false, isLoading: q.isLoading, error: q.error ?? null };
}

export interface AvaliarTarefa {
  tarefaId: string;
  estrelas: number;
  comentario?: string | null;
  /** Por omissão true: sem contas de cliente, quem avalia no portal é a equipa «como o cliente» (como nos pedidos do portal). */
  preVisualizacao?: boolean;
}

/** A mensagem de um erro ao avaliar, por palavras. */
export function mensagemErroAvaliacao(e: unknown): string {
  const m = (e as { message?: string } | null)?.message ?? "";
  if (tabelaEmFalta(e)) return "As estrelas ainda não estão disponíveis nesta base.";
  if (m.startsWith("BMS040")) return "Só se pode avaliar um serviço já concluído.";
  if (m.startsWith("BMS041")) return "Esta avaliação pertence a outro serviço e não pode mudar.";
  return mensagemErro(e);
}

/**
 * Dá (ou muda) as estrelas de uma tarefa concluída: uma por tarefa (upsert pela tarefa). Sem aviso nem janela: o ecrã mostra o
 * resultado junto das estrelas. Refaz só as avaliações e a liga (não a empresa toda).
 */
export function useAvaliarTarefa() {
  const qc = useQueryClient();
  const { org, ehMae } = useEscopoBms();
  return useMutation<void, unknown, AvaliarTarefa>({
    mutationFn: async ({ tarefaId, estrelas, comentario, preVisualizacao = true }) => {
      if (!org) throw new Error("Sem empresa ativa.");
      if (!ehMae) throw new Error("As estrelas dão-se no portal, aberto na BMG Services.");
      if (!Number.isInteger(estrelas) || estrelas < 1 || estrelas > 5) throw new Error("As estrelas vão de 1 a 5.");
      const linha: Record<string, unknown> = { tarefa_id: tarefaId, organization_id: org, estrelas, pre_visualizacao: preVisualizacao };
      if (comentario !== undefined) {
        const c = comentario?.trim() ?? "";
        if (c.length > 500) throw new Error("O comentário vai até 500 caracteres.");
        linha.comentario = c || null;
      }
      await lerBms(dbBms.from("bmg_beta_avaliacoes").upsert(linha, { onConflict: "tarefa_id" }).select("tarefa_id").single());
    },
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: [CHAVE_BMS, org, "avaliacoes"] }),
        qc.invalidateQueries({ queryKey: [CHAVE_BMS, org, "saude", ehMae, "liga"] }),
      ]);
    },
  });
}

/* ================================================================== últimos serviços (portal) ================================================================== */

export interface ServicoConcluido {
  id: string;
  titulo: string;
  servico: Servico;
  checkout_em: string;
  ativo_id: string | null;
}

/** Os últimos serviços concluídos de um edifício (para o cliente dar estrelas). Sem técnico nem preços. */
export function useServicosConcluidos(edificioId: string | null | undefined, limite = 8) {
  const { org, ehMae, pronto } = useEscopoBms();
  return useQuery({
    queryKey: [CHAVE_BMS, org, "saude", ehMae, "concluidos", edificioId ?? null, limite],
    enabled: pronto && !!edificioId,
    staleTime: 60_000,
    queryFn: async () =>
      (await lerBms<ServicoConcluido[]>(
        dbBms.from("bmg_beta_tarefas").select("id, titulo, servico, checkout_em, ativo_id").is("deleted_at", null)
          .eq(ehMae ? "organization_id" : "empresa_responsavel_id", org).eq("edificio_id", edificioId).eq("estado", "concluida")
          .not("checkout_em", "is", null).order("checkout_em", { ascending: false }).limit(Math.max(1, Math.min(50, limite))),
      )) ?? [],
  });
}
