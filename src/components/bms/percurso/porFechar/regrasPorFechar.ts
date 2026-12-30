// As propostas que se fizeram e não fecharam (30/12/2026). Vêm do arquivo dos documentos: aqui só se decide o que ainda está em aberto.
import type { Documento } from "@/lib/bms/arquivo";
import type { Contrato } from "@/lib/bms/tiposOperacao";
import type { Cliente, Negocio, Servico } from "@/lib/bms/tipos";
import { doGrupo } from "@/lib/bms/arquivo";
import { SERVICOS, euros } from "@/lib/bms/tipos";
import { diaPorExtenso } from "../../tarefas/regrasTarefas";

export type DocumentoProposta = Pick<Documento, "id" | "cliente_id" | "tipo" | "titulo" | "numero" | "data" | "valor" | "valor_por" | "servicos" | "situacao" | "origem" | "caminho">;
export type ContratoCurto = Pick<Contrato, "id" | "cliente_id" | "estado" | "data_inicio">;
/** novo: nunca foi cliente · ativo: já é, e pediu-se-lhe preço para mais · antigo: já foi · aceite: disse que sim, mas não há contrato aqui. */
export type GrupoPorFechar = "novo" | "ativo" | "antigo" | "aceite";
export const GRUPOS_POR_FECHAR: readonly { id: GrupoPorFechar; nome: string; explica: string }[] = [
  { id: "novo", nome: "Nunca foram clientes", explica: "Receberam proposta e não há contrato." },
  { id: "ativo", nome: "Já são clientes", explica: "Aumentos e serviços novos propostos depois de o contrato começar." },
  { id: "aceite", nome: "Aceites, sem contrato", explica: "Há uma proposta dada como aceite ou um contrato assinado na pasta, mas nenhum contrato na plataforma." },
  { id: "antigo", nome: "Já foram clientes", explica: "Propostas feitas depois do último contrato." },
];
export interface PorFechar { cliente: Cliente; grupo: GrupoPorFechar; /** Da mais recente para a mais antiga. */ propostas: DocumentoProposta[]; /** Já há um negócio aberto com este cliente. */ negocioId: string | null }

const recente = (a: DocumentoProposta, b: DocumentoProposta) => (b.data ?? "").localeCompare(a.data ?? "") || a.titulo.localeCompare(b.titulo, "pt", { numeric: true });
export const ehProposta = (d: Pick<Documento, "tipo">): boolean => doGrupo(d.tipo, "propostas");

export function porFechar(documentos: readonly DocumentoProposta[], contratos: readonly ContratoCurto[], clientes: readonly Cliente[], negocios: readonly Pick<Negocio, "id" | "cliente_id" | "fase">[]): PorFechar[] {
  const doCliente = new Map<string, DocumentoProposta[]>(), dele = new Map<string, ContratoCurto[]>(), aberto = new Map<string, string>();
  for (const d of documentos) doCliente.set(d.cliente_id, [...(doCliente.get(d.cliente_id) ?? []), d]);
  for (const k of contratos) if (k.estado !== "rascunho") dele.set(k.cliente_id, [...(dele.get(k.cliente_id) ?? []), k]);
  for (const n of negocios) if (n.cliente_id && n.fase !== "perdido" && n.fase !== "em_servico") aberto.set(n.cliente_id, n.id);
  const r: PorFechar[] = [];
  for (const cliente of clientes) {
    const docs = doCliente.get(cliente.id), ks = dele.get(cliente.id) ?? [];
    if (!docs) continue;
    const vivos = ks.filter((k) => k.estado !== "terminado");
    const grupo: GrupoPorFechar = vivos.length ? "ativo" : ks.length ? "antigo" : docs.some((d) => (ehProposta(d) ? d.situacao === "adjudicada" : d.situacao === "assinado")) ? "aceite" : "novo";
    // quem já tem contrato: o que se propôs antes dele foi o que deu origem ao contrato. Sem data não se sabe, e não se inventa
    const inicios = (vivos.length ? vivos : ks).map((k) => k.data_inicio).sort(), desde = grupo === "ativo" ? inicios[0] : grupo === "antigo" ? inicios[inicios.length - 1] : undefined;
    const propostas = docs.filter((d) => ehProposta(d) && (grupo === "aceite" || d.situacao !== "adjudicada") && (!desde || (!!d.data && d.data > desde))).sort(recente);
    if (propostas.length) r.push({ cliente, grupo, propostas, negocioId: aberto.get(cliente.id) ?? null });
  }
  return r;
}

