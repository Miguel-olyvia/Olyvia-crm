// O orçamento da BMG Services (23/12/2026): o edifício, os serviços e, dentro de cada um, o que lhe é próprio. Na limpeza as áreas, na
// manutenção os equipamentos, no front desk os postos e as horas. Cada linha tem rotina, custo, margem e preço.
// Regras puras, com testes. O custo e a margem são só da equipa: `paraBase` é o único sítio de onde sai o que o cliente vê.
import { feriadosPorAno } from "@/lib/bms/feriados";
import type { Ativo, Servico } from "@/lib/bms/tipos";
import { FREQUENCIAS, type Frequencia } from "@/lib/bms/tiposOperacao";
import { descreverDias, usaDiasDaSemana } from "../../contratos/regrasContratos";
import { metros } from "../regrasLevantamento";
import { CONDICOES_BASE, centimos, diaUtilDaquiA, type BlocoDocumento, type DocumentoProposta, type ItemProposta, type LinhaProposta, type Periodicidade } from "../regrasPercurso";
import type { ClientePdf } from "../pdf/regrasPdf";

export const ORDEM_SERVICOS: readonly Servico[] = ["limpeza", "manutencao", "concierge"];
/** Um ponto de partida, até a equipa guardar os valores dela. */
export const MARGEM_INICIAL = 30, RITMO_INICIAL = 250;
export const MARGEM_MAX = 90;
const DIAS_UTEIS = [1, 2, 3, 4, 5];

export interface RotinaItem { freq: Frequencia; dias: number[]; /** «HH:MM» */ hora: string }
export interface Referencia { id: string; nome: string; /** O ativo a que corresponde (uma sala do 3D pode não ter). */ ativo: string | null; fora?: boolean }
export interface ItemOrc {
  id: string;
  servico: Servico;
  tipo: "area" | "ativo" | "posto" | "livre";
  nome: string;
  detalhe: string;
  incluido: boolean;
  piso: string | null;
  m2: number | null;
  /** Quantos são: equipamentos iguais, ou pessoas no posto. */
  qtd: number;
  refs: Referencia[];
  rotina: RotinaItem | null;
  /** Minutos de cada vez, por unidade. `null` numa área: contam-se pelos m² e pelo ritmo. */
  min: number | null;
  /** Por mês, escritos à mão; `null` = calculados. */
  custo: number | null;
  preco: number | null;
  /** Em percentagem do preço. */
  margem: number;
  /** Só num posto. `false`: pára uma hora para almoço, que não se paga. Sem nada dito, conta como `true`. */
  almoco?: boolean;
  /** Quantos minutos pára para almoço, quando pára; sem nada dito é uma hora. */
  pausa?: number;
  /** Só num posto. `false`: nos feriados não vai ninguém, e não se pagam. `true`: a hora de feriado custa mais. Sem nada dito, é um dia como os outros. */
  feriados?: boolean;
}
export interface Orcamento {
  v: 1;
  /** A proposta de que este orçamento é a origem (ou a que se está a corrigir). */
  base: string | null;
  /** Está como seguiu nessa proposta: ainda ninguém lhe mexeu. */
  intacto?: boolean;
  servicos: Servico[];
  itens: ItemOrc[];
  /** O custo de uma hora de trabalho em cada serviço. */
  taxas: Partial<Record<Servico, number>>;
  /** Os m² que uma pessoa limpa numa hora. */
  ritmo: number;
  /** Quanto custa a mais, em percentagem, uma hora trabalhada num feriado. */
  acrescimoFeriado?: number;
  /** O texto de cada serviço, quando a equipa o escreveu. */
  descricoes: Partial<Record<Servico, string>>;
  /** Os dados de quem recebe, enquanto ainda não há ficha do cliente. */
  para?: ClientePdf;
  titulo: string;
  mensagem: string;
  condicoes: string;
  periodicidade: Periodicidade;
  data_inicio: string;
  iva_taxa: number;
  duracao_meses: number;
  validade_dias: number;
  documento: DocumentoProposta;
  /** Feito à mão, sem levantamento nem edifício. */
  livre?: boolean;
  /** O preço que se via quando se guardou, por mês e sem IVA: só para a lista de orçamentos. */
  total?: number | null;
  /** O preço combinado para a portaria, quando não é o de tabela (`portaria.ts`). */
  portaria?: PrecoPortaria;
  /** As contas que a base fez da portaria. Só no ecrã: nunca se guarda, porque pode levar custos. */
  conta?: ContaPortaria;
  /** O trabalho que se faz uma só vez (`unico.ts`). Só conta com `ativo`; desligado fica guardado, e o orçamento por mês também. */
  unico?: Unico;
}
/** Quem vai: tantas pessoas, tantas horas por dia, tantos dias. */
export interface EquipaUnica { id: string; servico: Servico; nome: string; pessoas: number; /** Por pessoa e por dia. */ min: number; dias: number; /** «HH:MM» */ hora: string; /** O custo de uma hora desta equipa; `null` = o do serviço. */ custoHora: number | null }
export type TipoMaterial = "consumivel" | "nosso" | "alugado";
export interface MaterialUnico { id: string; tipo: TipoMaterial; nome: string; qtd: number; unidade: string; /** O produto do inventário. */ produto: string | null; /** De cada um. */ custo: number | null }
export interface Unico {
  ativo: boolean;
  equipas: EquipaUnica[];
  leva: MaterialUnico[];
  /** AAAA-MM-DD: o primeiro dia. */
  dia: string;
  /** Também se trabalha ao fim de semana. */
  fds: boolean;
  margem: number;
  /** O preço escrito à mão, sem IVA; `null` = calculado pela margem. */
  preco: number | null;
  /** `null`: diz-se o que se vai fazer. */
  titulo: string | null;
  condicoes: string;
  descricoes: Partial<Record<Servico, string>>;
  /** O cliente vê quantas pessoas vão e quantas horas. */
  mostrarGente: boolean;
}
export interface PrecoPortaria { /** Por mês, sem IVA; `null` = o de tabela. */ proposto: number | null; /** Quanto é do preço de tabela. */ fator?: number; /** O preço de tabela que se via quando se escolheu este; `null` = acabado de escrever, sem nada = de antes de se guardar isto. */ sobre?: number | null; motivo: string; /** Ninguém da equipa trouxe este negócio. */ semAngariador?: boolean }
export type EstadoPortaria = "vazio" | "pode" | "aprovacao" | "bloqueado";
export interface PedidoAprovacao { id: string; preco: number; motivo: string; pedido_nome: string | null; pedido_em: string; aprovado: boolean | null; decidido_nome: string | null; decidido_em: string | null; nota: string | null }
export interface CustosPortaria { horas: number; noite: number; feriados: number; extras: number; custo: number; minimo: number; estrutura: number; margem: number; margem_pct: number }
/** O que a base devolve. `custos` e o custo de cada linha só vêm para a gerência. */
export interface ContaPortaria {
  gerencia: boolean; horas_dia: number; horas_noite: number; tabela: number; final: number; desconto: boolean; incompletas: number; iva: number; estado: EstadoPortaria;
  linhas: { id: string; dia: number; noite: number; tabela: number; /** Quanto do preço é dos feriados. */ feriado?: number; /** Quantos feriados por ano faz. */ dias_feriado?: number; custo?: number }[]; custos?: CustosPortaria; pedido: PedidoAprovacao | null;
}
/** Os valores de partida da casa. */
export interface Precos { taxas: Partial<Record<Servico, number>>; ritmo: number; margem: number }
export const PRECOS_BASE: Precos = { taxas: {}, ritmo: RITMO_INICIAL, margem: MARGEM_INICIAL };

