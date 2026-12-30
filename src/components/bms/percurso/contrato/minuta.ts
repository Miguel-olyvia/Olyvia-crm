// O contrato nasce da proposta que o cliente aceitou: uma minuta (as cláusulas da casa) com espaços que se preenchem sozinhos. O que o cliente
// aceitou (linhas, valores, condições) nunca se escreve aqui: vem da proposta e a base não deixa mudá-lo.
// O texto de partida é simples e neutro. Tem de ser visto por um advogado antes de se usar com clientes: a janela di-lo.
import { SERVICOS, type Servico } from "@/lib/bms/tipos";
import { dataPorExtenso } from "../../contratos/regrasContratos";
import { textoRotina } from "../orcamento/contas";
import { metros } from "../regrasLevantamento";
import { cadaQuanto, centimos, comIva, dinheiro, eUnica, type ConteudoContrato, type LinhaProposta } from "../regrasPercurso";

export interface DadosEmpresa { nome: string; nif: string; morada: string; representante: string }
export interface Clausula { id: string; titulo: string; texto: string; /** Só entra se o contrato tiver este serviço. */ servico?: Servico | null }
export interface Minuta { id: string; nome: string; clausulas: Clausula[] }
/** Uma cláusula já escrita, como fica no contrato. */
export type ClausulaEscrita = NonNullable<ConteudoContrato["clausulas"]>[number];
export interface Partes { empresa: DadosEmpresa; cliente: { nome: string; nif: string; morada: string; representante: string }; edificio: string | null }

export const EMPRESA_BASE: DadosEmpresa = { nome: "BMG Services", nif: "", morada: "", representante: "" };
export const MINUTA_BASE: Minuta = {
  id: "base", nome: "Prestação de serviços",
  clausulas: [
    { id: "objeto", titulo: "Objeto", texto: "A {{empresa}} presta a {{cliente}} os serviços de {{servicos}}{{no_edificio}}, nos termos deste contrato e da proposta que {{cliente}} aceitou." },
    { id: "servicos", titulo: "Serviços e periodicidade", texto: "As áreas, os equipamentos, os postos, os horários e a periodicidade de cada serviço são os que estão no anexo, que faz parte deste contrato." },
    { id: "preco", titulo: "Preço e pagamento", texto: "O preço é de {{valor_mes}} por mês, sem IVA. Paga-se {{periodicidade}}, no início de cada período, {{valor_periodo}}{{iva}}." },
    { id: "duracao", titulo: "Início e duração", texto: "O contrato começa a {{inicio}} e dura {{duracao}}." },
    { id: "limpeza", servico: "limpeza", titulo: "Limpeza", texto: "A limpeza faz-se nas áreas, nos dias e às horas indicados. Uma área ou uma limpeza que não esteja na lista é orçamentada à parte." },
    { id: "manutencao", servico: "manutencao", titulo: "Manutenção", texto: "A manutenção preventiva abrange os equipamentos indicados. Cada intervenção fica registada e {{cliente}} pode consultá-la no portal." },
    { id: "concierge", servico: "concierge", titulo: "Front desk", texto: "O atendimento é assegurado nos postos e nos horários indicados." },
    { id: "condicoes", titulo: "Condições aceites na proposta", texto: "{{condicoes}}" },
  ],
};

