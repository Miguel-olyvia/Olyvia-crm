// Portal do cliente (2/11/2026): a «vista do cliente», o que o ecrã da V1 (PortalCliente.tsx) precisa para desenhar o portal real.
// O cliente não pode ler o Catálogo nem o negócio do CRM (neg_ler_negocios e obra_ler_negocios exigem o CRM). Por isso é o CRM que monta
// a vista, depois de ler e de cada gravação, e a grava na base (neg_vista_cliente_guardar, migration 20270103800000). O portal lê-a
// por portal_neg_vista, que só a dá à conta de portal da pessoa e da organização do negócio.
//
// A vista sai já limpa: o cliente nunca recebe o que não vê no ecrã.
// · Fora: custos e margens (custo por unidade, custo congelado, ofícios e €/h, fornecedores, aprovação da margem), o real da obra, o
//   custo dos materiais das tarefas, as horas registadas e o €/h dos técnicos, os pedidos de correção internos, as notas da equipa,
//   os avisos aos técnicos, o plano antes dos ajustes, o diário de horas e de correções, e o estado da conta do portal.
// · Fica: o que os documentos e o portal mostram (preços de venda, quantidades, prestações, faturas, plano e datas, fotografias e
//   notas dos técnicos, o auto e o relatório). As horas previstas das tarefas ficam, porque o progresso da obra é pesado por elas.
// · 12/11 (o histórico da obra no portal, obraCliente.ts): do histórico do negócio só vão as linhas que o cliente pode ler
//   (HIST_CLIENTE, com o texto limpo); do diário de obra, só as fotografias (as ocorrências, as notas e os marcos são da equipa);
//   dos ajustes ao plano, só os avisos dados ao cliente (sem quem paga, o custo nem o motivo interno); os imprevistos, os problemas,
//   a segurança, as encomendas de ajuste, as pausas e a confirmação do fim pelo gestor não vão.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { CustoCongelado, Estado, LinhaOrc, MatTarefa, Negocio, Servico, Tarefa } from "../motor";
import type { Adenda, LinhaAdenda } from "../adendas";
import type { Envio } from "../trabalhoObra";
import { sidsDoNegocio } from "./negocioReal";
import { nifEmpresa, nomeEmpresa, nomeFiscalEmpresa } from "../acessosPortal";
import { RESPONSAVEL_OBRA } from "../obraOps";
import { lerInventario } from "../inventario/loja";
import { resumoEcNegocio, type PoResumoNeg, type ResumoEcNeg } from "../inventario/ponteNegocios";
import { historicoParaCliente } from "../obraCliente";

export const VERSAO_VISTA = 1;

export interface VistaCliente {
  v: typeof VERSAO_VISTA;
  /** O negócio, já limpo. */
  d: Negocio;
  /** Os serviços que o negócio usa, só com o nome, a unidade, o preço de venda, o IVA e as horas previstas. */
  svc: Record<string, Servico>;
  empresa: { nome: string; nif: string; nomeFiscal: string };
  responsavel: { n: string; papel: string; tel: string };
  /** O estado da encomenda de cliente (os materiais), já calculado no CRM e sem fornecedores. */
  ec?: ResumoEcNeg;
}

const custoZero = (c: CustoCongelado): CustoCongelado => ({ h: c.h, oficios: [], mo: 0, eq: 0, cons: 0, taxaEstr: 0, estr: 0, ajuste: 0, q: c.q });

function limparLinhaOrc(l: LinhaOrc): LinhaOrc {
  if (l.t === "svc") {
    const { cuMan: _m, det, ...r } = l;
    return { ...r, cu: 0, ...(det ? { det: custoZero(det) } : {}) };
  }
  const { prod, ...r } = l;
  return { ...r, custo: 0, ...(prod ? { prod: { custoUn: 0, precoUn: prod.precoUn, q: prod.q } } : {}) };
}

/** Os materiais de uma tarefa: o preço é o de compra e o fornecedor é interno. */
const limparMatTarefa = ({ n, q, un }: MatTarefa): MatTarefa => ({ n, q, un });