export interface AreaLevantada { id: string; nome: string; piso: string | null; m2: number | null; ativo: string | null }
export interface Levantado { edificio: string; areas: readonly AreaLevantada[]; equipamentos: readonly Pick<Ativo, "id" | "nome" | "subcategoria" | "piso">[]; postos: readonly Pick<Ativo, "id" | "nome" | "horario" | "pessoas_por_turno" | "piso">[] }

let conta = 0;
export const novoId = (p: string): string => `${p}${Date.now().toString(36)}${(conta++).toString(36)}`;

// ---------------------------------------------------------------------------------------------------------------- as contas
/** Quantas vezes por mês se faz, em média. */
export function vezesPorMes(r: RotinaItem | null): number {
  if (!r) return 0;
  const dias = r.dias.length || (r.freq === "diaria" ? 5 : 1);
  switch (r.freq) {
    case "diaria": case "semanal": return (dias * 52) / 12;
    case "quinzenal": return (dias * 26) / 12;
    case "mensal": return 1;
    case "trimestral": return 1 / 3;
    case "semestral": return 1 / 6;
    case "anual": return 1 / 12;
  }
}
/** Os minutos de cada vez, da linha toda. */
export function minutosDaLinha(o: Pick<Orcamento, "ritmo">, i: ItemOrc): number | null {
  if (i.tipo === "area") return i.min ?? (i.m2 && o.ritmo > 0 ? Math.max(1, Math.round((i.m2 / o.ritmo) * 60)) : null);
  if (i.min == null) return null;
  return i.tipo === "posto" ? i.min : i.min * i.qtd;
}
// O porteiro à hora de almoço e nos feriados (30/12/2026). A regra da casa paga a hora de feriado a dobrar: mais 100%.
export const PAUSA_ALMOCO = 60, ACRESCIMO_FERIADO = 100;
const INICIO_PADRAO = "2027-01-01";
type ComInicio = Pick<Orcamento, "ritmo"> & Partial<Pick<Orcamento, "data_inicio">>;
type ComTaxas = ComInicio & Pick<Orcamento, "taxas"> & Partial<Pick<Orcamento, "acrescimoFeriado">>;
/** Até cinco horas seguidas não há pausa; um posto de 24 horas está sempre coberto. */
export const podeParar = (i: Pick<ItemOrc, "tipo" | "min">): boolean => i.tipo === "posto" && i.min != null && i.min > 300 && i.min < 1440;
export const minutosDePausa = (i: Pick<ItemOrc, "tipo" | "min" | "almoco" | "pausa">): number => (i.almoco === false && podeParar(i) ? i.pausa ?? PAUSA_ALMOCO : 0);
/** Os feriados que calham em dias deste posto, no primeiro ano do contrato. */
export function feriadosDoPosto(o: Partial<Pick<Orcamento, "data_inicio">>, i: Pick<ItemOrc, "tipo" | "rotina">): number {
  if (i.tipo !== "posto" || !i.rotina || (i.rotina.freq !== "diaria" && i.rotina.freq !== "semanal")) return 0;
  return feriadosPorAno(o.data_inicio || INICIO_PADRAO, i.rotina.dias.length ? i.rotina.dias : i.rotina.freq === "diaria" ? DIAS_UTEIS : [1]);
}
/** As horas de trabalho por mês. */
export function horasPorMes(o: ComInicio, i: ItemOrc): number | null {
  const m = minutosDaLinha(o, i);
  if (m == null || !i.rotina) return null;
  if (i.tipo !== "posto") return (vezesPorMes(i.rotina) * m) / 60;
  return (Math.max(0, vezesPorMes(i.rotina) - (i.feriados === false ? feriadosDoPosto(o, i) / 12 : 0)) * (m - minutosDePausa(i)) * i.qtd) / 60;
}
export function custoDe(o: ComTaxas, i: ItemOrc): number | null {
  if (i.custo != null) return i.custo;
  const h = horasPorMes(o, i), t = o.taxas[i.servico];
  if (h == null || !t) return null;
  const emFeriado = i.feriados && i.min != null ? ((feriadosDoPosto(o, i) / 12) * (i.min - minutosDePausa(i)) * i.qtd) / 60 : 0;
  return centimos((h + (emFeriado * (o.acrescimoFeriado ?? ACRESCIMO_FERIADO)) / 100) * t);
}
/** O que cada escolha pesa no preço por mês: a diferença entre fazer e não fazer. `null` sem o custo da hora. */
export function pesaNoPreco(o: ComTaxas, i: ItemOrc, que: "almoco" | "feriados"): number | null {
  const com = precoDe(o, { ...i, custo: null, preco: null, [que]: true }), sem = precoDe(o, { ...i, custo: null, preco: null, [que]: false });
  return com == null || sem == null ? null : centimos(com - sem);
}
// Estas frases são o que o cliente lê na proposta e no contrato, e é por elas que o plano de serviço sabe o que ficou combinado.
const ALMOCO = "Inclui a hora de almoço", FERIADOS = { sim: "Inclui feriados", nao: "Não inclui feriados" } as const;
export const textoPausa = (min: number): string => (min === 60 ? "1 hora" : min === 90 ? "1 hora e meia" : min === 120 ? "2 horas" : `${min} minutos`);
const LE_PAUSA = /^Com (1 hora e meia|1 hora|2 horas|(\d{1,3}) minutos) de pausa para almoço(?:\. |$)/;
export function ditosDoPosto(i: Pick<ItemOrc, "tipo" | "min" | "almoco" | "pausa" | "feriados" | "rotina">): string[] {
  if (i.tipo !== "posto" || !i.rotina) return [];
  return [i.almoco === undefined || !podeParar(i) ? "" : i.almoco ? ALMOCO : `Com ${textoPausa(minutosDePausa(i))} de pausa para almoço`, i.feriados === undefined ? "" : FERIADOS[i.feriados ? "sim" : "nao"]].filter(Boolean);
}
/** Ao contrário: do texto da proposta ou do contrato para as escolhas; `resto` é o que a equipa escreveu. */
export function lerDitos(detalhe: string | null | undefined): { almoco?: boolean; pausa?: number; feriados?: boolean; resto: string } {
  const r: { almoco?: boolean; pausa?: number; feriados?: boolean; resto: string } = { resto: detalhe ?? "" };
  const comeca = (frase: string) => { if (r.resto !== frase && !r.resto.startsWith(`${frase}. `)) return false; r.resto = r.resto.slice(frase.length).replace(/^\. /, ""); return true; };
  const p = LE_PAUSA.exec(r.resto);
  if (p) { r.almoco = false; r.resto = r.resto.slice(p[0].length); const m = p[2] ? Number(p[2]) : p[1] === "2 horas" ? 120 : p[1] === "1 hora" ? 60 : 90; if (m !== PAUSA_ALMOCO) r.pausa = m; } else if (comeca(ALMOCO)) r.almoco = true;
  if (comeca(FERIADOS.sim)) r.feriados = true; else if (comeca(FERIADOS.nao)) r.feriados = false;
  return r;
}
export const precoComMargem = (custo: number, margem: number): number => centimos(custo / (1 - Math.min(MARGEM_MAX, Math.max(0, margem)) / 100));
export function precoDe(o: ComTaxas, i: ItemOrc): number | null {
  if (i.preco != null) return i.preco;
  const c = custoDe(o, i);
  return c == null ? null : precoComMargem(c, i.margem);
}
/** A margem em percentagem do preço; `null` se faltar o custo ou o preço. */
export function margemDe(custo: number | null, preco: number | null): number | null {
  return custo == null || !preco ? null : (1 - custo / preco) * 100;
}

