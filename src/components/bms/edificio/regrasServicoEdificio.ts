// A página de um edifício diz primeiro o que lá se faz: o contrato, os dias, as horas e as pessoas. Regras puras, com testes.
import type { Documento } from "@/lib/bms/arquivo";
import type { Ativo, Servico } from "@/lib/bms/tipos";
import { DIAS_SEMANA, FREQUENCIAS, type Contrato, type Rotina } from "@/lib/bms/tiposOperacao";
import { descreverDias, horaCurta, usaDiasDaSemana } from "../contratos/regrasContratos";

export const ORDEM_SERVICOS: readonly Servico[] = ["limpeza", "manutencao", "concierge"];
const simples = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** Uma linha do horário: as rotinas iguais feitas por várias pessoas («Limpeza (1 de 3)») contam como uma, com três pessoas. */
export interface Turno { chave: string; nome: string; quando: string; pessoas: number; quem: string[]; descricao: string | null; dias: number[]; comeca: string | null; /** As rotinas que esta linha junta. */ rotinas: Rotina[] }
export interface TrabalhoDoServico { servico: Servico; contratos: Contrato[]; turnos: Turno[]; /** Os dias da semana com trabalho certo. */ dias: number[]; empresaId: string | null }

export const semNumero = (nome: string) => nome.replace(/\s*\(\d+ de \d+\)\s*$/, "").trim();
/** «19:00» e 120 min dão «das 19:00 às 21:00»; um turno que passa da meia-noite acaba no dia seguinte. */
export function horario(hora: string, minutos: number): string {
  const [h, m] = hora.split(":").map(Number), fim = (h! * 60 + m! + minutos) % 1440;
  return minutos >= 1440 ? "24 horas" : `das ${horaCurta(hora)} às ${String(Math.floor(fim / 60)).padStart(2, "0")}:${String(fim % 60).padStart(2, "0")}`;
}
/** «Dias úteis», «Todos os dias», «De segunda a sábado», «Terça», «Seg e qui». */
export function diasPorExtenso(dias: readonly number[]): string {
  const d = [...new Set(dias)].sort((a, b) => a - b), nome = (n: number) => DIAS_SEMANA.find((x) => x.id === n)?.nome ?? "";
  if (d.length === 7) return "Todos os dias";
  if (d.length === 1) return nome(d[0]!);
  const seguidos = d.every((x, i) => !i || x === d[i - 1]! + 1);
  if (seguidos && d.length === 5 && d[0] === 1) return "Dias úteis";
  if (seguidos && d.length > 2) return `De ${nome(d[0]!).toLowerCase()} a ${nome(d.at(-1)!).toLowerCase()}`;
  const t = descreverDias(d); return t.charAt(0).toUpperCase() + t.slice(1);
}
const diasDa = (r: Pick<Rotina, "frequencia" | "dias_semana">): number[] => (!usaDiasDaSemana(r.frequencia) ? [] : r.dias_semana?.length ? r.dias_semana : r.frequencia === "diaria" ? [1, 2, 3, 4, 5] : []);
export function quando(r: Pick<Rotina, "frequencia" | "dias_semana" | "hora_inicio" | "duracao_min">): string {
  const dias = diasDa(r), freq = FREQUENCIAS.find((f) => f.id === r.frequencia)?.nome ?? r.frequencia, h = horario(r.hora_inicio, r.duracao_min);
  if (r.frequencia === "diaria" || r.frequencia === "semanal") return `${dias.length ? diasPorExtenso(dias) : freq}, ${h}`;
  return `${freq}${dias.length ? ` (${diasPorExtenso(dias).toLowerCase()})` : ""}, ${h}`;
}

/** O que se leu nos papéis de um contrato que ainda não tem dias marcados (escrito nas notas pela importação da Dropbox). */
export const notaDosPapeis = (c: Pick<Contrato, "notas">): string | null => {
  const l = (c.notas ?? "").split("\n").find((x) => x.startsWith("Nos documentos: "))?.slice(16).trim();
  return l ? l.charAt(0).toUpperCase() + l.slice(1) : null;
};
/** Só se viu numa proposta: falta alguém ver se está mesmo lá. Quem confirmar apaga a frase das notas. */
export const porConfirmar = (a: Pick<Ativo, "notas">) => !!a.notas?.startsWith("Por confirmar no local");

/** De que serviço é um contrato que ainda não tem rotinas: pelo título. Sem uma palavra que o diga, não se adivinha. */
export function servicoDoTitulo(titulo: string): Servico | null {
  const t = simples(titulo);
  return /limpez|lavage|higien/.test(t) ? "limpeza" : /manuten|avac|tecnic/.test(t) ? "manutencao" : /portaria|front ?desk|concierge|rececao|recepcao|vigil/.test(t) ? "concierge" : null;
}

/**
 * O que se faz neste edifício, por serviço. Um contrato sem rotinas só se mostra aqui quando o cliente tem um único edifício: com vários
 * não se sabe de qual é, e isso diz-se na avença do cliente.
 */
