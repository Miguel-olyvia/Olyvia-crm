// A portaria e concierge pelo modelo da casa (30/12/2026, migração 20270191200000). Quem faz as contas é a base: aqui só se junta o que ela
// devolve ao orçamento que está no ecrã, e escreve-se o que o cliente lê. Regras puras, com testes. Nenhum valor da casa está no código.
import { CONDICOES_BASE, dinheiro } from "../regrasPercurso";
import { incluidos, podeParar, repartir, type ContaPortaria, type ItemOrc, type Orcamento, type Passo, type PrecoPortaria } from "./contas";

export const SEM_PRECO: PrecoPortaria = { proposto: null, motivo: "" };
/** Só o que conta para o preço: enquanto isto não mudar, a conta é a mesma. */
export function entradaDaConta(o: Orcamento): { itens: unknown[]; proposto: number | null } | null {
  if (!o.servicos.includes("concierge")) return null;
  const l = incluidos(o, "concierge");
  return { itens: l.map(({ id, servico, tipo, incluido, qtd, min, rotina, almoco, pausa, feriados, custo }) => ({ id, servico, tipo, incluido, qtd, min, rotina, almoco, pausa, feriados, custo: tipo === "livre" ? custo : null })), proposto: o.portaria?.proposto ?? null };
}

/** O orçamento como se vê: com o preço da base repartido pelas linhas. Os custos ficam só no ecrã de quem os pode ver. */
export function aplicarConta(o: Orcamento, conta: ContaPortaria | null): Orcamento {
  if (!conta || !o.servicos.includes("concierge")) return o;
  if (!conta.linhas.length) conta = { ...conta, estado: "vazio" };
  const por = new Map(conta.linhas.map((l) => [l.id, l])), { concierge: _, ...taxas } = o.taxas;
  const itens = o.itens.map((i): ItemOrc => { if (i.servico !== "concierge") return i; const l = por.get(i.id); return { ...i, preco: l && i.incluido ? l.tabela : null, custo: i.tipo === "livre" ? i.custo : l?.custo ?? null }; });
  const v = { ...o, taxas, itens, conta, condicoes: condicoesDe(o) }, comLinha = incluidos(v, "concierge").filter((i) => por.has(i.id));
  return comLinha.length ? repartir(v, comLinha, conta.final) : v;
}

const daPortaria = (feriados: "sim" | "nao" | "misto", almoco: "sim" | "nao" | "misto" | null): string => [
  "O preço da portaria inclui a substituição do porteiro nas férias e nas faltas.",
  { sim: "Os feriados estão incluídos.", nao: "Os feriados não estão incluídos.", misto: "Os feriados só estão incluídos nos postos em que isso está escrito." }[feriados],
  ...(almoco ? [{ sim: "A hora de almoço tem cobertura.", nao: "A hora de almoço não tem cobertura.", misto: "A hora de almoço só tem cobertura nos postos em que isso está escrito." }[almoco]] : []),
  "As horas a mais são pagas à parte, com o acordo do cliente.",
  "O preço é atualizado todos os anos, quando muda o salário mínimo nacional.",
].map((t, k) => `${k + 7}. ${t}`).join("\n");
const AUTOMATICAS = new Set([CONDICOES_BASE, ...(["sim", "nao", "misto"] as const).flatMap((f) => (["sim", "nao", "misto", null] as const).map((a) => `${CONDICOES_BASE}\n${daPortaria(f, a)}`))]);
/** As condições acompanham as escolhas da portaria, até alguém as escrever à mão. */
export function condicoesDe(o: Orcamento): string {
  if (!AUTOMATICAS.has(o.condicoes)) return o.condicoes;
  const postos = incluidos(o, "concierge").filter((i) => i.tipo === "posto"), param = postos.filter(podeParar);
  if (!postos.length) return CONDICOES_BASE;
  const diz = (l: readonly ItemOrc[], sim: (i: ItemOrc) => boolean) => (l.every(sim) ? "sim" : l.some(sim) ? "misto" : "nao");
  return `${CONDICOES_BASE}\n${daPortaria(diz(postos, (i) => i.feriados === true), param.length ? diz(param, (i) => i.almoco !== false) : null)}`;
}