export interface Resumo { n: number; custo: number; preco: number; /** `null` enquanto houver linhas sem custo. */ margem: number | null; semCusto: number; semPreco: number; horas: number }
export const doServico = (o: Pick<Orcamento, "itens">, s: Servico): ItemOrc[] => o.itens.filter((i) => i.servico === s);
export const incluidos = (o: Pick<Orcamento, "itens" | "servicos">, s?: Servico): ItemOrc[] => o.itens.filter((i) => i.incluido && o.servicos.includes(i.servico) && (!s || i.servico === s));
export function resumir(o: Orcamento, itens: readonly ItemOrc[]): Resumo {
  const r: Resumo = { n: itens.length, custo: 0, preco: 0, margem: null, semCusto: 0, semPreco: 0, horas: 0 };
  for (const i of itens) {
    const c = custoDe(o, i), p = precoDe(o, i);
    if (c == null) r.semCusto++; else r.custo += c;
    if (p == null) r.semPreco++; else r.preco += p;
    r.horas += horasPorMes(o, i) ?? 0;
  }
  r.custo = centimos(r.custo); r.preco = centimos(r.preco);
  r.margem = r.semCusto || r.semPreco ? null : margemDe(r.custo, r.preco);
  return r;
}

// ---------------------------------------------------------------------------------------------------------------- mexer
export const mudarItem = (o: Orcamento, id: string, d: Partial<ItemOrc>): Orcamento => ({ ...o, itens: o.itens.map((i) => (i.id === id ? { ...i, ...d } : i)) });
/** Mexer na margem volta a calcular o preço. */
export const mudarMargem = (o: Orcamento, ids: ReadonlySet<string>, margem: number): Orcamento => ({ ...o, itens: o.itens.map((i) => (ids.has(i.id) && custoDe(o, i) != null ? { ...i, margem, preco: null } : i)) });
/** Escrever o preço fixa-o; a margem passa a ser a que sobra. Apagá-lo volta ao calculado. */
export const mudarPreco = (o: Orcamento, id: string, preco: number | null): Orcamento => mudarItem(o, id, { preco });