/** Num trabalho de uma só vez mudam as cláusulas do preço, da duração e do que se faz: não há meses nem rotinas. */
export const CLAUSULAS_UNICA: Record<string, { titulo: string; texto: string }> = {
  servicos: { titulo: "O trabalho", texto: "O trabalho a fazer, as pessoas e o equipamento são os que estão no anexo, que faz parte deste contrato." },
  preco: { titulo: "Preço e pagamento", texto: "O preço é de {{valor_mes}}, sem IVA. Paga-se uma só vez, antes do início do trabalho: {{valor_periodo}}{{iva}}." },
  duracao: { titulo: "Quando se faz", texto: "O trabalho faz-se {{duracao}}. Depois de feito e pago, o contrato termina sozinho e não se renova." },
  limpeza: { titulo: "Limpeza", texto: "A limpeza faz-se no edifício e no dia indicados. O que não estiver no anexo é orçamentado à parte." },
  manutencao: { titulo: "Manutenção", texto: "A intervenção fica registada e {{cliente}} pode consultá-la no portal. O que não estiver no anexo é orçamentado à parte." },
  concierge: { titulo: "Front desk", texto: "O atendimento é assegurado no dia e nas horas indicados." },
};
/** A minuta para este contrato: só se trocam as cláusulas que ninguém mudou, para não apagar o que a casa escreveu. */
export function minutaPara(m: Minuta, unica: boolean): Minuta {
  return { ...m, clausulas: m.clausulas.map((c) => {
    const k = Object.keys(CLAUSULAS_UNICA).find((id) => [CLAUSULAS_UNICA[id]!.texto, MINUTA_BASE.clausulas.find((x) => x.id === id)?.texto].includes(c.texto.trim())), base = MINUTA_BASE.clausulas.find((x) => x.id === k);
    // também ao contrário: uma minuta guardada a partir de um trabalho destes volta a servir para uma avença
    return k && base ? { ...c, titulo: unica ? CLAUSULAS_UNICA[k]!.titulo : base.titulo, texto: unica ? CLAUSULAS_UNICA[k]!.texto : base.texto } : c;
  }) };
}

export const VARIAVEIS: readonly { id: string; nome: string }[] = [
  { id: "empresa", nome: "A nossa empresa" }, { id: "cliente", nome: "Cliente" }, { id: "nif", nome: "NIF do cliente" }, { id: "morada", nome: "Morada do cliente" }, { id: "edificio", nome: "Edifício" }, { id: "servicos", nome: "Serviços" },
  { id: "linhas", nome: "Linhas e rotinas" }, { id: "valor_mes", nome: "Valor por mês" }, { id: "valor_periodo", nome: "Valor de cada pagamento" }, { id: "periodicidade", nome: "De quanto em quanto tempo paga" }, { id: "inicio", nome: "Início" }, { id: "duracao", nome: "Duração" }, { id: "condicoes", nome: "Condições aceites" },
];

const juntar = (l: readonly string[]) => (l.length < 2 ? l[0] ?? "" : `${l.slice(0, -1).join(", ")} e ${l[l.length - 1]}`);
export const duracaoPorExtenso = (n: number) => (n === 1 ? "1 mês" : n % 12 === 0 ? (n === 12 ? "1 ano" : `${n / 12} anos`) : `${n} meses`);
const nomeServico = (s: Servico) => SERVICOS.find((x) => x.id === s)?.nome ?? s;
/** Cada linha da proposta numa linha de texto, com a rotina. */
export function linhasPorExtenso(linhas: readonly LinhaProposta[], unica = false): string {
  return linhas.flatMap((l) => [
    `${nomeServico(l.servico)}: ${dinheiro(Number(l.valor))}${unica ? "" : " por mês"}${l.descricao ? `. ${l.descricao}` : ""}`,
    ...(l.itens ?? []).map((i) => `• ${[i.nome, i.m2 ? metros(i.m2) : i.qtd > 1 ? `${i.qtd} ${l.servico === "concierge" ? "pessoas" : "unidades"}` : "", textoRotina(i, l.servico === "concierge").replace(/^./, (c) => c.toLowerCase()), i.detalhe].filter(Boolean).join(", ")}`),
  ]).join("\n");
}

/** «a 12 de janeiro» ou «de 12 a 14 de janeiro», já com o ano. */
export const diasDoTrabalho = (c: Pick<ConteudoContrato, "data_inicio" | "data_fim">): string => (c.data_fim && c.data_fim !== c.data_inicio ? `de ${dataPorExtenso(c.data_inicio)} a ${dataPorExtenso(c.data_fim)}` : `a ${dataPorExtenso(c.data_inicio)}`);

