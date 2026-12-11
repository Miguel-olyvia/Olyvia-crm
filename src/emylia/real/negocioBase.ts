// CRM: as linhas do Negócio (negocioReal.ts, com as chaves da Emylia) ↔ o que as funções da base recebem e devolvem (com os uuid):
// neg_ler_negocios(org) e neg_guardar_negocio(org, negocio, linhas) (migration 20261231960000). Só se trocam os serviços: a Emylia chama-os
// pela chave (demol, canal, s-<sku>) e a base pelo id; os produtos e os ramos já são os ids do Catálogo lido da base.
// 28/10 (20261231999000): a obra de cada negócio lê-se e grava-se ao lado (obra_ler_negocios, obra_guardar_negocio; obraReal.ts). Numa base
// sem essas funções, a obra fica como antes (só no ecrã) e o resto lê e grava na mesma.
import type { SupabaseClient } from "@supabase/supabase-js";
import { acertarFaseDasMedidas, sugerirInicio, type Negocio } from "../motor";
import { deLinhas, type LinhasNegocio } from "./negocioReal";
import { obraDaBase, type ObraBase } from "./obraReal";
import { erpLembrado } from "../erpEticadata";
import { refNegocio } from "../inventario/ponteNegocios";
import type { CfgCampos } from "../campos";
import { linhasSugeridas, type SugestaoBase } from "../sugestoesForm";
import { cacheObrasAtivo, chaveCacheObras, guardarObras, juntarObras, lerObrasGuardadas, limparAoSair, MARGEM_MS, type ObraLidaBase } from "./cacheObras";

export interface IdsServico { paraId: ReadonlyMap<string, string>; paraChave: ReadonlyMap<string, string> }
/** Os mapas chave ↔ id a partir do que o Catálogo montou (CatalogoMontado.ids.servico: chave → id). */
export const idsServico = (chaveParaId: ReadonlyMap<string, string>): IdsServico =>
  ({ paraId: chaveParaId, paraChave: new Map([...chaveParaId].map(([k, v]) => [v, k])) });

/** docsCrm: o negócio tem orçamentos, contratos ou vendas diretas do CRM (20261231994000). Lê-se, mas não se grava por aqui: a base
 *  recusa-o (NE005) e abre-se em Contratos/Propostas. */
export interface NegocioLido { id: string; entityId: string; estadoCrm: string; fluxoEmylia: boolean; docsCrm: boolean; linhas: LinhasNegocio;
  /** A obra gravada (20261231999000). Sem ela, o negócio ainda não tem obra na base. */
  obra?: Negocio["obra"];
  /** 28/10: a encomenda de cliente emitida no servidor (20261231999700, fn_neg_ler_ec): o contrato e quando. Sem ela, ainda não há. */
  ec?: EcBase | null;
  /** 20/11 (20270125020000): a versão das gravações quando se leu (neg_versoes). Sem ela (base sem a função), grava-se como antes. */
  versao?: number;
  /** 20/11 (permissões ecrã/servidor): `pode_gravar` da leitura (neg_guardar_negocio aceitaria a gravação: pessoas.edit no âmbito do
   *  negócio, fn_neg_no_ambito). `false`: o negócio abre só de leitura. Ausente (base sem o campo): como antes. */
  podeGravar?: boolean }
export interface EcBase { contract_id: string; order_number: string | null; emitida_em: string | null }