/** Acertar o total: reparte-se por todas as linhas na mesma proporção, ao cêntimo. */
export function repartir(o: Orcamento, itens: readonly ItemOrc[], total: number): Orcamento {
  if (!itens.length || total < 0) return o;
  const alvo = Math.round(total * 100), precos = itens.map((i) => precoDe(o, i) ?? 0);
  // sem preços ainda, reparte-se pelo trabalho que cada linha dá
  const pesos = precos.some((p) => p > 0) ? precos : itens.map((i) => horasPorMes(o, i) ?? 0), soma = pesos.reduce((a, b) => a + b, 0);
  const partes = pesos.map((p) => (soma > 0 ? (alvo * p) / soma : alvo / itens.length)), feito = partes.map(Math.floor);
  let falta = alvo - feito.reduce((a, b) => a + b, 0);
  for (const k of partes.map((p, k) => [p - Math.floor(p), k] as const).sort((a, b) => b[0] - a[0] || a[1] - b[1]).map((x) => x[1])) { if (falta <= 0) break; feito[k]!++; falta--; }
  const novo = new Map(itens.map((i, k) => [i.id, feito[k]! / 100]));
  return { ...o, itens: o.itens.map((i) => (novo.has(i.id) ? { ...i, preco: novo.get(i.id)! } : i)) };
}

export const mesmaRotina = (a: RotinaItem | null, b: RotinaItem | null): boolean =>
  a === b || (!!a && !!b && a.freq === b.freq && a.hora === b.hora && [...a.dias].sort().join() === [...b.dias].sort().join());
/** A rotina que a maior parte das linhas tem. */
export function rotinaComum(itens: readonly ItemOrc[]): RotinaItem | null {
  const m: { r: RotinaItem | null; n: number }[] = [];
  for (const i of itens) { const x = m.find((y) => mesmaRotina(y.r, i.rotina)); if (x) x.n++; else m.push({ r: i.rotina, n: 1 }); }
  return m.sort((a, b) => b.n - a.n)[0]?.r ?? null;
}
/** Muda a rotina comum; as linhas com uma rotina própria ficam como estão. */
export function mudarRotinaComum(o: Orcamento, s: Servico, nova: RotinaItem | null): Orcamento {
  const antes = rotinaComum(doServico(o, s).filter((i) => i.incluido));
  return { ...o, itens: o.itens.map((i) => (i.servico === s && mesmaRotina(i.rotina, antes) ? { ...i, rotina: nova } : i)) };
}
/** Ao mudar a frequência, os dias acompanham: diária de segunda a sexta, semanal num dia. */
export function comFrequencia(r: RotinaItem | null, freq: Frequencia): RotinaItem {
  const hora = r?.hora ?? "08:00";
  if (!usaDiasDaSemana(freq)) return { freq, dias: [], hora };
  if (freq === "diaria") return { freq, dias: r?.freq === "diaria" && r.dias.length ? r.dias : DIAS_UTEIS, hora };
  return { freq, dias: r && r.freq !== "diaria" && r.dias.length ? r.dias : [1], hora };
}

/** Muda um elemento de sítio (os índices são os da lista dada). */
export function mover<T>(l: readonly T[], de: number, para: number): T[] {
  const n = [...l];
  if (de < 0 || de >= n.length) return n;
  const [x] = n.splice(de, 1);
  n.splice(Math.max(0, Math.min(para, n.length)), 0, x!);
  return n;
}
/** Troca a ordem das linhas de um serviço, sem mexer nas dos outros. */
export function ordenarItens(o: Orcamento, ids: readonly string[]): Orcamento {
  const pos = new Set(ids), fila = ids.map((id) => o.itens.find((i) => i.id === id)).filter((i): i is ItemOrc => !!i);
  let k = 0;
  return { ...o, itens: o.itens.map((i) => (pos.has(i.id) ? fila[k++]! : i)) };
}

// ---------------------------------------------------------------------------------------------------------------- do levantamento
/** Nem tudo leva uma hora de três em três meses: o que só se verifica faz-se num instante, uma vez por ano. */
const SO_VERIFICAR = /extintor|emerg[eê]ncia|detetor|detector|sensor|carretel/i;
const nomeDoGrupo = (a: Pick<Ativo, "nome" | "subcategoria">) => a.subcategoria || a.nome.replace(/\s+\d+$/, "");
const DIAS_ESCRITOS = [/\bseg/, /\bter/, /\bqua/, /\bqui/, /\bsex/, /\bs[aá]b/, /\bdom/];
/** «08:00-20:00, dias úteis», «8h às 20h» ou «24 h, 7 dias» → hora de entrada, minutos e dias; sem isso, oito horas a partir das oito, de segunda a sexta. */
export function horarioDoPosto(t: string | null | undefined): { hora: string; min: number; dias: number[] } {
  const x = (t ?? "").toLowerCase(), ditos = DIAS_ESCRITOS.flatMap((r, i) => (r.test(x) ? [i + 1] : []));
  // «seg a sex» é um intervalo; «seg e sex» são dois dias
  const intervalo = ditos.length === 2 && /(seg|ter|qua|qui|sex|s[aá]b)\S*\s*(a|à|-|até)\s*(ter|qua|qui|sex|s[aá]b|dom)/.test(x);
  const dias = /7\s*dias|todos os dias|7\/7/.test(x) ? [1, 2, 3, 4, 5, 6, 7] : intervalo ? Array.from({ length: ditos[1]! - ditos[0]! + 1 }, (_, i) => ditos[0]! + i) : ditos.length ? ditos : [...DIAS_UTEIS];
  if (/24\s*h/.test(x)) return { hora: "00:00", min: 1440, dias };
  const m = /(\d{1,2})(?:[:h](\d{2}))?\s*h?\s*(?:-|–|a|às|as|até)\s*(\d{1,2})(?:[:h](\d{2}))?/.exec(x);
  if (m) {
    const a = Number(m[1]) * 60 + Number(m[2] ?? 0), b = Number(m[3]) * 60 + Number(m[4] ?? 0), d = (b - a + 1440) % 1440;
    if (a < 1440 && b <= 1440 && d >= 30) return { hora: `${String(Math.floor(a / 60)).padStart(2, "0")}:${String(a % 60).padStart(2, "0")}`, min: d, dias };
  }
  return { hora: "08:00", min: 480, dias };
}