/** Na adenda, o preço dos materiais de uma linha livre é o de venda (vai para a proposta da adenda): só sai o fornecedor. */
function limparLinhaAdenda(l: LinhaAdenda): LinhaAdenda {
  const { cu: _c, mo: _m, ...r } = l;
  return { ...r, ...(l.mats ? { mats: l.mats.map(({ forn: _f, produto: _p, ...m }) => m) } : {}) };
}

function limparAdenda(a: Adenda): Adenda {
  const { verif: _v, aprov: _a, ...r } = a;
  return {
    ...r,
    linhas: a.linhas.map(limparLinhaAdenda),
    ...(a.versoes ? { versoes: a.versoes.map((x) => ({ ...x, linhas: x.linhas.map(limparLinhaAdenda) })) } : {}),
  } as Adenda;
}

const limparEnvio = ({ horas: _h, ch: _c, ...e }: Envio): Envio => e;

/** 16/12: as chaves da obra que são só da equipa e do servidor (a base tira as mesmas em neg_vista_cliente_guardar, SQL 20270166100000). */
export const OBRA_INTERNA = ["agentes", "aprendizagem", "mudancasPlano", "equipasReserva", "copiaAntesDeJuntar", "copiasAntesDeJuntar", "_leve"] as const;

function limparTarefa(t: Tarefa): Tarefa {
  const { nota: _n, mats, encomendado, exec, ...r } = t;
  return {
    ...r,
    ...(mats ? { mats: mats.map(limparMatTarefa) } : {}),
    ...(encomendado ? { encomendado: encomendado.map(limparMatTarefa) } : {}),
    ...(exec ? {
      exec: (() => {
        const { motivo: _m, ch: _c, pausa: _p, envios, ...x } = exec;
        return { ...x, horas: 0, ...(envios ? { envios: envios.filter((e) => e.k !== "correcao").map(limparEnvio) } : {}) };
      })(),
    } : {}),
  };
}

/** O histórico do negócio sem o que é só da equipa (margens, custos, aprovações internas). */
const INTERNO = /margem|custo|lucro|€\s*\/\s*h|aprova(?:ç|c)[aã]o da dire|dire(?:ç|c)[aã]o aprovou|jur[ií]dico/i;

/** O negócio como o cliente o pode receber. */
export function negocioParaCliente(d0: Negocio, hoje = new Date()): Negocio {
  const d = structuredClone(d0);
  delete d.acesso; delete d.valida; delete d.sug;
  delete d.emailEntidade; // só do cartão «Dados do cliente» do CRM
  d.hist = historicoParaCliente(d.hist, hoje).filter((e) => !INTERNO.test(e.t));
  if (d.orc) {
    const o = d.orc;
    o.linhas = o.linhas.map(limparLinhaOrc);
    o.versoes = o.versoes?.map((v) => ({ ...v, ...(v.linhas ? { linhas: v.linhas.map(limparLinhaOrc) } : {}) }));
    o.aprov = null; o.verif = false; o.avisosVistos = {};
    // os artigos e o cálculo do entulho são do orçamento (com custos); a proposta usa as linhas
    delete o.demolicao;
    if (!o.versoes) delete o.versoes;
  }
  if (d.adendas) d.adendas = d.adendas.map(limparAdenda);
  const ob = d.obra;
  ob.real = null;
  ob.aprendido = false;
  if (ob.realFases) ob.realFases = { fases: [], diasPrev: ob.realFases.diasPrev, diasReal: ob.realFases.diasReal, custoPrev: 0, custoReal: 0, preco: 0 };
  if (ob.diario) ob.diario = ob.diario.filter((e) => e.k === "foto");
  if (ob.alteracoes) ob.alteracoes = ob.alteracoes.filter((a) => a.cliente && a.avisoCliente)
    .map((a) => ({ q: a.q, dia: a.dia, quem: "", t: "", motivo: "", fimAntes: a.fimAntes, fimDepois: a.fimDepois, cliente: true, avisoCliente: a.avisoCliente }));
  delete ob.imprevistos; delete ob.problemas; delete ob.seg; delete ob.ecsAjuste;
  if (ob.plano) {
    const { base: _b, avisos: _a, fimAceite: _f, ...p } = ob.plano;
    ob.plano = { ...p, tasks: p.tasks.map(limparTarefa) };
  }
  // a conversa real está na base (negocio_mensagens): a do protótipo não vai
  delete ob.chat;
  // 16/12 (peso da Mudelar na base): o que é só da equipa e do servidor também não vai. Os agentes (propostas, vistos e o que fizeram,
  // com nomes de técnicos), a aprendizagem, o histórico do plano, as equipas reservadas, as cópias de antes de juntar e a marca das obras
  // leves. O portal não usa nada disto (ObraNoPortal e obraCliente leem o plano, as tarefas e os ajustes com aviso). Eram cerca de 20 % do
  // texto das vistas (1,5 de 7,5 MB na Mudelar), e a aprendizagem e o histórico do plano mudam conforme a obra foi lida leve ou inteira.
  for (const k of OBRA_INTERNA) delete (ob as unknown as Record<string, unknown>)[k];
  return d;
}

