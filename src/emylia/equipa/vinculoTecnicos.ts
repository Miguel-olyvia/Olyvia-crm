// 15/12 (Rúben: «precisamos identificar quem é externo de quem é interno, ou seja contratados e sub»). Cada técnico é Interno (contratado
// da empresa), Subcontratado ou Por definir, pelo que o RH já guarda:
//  · Subcontratado: o cargo diz subempreiteiro, subcontratado, externo ou prestador; ou o contrato em vigor é de prestação de serviços.
//  · Interno: a entidade legal (quem o emprega) está preenchida no RH, ou tem um contrato de trabalho (sem termo, a termo, temporário…).
//    Na Mudelar (testarh, 15/12) a entidade legal é a própria Mudelar em 14 pessoas; vários contratos a termo já passaram a data de fim
//    sem renovação registada, e essas pessoas continuam internas: por isso não se exige o contrato em vigor.
//  · Por definir: nada disto (é o caso de quem entrou pela criação rápida, que só grava o núcleo: 11 dos 19 técnicos a 15/12). Nunca se
//    adivinha.
// A empresa do subcontratado é a equipa onde ele está (a criação rápida faz da empresa uma equipa de obra).
// A leitura é leve: só as pessoas dos técnicos (o cargo e a entidade legal) e os contratos delas, uma vez por organização e partilhada pelos ecrãs
// (a lista das equipas, a janela da equipa e a semana de cada pessoa). Sem permissão para ler os contratos, não se marca ninguém.
import { useEffect, useSyncExternalStore } from "react";
import { useCompanyOpcional } from "@/contexts/CompanyContext";
import { hrFrom, isPermissionError } from "@/lib/hr/hrDb";
import { captureFlowError } from "@/lib/observability/captureFlowError";

export type TipoVinculo = "interno" | "sub" | "indefinido";

export interface ContratoLido {
  tipo_contrato: string;
  estado: string;
  data_inicio: string;
  data_fim: string | null;
}

const CARGO_SUB = /subempreit|subcontrat|extern|prestador/i;

/** O contrato que conta hoje: o em vigor (começou e não acabou) de início mais recente; sem esse, um que ainda vai começar. */
export function contratoDeHoje(L: readonly ContratoLido[], hoje: string): ContratoLido | null {
  const vivos = L.filter((c) => c.estado !== "terminado");
  const emVigor = vivos.filter((c) => c.data_inicio <= hoje && (!c.data_fim || c.data_fim >= hoje));
  const futuros = vivos.filter((c) => c.data_inicio > hoje);
  const pick = (xs: ContratoLido[]) => xs.sort((a, b) => b.data_inicio.localeCompare(a.data_inicio))[0] ?? null;
  return pick(emVigor) ?? pick(futuros);
}

export interface PessoaLida { cargo?: string | null; entidade_legal_org_id?: string | null }

export function tipoDoVinculo(pessoa: PessoaLida, contratos: readonly ContratoLido[], hoje: string): TipoVinculo {
  if (pessoa.cargo && CARGO_SUB.test(pessoa.cargo)) return "sub";
  if (contratoDeHoje(contratos, hoje)?.tipo_contrato === "prestacao_servicos") return "sub";
  if (pessoa.entidade_legal_org_id) return "interno";
  if (contratos.some((c) => c.estado !== "terminado" && c.tipo_contrato !== "prestacao_servicos")) return "interno";
  return "indefinido";
}

/** A equipa: quantos de cada; o tipo é o de todos os que se sabem (misturados, «mista»; ninguém sabido, «indefinido»). */
export interface ResumoVinculo { tipo: TipoVinculo | "mista"; interno: number; sub: number; indefinido: number }
export function resumoVinculo(membros: readonly string[], de: (id: string) => TipoVinculo | null): ResumoVinculo {
  const n = { interno: 0, sub: 0, indefinido: 0 };
  for (const m of membros) n[de(m) ?? "indefinido"]++;
  const tipo = n.interno && n.sub ? "mista" : n.sub ? "sub" : n.interno ? "interno" : "indefinido";
  return { tipo, ...n };
}

/** O texto da marca: «Interno», «Subcontratado · Assimporgás», «Mista», «Por definir». */
export function textoVinculo(tipo: TipoVinculo | "mista", empresa?: string | null): string {
  if (tipo === "interno") return "Interno";
  if (tipo === "sub") return empresa ? `Subcontratado · ${empresa}` : "Subcontratado";
  if (tipo === "mista") return "Internos e subcontratados";
  return "Por definir";
}