export function valoresDasVariaveis(c: ConteudoContrato, p: Partes): Record<string, string> {
  return {
    empresa: p.empresa.nome, cliente: p.cliente.nome, nif: p.cliente.nif, morada: p.cliente.morada, edificio: p.edificio ?? "", no_edificio: p.edificio ? ` no edifício ${p.edificio}` : "",
    servicos: juntar(c.linhas.map((l) => nomeServico(l.servico).toLowerCase())), linhas: linhasPorExtenso(c.linhas, eUnica(c.periodicidade)), valor_mes: dinheiro(Number(c.valor_mes)), valor_periodo: dinheiro(comIva(Number(c.valor_periodo), Number(c.iva_taxa))),
    iva: Number(c.iva_taxa) > 0 ? `, com IVA a ${c.iva_taxa}% incluído` : ", sem IVA", periodicidade: cadaQuanto(c.periodicidade), inicio: dataPorExtenso(c.data_inicio), duracao: eUnica(c.periodicidade) ? diasDoTrabalho(c) : duracaoPorExtenso(c.duracao_meses), condicoes: c.condicoes,
  };
}
const ESPACO = /\{\{\s*([a-z_]+)\s*\}\}/g;
/** O que cada espaço diz a quem escreve: «[Cliente]», e não «{{cliente}}». */
const NOMES = new Map<string, string>([...VARIAVEIS.map((v): [string, string] => [v.id, v.nome]), ["no_edificio", "No edifício"], ["iva", "IVA"]]);
const IDS = new Map([...NOMES].map(([id, nome]) => [nome.toLowerCase(), id]));
export const nomeDoEspaco = (id: string): string => NOMES.get(id) ?? id;
export const paraEscrever = (t: string): string => t.replace(ESPACO, (tudo, k: string) => (NOMES.has(k) ? `[${NOMES.get(k)}]` : tudo));
export const paraGuardar = (t: string): string => t.replace(/\[([^[\]]{1,60})\]/g, (tudo, n: string) => { const id = IDS.get(n.trim().toLowerCase()); return id ? `{{${id}}}` : tudo; });
/** O texto aos bocados, para mostrar a cor o que se preencheu sozinho. */
export function bocados(t: string, v: Record<string, string>): { texto: string; espaco?: string; falta?: boolean }[] {
  const out: { texto: string; espaco?: string; falta?: boolean }[] = [];
  let i = 0;
  for (const m of t.matchAll(ESPACO)) {
    if (m.index > i) out.push({ texto: t.slice(i, m.index) });
    const k = m[1]!, tem = Object.prototype.hasOwnProperty.call(v, k) ? v[k]! : "";
    if (tem.trim()) out.push({ texto: tem, espaco: k }); else if (k !== "no_edificio") out.push({ texto: `[${nomeDoEspaco(k)}]`, espaco: k, falta: true });
    i = m.index + m[0].length;
  }
  if (i < t.length) out.push({ texto: t.slice(i) });
  return out;
}
/** Preenche os espaços. Um que não exista fica à vista, para se corrigir; o que entra não volta a ser lido. */
export const preencher = (t: string, v: Record<string, string>): string => t.replace(ESPACO, (tudo, k: string) => (Object.prototype.hasOwnProperty.call(v, k) ? v[k]! : tudo));
/** Os espaços que a casa não conhece, e os que ficaram por preencher. */
export function espacosPorResolver(t: string, v: Record<string, string>): string[] {
  const out = new Set<string>();
  for (const m of t.matchAll(ESPACO)) { const k = m[1]!; if (!Object.prototype.hasOwnProperty.call(v, k) || (!v[k]!.trim() && k !== "no_edificio")) out.add(nomeDoEspaco(k)); }
  // o que ficou entre parênteses retos é um espaço que ninguém preencheu
  for (const m of t.matchAll(/\[([^[\]]{1,60})\]/g)) out.add(m[1]!.trim());
  return [...out];
}

/** As contas e as datas do que o cliente aceitou, conferidas outra vez antes de passarem para o contrato. */
export function conferirProposta(c: ConteudoContrato): { id: string; ok: boolean; texto: string }[] {
  const itens = c.linhas.flatMap((l) => l.itens ?? []), soma = centimos(c.linhas.reduce((t, l) => t + Number(l.valor), 0)), total = Number(c.valor_mes);
  const comRotina = itens.filter((i) => i.freq).length, unica = eUnica(c.periodicidade);
  // uma linha sem valores à vista (a proposta só mostra os serviços) não se soma
  const torta = c.linhas.find((l) => l.itens?.length && l.itens.every((i) => i.valor != null) && Math.abs(centimos(l.itens.reduce((t, i) => t + Number(i.valor), 0)) - Number(l.valor)) > 0.005);
  return [
    { id: "servicos", ok: c.linhas.length > 0, texto: c.linhas.length ? `${juntar(c.linhas.map((l) => nomeServico(l.servico)))}${itens.length ? `, ${itens.length === 1 ? "1 linha" : `${itens.length} linhas`}` : ""}` : "A proposta não tem serviços." },
    { id: "soma", ok: Math.abs(soma - total) < 0.005 && !torta, texto: Math.abs(soma - total) >= 0.005 ? `As linhas somam ${dinheiro(soma)} e o total diz ${dinheiro(total)}.` : torta ? `As linhas de ${nomeServico(torta.servico)} não somam ${dinheiro(Number(torta.valor))}.` : `As linhas somam ${dinheiro(total)}${unica ? "" : " por mês"}` },
    ...(itens.length && !unica ? [{ id: "rotinas", ok: true, texto: comRotina === itens.length ? "Todas as linhas têm rotina" : comRotina ? `${comRotina} de ${itens.length} linhas têm rotina` : "Nenhuma linha tem rotina" }] : []),
    { id: "datas", ok: true, texto: unica ? `Faz-se ${diasDoTrabalho(c)}` : `Começa a ${dataPorExtenso(c.data_inicio)} e dura ${duracaoPorExtenso(c.duracao_meses)}` },
  ];
}