/** Os serviços que o negócio usa, sem os custos (o €/h, o equipamento e os consumíveis). */
export function servicosParaCliente(d: Negocio, S: Estado): Record<string, Servico> {
  const r: Record<string, Servico> = {};
  for (const sid of sidsDoNegocio(d)) {
    const s = S.svc[sid];
    if (!s) continue;
    r[sid] = { n: s.n, un: s.un, h: s.h, eh: 0, eq: 0, cons: 0, preco: s.preco, perfil: s.perfil, ...(s.perfilId ? { perfilId: s.perfilId } : {}), ...(s.iva != null ? { iva: s.iva } : {}) };
  }
  return r;
}

/** A vista do cliente de um negócio (o que neg_vista_cliente_guardar recebe). */
export function vistaDoCliente(d: Negocio, S: Estado): VistaCliente {
  const ec = encomendaParaCliente(resumoEcNegocio(lerInventario(), d.obra.ec?.ref));
  return {
    v: VERSAO_VISTA,
    d: negocioParaCliente(d),
    svc: servicosParaCliente(d, S),
    empresa: { nome: nomeEmpresa(), nif: nifEmpresa(), nomeFiscal: nomeFiscalEmpresa() },
    responsavel: { n: RESPONSAVEL_OBRA.n, papel: RESPONSAVEL_OBRA.papel, tel: RESPONSAVEL_OBRA.tel },
    ...(ec ? { ec } : {}),
  };
}

/** O estado da encomenda de cliente como o CRM o calcula (a da base, ou a do Inventário), sem os fornecedores nem os ids internos:
 *  o portal mostra o estado dos materiais (reservado, encomendado, na obra) com as mesmas contas (MateriaisPortal, NotaEncomendaDoc). */
export function encomendaParaCliente(r: ResumoEcNeg | null | undefined): ResumoEcNeg | null {
  if (!r) return null;
  const po = ({ uuid: _u, forn: _f, id: _i, ...p }: PoResumoNeg): PoResumoNeg => ({ ...p, id: "", forn: "" });
  return { ...structuredClone(r), pos: r.pos.map(po), linhas: r.linhas.map((l) => ({ ...structuredClone(l), pos: l.pos.map(po) })) };
}

/** Só os negócios que o cliente já vê no portal: com a proposta enviada. */
export const temVista = (d: Negocio): boolean => !!d.orc?.enviada;

const LIMITE = 5_500_000;

/** Com fotografias pesadas a vista pode passar do limite da base (6 MB): ficam as fotografias mais recentes que couberem. */
export function caber(v: VistaCliente): VistaCliente {
  let json = JSON.stringify(v);
  if (json.length <= LIMITE) return v;
  const c = structuredClone(v);
  const listas: string[][] = [];
  for (const t of c.d.obra.plano?.tasks ?? []) {
    if (t.exec?.fotos) listas.push(t.exec.fotos);
    for (const e of t.exec?.envios ?? []) if (e.fotos) listas.push(e.fotos);
  }
  for (const e of c.d.obra.diario ?? []) if (e.fotos) listas.push(e.fotos);
  // tira das listas mais antigas primeiro (a ordem do plano e do diário), até caber
  for (const l of listas) {
    l.splice(0, l.length);
    json = JSON.stringify(c);
    if (json.length <= LIMITE) break;
  }
  return c;
}