/** O negócio do motor a partir do que se leu: as linhas e, se houver, a obra. */
export function negocioDoLido(n: NegocioLido): Negocio {
  const d = deLinhas(n.linhas);
  // F3: a encomenda de cliente é a do servidor (a obra gravada pode trazer uma cópia antiga; sem EC emitida não há nenhuma)
  if (n.obra) d.obra = { ...n.obra, ec: d.obra.ec ?? null, ...(d.obra.ecsAjuste ? { ecsAjuste: d.obra.ecsAjuste } : { ecsAjuste: (n.obra.ecsAjuste ?? []).filter((x) => !x.adenda) }) };
  // a referência do negócio no Inventário (CT/VD 2026/<n>): é por ela que o resumo da encomenda real se lê (encomendaReal.ts, ef8d968f)
  if (d.obra.ec?.contrato && !d.obra.ec.ref) d.obra.ec.ref = refNegocio(d);
  // e a última leitura do Eticadata da fatura (não se grava na base)
  const erp = erpLembrado(d.fin.fatura?.n);
  if (erp) d.fin.erp = erp;
  // 17/11 (A-Z na Mudelar): a aceitação no portal grava-a o servidor, sem linha no histórico; junta-se aqui (fica gravada na próxima
  // gravação), logo a seguir ao envio da proposta
  if (d.orc?.aceite && !d.hist.some((h) => /aceit/i.test(h.t) && /proposta/i.test(h.t))) {
    const i = d.hist.findIndex((h) => /Proposta enviada/i.test(h.t));
    d.hist.splice(i < 0 ? 0 : i, 0, { t: "O cliente aceitou a proposta no portal", q: String(d.orc.aceite), k: "a" });
  }
  // 27/11 (teste do 1029: depois de «Contrato enviado para assinatura no portal» vinha logo a fatura): a assinatura do contrato também
  // a grava o servidor sem linha no histórico; junta-se a seguir ao envio do contrato (historiaObra.ts já a procura por «assinou o contrato»)
  if (d.orc?.contrato === "assinado" && !d.hist.some((h) => /assinou o contrato|contrato assinado/i.test(h.t))) {
    const i = d.hist.findIndex((h) => /Contrato enviado/i.test(h.t));
    d.hist.splice(i < 0 ? 0 : i, 0, { t: "O cliente assinou o contrato no portal", q: String(d.orc.assinatura?.q ?? (i >= 0 ? d.hist[i].q : "")), k: "a" });
  }
  return d;
}

/** O negócio lido, para o ecrã: como negocioDoLido, com a fase que o fluxo de 12/11 pede (Rúben: as medidas e o plano depois do
 *  Financeiro: a proposta aceite que ficou no Negócio passa a Financeiro; acertarFaseDasMedidas). Grava-se na próxima mudança do negócio. */
export function negocioParaOEcra(n: NegocioLido): Negocio {
  const d = negocioDoLido(n);
  acertarFaseDasMedidas(d);
  // 11/11: a proposta por enviar já com o início previsto (o dia escolhido antes), como sugestão
  sugerirInicio(d);
  return d;
}

/** A função ainda não está na base (a migration por aplicar): PostgREST PGRST202, Postgres 42883. */
export const semFuncao = (e: { code?: string } | null) => e?.code === "PGRST202" || e?.code === "42883";

/** Só os elementos que servem (negocio_id, grupo e chave em texto): um null ou um objeto torto não pode rebentar a leitura. */
const eSugestao = (x: unknown): x is SugestaoBase => {
  const o = x as Record<string, unknown> | null;
  return !!o && typeof o === "object" && typeof o.negocio_id === "string" && typeof o.grupo === "string" && typeof o.chave === "string";
};

/** 4/11: as respostas do formulário online ligadas a perguntas da fase (neg_sugestoes_formulario). Best-effort: qualquer erro
 *  (função por aplicar incluída) deixa os negócios abrirem sem sugestões; nunca lança. Acima de 5000 negócios a função devolve
 *  `truncado: true` e as sugestões dos restantes faltam em silêncio (só há um aviso na consola). */
async function lerSugestoes(sb: SupabaseClient, org: string): Promise<SugestaoBase[]> {
  try {
    const { data, error } = await sb.rpc("neg_sugestoes_formulario" as never, { p_org: org } as never);
    if (error) {
      if (!semFuncao(error)) console.warn("[negócios] as sugestões do formulário não carregaram:", error.message);
      return [];
    }
    // a função devolve {sugestoes, truncado}; tolera-se também um array simples
    if (Array.isArray(data)) return data.filter(eSugestao);
    const o = data as { sugestoes?: unknown; truncado?: unknown } | null;
    if (o?.truncado === true) console.warn("[negócios] sugestões truncadas: há mais negócios do que o limite");
    return Array.isArray(o?.sugestoes) ? o.sugestoes.filter(eSugestao) : [];
  } catch (e) {
    console.warn("[negócios] as sugestões do formulário não carregaram:", (e as Error).message);
    return [];
  }
}