export interface FiltroPorFechar { grupo: GrupoPorFechar; texto: string; /** «tudo», «12m» ou um ano. */ quando: string; servico: DocumentoProposta["servicos"][number] | ""; ordem: "recente" | "valor" }
const simples = (t: string): string => t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
export const porMes = (d: Pick<DocumentoProposta, "valor" | "valor_por">): number | null => (d.valor == null || !(d.valor > 0) ? null : d.valor_por === "mes" ? Number(d.valor) : d.valor_por === "ano" ? Number(d.valor) / 12 : null);

/** As propostas que se veem com este filtro; um cliente sem nenhuma sai da lista. */
export function filtrar(l: readonly PorFechar[], f: FiltroPorFechar, hoje: string): PorFechar[] {
  const palavras = simples(f.texto).split(/\s+/).filter(Boolean), haUmAno = `${Number(hoje.slice(0, 4)) - 1}${hoje.slice(4)}`;
  const serve = (d: DocumentoProposta) => (f.quando === "tudo" || (f.quando === "12m" ? (d.data ?? "") >= haUmAno : d.data?.slice(0, 4) === f.quando)) && (!f.servico || d.servicos.includes(f.servico));
  const r = l.flatMap((x) => {
    if (x.grupo !== f.grupo) return [];
    const nome = simples(`${x.cliente.nome} ${x.cliente.contacto_nome ?? ""}`), pelo = palavras.every((p) => nome.includes(p));
    const propostas = x.propostas.filter((d) => serve(d) && (pelo || palavras.every((p) => `${nome} ${simples(`${d.titulo} ${d.numero ?? ""}`)}`.includes(p))));
    return propostas.length ? [{ ...x, propostas }] : [];
  });
  const maior = (x: PorFechar) => Math.max(0, ...x.propostas.map((d) => porMes(d) ?? 0)), data = (x: PorFechar) => x.propostas[0]!.data ?? "";
  return r.sort((a, b) => (f.ordem === "valor" ? maior(b) - maior(a) : 0) || data(b).localeCompare(data(a)) || a.cliente.nome.localeCompare(b.cliente.nome, "pt"));
}

export interface TotaisPorFechar { clientes: number; propostas: number; /** Pela proposta mais recente de cada cliente: as versões antigas não somam. */ mes: number; vez: number; semValor: number }
export function totais(l: readonly PorFechar[]): TotaisPorFechar {
  const t: TotaisPorFechar = { clientes: l.length, propostas: 0, mes: 0, vez: 0, semValor: 0 };
  for (const x of l) {
    const d = x.propostas[0]!, m = porMes(d);
    t.propostas += x.propostas.length;
    if (m !== null) t.mes += m; else if (d.valor_por === "vez" && Number(d.valor) > 0) t.vez += Number(d.valor); else t.semValor++;
  }
  return t;
}
export const anosDasPropostas = (l: readonly PorFechar[]): string[] => [...new Set(l.flatMap((x) => x.propostas.flatMap((d) => (d.data ? [d.data.slice(0, 4)] : []))))].sort().reverse();
export const quantoDiz = (d: Pick<DocumentoProposta, "valor" | "valor_por">): string => (d.valor == null || !(Number(d.valor) > 0) ? "" : `${euros(Number(d.valor))}${d.valor_por === "mes" ? " por mês" : d.valor_por === "ano" ? " por ano" : d.valor_por === "vez" ? " uma vez" : ""}`);

/** O negócio que nasce de uma proposta antiga: volta ao princípio do Pipeline, com o que se sabe do cliente. */
export function negocioDaProposta(x: Pick<PorFechar, "cliente" | "grupo">, d: DocumentoProposta): Partial<Negocio> {
  const m = porMes(d), quanto = quantoDiz(d), servicos = SERVICOS.map((s) => s.id).filter((s: Servico) => d.servicos.includes(s));
  return {
    titulo: x.cliente.nome, cliente_id: x.cliente.id, contacto_nome: x.cliente.contacto_nome, contacto_email: x.cliente.contacto_email, contacto_telefone: x.cliente.contacto_telefone,
    servicos, fase: "lead", valor_mensal: m === null ? null : Math.round(m * 100) / 100,
    notas: `Retomado da proposta «${d.titulo}»${d.data ? `, de ${diaPorExtenso(d.data)} de ${d.data.slice(0, 4)}` : ""}${quanto ? `: ${quanto}` : ""}.`,
  };
}