const vazio = (servico: Servico, tipo: ItemOrc["tipo"], margem: number): ItemOrc => ({ id: novoId("i"), servico, tipo, nome: "", detalhe: "", incluido: true, piso: null, m2: null, qtd: 1, refs: [], rotina: null, min: null, custo: null, preco: null, margem });
export function linhaLivre(servico: Servico, margem: number): ItemOrc { return { ...vazio(servico, "livre", margem), nome: "" }; }
export function postoNovo(margem: number, nome = "Receção"): ItemOrc { return { ...vazio("concierge", "posto", margem), nome, rotina: { freq: "diaria", dias: DIAS_UTEIS, hora: "08:00" }, min: 480, almoco: true, feriados: false }; }
export function areaNova(margem: number, rotina: RotinaItem | null): ItemOrc { return { ...vazio("limpeza", "area", margem), rotina: rotina ?? { freq: "diaria", dias: DIAS_UTEIS, hora: "07:00" } }; }

/** As linhas de um serviço, pelo que se viu no edifício. */
export function itensDoLevantamento(s: Servico, l: Levantado | null, margem: number): ItemOrc[] {
  if (s === "limpeza") {
    return (l?.areas ?? []).map((a) => ({ ...vazio(s, "area", margem), nome: a.nome, piso: a.piso, m2: a.m2, refs: [{ id: a.id, nome: a.nome, ativo: a.ativo }], rotina: { freq: "diaria" as const, dias: DIAS_UTEIS, hora: "07:00" } }));
  }
  if (s === "manutencao") {
    const grupos = new Map<string, ItemOrc>();
    for (const e of l?.equipamentos ?? []) {
      const nome = nomeDoGrupo(e), ref: Referencia = { id: e.id, nome: e.nome, ativo: e.id }, g = grupos.get(nome);
      if (g) { g.refs.push(ref); g.qtd++; continue; }
      const rapido = SO_VERIFICAR.test(nome);
      grupos.set(nome, { ...vazio(s, "ativo", margem), nome, refs: [ref], rotina: { freq: rapido ? "anual" : "trimestral", dias: [], hora: "09:00" }, min: rapido ? 10 : 60 });
    }
    return [...grupos.values()].sort((a, b) => b.qtd - a.qtd || a.nome.localeCompare(b.nome, "pt"));
  }
  // dois postos iguais, no mesmo horário, são uma linha com duas pessoas
  const postos: ItemOrc[] = [];
  for (const p of l?.postos ?? []) {
    const h = horarioDoPosto(p.horario), nome = p.nome.replace(/\s+\d+$/, ""), rotina: RotinaItem = { freq: "diaria", dias: h.dias, hora: h.hora }, qtd = Math.max(1, p.pessoas_por_turno ?? 1), ref: Referencia = { id: p.id, nome: p.nome, ativo: p.id };
    const g = postos.find((x) => x.nome === nome && x.min === h.min && mesmaRotina(x.rotina, rotina));
    if (g) { g.refs.push(ref); g.qtd += qtd; } else postos.push({ ...postoNovo(margem, nome), piso: p.piso, qtd, refs: [ref], rotina, min: h.min, feriados: h.dias.length === 7 });
  }
  return postos.length ? postos : [postoNovo(margem)];
}

const blocosPara = (servicos: readonly Servico[]): BlocoDocumento[] => [...servicos.map((s) => ({ id: `b-${s}`, tipo: "servico" as const, servico: s })), { id: "b-valor", tipo: "valor" }, { id: "b-cond", tipo: "condicoes" }];
/** Cada serviço tem a sua parte no documento, uma só vez; o valor e as condições nunca faltam. */
export function arrumarBlocos(d: DocumentoProposta, servicos: readonly Servico[]): DocumentoProposta {
  const vistos = new Set<string>(), chave = (b: BlocoDocumento) => (b.tipo === "servico" ? `s:${b.servico}` : b.tipo === "texto" ? b.id : b.tipo);
  const fica = d.blocos.filter((b) => { if ((b.tipo === "servico" && !servicos.includes(b.servico)) || vistos.has(chave(b))) return false; vistos.add(chave(b)); return true; });
  const faltam = blocosPara(servicos).filter((b) => !vistos.has(chave(b)));
  // um serviço que entra agora fica a seguir ao último serviço, e não depois das condições
  const novos = faltam.filter((b) => b.tipo === "servico"), i = fica.map((b) => b.tipo).lastIndexOf("servico");
  return { ...d, blocos: [...fica.slice(0, i + 1), ...novos, ...fica.slice(i + 1), ...faltam.filter((b) => b.tipo !== "servico")] };
}

export interface Partida { titulo: string; servicos: readonly Servico[]; /** Um só serviço herda o valor que já estava no negócio. */ valor: number | null; levantado: Levantado | null; precos: Precos; hoje: string; mudar?: Partial<Pick<Orcamento, "data_inicio" | "mensagem">> }
export function orcamentoNovo(p: Partida): Orcamento {
  const servicos = ORDEM_SERVICOS.filter((s) => p.servicos.includes(s));
  const o: Orcamento = {
    v: 1, base: null, servicos, itens: servicos.flatMap((s) => itensDoLevantamento(s, p.levantado, p.precos.margem)), taxas: { ...p.precos.taxas }, ritmo: p.precos.ritmo, descricoes: {},
    titulo: p.titulo, mensagem: "", condicoes: CONDICOES_BASE, periodicidade: "Mensal", data_inicio: diaUtilDaquiA(p.hoje, 15), iva_taxa: 23, duracao_meses: 12, validade_dias: 30,
    documento: { v: 1, precos: "itens", blocos: blocosPara(servicos) }, ...p.mudar,
  };
  return p.valor && servicos.length === 1 ? comPrecoDaPortaria(repartir(o, incluidos(o), p.valor)) : o;
}