/** A margem do preço que está escrito, e a mínima da casa, em percentagem. A parte da estrutura vem da conta da base. Sem custos (quem não é da gerência), `null`. */
export function margensDaPortaria(c: ContaPortaria, proposto: number | null): { /** Depois da estrutura: é a que conta para a mínima. */ agora: number; /** Antes de tirar a estrutura. */ antes: number; minima: number; maxima: number } | null {
  const k = c.custos, preco = proposto ?? c.tabela;
  if (!k || c.final <= 0 || preco <= 0 || k.custo <= 0 || k.minimo <= 0) return null;
  const estrutura = k.estrutura / c.final, de = (p: number) => (1 - estrutura - k.custo / p) * 100;
  return { agora: de(preco), antes: (1 - k.custo / preco) * 100, minima: de(k.minimo), maxima: Math.min(70, Math.floor((1 - estrutura) * 100) - 5) };
}
const acima = (p: number): number => (p >= 200 ? Math.ceil(p - 1e-6) : Math.ceil(p * 100 - 1e-6) / 100);
/** O preço que dá esta margem, já com a estrutura. Arredonda para cima ao euro, para nunca ficar aquém do que se pediu. */
export function precoDaMargem(c: ContaPortaria, margem: number): number {
  const k = c.custos!, preco = k.custo / (1 - k.estrutura / c.final - margem / 100);
  return acima(preco);
}
/** A barra da margem: o preço, e quanto ele é do de tabela, para acompanhar os turnos que mudarem depois. */
export const pelaMargem = (o: Orcamento, c: ContaPortaria, margem: number): Orcamento => { const proposto = precoDaMargem(c, margem); return mudarPortaria(o, { proposto, fator: c.tabela > 0 ? proposto / c.tabela : undefined, sobre: c.tabela > 0 ? c.tabela : null }); };
/** O que já seguiu para o cliente não muda sozinho. Ao mexer nele, mede-se primeiro pela tabela de agora, para acompanhar só o que se mudar a seguir. */
export function medir(o: Orcamento, c: ContaPortaria | null): Orcamento {
  const p = o.portaria?.proposto;
  return o.intacto && c && p && c.tabela > 0 && !c.incompletas ? mudarPortaria(o, { proposto: p, fator: p / c.tabela, sobre: c.tabela }) : o;
}
/** O preço escolhido acompanha os turnos: se as horas ou os feriados mudarem, muda na mesma proporção que o de tabela. Assim nunca aparece um desconto que ninguém deu. */
export function acompanhar(o: Orcamento, c: ContaPortaria): Orcamento {
  const p = o.portaria;
  if (o.intacto || !p || p.proposto == null || p.proposto <= 0 || c.tabela <= 0 || c.incompletas) return o;
  const inteiro = Number.isInteger(p.proposto), por = (f: number) => (f === 1 ? c.tabela : inteiro ? acima(f * c.tabela) : Math.ceil(f * c.tabela * 100 - 1e-6) / 100);
  const fica = (fator: number, proposto: number) => mudarPortaria(o, { proposto, fator, sobre: c.tabela });
  if (p.sobre != null) return Math.abs(p.sobre - c.tabela) < 0.005 ? o : fica(p.fator ?? p.proposto / p.sobre, por(p.fator ?? p.proposto / p.sobre));
  if (p.sobre === undefined && p.fator) return fica(p.fator, por(p.fator));
  // de antes de os feriados contarem: não era desconto, e só ficou abaixo da tabela porque ela subiu
  const semFeriados = Math.round((c.tabela - c.linhas.reduce((t, l) => t + (l.feriado ?? 0), 0)) * 100) / 100;
  if (p.sobre === undefined && !p.motivo.trim() && !c.pedido && semFeriados > 0 && p.proposto >= semFeriados && p.proposto < c.tabela) return fica(p.proposto / semFeriados, por(p.proposto / semFeriados));
  return fica(p.proposto / c.tabela, p.proposto);
}
/** Um preço novo mede-se outra vez pela tabela que se estiver a ver. */
export const mudarPortaria = (o: Orcamento, d: Partial<PrecoPortaria>): Orcamento => ({ ...o, portaria: { ...SEM_PRECO, ...o.portaria, ...("proposto" in d ? { fator: undefined, sobre: null } : {}), ...d } });
/** Acertar um total. Na portaria escreve-se o preço proposto; o resto reparte-se pelas linhas, como sempre. */
export function acertarTotal(o: Orcamento, total: number, conta: ContaPortaria | null | undefined): Orcamento {
  if (!conta || !o.servicos.includes("concierge")) return repartir(o, incluidos(o), total);
  const outras = incluidos(o).filter((i) => i.servico !== "concierge"), resto = Math.round((total - conta.final) * 100) / 100;
  return !outras.length ? mudarPortaria(o, { proposto: total }) : resto > 0 ? repartir(o, outras, resto) : o;
}

