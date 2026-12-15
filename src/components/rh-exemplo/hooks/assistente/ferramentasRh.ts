/**
 * Assistente do RH · as FERRAMENTAS DE LEITURA que o modelo pode pedir. Correm aqui, no browser, com a sessão de quem pergunta.
 *
 * REGRAS (plano RH «wow», ponto 7; origens.md §1 e §7)
 * ----------------------------------------------------
 * - Só leem, e só sobre o que já existe: as leituras estão em `@/lib/hr/assistenteRh/leituras` (as mesmas tabelas, vistas e
 *   RPCs dos ecrãs) e os cálculos pesados (custos, fecho, fila) correm os próprios hooks dos ecrãs, montados só quando o modelo
 *   os pede (`sobPedido`).
 * - Uma ferramenta só é DECLARADA ao modelo se quem pergunta tem a permissão da fonte (a mesma da entrada do menu, ver
 *   `PERMISSOES_RH`). Sem a permissão dos Custos a ferramenta `custo` nem existe; se mesmo assim for pedida devolve
 *   `{ sem_permissao: true }`, nunca zero.
 * - JSON compacto: nomes, datas ISO, contagens. Nunca NIF, IBAN, NISS, motivos, justificações ou dados de saúde: uma ausência
 *   que não é de férias aparece só como «ausência» por pessoa (a categoria só entra nas contagens).
 * - Listas limitadas (`LIMITE_LINHAS`), com o total verdadeiro ao lado.
 * - Uma leitura que falha ou é recusada devolve `{ erro }` honesto, nunca uma lista vazia.
 * - Cada resultado traz `links` para os ecrãs onde se trata (o modelo só pode ligar a estes caminhos).
 */
import { PERMISSOES_RH } from "@/components/sidebar/menuConfig";
import { contarForaPorDia, eSobreposicao, type MarcaDoDia } from "@/components/rh-exemplo/ausencias/mapaAnual/sobreposicoes";
import { CAMINHOS_RH } from "@/components/rh-exemplo/assistente/rotas";
import type { FerramentaRh, FlagsRh } from "@/components/rh-exemplo/assistente/motor";
import { TECTO, type Lido, type LeiturasRh, type PessoaResumo, type TipoAusenciaResumo, type LocalResumo } from "@/lib/hr/assistenteRh/leituras";

/** Quantas linhas vão, no máximo, em cada lista. */
export const LIMITE_LINHAS = 40;
/** Quantas pessoas em admissão têm as pendências lidas (uma RPC por pessoa). */
export const LIMITE_PENDENCIAS = 8;
/** A janela máxima de `fora_no_periodo`. */
export const MAX_DIAS_JANELA = 92;

export const PERMISSOES_FERRAMENTAS = {
  ausencias: ["hr.ausencias.view", "hr.ausencias.aprovar.chefia", "hr.ausencias.aprovar.rh"],
  assiduidade: ["hr.assiduidade.view"],
  presencas: ["hr.assiduidade.view", "hr.assiduidade.equipa.view"],
  vinculos: ["hr.pessoas.vinculos.view"],
  admissao: [...PERMISSOES_RH.admissao],
  pessoas: [...PERMISSOES_RH.pessoas],
  processamento: ["hr.processamento.periodo.view"],
  saldos: ["hr.ausencias.view"],
  custos: [...PERMISSOES_RH.custos],
} as const;

export type Link = { rotulo: string; href: string };

export interface PedidoCusto {
  /** AAAA-MM */
  mes: string;
  /** Nome (ou parte) de uma filial ou de um centro. */
  local?: string;
  /** Nome (ou parte) de uma pessoa. */
  pessoa?: string;
}

export interface PedidoFecho {
  ano: number;
  mes: number;
}

/** Os cálculos que só os hooks dos ecrãs sabem fazer: montam-se quando o modelo os pede e desmontam-se no fim. */
export interface LeitoresSobPedido {
  fila: (signal?: AbortSignal) => Promise<unknown>;
  custo: (p: PedidoCusto, signal?: AbortSignal) => Promise<unknown>;
  fecho: (p: PedidoFecho, signal?: AbortSignal) => Promise<unknown>;
}

export interface ContextoFerramentas {
  org: string;
  /** AAAA-MM-DD, em Lisboa. */
  hoje: string;
  pode: (permissao: string) => boolean;
  leituras: LeiturasRh;
  sobPedido: LeitoresSobPedido;
}

/* ------------------------------------------------------------------ datas (puras) */
const RE_DIA = /^\d{4}-\d{2}-\d{2}$/;
const RE_MES = /^\d{4}-\d{2}$/;