/** Mudar uma avença sem proposta anterior: parte-se do que o cliente paga hoje, repartido por todas as linhas. */
export function orcamentoDaAvenca(p: Partida, valor: number): Orcamento {
  const o = orcamentoNovo(p);
  return comPrecoDaPortaria(repartir(o, incluidos(o), valor));
}
/** O que o cliente já paga pela portaria (ou o que viu na proposta anterior) é o preço de partida, e não o de tabela. */
function comPrecoDaPortaria(o: Orcamento): Orcamento {
  const v = o.servicos.includes("concierge") ? resumir(o, incluidos(o, "concierge")).preco : 0;
  return v > 0 ? { ...o, portaria: { motivo: "", ...o.portaria, proposto: v, fator: undefined, sobre: null } } : o;
}
/** Sem levantamento: cada serviço começa com uma linha para escrever o preço. Na portaria escolhe-se o primeiro turno: `estreia` tira o que vinha de exemplo. */
export function orcamentoLivre(o: Orcamento, margem: number, estreia = !o.livre): Orcamento {
  const exemplo = (i: ItemOrc) => i.tipo === "posto" && !i.refs.length && i.nome === "Receção" && i.min === 480 && i.rotina?.hora === "08:00", dela = o.itens.filter((i) => i.servico === "concierge"), itens = estreia && dela.length === 1 && exemplo(dela[0]!) ? o.itens.filter((i) => i !== dela[0]) : o.itens;
  const faltam = o.servicos.filter((s) => s !== "concierge" && !o.itens.some((i) => i.servico === s));
  return { ...o, livre: true, itens: [...itens, ...faltam.map((s): ItemOrc => ({ ...linhaLivre(s, margem), nome: s === "limpeza" ? "Limpeza" : "Manutenção", rotina: s === "limpeza" ? { freq: "diaria", dias: DIAS_UTEIS, hora: "07:00" } : { freq: "mensal", dias: [], hora: "09:00" } }))] };
}

/** Junta ou tira um serviço. As linhas de um serviço que sai ficam guardadas, para o caso de voltar. */
export function trocarServico(o: Orcamento, s: Servico, l: Levantado | null, margem: number): Orcamento {
  const sai = o.servicos.includes(s), servicos = sai ? o.servicos.filter((x) => x !== s) : ORDEM_SERVICOS.filter((x) => x === s || o.servicos.includes(x));
  const itens = sai || o.itens.some((i) => i.servico === s) ? o.itens : [...o.itens, ...itensDoLevantamento(s, l, margem)];
  return { ...o, servicos, itens, documento: arrumarBlocos(o.documento, servicos) };
}

/** O levantamento pode ter mudado desde a última vez: entram as áreas e os equipamentos novos e saem os que já não existem. */
export function acertarLevantamento(o: Orcamento, l: Levantado | null, margem: number): { o: Orcamento; entraram: number; sairam: number } {
  if (!l) return { o, entraram: 0, sairam: 0 };
  const areas = new Map(l.areas.map((a) => [a.id, a])), porAtivo = new Map(l.areas.flatMap((a) => (a.ativo ? [[a.ativo, a] as const] : []))), vivos = new Set([...l.equipamentos, ...l.postos].map((x) => x.id));
  let sairam = 0, entraram = 0;
  const itens: ItemOrc[] = [], usadas = new Set<string>();
  for (const i of o.itens) {
    const r = i.refs[0];
    if (i.tipo === "livre" || (!r && i.tipo !== "area")) { itens.push(i); continue; }
    if (i.tipo === "area") {
      // uma área que veio de uma proposta antiga (ou escrita à mão) reconhece-se pelo ativo ou pelo nome
      const a = r ? areas.get(r.id) ?? porAtivo.get(r.id) : l.areas.find((x) => x.nome === i.nome && !usadas.has(x.id));
      if (a) usadas.add(a.id);
      if (!a) { if (r) sairam++; else itens.push(i); }
      else itens.push(r && r.id === a.id && a.m2 === i.m2 && a.ativo === r.ativo ? i : { ...i, m2: a.m2 ?? i.m2, piso: a.piso, refs: [{ id: a.id, nome: a.nome, ativo: a.ativo }] });
      continue;
    }
    const refs = i.refs.filter((r) => vivos.has(r.id)), foram = i.refs.length - refs.length;
    sairam += foram;
    if (refs.length) itens.push(foram ? { ...i, refs, qtd: Math.max(1, i.tipo === "ativo" ? refs.filter((r) => !r.fora).length : i.qtd - foram) } : i);
  }
  const ha = new Set(itens.flatMap((i) => i.refs.map((r) => r.id)));
  for (const s of ORDEM_SERVICOS) {
    // um serviço que nunca esteve neste orçamento não ganha linhas por aqui
    if (!o.servicos.includes(s) && !o.itens.some((i) => i.servico === s)) continue;
    const comum = rotinaComum(itens.filter((i) => i.servico === s && i.incluido));
    for (const n of itensDoLevantamento(s, l, margem)) {
      const novas = n.refs.filter((r) => !ha.has(r.id));
      if (!novas.length) continue;
      entraram += novas.length;
      const igual = n.tipo === "ativo" ? itens.findIndex((i) => i.servico === s && i.tipo === "ativo" && i.nome === n.nome) : -1;
      if (igual >= 0) { const i = itens[igual]!, refs = [...i.refs, ...novas]; itens[igual] = { ...i, refs, qtd: refs.filter((r) => !r.fora).length }; }
      else itens.push({ ...n, refs: novas, qtd: n.tipo === "ativo" ? novas.length : Math.max(1, Math.round((n.qtd * novas.length) / n.refs.length)), rotina: s === "limpeza" ? comum ?? n.rotina : n.rotina });
    }
  }
  return entraram || sairam || itens.some((i, k) => i !== o.itens[k]) ? { o: { ...o, itens }, entraram, sairam } : { o, entraram, sairam };
}