/** Troca os serviços de cada sítio onde aparecem (lista dos serviços da visita, produtos, linhas e produtos de cada versão). */
function trocarServicos(L: LinhasNegocio, f: (s: string | null) => string | null): LinhasNegocio {
  const c = structuredClone(L);
  for (const s of c.servicos) s.servico = f(s.servico) ?? s.servico;
  for (const p of c.produtos ?? []) p.servico = f(p.servico);
  for (const o of c.orcamentos) {
    for (const l of o.linhas ?? []) if (l.tipo === "servico") l.servico = f(l.servico);
    for (const p of o.produtos ?? []) p.servico = f(p.servico);
  }
  for (const a of c.adendas ?? []) for (const v of a.versoes) for (const l of v.linhas) if (!l.livre) l.servico = f(l.servico);
  return c;
}

/** As linhas como a função da base as recebe: os serviços pelo id. Um serviço que a base não tem é erro (não se grava pela metade). */
export function paraBase(L: LinhasNegocio, ids: IdsServico): LinhasNegocio {
  const falta = new Set<string>();
  const r = trocarServicos(L, (s) => { if (s == null) return null; const id = ids.paraId.get(s); if (!id) falta.add(s); return id ?? s; });
  if (falta.size) throw new Error(`Serviços que não estão no Catálogo desta organização: ${[...falta].join(", ")}.`);
  return r;
}

/** O que a base devolve, para um negócio, de volta às linhas com as chaves da Emylia. */
export function deBase(j: unknown, ids: IdsServico): NegocioLido {
  const o = j as LinhasNegocio & { negocio: LinhasNegocio["negocio"] & { id: string; entity_id: string; estado_crm: string; fluxo_emylia: boolean; docs_crm?: boolean; pode_gravar?: boolean };
    ec?: Partial<EcBase> | null; pode_gravar?: boolean };
  const n = { ...o.negocio } as Record<string, unknown>;
  const id = String(n.id), entityId = String(n.entity_id), estadoCrm = String(n.estado_crm), fluxoEmylia = !!n.fluxo_emylia, docsCrm = n.docs_crm === true;
  // 20/11: pode vir no negócio ou ao lado dele; só um booleano conta (outra coisa, ou ausente: como antes)
  const pg = typeof n.pode_gravar === "boolean" ? n.pode_gravar : typeof o.pode_gravar === "boolean" ? o.pode_gravar : undefined;
  for (const k of ["id", "entity_id", "estado_crm", "fluxo_emylia", "docs_crm", "pode_gravar"]) delete n[k];
  const L: LinhasNegocio = {
    negocio: n as unknown as LinhasNegocio["negocio"], respostas: o.respostas ?? [], visitas: o.visitas ?? [], medidas: o.medidas,
    servicos: o.servicos ?? [], produtos: o.produtos ?? null, partes_fora: o.partes_fora ?? null, orcamentos: o.orcamentos ?? [],
    contratos: o.contratos ?? [], faturas: o.faturas ?? null, historico: o.historico ?? [], adendas: o.adendas ?? [],
    // F3 (20261231999700): a encomenda de cliente emitida no servidor
    ec: o.ec ?? null,
  };
  const ec: EcBase | null = o.ec?.contract_id ? { contract_id: String(o.ec.contract_id), order_number: o.ec.order_number ?? null, emitida_em: o.ec.emitida_em ?? null } : null;
  return { id, entityId, estadoCrm, fluxoEmylia, docsCrm, ec, ...(pg !== undefined ? { podeGravar: pg } : {}), linhas: trocarServicos(L, (s) => (s == null ? null : ids.paraChave.get(s) ?? s)) };
}

/** `campos`: os ajustes da organização (S.campos), para traduzir as respostas do formulário para as perguntas da fase. A foto e o conflito()
 *  passam por aqui, por isso veem as mesmas sugestões que o ecrã. */
export async function lerNegocios(sb: SupabaseClient, org: string, ids: IdsServico, campos?: CfgCampos,
  opcoes: { semSugestoes?: boolean } = {}): Promise<NegocioLido[]> {
  return montarNegocios(await pedirNegocios(sb, org, opcoes), ids, campos);
}

type RespostaRpc = { data: unknown; error: { code?: string; message?: string } | null };
/** O que lerNegocios pede à base, ainda por montar (pedirNegocios → montarNegocios). */
export interface NegociosPedidos {
  org: string;
  versoes: Map<string, number> | null;
  neg: RespostaRpc;
  obras: RespostaRpc & { agora?: string };
  autores: RespostaRpc;
  sugestoes: SugestaoBase[];
}