type Igual = Pick<Rotina, "nome" | "frequencia" | "dias_semana" | "hora_inicio" | "duracao_min" | "data_inicio">;
const chaveTurno = (r: Igual, hoje: string) => [semNumero(r.nome), r.frequencia, [...diasDa(r)].sort((a, b) => a - b).join(""), r.hora_inicio, r.duracao_min, r.data_inicio > hoje ? r.data_inicio : ""].join("|");
/** Uma rotina e as iguais do mesmo contrato, feitas por outras pessoas. A pedida vem primeiro. */
export const rotinasIguais = (todas: readonly Rotina[], r: Rotina, hoje: string): Rotina[] => [r, ...todas.filter((x) => x.id !== r.id && x.ativa && x.contrato_id === r.contrato_id && x.servico === r.servico && chaveTurno(x, hoje) === chaveTurno(r, hoje))];

export function trabalhoDoEdificio(d: { rotinas: readonly Rotina[]; contratos: readonly Contrato[]; unico: boolean; hoje: string }): { servicos: TrabalhoDoServico[]; outros: Contrato[]; semEdificio: number } {
  const vivas = d.rotinas.filter((r) => r.ativa && (!r.data_fim || r.data_fim >= d.hoje)), ativos = d.contratos.filter((c) => c.estado === "ativo" && (!c.data_fim || c.data_fim >= d.hoje));
  const daqui = new Set(d.rotinas.map((r) => r.contrato_id)), soltos = ativos.filter((c) => !daqui.has(c.id)), mapa = new Map<Servico, TrabalhoDoServico>();
  const de = (s: Servico) => { let t = mapa.get(s); if (!t) { t = { servico: s, contratos: [], turnos: [], dias: [], empresaId: null }; mapa.set(s, t); } return t; };
  for (const r of [...vivas].sort((a, b) => a.hora_inicio.localeCompare(b.hora_inicio) || a.nome.localeCompare(b.nome, "pt", { numeric: true }))) {
    const t = de(r.servico), nome = semNumero(r.nome), dias = [...diasDa(r)].sort((a, b) => a - b), chave = chaveTurno(r, d.hoje);
    const c = d.contratos.find((x) => x.id === r.contrato_id), igual = t.turnos.find((x) => x.chave === chave);
    if (c && !t.contratos.includes(c)) t.contratos.push(c);
    t.empresaId ??= r.empresa_responsavel_id; t.dias = [...new Set([...t.dias, ...dias])].sort((a, b) => a - b);
    if (igual) { igual.pessoas++; igual.rotinas.push(r); if (r.tecnico_nome && !igual.quem.includes(r.tecnico_nome)) igual.quem.push(r.tecnico_nome); igual.descricao ??= r.descricao; }
    else t.turnos.push({ chave, nome, quando: quando(r), pessoas: 1, quem: r.tecnico_nome ? [r.tecnico_nome] : [], descricao: r.descricao, dias, comeca: r.data_inicio > d.hoje ? r.data_inicio : null, rotinas: [r] });
  }
  const outros: Contrato[] = [];
  if (d.unico) for (const c of soltos) { const s = servicoDoTitulo(c.titulo); if (s) de(s).contratos.push(c); else outros.push(c); }
  return { servicos: ORDEM_SERVICOS.flatMap((s) => mapa.get(s) ?? []), outros, semEdificio: d.unico ? 0 : soltos.length };
}

const PALAVRAS_VAZIAS = new Set(["condominio", "edificio", "predio", "rua", "avenida", "lote", "torre", "sito", "lisboa", "portugal", "sede", "loja", "centro", "sociedade", "unipessoal", "lda"]);
/** Os documentos que falam deste edifício. Se o cliente só tem este, são todos; com vários, só os que dizem o nome dele. */
export function documentosDoEdificio(l: readonly Documento[], edificio: { nome: string }, cliente: string, unico: boolean): { daqui: Documento[]; deTodos: number } {
  const peso = (d: Documento) => (d.situacao === "assinado" ? 0 : d.tipo === "contrato" || d.tipo === "adenda" ? 1 : d.tipo === "levantamento" || d.tipo === "plano" || d.tipo === "planta" ? 2 : 3);
  const porOrdem = (x: Documento[]) => x.sort((a, b) => peso(a) - peso(b) || (b.data ?? "").localeCompare(a.data ?? "") || a.titulo.localeCompare(b.titulo, "pt", { numeric: true }));
  if (unico) return { daqui: porOrdem([...l]), deTodos: l.length };
  const doCliente = new Set(simples(cliente).split(/[^a-z0-9]+/)), chaves = simples(edificio.nome).split(/[^a-z0-9]+/).filter((p) => p.length > 3 && !doCliente.has(p) && !PALAVRAS_VAZIAS.has(p));
  // o nome tem de lá estar inteiro: «Parque das Nações» não é «Parque de Moscavide»
  const daqui = chaves.length ? l.filter((d) => { const t = simples([d.titulo, d.descricao, d.caminho].filter(Boolean).join(" ")); return chaves.every((c) => t.includes(c)); }) : [];
  return { daqui: porOrdem(daqui), deTodos: l.length };
}