/** Uma proposta feita noutro computador, ou antes disto existir: os preços ficam os que o cliente viu, os custos voltam a contar-se. */
export function orcamentoDaPropostaAnterior(p: { linhas: LinhaProposta[]; periodicidade: Periodicidade; data_inicio: string; iva_taxa: number; duracao_meses: number; mensagem: string | null; condicoes: string; titulo?: string; documento?: DocumentoProposta | null }, d: Partida): Orcamento {
  const linhas = Array.isArray(p.linhas) ? p.linhas : [], servicos = ORDEM_SERVICOS.filter((s) => linhas.some((l) => l.servico === s));
  let o = orcamentoNovo({ ...d, servicos, valor: null });
  o = { ...o, titulo: p.titulo || d.titulo, periodicidade: p.periodicidade, iva_taxa: Number(p.iva_taxa), duracao_meses: p.duracao_meses, condicoes: p.condicoes, mensagem: p.mensagem ?? "", data_inicio: p.data_inicio > d.hoje ? p.data_inicio : o.data_inicio, descricoes: Object.fromEntries(linhas.filter((l) => l.descricao).map((l) => [l.servico, l.descricao])), documento: p.documento?.blocos ? arrumarBlocos(p.documento, servicos) : o.documento, ...d.mudar };
  for (const l of linhas) {
    if (l.itens?.length) o = { ...o, itens: [...o.itens.filter((i) => i.servico !== l.servico), ...l.itens.map((x) => itemDoPublico(l.servico, x, d.precos.margem))] };
    if (!incluidos(o, l.servico).length) o = { ...o, itens: [...o.itens, { ...linhaLivre(l.servico, d.precos.margem), nome: "Serviço" }] };
    const meus = incluidos(o, l.servico);
    // com o valor de cada linha à vista já está certo; sem ele, reparte-se o do serviço
    if (!l.itens?.length || l.itens.some((x) => x.valor == null)) o = repartir(o, meus, Number(l.valor));
  }
  return { ...comPrecoDaPortaria(o), ...d.mudar };
}
function itemDoPublico(s: Servico, x: ItemProposta, margem: number): ItemOrc {
  const tipo: ItemOrc["tipo"] = s === "limpeza" && x.m2 != null ? "area" : s === "manutencao" && x.freq ? "ativo" : s === "concierge" && x.freq ? "posto" : "livre", qtd = Math.max(1, x.qtd || 1);
  const { resto, ...ditos } = tipo === "posto" ? lerDitos(x.detalhe) : { resto: x.detalhe ?? "" };
  return { ...vazio(s, tipo, margem), ...ditos, nome: x.nome, detalhe: resto, m2: x.m2 ?? null, qtd, refs: x.ativos.map((a) => ({ id: a, ativo: a, nome: x.nome })), rotina: x.freq ? { freq: x.freq, dias: x.dias ?? [], hora: x.hora ?? "08:00" } : null, min: x.min == null ? null : tipo === "ativo" ? Math.max(1, Math.round(x.min / qtd)) : x.min, preco: x.valor == null ? null : Number(x.valor) };
}