/** 11/12 (desempenho): só os pedidos à base de lerNegocios, sem o Catálogo (os ids dos serviços) nem os campos da organização. A página
 *  começa-os logo ao abrir, ao mesmo tempo que o Catálogo, e monta-os (montarNegocios) quando ele chega; antes esperavam por ele. */
export async function pedirNegocios(sb: SupabaseClient, org: string,
  opcoes: { semSugestoes?: boolean | PromiseLike<boolean>; parte?: ParteNegocios } = {}): Promise<NegociosPedidos> {
  // a parte das concluídas não lê os autores do histórico nem as sugestões (são da organização toda: usam-se os da parte dos ativos)
  const soConcluidos = opcoes.parte === "concluidos";
  // 20/11 (20270125020000): as versões ANTES dos negócios: uma gravação de outra pessoa entre as duas leituras dá, no pior caso, um conflito
  // a mais (relê-se), nunca uma gravação por cima do que não se leu
  const versoes = await lerVersoes(sb, org);
  const [neg, obras, autores, sugestoes] = await Promise.all([
    lerNegociosDaParte(sb, org, opcoes.parte),
    lerObrasDoAbrir(sb, org, opcoes.parte),
    // 3/11 (20270105100000): quem fez cada entrada do histórico; sem a função (ou com erro), o histórico fica sem nomes
    soConcluidos ? Promise.resolve<RespostaRpc>({ data: [], error: null })
      : sb.rpc("neg_historico_autores" as never, { p_org: org } as never) as unknown as Promise<RespostaRpc>,
    // 09/11 (20270111100000): quem só lê as obras (sem pessoas.view, com negocios.obra.executar) não pode ler as sugestões: nem se pedem
    // (11/12: pode vir por uma promessa: a página começa a ler antes de saber as permissões; as sugestões esperam por elas)
    Promise.resolve(soConcluidos || opcoes.semSugestoes).then((sem) => sem ? [] as SugestaoBase[] : lerSugestoes(sb, org)),
  ]);
  return { org, versoes, neg, obras, autores, sugestoes };
}

/** Os negócios lidos a partir dos pedidos (pedirNegocios): o mesmo que lerNegocios devolvia. Lança os mesmos erros. */
export function montarNegocios(p: NegociosPedidos, ids: IdsServico, campos?: CfgCampos): NegocioLido[] {
  const { org, versoes, neg, obras, autores, sugestoes } = p;
  if (neg.error) throw new Error(neg.error.message || "Não foi possível ler os negócios.");
  if (obras.error && !semFuncao(obras.error)) throw new Error(obras.error.message || "Não foi possível ler as obras.");
  if (!obras.error && obras.agora) horaDasObras.set(org, obras.agora);
  const porNegocio = new Map(((obras.error ? [] : obras.data) as { negocio_id: string; emylia: unknown }[] | null ?? [])
    .map((o) => [o.negocio_id, obraDaBase(o.emylia)]));
  const quem = new Map(((autores.error ? [] : autores.data) as { negocio_id: string; ordem: number; quem: string | null }[] | null ?? [])
    .map((a) => [`${a.negocio_id}:${a.ordem}`, a.quem ?? ""]));
  const sugPorNegocio = new Map<string, SugestaoBase[]>();
  for (const s of sugestoes) if (s.negocio_id) sugPorNegocio.set(s.negocio_id, [...(sugPorNegocio.get(s.negocio_id) ?? []), s]);
  return ((neg.data as unknown[]) ?? []).map((j) => {
    const n = deBase(j, ids);
    for (const h of n.linhas.historico) h.quem = quem.get(`${n.id}:${h.ordem}`) ?? "";
    // uma linha sugerida por chave AUSENTE; uma chave com linha (respondida, ou apagada de propósito com valor vazio) nunca se toca
    const dele = sugPorNegocio.get(n.id);
    if (dele) {
      const novas = linhasSugeridas(dele, campos, new Set(n.linhas.respostas.map((r) => r.campo_chave)));
      if (novas.length) n.linhas = { ...n.linhas, respostas: [...n.linhas.respostas, ...novas] };
    }
    const obra = porNegocio.get(n.id), versao = versoes?.get(n.id);
    return { ...n, ...(obra ? { obra } : {}), ...(versao != null ? { versao } : {}) };
  });
}