/** As vistas já gravadas nesta sessão (negócio → a marca do JSON), para não gravar de novo o que não mudou. */
export type VistasGravadas = Map<string, string>;

/** Uma marca curta do JSON da vista (FNV-1a de 32 bits, duas passagens, e o tamanho): basta para saber se mudou. */
export function marcaDaVista(json: string): string {
  let a = 0x811c9dc5, b = 0x01000193 ^ json.length;
  for (let i = 0; i < json.length; i++) {
    const c = json.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193);
    b = Math.imul(b ^ c, 0x5bd1e995);
  }
  return `${(a >>> 0).toString(36)}.${(b >>> 0).toString(36)}.${json.length.toString(36)}`;
}

// 04/12 (Rúben: «sinto que a plataforma está lenta»): cada vez que /negocios abria, gravava de novo a vista de todos os negócios com
// proposta enviada (cerca de 30 na Mudelar), porque a página não se lembrava do que já tinha gravado. Agora lembra-se no browser, por
// uma hora: o que não mudou desde a última gravação daqui não volta a ir à base. Depois de uma hora grava-se outra vez (se alguém, com
// uma versão antiga do ecrã, tiver gravado por cima, fica corrigido).
const LEMBRAR_MS = 60 * 60_000;
type Lembradas = Record<string, [string, number]>;
const chaveLembradas = (org: string) => `olyvia.vistasCliente.${org}`;
function lerLembradas(org: string): Lembradas {
  try {
    if (typeof window === "undefined" || !window.localStorage) return {};
    const v = JSON.parse(window.localStorage.getItem(chaveLembradas(org)) ?? "{}") as Lembradas;
    const agora = Date.now(), out: Lembradas = {};
    for (const [k, x] of Object.entries(v ?? {})) if (Array.isArray(x) && typeof x[0] === "string" && agora - Number(x[1]) < LEMBRAR_MS) out[k] = x;
    return out;
  } catch { return {}; }
}
function guardarLembradas(org: string, l: Lembradas): void {
  try { if (typeof window !== "undefined" && window.localStorage) window.localStorage.setItem(chaveLembradas(org), JSON.stringify(l)); }
  catch { /* sem espaço: fica só a memória desta página */ }
}

/** Grava as vistas que mudaram. Devolve os erros (um negócio que falha não impede os outros). */
export async function publicarVistas(
  sb: SupabaseClient, org: string, S: Estado, refs: ReadonlyMap<number, { id: string }>, gravadas: VistasGravadas,
): Promise<string[]> {
  const erros: string[] = [];
  const lembradas = lerLembradas(org);
  let novas = false;
  try {
    for (const d of S.deals) {
      const ref = refs.get(d.id);
      if (!ref || !temVista(d)) continue;
      const vista = caber(vistaDoCliente(d, S));
      const marca = marcaDaVista(JSON.stringify(vista));
      if (gravadas.get(ref.id) === marca || lembradas[ref.id]?.[0] === marca) { gravadas.set(ref.id, marca); continue; }
      const { error } = await sb.rpc("neg_vista_cliente_guardar" as never, { p_org: org, p_negocio_id: ref.id, p_vista: vista } as never);
      if (error) {
        // a base ainda sem a função (migration por aplicar): não há nada a fazer agora
        if (error.code === "PGRST202" || error.code === "42883") return erros;
        erros.push(`${d.id}: ${error.message}`);
        continue;
      }
      gravadas.set(ref.id, marca);
      lembradas[ref.id] = [marca, Date.now()];
      novas = true;
    }
  } finally {
    if (novas) guardarLembradas(org, lembradas);
  }
  return erros;
}

/* ------------------------------------------------------------------ a receção da obra (o auto assinado no portal) */

/** O que portal_neg_receber_obra gravou (fn_neg_rececao_json). */
export interface RececaoCliente { auto: string; reservas: string | null; nome: string; telemovel: string | null; em: string; id: string }