export const NOME_ESTADO = { vazio: "Preencher os turnos", pode: "Pode enviar", aprovacao: "Precisa de aprovação", bloqueado: "Bloqueado: abaixo do custo" } as const;
/** Já com o que a gerência decidiu. */
export function estadoDe(c: ContaPortaria): { texto: string; tom: "ok" | "aviso" | "alerta" | "neutro" } {
  if (c.estado === "aprovacao" && c.pedido) return c.pedido.aprovado ? { texto: "Aprovado: pode enviar", tom: "ok" } : c.pedido.aprovado === false ? { texto: "Não aprovado", tom: "alerta" } : { texto: "À espera de aprovação", tom: "aviso" };
  return { texto: NOME_ESTADO[c.estado], tom: ({ vazio: "neutro", pode: "ok", aprovacao: "aviso", bloqueado: "alerta" } as const)[c.estado] };
}
/** O que impede de enviar, pela portaria. */
export function problemaDaPortaria(o: Orcamento): { passo: Passo; texto: string; item?: string } | null {
  const c = o.conta;
  if (!c || !o.servicos.includes("concierge")) return null;
  const passo = "concierge" as const;
  for (const i of incluidos(o, "concierge")) {
    if (!i.nome.trim()) return { passo, item: i.id, texto: "Há uma linha sem nome." };
    if (i.tipo === "livre" ? i.custo == null : !i.rotina || !i.min) return { passo, item: i.id, texto: i.tipo === "livre" ? `Falta o custo por mês de «${i.nome}».` : `Falta o horário de «${i.nome}».` };
    if (i.rotina && (i.rotina.freq === "diaria" || i.rotina.freq === "semanal" || i.rotina.freq === "quinzenal") && !i.rotina.dias.length) return { passo, item: i.id, texto: `Em que dias se faz «${i.nome}»?` };
  }
  if (c.estado === "vazio") return { passo, texto: "Falta pelo menos um posto." };
  if (c.estado === "bloqueado") return { passo, texto: "O preço da portaria está abaixo do custo. Não pode ser enviado." };
  if (c.desconto && (o.portaria?.motivo.trim().length ?? 0) < 3) return { passo, texto: `O preço está ${dinheiro(c.tabela - c.final)} abaixo do de tabela. Escreve o motivo.` };
  if (c.estado === "aprovacao" && !c.pedido?.aprovado) return { passo, texto: c.pedido?.aprovado === false ? "A gerência não aprovou este preço." : c.pedido ? "Este preço está à espera da gerência." : "Este preço precisa da aprovação da gerência." };
  return null;
}