// 11/12 (desempenho): as obras do abrir vêm com a hora do servidor (obra_ler_negocios_desde sem «desde»: as mesmas obras, com as mesmas
// permissões). A releitura de 20 em 20 s começa daqui (criarReleituraObras) em vez de voltar a ler todas as obras na primeira volta.
// Sem a função na base, obra_ler_negocios como antes (e a releitura lê tudo na primeira volta, como antes).
const horaDasObras = new Map<string, string>();
/** A hora do servidor da última leitura das obras ao abrir, por organização (null: ainda não se leu, ou sem a hora). */
export const horaDaLeituraDasObras = (org: string): string | null => horaDasObras.get(org) ?? null;
// 11/12 (desempenho): no browser, as obras já lidas ficam guardadas (cacheObras.ts) e só se pedem as mudadas desde a última leitura.
/** 11/12 (desempenho, 20270138400000): a leitura por partes. "ativos": os negócios sem obra concluída, com que a página fica pronta;
 *  "concluidos": os outros (413 das 563 obras do testarh, quase todas o histórico do Infraspeak), lidos a seguir, por trás, só para
 *  juntar. Sem parte: todos, como antes (as releituras depois de gravar leem sempre tudo). */
export type ParteNegocios = "ativos" | "concluidos";

/** 11/12 (20270138500000): as obras da página numa leitura só, sempre leves (fn_obra_leve: sem a aprendizagem inteira nem o detalhe das
 *  alterações ao plano; a base junta-as por chave ao gravar). `null` em concluidas: todas. */
async function lerObrasLeves(sb: SupabaseClient, org: string, desde: string | null, concluidas: boolean | null): Promise<RespostaRpc> {
  return sb.rpc("obra_ler_negocios_parte" as never, { p_org: org, p_desde: desde, p_concluidas: concluidas, p_leve: true } as never) as unknown as Promise<RespostaRpc>;
}

/** As obras lidas na parte dos ativos, até a parte das concluídas as usar (por organização). `completas`: já trazem as concluídas (vieram
 *  das guardadas no browser, ou da leitura de tudo); senão são só as ativas (uma cópia como vieram da base, para guardar no browser com as
 *  concluídas quando chegarem: o ecrã muda as que recebe) e `agora` a hora dessa leitura. */
const aberturaObras = new Map<string, { chave: string | null; agora?: string; obras: ObraLidaBase[]; completas: boolean }>();

type LeituraObras = { data: unknown; error: { code?: string; message?: string } | null; agora?: string };

/** A parte das concluídas das obras: das que a parte dos ativos já trouxe, ou da base (e guarda no browser as duas partes juntas). */
async function lerObrasConcluidas(sb: SupabaseClient, org: string): Promise<LeituraObras> {
  const ab = aberturaObras.get(org);
  aberturaObras.delete(org);
  // as concluídas nunca foram para o ecrã (só se montaram as dos ativos): entregam-se como estão
  if (ab?.completas) return { data: ab.obras, error: null };
  const r = await lerObrasLeves(sb, org, null, true);
  const d = r.data as { agora?: string; obras?: ObraLidaBase[] } | null;
  if (r.error || !d || !Array.isArray(d.obras)) {
    // sem a função: a parte dos ativos leu tudo (lerObrasDoAbrir); nada a juntar. Com outro erro, lê-se tudo, como antes
    if (r.error && semFuncao(r.error)) return { data: [], error: null };
    return lerObrasDoAbrirTudo(sb, org);
  }
  // guardadas no browser a partir da hora da leitura dos ativos (a mais antiga): a próxima abertura lê o que mudou desde aí
  if (ab?.chave && ab.agora) guardarObras(ab.chave, { agora: ab.agora, obras: juntarObras(ab.obras, structuredClone(d.obras)), completaEm: Date.now() });
  return { data: d.obras, error: null };
}

async function lerObrasDoAbrir(sb: SupabaseClient, org: string, parte?: ParteNegocios): Promise<LeituraObras> {
  if (parte === "concluidos") return lerObrasConcluidas(sb, org);
  return lerObrasDoAbrirTudo(sb, org, parte);
}