const doisDig = (n: number) => String(n).padStart(2, "0");
/** "dd/mm/aaaa hh:mm", como as assinaturas do motor. */
export function quandoPt(iso: string): string {
  const t = new Date(iso);
  if (Number.isNaN(t.getTime())) return iso;
  return `${doisDig(t.getDate())}/${doisDig(t.getMonth() + 1)}/${t.getFullYear()} ${doisDig(t.getHours())}:${doisDig(t.getMinutes())}`;
}

/** Passa o auto do negócio a assinado com a receção do cliente (no próprio negócio). Devolve se mudou: só um auto por assinar com o
 *  mesmo número muda (o que o motor faz em assinarAuto, mais o registo no histórico). */
export function aplicarRececao(d: Negocio, r: RececaoCliente | null | undefined): boolean {
  const au = d.obra.auto;
  if (!r || !au || au.estado !== "por assinar" || au.n !== r.auto) return false;
  const q = quandoPt(r.em), reservas = r.reservas?.trim() || undefined;
  Object.assign(au, { estado: "assinado", assinado: q, reservas,
    assinatura: { tipo: "sms", nome: r.nome, q, id: r.id, ...(r.telemovel ? { telemovel: r.telemovel } : {}) } });
  d.hist.push({ t: `Auto de receção ${au.n} assinado pelo cliente no portal${reservas ? ", com observações: " + reservas : " · está tudo bem"}`, q, k: reservas ? "w" : "a" });
  return true;
}

/** As receções da organização (neg_rececoes_ler: negócio → receção). Numa base sem a função, nenhuma. */
export async function lerRececoes(sb: SupabaseClient, org: string): Promise<Map<string, RececaoCliente>> {
  const { data, error } = await sb.rpc("neg_rececoes_ler" as never, { p_org: org } as never);
  if (error || !data || typeof data !== "object") return new Map();
  return new Map(Object.entries(data as Record<string, RececaoCliente>));
}

/* ------------------------------------------------------------------ as respostas do cliente (20270103900000) */

export type TipoResposta = "pagamento" | "adenda_aceitar" | "adenda_recusar" | "adenda_alterar" | "adenda_contrato_alterar" | "adenda_assinar";
/** O que portal_neg_responder gravou (fn_neg_resposta_json). `negocio` é o uuid; `ref` o número da fatura ou da adenda. */
export interface RespostaCliente {
  id: string; negocio: string; tipo: TipoResposta; ref: string; nome: string; telemovel: string | null; em: string; assinatura: string | null;
  dados: { referencia?: string; /** 19/11: a forma de pagar escolhida no portal */ metodo?: string; motivos?: string[]; nota?: string; motivo?: string; clausulas?: { c: string; nota: string }[] };
}

type AcoesMotor = ReturnType<typeof import("../motor").acoes>;

/** Aplica uma resposta ao negócio com as ações da V1 (as mesmas do portal do protótipo). Devolve false se não deu. */
export function aplicarResposta(d: Negocio, A: AcoesMotor, r: RespostaCliente): boolean {
  const x = r.dados ?? {};
  try {
    switch (r.tipo) {
      case "pagamento": {
        // 19/11: a forma de pagar escolhida no portal vai à frente da referência (o Financeiro vê como o cliente pagou)
        const ref = [x.metodo?.trim(), x.referencia?.trim()].filter(Boolean).join(" · ");
        const daAdenda = (d.adendas ?? []).some((a) => (a.faturas ?? (a.fatura ? [a.fatura] : [])).some((f) => f.n === r.ref));
        if (daAdenda) A.avisarPagamento(d.id, ref, r.ref);
        else if (d.fin.fatura?.n === r.ref && !d.fin.pago) A.avisarPagamento(d.id, ref);
        else {
          // a fatura de uma prestação (d.fin.tranches): o Financeiro vê o aviso no comprovativo do negócio
          d.f.comprovativo = `Fatura ${r.ref}${ref ? ": " + ref : ": pago, avisado no portal"}`;
          if (!d.f.data_pag) d.f.data_pag = r.em.slice(0, 10);
          d.hist.push({ t: `O cliente avisou no portal que pagou a fatura ${r.ref}${ref ? " · " + ref : ""}`, q: quandoPt(r.em), k: "a" });
        }
        return true;
      }
      case "adenda_aceitar": A.aceitarAdenda(d.id, r.ref); return true;
      case "adenda_recusar": A.recusarAdenda(d.id, r.ref, x.motivo ?? [...(x.motivos ?? []), x.nota ?? ""].filter(Boolean).join(" · ")); return true;
      case "adenda_alterar": A.pedirAlteracoesAdenda(d.id, r.ref, x.nota ?? "", x.motivos ?? []); return true;
      case "adenda_contrato_alterar": A.pedirAlteracoesContratoAdenda(d.id, r.ref, x.clausulas ?? []); return true;
      case "adenda_assinar":
        A.assinarAdendaCom(d.id, r.ref, { tipo: "sms", nome: r.nome, q: quandoPt(r.em), ...(r.assinatura ? { id: r.assinatura } : {}), ...(r.telemovel ? { telemovel: r.telemovel } : {}) });
        return true;
    }
  } catch { return false; }
  return false;
}