// ---------------------------------------------------------------------------------------------------------------- o que o cliente vê
export const plural = (n: number, um: string, varios: string) => `${n.toLocaleString("pt-PT")} ${n === 1 ? um : varios}`;
export const somaHora = (h: string, min: number) => { const t = (Number(h.slice(0, 2)) * 60 + Number(h.slice(3, 5)) + min) % 1440; return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`; };
/** «Todos os dias úteis», «3 vezes por semana (seg, qua e sex)», «De 3 em 3 meses». */
export function textoFrequencia(f: Frequencia, dias: readonly number[]): string {
  const n = new Set(dias).size, quais = n ? ` (${descreverDias(dias)})` : "";
  if (f === "diaria" && (n === 0 || (n === 5 && !dias.includes(6) && !dias.includes(7)))) return "Todos os dias úteis";
  if (usaDiasDaSemana(f) && f !== "quinzenal") return n === 7 ? "Todos os dias" : n <= 1 ? `Uma vez por semana${quais}` : `${n} vezes por semana${quais}`;
  return `${FREQUENCIAS.find((x) => x.id === f)?.nome ?? f}${f === "quinzenal" ? quais : ""}`;
}
/** «Todos os dias úteis, às 07:00»; num posto, «Todos os dias úteis, das 08:00 às 16:00». */
export function textoRotina(i: Pick<ItemProposta, "freq" | "dias" | "hora" | "min">, posto = false): string {
  if (!i.freq) return "";
  const quando = textoFrequencia(i.freq, i.dias);
  if (posto && i.min === 1440) return `${quando}, 24 horas`;
  if (posto && i.min && i.hora) return `${quando}, das ${i.hora.slice(0, 5)} às ${somaHora(i.hora, i.min)}`;
  // a manutenção combina-se: ao cliente diz-se de quanto em quanto tempo, e a hora só quando é todos os dias ou todas as semanas
  return usaDiasDaSemana(i.freq) && i.hora ? `${quando}, às ${i.hora.slice(0, 5)}` : quando;
}
export const rotinaPublica = (o: Orcamento, i: ItemOrc): Pick<ItemProposta, "freq" | "dias" | "hora" | "min"> => ({ freq: i.rotina?.freq ?? null, dias: i.rotina?.dias ?? [], hora: i.rotina?.hora ?? null, min: i.rotina ? minutosDaLinha(o, i) : null });

export function descricaoAutomatica(o: Orcamento, s: Servico): string {
  const l = incluidos(o, s), comum = rotinaComum(l.filter((i) => i.rotina)), quando = comum && l.every((i) => !i.rotina || mesmaRotina(i.rotina, comum)) ? `. ${textoRotina({ ...comum, min: null })}` : "";
  if (s === "limpeza") { const as = l.filter((i) => i.tipo === "area"), m2 = as.reduce((t, i) => t + (i.m2 ?? 0), 0); return as.length ? `Limpeza de ${plural(as.length, "área", "áreas")}${m2 ? `, ${metros(m2)}` : ""}${quando}` : ""; }
  if (s === "manutencao") { const n = l.filter((i) => i.tipo === "ativo").reduce((t, i) => t + i.qtd, 0); return n ? `Manutenção preventiva de ${plural(n, "equipamento", "equipamentos")}` : ""; }
  const n = l.filter((i) => i.tipo === "posto").reduce((t, i) => t + i.qtd, 0); return n ? `${plural(n, "posto", "postos")} de atendimento` : "";
}
export const descricaoDe = (o: Orcamento, s: Servico): string => (o.descricoes[s] ?? descricaoAutomatica(o, s)).trim().slice(0, 500);

export function itemPublico(o: Orcamento, i: ItemOrc, precos: DocumentoProposta["precos"]): ItemProposta {
  return { nome: i.nome.trim(), detalhe: [...ditosDoPosto(i), i.detalhe.trim() || i.piso || ""].filter(Boolean).join(". ").slice(0, 500), qtd: i.qtd, m2: i.tipo === "area" ? i.m2 : null, valor: precos === "itens" ? precoDe(o, i) ?? 0 : null, ...rotinaPublica(o, i), ativos: i.refs.filter((r) => r.ativo && !r.fora).map((r) => r.ativo!) };
}
export function linhasPublicas(o: Orcamento, precos: DocumentoProposta["precos"] = o.documento.precos): LinhaProposta[] {
  return o.servicos.map((s) => { const l = incluidos(o, s); return { servico: s, descricao: descricaoDe(o, s), valor: resumir(o, l).preco, itens: l.map((i) => itemPublico(o, i, precos)) }; });
}

/** O que a equipa vai fazer e levar, para a agenda. Nunca leva custos. */
export interface TrabalhoUnico { equipas: { nome: string; servico: Servico; pessoas: number; min: number; dias: number; hora: string }[]; fds: boolean; leva: { nome: string; qtd: number; unidade: string; tipo: TipoMaterial }[] }
export interface DadosProposta { trabalho?: TrabalhoUnico; linhas: LinhaProposta[]; documento?: DocumentoProposta; titulo?: string; periodicidade: Periodicidade; data_inicio: string; iva_taxa: number; duracao_meses: number; validade_dias: number; mensagem: string; condicoes: string }
/** O que se envia. Os valores das linhas vão sempre (a base confere a soma e tira-os se a proposta só mostra os totais). `simples`: numa base que ainda não guarda as linhas. */
export function paraBase(o: Orcamento, simples = false): DadosProposta {
  const geral = { periodicidade: o.periodicidade, data_inicio: o.data_inicio, iva_taxa: o.iva_taxa, duracao_meses: o.duracao_meses, validade_dias: o.validade_dias, mensagem: o.mensagem.trim(), condicoes: o.condicoes.trim() };
  const linhas = linhasPublicas(o, "itens");
  if (simples) return { ...geral, linhas: linhas.map(({ servico, descricao, valor }) => ({ servico, descricao, valor })) };
  const blocos = arrumarBlocos(o.documento, o.servicos).blocos.filter((b) => b.tipo !== "texto" || b.titulo.trim() || b.texto.trim());
  return { ...geral, titulo: o.titulo.trim(), linhas, documento: { ...o.documento, blocos } };
}

export type Passo = "edificio" | Servico | "equipa" | "material" | "linhas" | "documento" | "ver";
/** O primeiro problema, e em que passo se resolve. */
export function problema(o: Orcamento, hoje: string): { passo: Passo; texto: string; item?: string } | null {
  if (!o.servicos.length) return { passo: "edificio", texto: "Escolhe pelo menos um serviço." };
  for (const s of o.servicos) {
    const l = incluidos(o, s);
    if (!l.length) return { passo: s, texto: s === "limpeza" ? "Escolhe as áreas a limpar." : s === "manutencao" ? "Escolhe os equipamentos a cuidar." : "Falta pelo menos um posto." };
    if (l.length > 200) return { passo: s, texto: "São mais de 200 linhas num serviço. Junta as que são iguais." };
    for (const i of l) {
      const onde = { passo: s, item: i.id };
      if (!i.nome.trim()) return { ...onde, texto: "Há uma linha sem nome." };
      if (i.rotina && usaDiasDaSemana(i.rotina.freq) && !i.rotina.dias.length) return { ...onde, texto: `Em que dias se faz «${i.nome}»?` };
      const p = precoDe(o, i);
      if (p == null) return i.tipo === "area" && !i.m2 && i.min == null ? { ...onde, texto: `Faltam os m² de «${i.nome}».` } : !o.taxas[s] && i.custo == null && i.rotina ? { ...onde, texto: "Falta o custo de uma hora de trabalho." } : { ...onde, texto: `Falta o valor de «${i.nome}».` };
      if (p < 0 || p > 1_000_000) return { ...onde, texto: `Confirma o valor de «${i.nome}».` };
    }
    const t = resumir(o, l).preco;
    if (t <= 0) return { passo: s, texto: "Este serviço está a zero." };
    if (t > 1_000_000) return { passo: s, texto: "Há um valor demasiado alto. Confirma os números." };
  }
  if (!o.data_inicio) return { passo: "linhas", texto: "Escolhe a data de início." };
  if (o.data_inicio < hoje) return { passo: "linhas", texto: "A data de início já passou." };
  if (!Number.isInteger(o.duracao_meses) || o.duracao_meses < 1 || o.duracao_meses > 60) return { passo: "linhas", texto: "A duração vai de 1 a 60 meses." };
  if (!Number.isInteger(o.validade_dias) || o.validade_dias < 1 || o.validade_dias > 180) return { passo: "linhas", texto: "A validade vai de 1 a 180 dias." };
  if (!o.titulo.trim()) return { passo: "documento", texto: "Falta o título da proposta." };
  if (!o.condicoes.trim()) return { passo: "documento", texto: "Faltam as condições." };
  return null;
}

/** Um rascunho guardado que se consiga ler; senão começa-se de novo. */
export function lerRascunho(d: unknown): Orcamento | null {
  const o = d as Partial<Orcamento> | null;
  return o && o.v === 1 && Array.isArray(o.itens) && Array.isArray(o.servicos) && Array.isArray(o.documento?.blocos) && typeof o.condicoes === "string" ? (o as Orcamento) : null;
}