async function lerObrasDoAbrirTudo(sb: SupabaseClient, org: string, parte?: ParteNegocios): Promise<LeituraObras> {
  // a parte dos ativos guarda as obras que leu para a das concluídas (completas: o que se devolve já as traz)
  const completas = (x: LeituraObras): LeituraObras => {
    if (parte === "ativos" && !x.error && Array.isArray(x.data)) aberturaObras.set(org, { chave: null, obras: x.data as ObraLidaBase[], completas: true });
    return x;
  };
  const chave = cacheObrasAtivo() ? await chaveCacheObras(sb, org) : null;
  if (chave) {
    limparAoSair(sb);
    const g = await lerObrasGuardadas(chave);
    if (g) {
      const t = Date.parse(g.agora);
      const desde = Number.isFinite(t) ? new Date(t - MARGEM_MS).toISOString() : null;
      const r = desde ? await lerObrasLeves(sb, org, desde, null) : null;
      const d = r?.data as { agora?: string; obras?: ObraLidaBase[] } | null | undefined;
      if (r && !r.error && d && Array.isArray(d.obras) && typeof d.agora === "string") {
        // o que fica guardado nunca vai para o ecrã (o ecrã muda as obras que recebe): entrega-se uma cópia
        const obras = juntarObras(g.obras, d.obras);
        guardarObras(chave, { agora: d.agora, obras, completaEm: g.completaEm });
        return completas({ data: structuredClone(obras), error: null, agora: d.agora });
      }
      // com erro, lê-se tudo como antes
    }
  }
  // 11/12 (20270138400000): sem obras guardadas, a parte dos ativos lê só as obras não concluídas
  if (parte === "ativos") {
    const r = await lerObrasLeves(sb, org, null, false);
    const d = r.data as { agora?: string; obras?: ObraLidaBase[] } | null;
    if (!r.error && d && Array.isArray(d.obras)) {
      const agora = typeof d.agora === "string" ? d.agora : undefined;
      aberturaObras.set(org, { chave, agora, obras: chave && agora ? structuredClone(d.obras) : [], completas: false });
      return { data: d.obras, error: null, ...(agora ? { agora } : {}) };
    }
    // sem a função, ou com erro: tudo, como antes
  }
  // todas, leves; sem a função nova (ou com erro), como antes (inteiras)
  const rl = await lerObrasLeves(sb, org, null, null);
  const r = !rl.error && Array.isArray((rl.data as { obras?: unknown } | null)?.obras) ? rl
    : await sb.rpc("obra_ler_negocios_desde" as never, { p_org: org, p_desde: null } as never);
  const d = r.data as { agora?: string; obras?: unknown[] } | null;
  if (!r.error && d && Array.isArray(d.obras)) {
    if (chave && typeof d.agora === "string") guardarObras(chave, { agora: d.agora, obras: structuredClone(d.obras) as ObraLidaBase[], completaEm: Date.now() });
    return completas({ data: d.obras, error: null, ...(typeof d.agora === "string" ? { agora: d.agora } : {}) });
  }
  if (r.error && !semFuncao(r.error)) return { data: null, error: r.error };
  const t = await sb.rpc("obra_ler_negocios" as never, { p_org: org } as never);
  return completas({ data: t.data, error: t.error });
}

/** Os negócios de uma parte (neg_ler_negocios_parte); sem a função, a parte dos ativos lê todos e a das concluídas nenhum. */
async function lerNegociosDaParte(sb: SupabaseClient, org: string, parte?: ParteNegocios): Promise<RespostaRpc> {
  if (parte) {
    const r = await (sb.rpc("neg_ler_negocios_parte" as never, { p_org: org, p_concluidas: parte === "concluidos" } as never) as unknown as Promise<RespostaRpc>);
    if (!r.error && Array.isArray(r.data)) return r;
    // sem a função a parte dos ativos lê todos (e a das concluídas não tem nada a juntar); com outro erro lê-se tudo, como antes
    if (parte === "concluidos" && r.error && semFuncao(r.error)) return { data: [], error: null };
  }
  return sb.rpc("neg_ler_negocios" as never, { p_org: org } as never) as unknown as Promise<RespostaRpc>;
}