/** As respostas por aplicar da organização (neg_respostas_ler). Numa base sem a função, nenhuma. */
export async function lerRespostas(sb: SupabaseClient, org: string): Promise<RespostaCliente[]> {
  const { data, error } = await sb.rpc("neg_respostas_ler" as never, { p_org: org } as never);
  return error || !Array.isArray(data) ? [] : (data as RespostaCliente[]);
}

/** Marca as respostas como aplicadas (depois de o negócio ficar gravado). */
export async function marcarRespostas(sb: SupabaseClient, org: string, ids: string[]): Promise<void> {
  if (!ids.length) return;
  const { error } = await sb.rpc("neg_respostas_marcar" as never, { p_org: org, p_ids: ids } as never);
  if (error) throw new Error(error.message);
}

/* ------------------------------------------------------------------ o lado do portal */

/** A vista lida da base, se for uma vista desta versão (com a receção da obra, se o cliente já a assinou). */
export function lerVista(j: unknown): (VistaCliente & { rececao: RececaoCliente | null; respostas: RespostaCliente[] }) | null {
  const o = j as { vista?: unknown; rececao?: unknown; respostas?: unknown } | null;
  const v = o?.vista as Partial<VistaCliente> | undefined;
  if (!v || v.v !== VERSAO_VISTA || !v.d || typeof v.d !== "object") return null;
  const r = o?.rececao as RececaoCliente | null | undefined;
  return { v: VERSAO_VISTA, d: v.d as Negocio, svc: v.svc ?? {}, empresa: v.empresa ?? { nome: "", nif: "", nomeFiscal: "" },
    responsavel: v.responsavel ?? { n: "", papel: "Responsável de obra", tel: "" },
    ...(v.ec && typeof v.ec === "object" ? { ec: v.ec } : {}),
    rececao: r && typeof r === "object" && typeof r.auto === "string" ? r : null,
    respostas: Array.isArray(o?.respostas) ? (o!.respostas as RespostaCliente[]) : [] };
}

/** O estado real da proposta e do contrato (o que o cliente acabou de fazer no portal), por cima da vista: a vista só se atualiza
 *  quando alguém da equipa abre ou grava o negócio, e o cliente não pode ficar a ver «Reveja a proposta» depois de a aceitar. */
export function comEstadoReal(d0: Negocio, proposta: string | null | undefined, contrato: string | null | undefined, hoje = new Date()): Negocio {
  const d = structuredClone(d0);
  const o = d.orc;
  if (!o) return d;
  const q = hoje.toLocaleDateString("pt-PT");
  if (proposta === "accepted" && !o.aceite) { o.aceite = q; o.pedidoCliente = null; }
  if (proposta === "rejected" && !o.aceite && !o.recusada) { o.recusada = { motivos: [], q }; d.perdido = true; }
  if (contrato === "signed" || contrato === "active") { if (!o.aceite) o.aceite = q; o.contrato = "assinado"; }
  else if (contrato === "pending_signature" && o.aceite && o.contrato !== "assinado") o.contrato = "enviado";
  return d;
}