/** Os valores que a gerência muda sozinha, pela ordem e com os nomes do modelo. As percentagens guardam-se em fração. */
export interface Parametro { codigo: string; nome: string; unidade: "€" | "%" | "h" | "dias" | "semanas" | "meses"; por?: string; nota?: string; /** Pode faltar numa base que ainda não o tenha. */ opcional?: boolean }
export const PARAMETROS: readonly { grupo: string; itens: readonly Parametro[] }[] = [
  { grupo: "Preço de tabela", itens: [{ codigo: "P_TAB_DIA", nome: "Hora de dia", unidade: "€", por: "por hora" }, { codigo: "P_TAB_NOITE", nome: "Hora de noite", unidade: "€", por: "por hora" }, { codigo: "P_IVA", nome: "IVA", unidade: "%" }] },
  { grupo: "Margem", itens: [{ codigo: "P_MARGEM", nome: "Margem mínima", unidade: "%", por: "do preço", nota: "Depois da estrutura" }, { codigo: "P_ESTRUTURA", nome: "Estrutura da portaria", unidade: "%", por: "do preço", nota: "Gestão, viatura, contabilidade e seguros" }] },
  { grupo: "O que custa uma pessoa", itens: [
    { codigo: "P_SAL_BASE", nome: "Salário base, 40 horas", unidade: "€", por: "por mês", nota: "Sobe com o salário mínimo" }, { codigo: "P_MESES", nome: "Meses pagos por ano", unidade: "meses", nota: "Com férias e Natal" }, { codigo: "P_TSU", nome: "Segurança Social da empresa", unidade: "%" }, { codigo: "P_SEG_AT", nome: "Seguro de acidentes", unidade: "%" },
    { codigo: "P_REF_DIA", nome: "Subsídio de refeição", unidade: "€", por: "por dia" }, { codigo: "P_REF_DIAS", nome: "Dias de refeição por ano", unidade: "dias" }, { codigo: "P_FARDA", nome: "Farda", unidade: "€", por: "por ano" }, { codigo: "P_SST", nome: "Medicina do trabalho e formação", unidade: "€", por: "por ano" }] },
  { grupo: "Horas e substituições", itens: [{ codigo: "P_HORAS_SEM", nome: "Horas por semana", unidade: "h" }, { codigo: "P_SEM_ANO", nome: "Semanas por ano", unidade: "semanas" }, { codigo: "P_FERIAS", nome: "Férias por pessoa", unidade: "semanas" }, { codigo: "P_FALTAS", nome: "Faltas", unidade: "%" }] },
  { grupo: "Noite e feriados", itens: [{ codigo: "P_NOITE_INI", nome: "A noite começa às", unidade: "h" }, { codigo: "P_NOITE_FIM", nome: "A noite acaba às", unidade: "h" }, { codigo: "P_ACR_NOITE", nome: "A hora de noite custa mais", unidade: "%" }, { codigo: "P_FERIADOS", nome: "Feriados por ano", unidade: "dias" }, { codigo: "P_FER_HORA", nome: "Hora de feriado", unidade: "€", por: "por hora", nota: "O que custa. A margem soma-se depois", opcional: true }] },
];
export interface ValorParametro { id: string; codigo: string; valor: number; desde: string }
/** O valor que conta num dia: o mais recente que já tenha começado. */
export function valorEm(l: readonly ValorParametro[], codigo: string, dia: string): ValorParametro | null {
  return l.filter((x) => x.codigo === codigo && x.desde <= dia).sort((a, b) => (a.desde < b.desde ? 1 : -1))[0] ?? null;
}
export const paraEcra = (p: Parametro, v: number): number => (p.unidade === "%" ? Math.round(v * 1e6) / 1e4 : v);
export const paraGuardar = (p: Parametro, v: number): number => (p.unidade === "%" ? Math.round(v * 1e4) / 1e6 : v);