/** As cláusulas que entram neste contrato, com as condições aceites sempre lá. */
export function clausulasQueEntram(m: Minuta, linhas: readonly LinhaProposta[]): Clausula[] {
  const l = m.clausulas.filter((c) => !c.servico || linhas.some((x) => x.servico === c.servico));
  return l.some((c) => /\{\{\s*condicoes\s*\}\}/.test(c.texto)) ? l : [...l, { id: "condicoes", titulo: "Condições aceites na proposta", texto: "{{condicoes}}" }];
}
export const escrever = (clausulas: readonly Clausula[], v: Record<string, string>): ClausulaEscrita[] => clausulas.map((c) => ({ titulo: preencher(c.titulo, v).trim(), texto: preencher(c.texto, v).trim() })).filter((c) => c.titulo || c.texto);

/** Só os nove algarismos: «PT 500 000 000» e «500000000» são o mesmo número. */
export const soNif = (t: string): string => t.replace(/\s/g, "").replace(/^PT/i, "");
/** Um NIF português tem nove algarismos e o último confere os outros. */
export function nifValido(t: string): boolean {
  const n = soNif(t);
  if (!/^\d{9}$/.test(n)) return false;
  const s = [...n.slice(0, 8)].reduce((a, d, i) => a + Number(d) * (9 - i), 0), r = s % 11;
  return Number(n[8]) === (r < 2 ? 0 : 11 - r);
}

export type OndeFalta = "empresa" | "cliente" | "clausulas";
export function oQueFaltaNoContrato(p: Partes, clausulas: readonly Clausula[], v: Record<string, string>): { onde: OndeFalta; texto: string; clausula?: string; /** O campo a preencher. */ campo?: string } | null {
  if (!p.empresa.nome.trim()) return { onde: "empresa", campo: "empresa-nome", texto: "Falta o nome da vossa empresa." };
  if (!nifValido(p.empresa.nif)) return { onde: "empresa", campo: "empresa-nif", texto: p.empresa.nif.trim() ? "Confirma o NIF da vossa empresa." : "Falta o NIF da vossa empresa." };
  if (!p.empresa.morada.trim()) return { onde: "empresa", campo: "empresa-morada", texto: "Falta a morada da vossa empresa." };
  if (!p.cliente.nome.trim()) return { onde: "cliente", campo: "cliente-nome", texto: "Falta o nome do cliente." };
  if (!nifValido(p.cliente.nif)) return { onde: "cliente", campo: "cliente-nif", texto: p.cliente.nif.trim() ? "Confirma o NIF do cliente." : "Falta o NIF do cliente." };
  if (!p.cliente.morada.trim()) return { onde: "cliente", campo: "cliente-morada", texto: "Falta a morada do cliente." };
  if (!clausulas.length) return { onde: "clausulas", texto: "O contrato não tem cláusulas." };
  for (const c of clausulas) {
    if (!c.titulo.trim() || !c.texto.trim()) return { onde: "clausulas", clausula: c.id, texto: "Há uma cláusula por escrever." };
    const e = espacosPorResolver(`${c.titulo} ${c.texto}`, v);
    if (e.length) return { onde: "clausulas", clausula: c.id, texto: `Na cláusula «${c.titulo}» falta preencher ${e.map((x) => `[${x}]`).join(", ")}.` };
  }
  return null;
}