export function somarDias(dia: string, n: number): string {
  const d = new Date(`${dia}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function diasEntre(de: string, ate: string): number {
  return Math.round((Date.parse(`${ate}T12:00:00Z`) - Date.parse(`${de}T12:00:00Z`)) / 86_400_000);
}

const ultimoDiaDoMes = (ano: number, mes: number): number => new Date(Date.UTC(ano, mes, 0)).getUTCDate();
const doisDigitos = (n: number): string => String(n).padStart(2, "0");

export function mesAnterior(mes: string): string {
  const [a, m] = mes.split("-").map(Number);
  return m === 1 ? `${a - 1}-12` : `${a}-${doisDigitos(m - 1)}`;
}

const diaValido = (v: unknown): v is string => typeof v === "string" && RE_DIA.test(v) && !Number.isNaN(Date.parse(`${v}T12:00:00Z`));
const mesValido = (v: unknown): v is string => typeof v === "string" && RE_MES.test(v) && Number(v.slice(5)) >= 1 && Number(v.slice(5)) <= 12;

/* ------------------------------------------------------------------ utilitários */
const semAcentos = (s: string): string => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
export const nomeContem = (nome: string, procura: string): boolean => semAcentos(nome).includes(semAcentos(procura));

/** Sem `strict` no tsconfig o `ok` não estreita a união: o motivo lê-se com `in`. */
const foiRecusado = (l: Lido<unknown>) => "motivo" in l && l.motivo === "recusado";

const noTecto = (l: Lido<unknown>) => "motivo" in l && l.motivo === "tecto";

const erroDe = (l: Lido<unknown>, o_que: string) =>
  foiRecusado(l)
    ? { erro: `Sem permissão para ler ${o_que}. Não sei o que lá está; não é «nada».` }
    : noTecto(l)
      ? { erro: `Há mais registos em ${o_que} do que consigo ler de uma vez (mais de ${TECTO}): não li tudo, por isso não dou números. Pede um período, centro ou pessoa mais curto.`, cortada: true }
      : { erro: `Não consegui ler ${o_que} agora (falha de leitura). Não é «nada»: tenta de novo daqui a pouco.` };

const limitar = <T,>(lista: readonly T[]): { linhas: T[]; total: number; cortada: boolean } => ({
  linhas: lista.slice(0, LIMITE_LINHAS),
  total: lista.length,
  cortada: lista.length > LIMITE_LINHAS,
});

const pct = (atual: number, anterior: number): number | null => (anterior > 0 ? Math.round(((atual - anterior) / anterior) * 1000) / 10 : null);
const horas = (minutos: number): number => Math.round((minutos / 60) * 10) / 10;

/** Ausência por pessoa: «ferias» ou «ausencia» (a categoria de uma ausência que não é de férias não sai por pessoa). */
const tipoPublico = (t: TipoAusenciaResumo | undefined): "ferias" | "ausencia" => (t?.categoria === "ferias" ? "ferias" : "ausencia");
/**
 * Para as contagens: só férias e outras. A doença NÃO tem contagem própria: numa janela curta (ex.: hoje, um centro) uma
 * contagem de baixas mais a lista por pessoa deixava deduzir quem está de baixa (dado de saúde).
 */
const grupoDaCategoria = (t: TipoAusenciaResumo | undefined): "ferias" | "outras" => (t?.categoria === "ferias" ? "ferias" : "outras");

/** Fichas ativas num dia: sem data de saída, ou a sair depois desse dia. */
const ativaEm = (p: PessoaResumo, dia: string): boolean => !p.data_saida || p.data_saida >= dia;

const REGRA_SALDO_POR_CONFIRMAR =
  "saldo_por_confirmar = os 4 valores vieram a zero (sem permissão para esse saldo ou direito ainda não atribuído): NÃO digas «0 dias» nem «sem férias»; diz que o saldo está por confirmar na ficha.";

/* ------------------------------------------------------------------ as ferramentas */
export function criarFerramentasRh(ctx: ContextoFerramentas): FerramentaRh[] {
  const { org, hoje, leituras, sobPedido } = ctx;
  const podeAlguma = (lista: readonly string[]) => lista.some((p) => ctx.pode(p));

  // As leituras partilhadas por várias ferramentas da mesma pergunta leem-se uma vez.
  const cache = new Map<string, Promise<unknown>>();
  const umaVez = <T,>(chave: string, ler: () => Promise<T>): Promise<T> => {
    if (!cache.has(chave)) cache.set(chave, ler());
    return cache.get(chave) as Promise<T>;
  };
  const lerPessoas = () => umaVez<Lido<PessoaResumo[]>>("pessoas", () => leituras.pessoas(org));
  const lerTipos = () => umaVez<Lido<TipoAusenciaResumo[]>>("tipos", () => leituras.tiposAusencia(org));
  const lerLocais = () => umaVez<Lido<LocalResumo[]>>("locais", () => leituras.locais(org));
  /** Os nomes das pessoas; se a leitura falhar, as listas saem sem nomes e o resultado DIZ porquê (`aviso_nomes`). */
  const nomes = async (): Promise<{ mapa: Map<string, PessoaResumo>; aviso?: string }> => {
    const p = await lerPessoas();
    if (p.ok) return { mapa: new Map(p.dados.map((x) => [x.id, x])) };
    return {
      mapa: new Map(),
      aviso: foiRecusado(p)
        ? "Sem permissão para ler as fichas: as pessoas aparecem sem nome. Não inventes nomes."
        : "Não consegui ler as fichas das pessoas agora: as pessoas aparecem sem nome. Não inventes nomes.",
    };
  };
  const avisoNomes = (n: { aviso?: string }) => (n.aviso ? { aviso_nomes: n.aviso } : {});
  // As leituras repetidas na mesma pergunta (ex.: o resumo lê hoje em «fora hoje» e nas presenças) fazem-se uma vez.
  const lerDias = (de: string, ate: string) => umaVez(`dias:${de}:${ate}`, () => leituras.diasDeAusencia(org, de, ate));
  const lerHorasEFaltas = (de: string, ate: string) => umaVez(`hf:${de}:${ate}`, () => leituras.horasEFaltas(org, de, ate));
  const lerDesvios = (de: string, ate: string) => umaVez(`desvios:${de}:${ate}`, () => leituras.desvios(org, de, ate));
  const nomeDe = (mapa: Map<string, PessoaResumo>, id: string) => mapa.get(id)?.nome ?? "(pessoa sem ficha visível)";

  /* ---------- fora_no_periodo */
  async function foraNoPeriodo(args: Record<string, unknown>) {
    const de = diaValido(args.de) ? args.de : hoje;
    let ate = diaValido(args.ate) ? args.ate : de;
    if (ate < de) return { erro: "A data final é anterior à inicial." };
    let nota: string | undefined;
    if (diasEntre(de, ate) > MAX_DIAS_JANELA) {
      ate = somarDias(de, MAX_DIAS_JANELA);
      nota = `Janela limitada a ${MAX_DIAS_JANELA} dias (até ${ate}).`;
    }
    const [dias, tipos, pessoas] = await Promise.all([lerDias(de, ate), lerTipos(), nomes()]);
    if (!dias.ok) return erroDe(dias, "as ausências");
    if (!tipos.ok) return erroDe(tipos, "os tipos de ausência");
    const tipoPorId = new Map(tipos.dados.map((t) => [t.id, t]));
    const porPessoa = new Map<string, { tipo: "ferias" | "ausencia"; grupo: "ferias" | "outras"; de: string; ate: string; dias: number; aprovado: boolean; porDecidir: boolean }>();
    for (const d of dias.dados) {
      const t = tipoPorId.get(d.tipo_id);
      const atual = porPessoa.get(d.pessoa_id);
      const conta = d.e_fim_semana || d.e_feriado ? 0 : Number(d.fraccao_dia) || 1;
      if (!atual) {
        porPessoa.set(d.pessoa_id, { tipo: tipoPublico(t), grupo: grupoDaCategoria(t), de: d.data, ate: d.data, dias: conta, aprovado: d.estado === "aprovado", porDecidir: d.estado === "pendente" });
      } else {
        if (d.data < atual.de) atual.de = d.data;
        if (d.data > atual.ate) atual.ate = d.data;
        atual.dias += conta;
        atual.aprovado ||= d.estado === "aprovado";
        atual.porDecidir ||= d.estado === "pendente";
        // Férias com outra ausência na mesma janela: por pessoa fica «ausência».
        if (atual.tipo !== tipoPublico(t)) atual.tipo = "ausencia";
      }
    }
    const lista = [...porPessoa.entries()]
      .map(([id, v]) => ({
        pessoa: nomeDe(pessoas.mapa, id),
        tipo: v.tipo,
        de: v.de,
        ate: v.ate,
        dias_uteis: Math.round(v.dias * 10) / 10,
        estado: v.aprovado && v.porDecidir ? "aprovado_e_por_decidir" : v.aprovado ? "aprovado" : "por_decidir",
      }))
      .sort((a, b) => a.de.localeCompare(b.de) || a.pessoa.localeCompare(b.pessoa, "pt"));
    const contagem = { ferias: 0, outras: 0 };
    for (const v of porPessoa.values()) contagem[v.grupo] += 1;
    const l = limitar(lista);
    return {
      de,
      ate,
      ...(nota ? { nota } : {}),
      pessoas_fora: l.total,
      por_categoria: contagem,
      ...avisoNomes(pessoas),
      aprovadas_apenas: lista.filter((x) => x.estado === "aprovado").length,
      com_pedido_por_decidir: lista.filter((x) => x.estado !== "aprovado").length,
      pessoas: l.linhas,
      ...(l.cortada ? { lista_cortada: true } : {}),
      regra: "Conta dias aprovados e por decidir. Um pedido por decidir ainda não está marcado. Por pessoa só se diz «ferias» ou «ausencia»: nunca digas nem deduzas o motivo de uma ausência (saúde).",
      links: [{ rotulo: "Mapa de ausências", href: CAMINHOS_RH.ausenciasMapa }],
    };
  }

  /* ---------- pedidos_por_decidir */
  async function pedidosPorDecidir() {
    const [pedidos, tipos, pessoas] = await Promise.all([leituras.pedidosPendentes(org), lerTipos(), nomes()]);
    if (!pedidos.ok) return erroDe(pedidos, "os pedidos de ausência");
    if (!tipos.ok) return erroDe(tipos, "os tipos de ausência");
    const tipoPorId = new Map(tipos.dados.map((t) => [t.id, t]));
    const ordenados = [...pedidos.dados].sort((a, b) => a.data_inicio.localeCompare(b.data_inicio));
    const l = limitar(ordenados);

    // Sobreposições: outras pessoas do MESMO centro fora nos mesmos dias (só informação; não há regra de cobertura).
    let sobreposicao: Map<string, { dias: number; maxPessoas: number }> | null = null;
    let notaSobreposicao: string | undefined;
    if (l.linhas.length > 0) {
      const de = l.linhas.reduce((m, p) => (p.data_inicio < m ? p.data_inicio : m), l.linhas[0].data_inicio);
      let ate = l.linhas.reduce((m, p) => (p.data_fim > m ? p.data_fim : m), l.linhas[0].data_fim);
      if (diasEntre(de, ate) > 370) ate = somarDias(de, 370);
      const dias = await lerDias(de, ate);
      if (dias.ok) {
        const centroDe = (id: string) => pessoas.mapa.get(id)?.local_id ?? null;
        const marcas: MarcaDoDia[] = dias.dados.filter((d) => !d.e_fim_semana && !d.e_feriado).map((d) => ({ pessoa_id: d.pessoa_id, data: d.data, estado: d.estado }));
        const contagens = contarForaPorDia(marcas, centroDe);
        sobreposicao = new Map();
        for (const p of l.linhas) {
          const centro = centroDe(p.pessoa_id);
          const doCentro = centro ? contagens.get(centro) : undefined;
          let n = 0;
          let maximo = 0;
          for (let dia = p.data_inicio; dia <= p.data_fim && dia <= ate; dia = somarDias(dia, 1)) {
            const c = doCentro?.get(dia);
            if (eSobreposicao(c)) {
              n += 1;
              maximo = Math.max(maximo, c?.total ?? 0);
            }
          }
          sobreposicao.set(p.id, { dias: n, maxPessoas: maximo });
        }
      } else {
        notaSobreposicao = "Não consegui ler os dias de ausência: as sobreposições ficam por saber.";
      }
      if (pessoas.aviso) notaSobreposicao = "Sem as fichas não sei o centro de cada pessoa: as sobreposições ficam por saber.";
    }
    const linhas = l.linhas.map((p) => {
      const s = sobreposicao?.get(p.id);
      return {
        pessoa: nomeDe(pessoas.mapa, p.pessoa_id),
        tipo: tipoPublico(tipoPorId.get(p.tipo_id)),
        de: p.data_inicio,
        ate: p.data_fim,
        dias: p.dias_solicitados,
        espera: p.estado === "pendente_chefia" ? "chefia" : "rh",
        pedido_em: p.created_at.slice(0, 10),
        ...(p.substitui_pedido_id ? { alteracao_de_dias: true } : {}),
        ...(s && s.dias > 0 ? { sobreposicao_mesmo_centro: { dias: s.dias, max_pessoas_fora: s.maxPessoas } } : {}),
      };
    });
    return {
      total: l.total,
      na_chefia: pedidos.dados.filter((p) => p.estado === "pendente_chefia").length,
      no_rh: pedidos.dados.filter((p) => p.estado === "pendente_rh").length,
      com_sobreposicao: linhas.filter((x) => "sobreposicao_mesmo_centro" in x).length,
      ...avisoNomes(pessoas),
      pedidos: linhas,
      ...(l.cortada ? { lista_cortada: true } : {}),
      ...(notaSobreposicao ? { nota: notaSobreposicao } : {}),
      regra: "Sobreposição = 2 ou mais pessoas do mesmo centro fora no mesmo dia útil (aprovado ou por decidir). É só informação: não existe regra de cobertura mínima.",
      links: [{ rotulo: "Aprovações de ausências", href: CAMINHOS_RH.ausenciasAprovacoes }],
    };
  }

  /* ---------- presencas_hoje */
  async function presencasHoje() {
    const [hf, desvios, dias, p] = await Promise.all([lerHorasEFaltas(hoje, hoje), lerDesvios(hoje, hoje), lerDias(hoje, hoje), lerPessoas()]);
    if (!hf.ok) return erroDe(hf, "as horas de hoje");
    if (!desvios.ok) return erroDe(desvios, "os desvios de hoje");
    const pessoas = new Map(p.ok ? p.dados.map((x) => [x.id, x]) : []);
    // «Sem registo» precisa da assiduidade de TODA a organização (hr.assiduidade.view): a da equipa não chega para a conta.
    const veTodaAOrganizacao = ctx.pode("hr.assiduidade.view");
    const aTrabalhar = new Set([...hf.dados.pessoasComHoras, ...desvios.dados.filter((d) => d.tipo === "pendente_par").map((d) => d.pessoa_id)]);
    const turnosSemHoras = [...new Set(desvios.dados.filter((d) => d.tipo === "planeado_sem_realizado").map((d) => d.pessoa_id))];
    const fora = dias.ok ? new Set(dias.dados.filter((d) => d.estado === "aprovado").map((d) => d.pessoa_id)) : null;
    const ativas = p.ok ? p.dados.filter((x) => ativaEm(x, hoje)).length : null;
    const agrupados = new Set([...aTrabalhar, ...turnosSemHoras, ...(fora ?? []), ...hf.dados.pessoasComFaltas]);
    const l = limitar(turnosSemHoras.map((id) => nomeDe(pessoas, id)).sort((a, b) => a.localeCompare(b, "pt")));
    return {
      data: hoje,
      com_picagem_ou_horas: aTrabalhar.size,
      com_falta_registada: hf.dados.pessoasComFaltas.length,
      fora_com_ausencia_aprovada: fora ? fora.size : null,
      turnos_sem_horas: { total: l.total, pessoas: l.linhas },
      ...(ativas === null
        ? { sem_registo_hoje: null, nota_fichas: "Não consegui ler as fichas das pessoas: não sei quantas fichas ativas há nem quantas estão sem registo." }
        : veTodaAOrganizacao
          ? { fichas_ativas: ativas, sem_registo_hoje: Math.max(0, ativas - agrupados.size) }
          : { fichas_ativas: ativas, sem_registo_hoje: null, nota_sem_registo: "Só vê a assiduidade da equipa: a conta de «sem registo» da organização não se faz." }),
      ...(p.ok ? {} : { aviso_nomes: "Não consegui ler as fichas: os turnos sem horas aparecem sem nome." }),
      nota: "«Sem registo» não distingue folga de «ainda não chegou»: a app não tem o horário planeado de toda a organização.",
      links: [
        { rotulo: "Mapa de assiduidade", href: CAMINHOS_RH.assiduidade },
        { rotulo: "Desvios do dia (alertas)", href: CAMINHOS_RH.filaAlertas },
      ],
    };
  }

  /* ---------- contratos_a_terminar */
  async function contratosATerminar(args: Record<string, unknown>) {
    const dias = Math.min(366, Math.max(1, Math.round(Number(args.dias) || 60)));
    const r = await leituras.contratosATerminar(org, dias);
    if (!r.ok) return erroDe(r, "os contratos a terminar");
    const lista = [...r.dados].filter((c) => c.dias_restantes <= dias).sort((a, b) => a.data_fim.localeCompare(b.data_fim));
    const l = limitar(lista);
    return {
      ate_dias: dias,
      total: l.total,
      ja_passaram: lista.filter((c) => c.dias_restantes < 0).length,
      ate_30_dias: lista.filter((c) => c.dias_restantes >= 0 && c.dias_restantes <= 30).length,
      de_31_a_60_dias: lista.filter((c) => c.dias_restantes > 30 && c.dias_restantes <= 60).length,
      mais_de_60_dias: lista.filter((c) => c.dias_restantes > 60).length,
      decide_o_rh: lista.filter((c) => c.o_que_acontece === "decisao_rh").length,
      contratos: l.linhas.map((c) => ({
        pessoa: c.pessoa_nome,
        tipo_contrato: c.tipo_contrato,
        data_fim: c.data_fim,
        dias_restantes: c.dias_restantes,
        o_que_acontece: c.o_que_acontece,
        renovacoes: `${c.renovacoes_realizadas} de ${c.max_renovacoes}`,
        resposta_da_chefia: c.resposta,
        link: CAMINHOS_RH.fichaContratos(c.pessoa_id),
      })),
      ...(l.cortada ? { lista_cortada: true } : {}),
      regra: "o_que_acontece vem da base: renova_automaticamente, converte_sem_termo, termina, decisao_rh (o RH tem de decidir) ou desligado.",
      links: [{ rotulo: "Pessoas › Contratos a terminar", href: CAMINHOS_RH.contratosATerminar }],
    };
  }

  /* ---------- periodos_experimentais */
  async function periodosExperimentais(args: Record<string, unknown>) {
    const dias = Math.min(180, Math.max(1, Math.round(Number(args.dias) || 30)));
    const limite = somarDias(hoje, dias);
    const [r, pessoas] = await Promise.all([leituras.vinculosComPeriodoExperimental(org), nomes()]);
    if (!r.ok) return erroDe(r, "os contratos (período experimental)");
    const lista = r.dados
      .filter((v) => v.estado === "activo" && v.periodo_experimental_ate && v.periodo_experimental_ate >= hoje && v.periodo_experimental_ate <= limite)
      .map((v) => ({
        pessoa: nomeDe(pessoas.mapa, v.pessoa_id),
        termina_em: v.periodo_experimental_ate as string,
        dias_restantes: diasEntre(hoje, v.periodo_experimental_ate as string),
        tipo_contrato: v.tipo_contrato,
        link: CAMINHOS_RH.fichaContratos(v.pessoa_id),
      }))
      .sort((a, b) => a.termina_em.localeCompare(b.termina_em));
    const l = limitar(lista);
    return {
      ate_dias: dias,
      total: l.total,
      periodos: l.linhas,
      ...avisoNomes(pessoas),
      ...(l.cortada ? { lista_cortada: true } : {}),
      nota: "Leitura nova sobre um campo que já existe (pessoas_vinculos.periodo_experimental_ate, contratos em vigor). A app não tem uma lista própria disto: vê-se na ficha › Contratos.",
      links: [{ rotulo: "Pessoas", href: CAMINHOS_RH.pessoas }],
    };
  }

  /* ---------- admissoes */
  async function admissoes(args: Record<string, unknown>) {
    const r = await leituras.admissoes(org);
    if (!r.ok) return erroDe(r, "as admissões");
    const ativos = r.dados.itens.filter((i) => !["concluida", "rejeitada", "cancelada", "terminado"].includes(i.estado));
    const l = limitar(ativos);
    const comPendencias = args.com_pendencias !== false;
    const pendencias = new Map<string, unknown>();
    if (comPendencias) {
      const alvo = l.linhas.filter((i) => ["convidada", "em_preenchimento", "submetida", "devolvida", "aprovada"].includes(i.estado)).slice(0, LIMITE_PENDENCIAS);
      const lidas = await Promise.all(alvo.map((i) => leituras.pendenciasAdmissao(i.pessoaId)));
      alvo.forEach((i, k) => {
        const p = lidas[k];
        pendencias.set(
          i.pessoaId,
          p.ok
            ? { em_falta: p.dados.length, no_convite: p.dados.filter((x) => x.posicao === "convite").length, na_ficha: p.dados.filter((x) => x.posicao === "ficha").length, do_rh: p.dados.filter((x) => x.posicao === "rh").length, campos: p.dados.slice(0, 12).map((x) => x.codigo) }
            : foiRecusado(p)
              ? { sem_permissao: true }
              : { erro: "não consegui ler" },
        );
      });
    }
    return {
      contadores: r.dados.contadores,
      por_aprovar: r.dados.contadores.submetida ?? 0,
      em_curso: l.total,
      admissoes: l.linhas.map((i) => ({
        pessoa: i.nome,
        cargo: i.cargo,
        estado: i.estado,
        ...(i.submetidoEm ? { submetida_em: i.submetidoEm.slice(0, 10) } : {}),
        ...(i.devolvidaEm ? { devolvida_em: i.devolvidaEm.slice(0, 10) } : {}),
        ...(pendencias.has(i.pessoaId) ? { pendencias: pendencias.get(i.pessoaId) } : {}),
        link: CAMINHOS_RH.ficha(i.pessoaId),
      })),
      ...(l.cortada || r.dados.temMais ? { lista_cortada: true } : {}),
      ...(comPendencias ? { nota: `Campos por preencher lidos para as primeiras ${LIMITE_PENDENCIAS} pessoas em admissão (só os códigos dos campos, nunca os valores).` } : {}),
      links: [{ rotulo: "Pessoas › Pipeline de admissões", href: CAMINHOS_RH.admissoes }],
    };
  }

  /* ---------- fichas_sem_cargo (CargosGestao: cargo_id nulo) */
  async function fichasSemCargo() {
    const p = await lerPessoas();
    if (!p.ok) return erroDe(p, "as fichas das pessoas");
    const sem = p.dados.filter((x) => !x.cargo_id).map((x) => ({ pessoa: x.nome, ...(x.data_saida && x.data_saida < hoje ? { saiu_em: x.data_saida } : {}), link: CAMINHOS_RH.ficha(x.id) }));
    const l = limitar(sem);
    return {
      total: l.total,
      fichas: l.linhas,
      ...(l.cortada ? { lista_cortada: true } : {}),
      regra: "A mesma conta de «Fichas sem cargo» em Pessoas › Cargos.",
      links: [{ rotulo: "Pessoas › Cargos", href: CAMINHOS_RH.cargos }],
    };
  }

  /* ---------- variacao_horas_faltas */
  async function variacaoHorasFaltas(args: Record<string, unknown>) {
    const mesHoje = hoje.slice(0, 7);
    const mes = mesValido(args.mes) && args.mes <= mesHoje ? args.mes : mesHoje;
    const anterior = mesAnterior(mes);
    const [a, m] = mes.split("-").map(Number);
    const [aa, ma] = anterior.split("-").map(Number);
    const emCurso = mes === mesHoje;
    const diaFim = emCurso ? Number(hoje.slice(8)) : ultimoDiaDoMes(a, m);
    const janela = { de: `${mes}-01`, ate: `${mes}-${doisDigitos(diaFim)}` };
    // Mês a meio: compara-se com os MESMOS dias do mês anterior (01 a dd), nunca com o mês inteiro. Mês acabado: mês inteiro.
    const aMeio = emCurso && diaFim < ultimoDiaDoMes(a, m);
    const fimAnterior = aMeio ? Math.min(diaFim, ultimoDiaDoMes(aa, ma)) : ultimoDiaDoMes(aa, ma);
    const janelaAnterior = { de: `${anterior}-01`, ate: `${anterior}-${doisDigitos(fimAnterior)}` };
    const [atual, antes] = await Promise.all([lerHorasEFaltas(janela.de, janela.ate), lerHorasEFaltas(janelaAnterior.de, janelaAnterior.ate)]);
    if (!atual.ok) return erroDe(atual, "as horas e faltas do mês");
    if (!antes.ok) return erroDe(antes, "as horas e faltas do mês anterior");
    return {
      janela,
      janela_anterior: janelaAnterior,
      horas_realizadas: horas(atual.dados.minutos),
      horas_realizadas_anterior: horas(antes.dados.minutos),
      variacao_horas_pct: pct(atual.dados.minutos, antes.dados.minutos),
      faltas: atual.dados.faltas,
      faltas_anterior: antes.dados.faltas,
      diferenca_faltas: atual.dados.faltas - antes.dados.faltas,
      pessoas_com_horas: atual.dados.pessoasComHoras.length,
      pessoas_com_horas_anterior: antes.dados.pessoasComHoras.length,
      fonte: "v_hr_horario_realizado_em_vigor e v_hr_faltas_em_vigor (as horas e faltas em vigor), somadas nas duas janelas. Leitura nova: duas janelas.",
      links: [{ rotulo: "Mapa de assiduidade", href: CAMINHOS_RH.assiduidade }],
    };
  }

  /* ---------- saldos_ferias */
  async function saldosFerias(args: Record<string, unknown>) {
    const tipos = await lerTipos();
    if (!tipos.ok) return erroDe(tipos, "os tipos de ausência");
    const ferias = new Set(tipos.dados.filter((t) => t.categoria === "ferias").map((t) => t.id));
    // A vista é pesada (passa os 8 s sem filtro): só os tipos de férias e os períodos desde 1 de janeiro do ano anterior.
    const desde = `${Number(hoje.slice(0, 4)) - 1}-01-01`;
    const [s, pessoas] = await Promise.all([leituras.saldos(org, { desde, tipos: [...ferias] }), nomes()]);
    if (!s.ok) return erroDe(s, "os saldos de férias");
    // O período em curso de cada pessoa: o mais recente que já começou.
    const porPessoa = new Map<string, { periodo: string; adquiridos: number; utilizados: number; pendentes: number; disponiveis: number }>();
    for (const linha of s.dados) {
      if (!ferias.has(linha.tipo_id) || linha.periodo_inicio > hoje) continue;
      const atual = porPessoa.get(linha.pessoa_id);
      if (!atual || linha.periodo_inicio > atual.periodo) {
        porPessoa.set(linha.pessoa_id, { periodo: linha.periodo_inicio, adquiridos: linha.adquiridos, utilizados: linha.utilizados, pendentes: linha.pendentes, disponiveis: linha.disponiveis });
      } else if (linha.periodo_inicio === atual.periodo) {
        atual.adquiridos += linha.adquiridos;
        atual.utilizados += linha.utilizados;
        atual.pendentes += linha.pendentes;
        atual.disponiveis += linha.disponiveis;
      }
    }
    // Os 4 a zero numa pessoa não querem dizer «0 dias»: é o que a vista devolve a quem não pode ler esse saldo (ou um
    // direito ainda não atribuído). Marca-se e o modelo não o lê como «sem férias».
    const linhas = [...porPessoa.entries()].map(([id, v]) => {
      const porConfirmar = v.adquiridos === 0 && v.utilizados === 0 && v.pendentes === 0 && v.disponiveis === 0;
      return {
        pessoa: nomeDe(pessoas.mapa, id),
        periodo_desde: v.periodo,
        ...(porConfirmar
          ? { saldo_por_confirmar: true }
          : { adquiridos: v.adquiridos, utilizados: v.utilizados, pendentes: v.pendentes, disponiveis: v.disponiveis }),
        link: CAMINHOS_RH.ficha(id),
      };
    });
    const procura = typeof args.pessoa === "string" ? args.pessoa.trim() : "";
    if (procura) {
      const achadas = linhas.filter((x) => nomeContem(x.pessoa, procura));
      if (achadas.length === 0) return { pessoa: procura, encontrada: false, nota: "Ninguém com esse nome tem saldo de férias que eu possa ler.", ...avisoNomes(pessoas) };
      return { pessoas: achadas.slice(0, 10), regra: REGRA_SALDO_POR_CONFIRMAR, links: [{ rotulo: "Mapa de ausências", href: CAMINHOS_RH.ausenciasMapa }] };
    }
    const disp = (x: (typeof linhas)[number]) => ("disponiveis" in x ? x.disponiveis : 0);
    const porMarcar = linhas.filter((x) => disp(x) > 0).sort((a, b) => disp(b) - disp(a));
    const porConfirmar = linhas.filter((x) => "saldo_por_confirmar" in x);
    const l = limitar(porMarcar);
    const todosZero = linhas.length > 0 && porConfirmar.length === linhas.length;
    return {
      pessoas_com_saldo: linhas.length,
      com_dias_por_marcar: l.total,
      dias_por_marcar_total: Math.round(porMarcar.reduce((t, x) => t + disp(x), 0) * 10) / 10,
      pedidos_pendentes_dias: Math.round(linhas.reduce((t, x) => t + ("pendentes" in x ? x.pendentes : 0), 0) * 10) / 10,
      pessoas: l.linhas,
      ...(l.cortada ? { lista_cortada: true } : {}),
      ...(porConfirmar.length > 0 ? { saldo_por_confirmar: { total: porConfirmar.length, pessoas: porConfirmar.slice(0, LIMITE_LINHAS).map((x) => x.pessoa) } } : {}),
      ...avisoNomes(pessoas),
      ...(todosZero ? { aviso: "Todos os saldos vieram a zero: pode ser falta de permissão de leitura (a vista devolve zeros). Não o leias como «ninguém tem férias»." } : {}),
      regra: `Os quatro números do contador de Ausências (v_hr_ausencias_saldos), do período de férias em curso. «Disponíveis» já desconta os pendentes. ${REGRA_SALDO_POR_CONFIRMAR}`,
      links: [{ rotulo: "Mapa de ausências", href: CAMINHOS_RH.ausenciasMapa }],
    };
  }

  /* ---------- custo */
  async function custo(args: Record<string, unknown>, signal?: AbortSignal) {
    // Sem a permissão dos Custos nunca há valor (nem zero): a ferramenta nem é declarada, e se for pedida diz isto.
    if (!podeAlguma(PERMISSOES_FERRAMENTAS.custos)) return { sem_permissao: true, nota: "Sem a permissão dos Custos. Não dou valor nenhum, nem aproximado." };
    const mesHoje = hoje.slice(0, 7);
    const mes = mesValido(args.mes) ? args.mes : mesHoje;
    const local = typeof args.local === "string" && args.local.trim() ? args.local.trim() : undefined;
    const pessoa = typeof args.pessoa === "string" && args.pessoa.trim() ? args.pessoa.trim() : undefined;
    return sobPedido.custo({ mes, ...(local ? { local } : {}), ...(pessoa ? { pessoa } : {}) }, signal);
  }

  /* ---------- estado_do_fecho */
  async function estadoDoFecho(args: Record<string, unknown>, signal?: AbortSignal) {
    const ano = Number.isInteger(Number(args.ano)) && Number(args.ano) > 2000 ? Number(args.ano) : Number(hoje.slice(0, 4));
    const mes = Number.isInteger(Number(args.mes)) && Number(args.mes) >= 1 && Number(args.mes) <= 12 ? Number(args.mes) : Number(hoje.slice(5, 7));
    return sobPedido.fecho({ ano, mes }, signal);
  }

  /* ---------- resumo_do_dia */
  async function resumoDoDia(_args: Record<string, unknown>, signal?: AbortSignal) {
    const blocos: Record<string, Promise<unknown>> = {};
    if (podeAlguma(PERMISSOES_FERRAMENTAS.ausencias)) {
      blocos.fora_hoje = foraNoPeriodo({ de: hoje, ate: hoje });
      blocos.ausencias_por_decidir = pedidosPorDecidir();
    }
    if (podeAlguma(PERMISSOES_FERRAMENTAS.presencas)) blocos.presencas_hoje = presencasHoje();
    if (podeAlguma(PERMISSOES_FERRAMENTAS.assiduidade)) {
      blocos.fila_assiduidade = sobPedido.fila(signal);
      blocos.variacao_horas_faltas = variacaoHorasFaltas({});
    }
    if (podeAlguma(PERMISSOES_FERRAMENTAS.admissao)) blocos.admissoes = admissoes({ com_pendencias: false });
    if (podeAlguma(PERMISSOES_FERRAMENTAS.pessoas)) blocos.fichas_sem_cargo = fichasSemCargo();
    if (podeAlguma(PERMISSOES_FERRAMENTAS.vinculos)) {
      blocos.contratos_a_terminar_60_dias = contratosATerminar({ dias: 60 });
      blocos.periodos_experimentais_30_dias = periodosExperimentais({ dias: 30 });
    }
    const chaves = Object.keys(blocos);
    const valores = await Promise.allSettled(chaves.map((k) => blocos[k]));
    const resultado: Record<string, unknown> = { hoje };
    chaves.forEach((k, i) => {
      const v = valores[i];
      resultado[k] = v.status === "fulfilled" ? v.value : { erro: "Não consegui ler este bloco agora." };
    });
    resultado.sem_permissao_para = [
      !podeAlguma(PERMISSOES_FERRAMENTAS.ausencias) && "ausências",
      !podeAlguma(PERMISSOES_FERRAMENTAS.assiduidade) && "assiduidade",
      !podeAlguma(PERMISSOES_FERRAMENTAS.vinculos) && "contratos",
      !podeAlguma(PERMISSOES_FERRAMENTAS.admissao) && "admissões",
      !podeAlguma(PERMISSOES_FERRAMENTAS.pessoas) && "fichas sem cargo",
      !podeAlguma(PERMISSOES_FERRAMENTAS.presencas) && "presenças",
      !podeAlguma(PERMISSOES_FERRAMENTAS.processamento) && "fecho do mês (processamento)",
    ].filter(Boolean);
    resultado.custos = podeAlguma(PERMISSOES_FERRAMENTAS.custos)
      ? "Não incluído no resumo (é o cálculo do mês inteiro): usa a ferramenta custo se o utilizador perguntar."
      : "sem permissão: não mencionar valores";
    return resultado;
  }

  /* ---------- as declarações */
  const objeto = (properties: Record<string, unknown> = {}, required: string[] = []) => ({ type: "object", properties, ...(required.length ? { required } : {}) });
  const todas: (FerramentaRh & { permissoes: readonly string[] | null })[] = [
    {
      name: "resumo_do_dia",
      description: "O resumo do que se passa hoje no RH, de uma vez: quem está fora hoje, presenças, ausências por decidir (com sobreposições no mesmo centro), a fila de assiduidade (horas extra, desvios, justificações, alertas), admissões, fichas sem cargo, contratos a terminar até 60 dias, períodos experimentais até 30 dias e a variação das horas e faltas do mês face ao mês anterior. Só os blocos que o utilizador pode ver.",
      parameters: objeto(),
      fonte: "resumo do dia (as fontes abaixo)",
      permissoes: null,
      executar: (a, c) => resumoDoDia(a, c.signal),
    },
    {
      name: "fora_no_periodo",
      description: "Quem está (ou vai estar) fora entre duas datas: férias e outras ausências, aprovadas ou por decidir, por pessoa (nome, tipo férias/ausência, de, até, dias úteis, estado). Datas ISO AAAA-MM-DD; sem datas = hoje. Máximo 92 dias.",
      parameters: objeto({ de: { type: "string", description: "AAAA-MM-DD" }, ate: { type: "string", description: "AAAA-MM-DD" } }),
      fonte: "pessoas_ausencias_dias",
      permissoes: PERMISSOES_FERRAMENTAS.ausencias,
      executar: (a) => foraNoPeriodo(a),
    },
    {
      name: "pedidos_por_decidir",
      description: "Os pedidos de ausência à espera de decisão (na chefia ou no RH), com as datas, os dias e se há outras pessoas do mesmo centro fora nos mesmos dias (sobreposição).",
      parameters: objeto(),
      fonte: "pessoas_ausencias_pedidos (pendentes)",
      permissoes: PERMISSOES_FERRAMENTAS.ausencias,
      executar: () => pedidosPorDecidir(),
    },
    {
      name: "fila_assiduidade",
      description: "A fila de trabalho da assiduidade: quantas horas extra por decidir, justificações por decidir, alertas do fim do dia e desvios por validar (horas extra e desvios seguram o fecho do mês).",
      parameters: objeto(),
      fonte: "fila de trabalho (useFilaDeTrabalho)",
      permissoes: PERMISSOES_FERRAMENTAS.assiduidade,
      executar: (_a, c) => sobPedido.fila(c.signal),
    },
    {
      name: "presencas_hoje",
      description: "Presenças de hoje: quantas pessoas têm picagem ou horas registadas, faltas registadas, quem está fora com ausência aprovada, turnos planeados sem horas e quantas fichas ativas não têm registo.",
      parameters: objeto(),
      fonte: "v_hr_horario_realizado_em_vigor + hr_assiduidade_desvios (hoje)",
      permissoes: PERMISSOES_FERRAMENTAS.presencas,
      executar: () => presencasHoje(),
    },
    {
      name: "contratos_a_terminar",
      description: "Os contratos com prazo que terminam nos próximos N dias (1 a 366; por omissão 60), com a data de fim, os dias que faltam, o que acontece (renova, converte, termina ou o RH decide) e as renovações. Para «este trimestre» calcula os dias até ao fim do trimestre.",
      parameters: objeto({ dias: { type: "integer", description: "Horizonte em dias (1 a 366)" } }),
      fonte: "rpc_hr_contratos_a_terminar",
      permissoes: PERMISSOES_FERRAMENTAS.vinculos,
      executar: (a) => contratosATerminar(a),
    },
    {
      name: "periodos_experimentais",
      description: "Os períodos experimentais de contratos em vigor que acabam nos próximos N dias (1 a 180; por omissão 30).",
      parameters: objeto({ dias: { type: "integer", description: "Horizonte em dias (1 a 180)" } }),
      fonte: "pessoas_vinculos.periodo_experimental_ate",
      permissoes: PERMISSOES_FERRAMENTAS.vinculos,
      executar: (a) => periodosExperimentais(a),
    },
    {
      name: "admissoes",
      description: "As admissões em curso: os contadores por estado (submetida = por aprovar, devolvida, a aguardar assinaturas, a aguardar ativação…), as pessoas e, para as primeiras 8, quantos campos faltam preencher e onde (convite, ficha ou RH).",
      parameters: objeto({ com_pendencias: { type: "boolean", description: "Ler os campos por preencher (por omissão sim)" } }),
      fonte: "rpc_hr_admissao_listar + hr_admissao_pendencias",
      permissoes: PERMISSOES_FERRAMENTAS.admissao,
      executar: (a) => admissoes(a),
    },
    {
      name: "fichas_sem_cargo",
      description: "As fichas de pessoas sem cargo atribuído (a mesma conta de Pessoas › Cargos).",
      parameters: objeto(),
      fonte: "pessoas.cargo_id",
      permissoes: PERMISSOES_FERRAMENTAS.pessoas,
      executar: () => fichasSemCargo(),
    },
    {
      name: "estado_do_fecho",
      description: "O estado do fecho do mês no Processamento salarial (aberto, fechado ou por abrir) e, aberto, as verificações que seguram o «Fechar o mês», com os mesmos textos do ecrã. Corre o cálculo do mês (pode demorar). Por omissão o mês atual.",
      parameters: objeto({ ano: { type: "integer" }, mes: { type: "integer", description: "1 a 12" } }),
      fonte: "hr_periodos_processamento + motivoDeBloqueioDoFecho",
      permissoes: PERMISSOES_FERRAMENTAS.processamento,
      executar: (a, c) => estadoDoFecho(a, c.signal),
    },
    {
      name: "variacao_horas_faltas",
      description: "Horas realizadas e faltas de um mês face ao mês anterior (mês a meio: os mesmos dias do mês anterior). Por omissão o mês atual. Formato AAAA-MM.",
      parameters: objeto({ mes: { type: "string", description: "AAAA-MM" } }),
      fonte: "v_hr_horario_realizado_em_vigor + v_hr_faltas_em_vigor (2 janelas)",
      permissoes: PERMISSOES_FERRAMENTAS.assiduidade,
      executar: (a) => variacaoHorasFaltas(a),
    },
    {
      name: "saldos_ferias",
      description: "Os saldos de férias do período em curso (adquiridos, utilizados, pendentes, disponíveis): de uma pessoa (pelo nome) ou de todos, com quem tem dias por marcar. Uma pessoa com saldo_por_confirmar (os 4 valores a zero) NÃO tem «0 dias»: o saldo está por confirmar.",
      parameters: objeto({ pessoa: { type: "string", description: "Nome ou parte do nome (opcional)" } }),
      fonte: "v_hr_ausencias_saldos",
      permissoes: PERMISSOES_FERRAMENTAS.saldos,
      executar: (a) => saldosFerias(a),
    },
    {
      name: "custo",
      description: "O custo do mês para a empresa (o mesmo número do ecrã Custos): total, ou de uma filial/centro (pelo nome), ou de uma pessoa. Corre o cálculo do mês (pode demorar). Mês AAAA-MM, por omissão o atual.",
      parameters: objeto({ mes: { type: "string", description: "AAAA-MM" }, local: { type: "string", description: "Nome da filial ou do centro" }, pessoa: { type: "string", description: "Nome da pessoa" } }),
      fonte: "custoOrganizacao (motor dos Custos)",
      permissoes: PERMISSOES_FERRAMENTAS.custos,
      executar: (a, c) => custo(a, c.signal),
    },
  ];
  return todas.filter((f) => f.permissoes === null || podeAlguma(f.permissoes)).map(({ permissoes: _p, ...f }) => f);
}

/** O campo `flags` da Edge: as permissões REAIS de quem pergunta, pelas mesmas listas do menu (`PERMISSOES_RH`). */
export function flagsDasPermissoes(pode: (permissao: string) => boolean): FlagsRh {
  const alguma = (lista: readonly string[]) => lista.some((p) => pode(p));
  return {
    pode_custos: alguma(PERMISSOES_RH.custos),
    pode_ausencias: alguma(PERMISSOES_FERRAMENTAS.ausencias),
    pode_assiduidade: alguma(PERMISSOES_FERRAMENTAS.presencas),
    pode_contratos: alguma(PERMISSOES_FERRAMENTAS.vinculos),
    pode_processamento: alguma(PERMISSOES_RH.processamento),
    pode_admissoes: alguma(PERMISSOES_RH.admissao),
    pode_denuncias: alguma(PERMISSOES_RH.denuncias),
  };
}

/** Os nomes das ferramentas que quem pergunta pode usar (para as instruções). */
export const nomesDasFerramentas = (ferramentas: readonly FerramentaRh[]): string[] => ferramentas.map((f) => f.name);

/** Para as leituras de locais nas ferramentas sob pedido (mantém o tipo exportado). */
export type { LocalResumo };