/** «2 internos · 1 subcontratado · 1 por definir» (só o que há). */
export function contagemVinculo(n: Pick<ResumoVinculo, "interno" | "sub" | "indefinido">): string {
  const p = (k: number, um: string, varios: string) => (k ? `${k} ${k === 1 ? um : varios}` : "");
  return [p(n.interno, "interno", "internos"), p(n.sub, "subcontratado", "subcontratados"), p(n.indefinido, "por definir", "por definir")].filter(Boolean).join(" · ");
}

/* ------------------------------------------------------------------ a leitura, partilhada */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const POR_PEDIDO = 80;

let orgLida: string | null = null;
let tipos = new Map<string, TipoVinculo>();
let pedidos = new Set<string>();
let recusado = false;
/** Os tipos foram postos à mão (testes): a leitura não os apaga. */
let fixo = false;
let versao = 0;
const ouvintes = new Set<() => void>();
const avisar = () => { versao++; ouvintes.forEach((f) => f()); };
const ouvir = (f: () => void) => { ouvintes.add(f); return () => { ouvintes.delete(f); }; };

const hojeIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

async function lerLote(org: string, ids: string[]): Promise<void> {
  const [pessoas, contratos] = await Promise.all([
    hrFrom("pessoas").select("id, cargo, entidade_legal_org_id").eq("organization_id", org).in("id", ids),
    hrFrom("pessoas_vinculos").select("pessoa_id, tipo_contrato, estado, data_inicio, data_fim").eq("organization_id", org).in("pessoa_id", ids).is("deleted_at", null),
  ]);
  const erro = pessoas.error ?? contratos.error;
  if (erro) throw erro;
  const lidas = new Map(((pessoas.data ?? []) as (PessoaLida & { id: string })[]).map((p) => [p.id, p]));
  const porPessoa = new Map<string, ContratoLido[]>();
  for (const c of (contratos.data ?? []) as (ContratoLido & { pessoa_id: string })[]) porPessoa.set(c.pessoa_id, [...(porPessoa.get(c.pessoa_id) ?? []), c]);
  const hoje = hojeIso();
  // quem não volta na leitura das pessoas (apagado ou de fora) fica sem marca
  for (const id of ids) { const p = lidas.get(id); if (p) tipos.set(id, tipoDoVinculo(p, porPessoa.get(id) ?? [], hoje)); }
}

async function pedir(org: string, ids: readonly string[]): Promise<void> {
  if (fixo) return;
  if (org !== orgLida) { orgLida = org; tipos = new Map(); pedidos = new Set(); recusado = false; avisar(); }
  if (recusado) return;
  const faltam = [...new Set(ids)].filter((id) => UUID.test(id) && !pedidos.has(id));
  if (!faltam.length) return;
  faltam.forEach((id) => pedidos.add(id));
  try {
    for (let i = 0; i < faltam.length; i += POR_PEDIDO) await lerLote(org, faltam.slice(i, i + POR_PEDIDO));
  } catch (e) {
    if (org !== orgLida) return;
    if (isPermissionError(e)) recusado = true;
    else { faltam.forEach((id) => pedidos.delete(id)); captureFlowError(e, "hr-pessoas-load"); }
  }
  if (org === orgLida) avisar();
}

/** Para os testes: põe os tipos à mão (e limpa com `null`). */
export function definirVinculos(m: Record<string, TipoVinculo> | null): void {
  fixo = !!m;
  orgLida = null;
  tipos = new Map(Object.entries(m ?? {}));
  pedidos = new Set(tipos.keys());
  recusado = false;
  avisar();
}

/** O tipo de cada técnico (`null` enquanto não se sabe ou sem permissão: aí não se mostra marca nenhuma). `pronto`: há marcas a mostrar. */
export function useVinculos(ids: readonly string[]): { de: (id: string) => TipoVinculo | null; pronto: boolean } {
  const org = useCompanyOpcional()?.activeCompany?.id ?? null;
  useSyncExternalStore(ouvir, () => versao, () => versao);
  const chave = [...new Set(ids)].sort().join(",");
  useEffect(() => {
    if (org) void pedir(org, chave ? chave.split(",") : []);
  }, [org, chave]);
  const de = (id: string) => (recusado ? null : tipos.get(id) ?? null);
  return { de, pronto: !recusado && ids.some((id) => tipos.has(id)) };
}