/** 20/11 (20270125020000): {id do negócio → versão} dos negócios que o utilizador lê. Sem a função (ou com erro), null: grava-se como antes. */
export async function lerVersoes(sb: SupabaseClient, org: string): Promise<Map<string, number> | null> {
  try {
    const { data, error } = await sb.rpc("neg_versoes" as never, { p_org: org } as never);
    if (error || !data || typeof data !== "object" || Array.isArray(data)) return null;
    const m = new Map<string, number>();
    for (const [id, v] of Object.entries(data as Record<string, unknown>)) if (typeof v === "number" && Number.isFinite(v)) m.set(id, v);
    return m;
  } catch { return null; }
}

/** 20/11 (20270125020000): a base recusou a gravação porque o negócio foi gravado noutro lado depois de este ecrã o ler (NE015). */
export class NegocioAlteradoNoutroLado extends Error {
  constructor(msg = "Este negócio foi alterado noutro lado; atualizei. Volte a fazer a alteração.") { super(msg); this.name = "NegocioAlteradoNoutroLado"; }
}
export const MSG_ALTERADO_NOUTRO_LADO = "Este negócio foi alterado noutro lado; atualizei. Volte a fazer a alteração.";
const eConflitoDeVersao = (e: { code?: string; message?: string } | null): boolean =>
  e?.code === "NE015" || /alterado noutro lado/i.test(e?.message ?? "");

/** 19/11: só as obras, como estão agora na base (obra_ler_negocios, a mesma leitura do abrir): o id do negócio → o estado da Emylia.
 *  Com erro (ou sem a função), null: quem chama continua como antes. */
export async function lerObras(sb: SupabaseClient, org: string, opcoes: { leve?: boolean } = {}): Promise<Map<string, unknown> | null> {
  // 11/12 (20270138500000): a página lê-as leves (as que tem no ecrã também o são); o servidor dos agentes lê-as inteiras
  if (opcoes.leve) {
    const r = await lerObrasLeves(sb, org, null, null);
    const obras = (r.data as { obras?: { negocio_id: string; emylia: unknown }[] } | null)?.obras;
    if (!r.error && Array.isArray(obras)) return new Map(obras.map((o) => [o.negocio_id, o.emylia]));
    // um erro que não é de falta da função: nada (quem chama tenta outra vez); nunca as inteiras a juntar com as leves do ecrã
    if (!r.error || !semFuncao(r.error)) return null;
  }
  const { data, error } = await sb.rpc("obra_ler_negocios" as never, { p_org: org } as never);
  if (error) return null;
  return new Map(((data as { negocio_id: string; emylia: unknown }[] | null) ?? []).map((o) => [o.negocio_id, o.emylia]));
}

/** Grava a obra do negócio e devolve os avisos (ex.: um técnico sem o ofício da tarefa). Numa base sem a função, não faz nada. */
export async function gravarObra(sb: SupabaseClient, org: string, negocioId: string, obra: ObraBase): Promise<string[]> {
  const { data, error } = await sb.rpc("obra_guardar_negocio" as never, { p_org: org, p_negocio_id: negocioId, p_obra: obra } as never);
  if (error) {
    if (semFuncao(error)) return [];
    throw new Error(error.message || "Não foi possível gravar a obra.");
  }
  const avisos = (data as { avisos?: unknown } | null)?.avisos;
  return Array.isArray(avisos) ? avisos.map(String) : [];
}

/** Grava e devolve os avisos (ex.: uma visita que a agenda recusou por ser feriado; o resto ficou gravado). `versao`: a que o ecrã leu
 *  (20270125020000); a base recusa (NegocioAlteradoNoutroLado) se outra gravação veio depois. Sem ela, grava como antes. */
export async function gravarNegocio(sb: SupabaseClient, org: string, negocioId: string, L: LinhasNegocio, ids: IdsServico, versao?: number): Promise<string[]> {
  const linhas = { ...paraBase(L, ids), ...(typeof versao === "number" ? { versao_lida: versao } : {}) };
  const { data, error } = await sb.rpc("neg_guardar_negocio" as never, { p_org: org, p_negocio_id: negocioId, p_linhas: linhas } as never);
  if (error && eConflitoDeVersao(error)) throw new NegocioAlteradoNoutroLado();
  if (error) throw new Error(error.message || "Não foi possível gravar o negócio.");
  const avisos = (data as { avisos?: unknown } | null)?.avisos;
  return Array.isArray(avisos) ? avisos.map(String) : [];
}
