// 11/12 (análise da gestora de obra ao 1.º plano gerado da obra 1048, Tiago Bandarra; «Notas - Plano wc Tiago Bandarra.docx» e o Excel
// do plano com as horas dela). O que a gestora corrigiu nas tarefas da casa de banho passa a ser a regra do plano gerado
// (preparacaoObra.ts: planoDoOrcamento). Só os planos novos: os que já existem não mudam.
//  · As horas das microtarefas que ela mudou (a delimitação e as proteções a meia hora, as paredes a 8 h, o revestimento a 10 h…).
//  · O que estava repetido ou fora do sítio sai: a base de duche já montada na sua tarefa, a impermeabilização e a regularização do
//    pavimento (o pavimento regulariza-se com o revestimento), os tetos falsos, as sancas e os rodapés na pintura.
//  · O teto falso tinha as microtarefas da eletricidade (os focos LED casavam com a regra da eletricidade): passa à lista dela.
//  · A ordem: a base de duche antes do revestimento; a tubagem da coluna de duche e o registo fotográfico na canalização (antes de fechar
//    os roços); a estrutura da sanita suspensa também (antes do revestimento).
//  · Depois, os rendimentos (rendimentos.ts) dão as horas pela medida, onde a divisão (ou a linha do orçamento em m²) a diz.
// Cada tarefa que muda diz porquê (Tarefa.licoes), com a origem «análise da gestora de obra, 11 de dezembro».
import type { Estado, Negocio, Plano, Tarefa } from "./motor";
import type { Micro } from "./microtarefas";
import { listaMicro } from "./microtarefas";
import { tiposDaTarefa } from "./aprendizagemPlano";
import { A_CONFIRMAR, ORIGEM_GESTORA, aplicarRendimentosNaLista, divisaoDaTarefa, medidasDoNegocio, tipoDaDivisao, type MedidaRendimento, type MedidasDivisao, type QuemFaz, type ValorRendimento } from "./rendimentos";

const sem = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
const r2 = (n: number) => Math.round(n * 100) / 100;

/** As correções são da Mudelar (a gestora é dela): valem na app, com o Catálogo de uma empresa lido (carregarCatalogo.ts liga-as). O
 *  protótipo sem empresa e os testes ficam com o plano de sempre, salvo quando as ligam. */
let ligada = false;
export const definirAnaliseGestora = (on: boolean): void => { ligada = on; };
export const analiseGestoraLigada = (): boolean => ligada;

/** A tarefa é da casa de banho: o nome di-lo, ou as divisões dela são só casas de banho. */
const WC = /casa de banho|\bwc\b|sanita|base de duche|lavatorio|bide|banheira|resguardo|coluna de duche|toalheiro|ventax|mobiliario wc/;
export function tarefaDaCasaDeBanho(t: Tarefa, p?: Plano, obraSoWc = false): boolean {
  if (WC.test(sem(`${t.nome} ${t.nomeObra ?? ""}`))) return true;
  const T = tiposDaTarefa(t, p);
  // 11/12 (negócio de teste 1593): numa obra só de casa de banho, as tarefas sem divisão no nome («Demolição e entulho») são dela
  if (!T.length) return obraSoWc;
  return T.every((x) => x === "casa de banho");
}
/** A obra é só uma (ou mais) casa de banho: todas as divisões do negócio o são. */
export const obraSoDeCasaDeBanho = (M: readonly MedidasDivisao[]) => M.length > 0 && M.every((m) => m.tipo === "casa de banho");

/* ------------------------------------------------------------------ as regras */
type Mudanca = { re: RegExp; h?: number; tirar?: true; nota?: string };
interface Regra {
  /** o nome da tarefa (sem acentos) */ tarefa: RegExp;
  /** não casa com estas */ fora?: RegExp;
  /** só nas tarefas da casa de banho */ soWc?: boolean;
  /** as horas das que ficam e as que saem */ micro?: Mudanca[];
  /** a lista inteira (quando a que vinha era de outro trabalho); sem horas, ficam as da tarefa */ lista?: { n: string; h?: number }[];
  /** só quando o plano tem uma tarefa com este nome */ seHouver?: RegExp;
  o: string;
}
/** A base de duche ou a banheira tem a sua tarefa (a instalação). */
const BASE = /base de duche|banheira/;

export const REGRAS_GESTORA: Regra[] = [
  { tarefa: /demol|remoc/, soWc: true, o: "Demolição: delimitação e proteções a meia hora; revestimentos 3 h, paredes 8 h, transporte 3 h",
    micro: [{ re: /^delimitacao/, h: 0.5 }, { re: /^protecao do pavimento/, h: 0.5 }, { re: /^protecao de paredes/, h: 0.5 }, { re: /^protecao de instalacoes/, h: 0.5 },
      { re: /^remocao de revestimentos e pavimentos/, h: 3 }, { re: /^demolicao de paredes/, h: 8 }, { re: /^transporte interno/, h: 3 }] },
  { tarefa: /canaliz/, soWc: true, o: "Canalização: levantamento e marcação em meia hora",
    micro: [{ re: /^levantamento e marcacao/, h: 0.5 }] },
  { tarefa: /eletric/, fora: /teto|tecto|pladur|ventax/, soWc: true, o: "Eletricidade: as horas de cada passo (não tinham)",
    micro: [{ re: /^marcar caixas/, h: 0.5 }, { re: /^passar os tubos/, h: 2 }, { re: /^ligar as tomadas/, h: 1 }, { re: /^testar o circuito/, h: 0.5 }] },
  { tarefa: /teto falso|tecto falso|pladur/, fora: /pintur/, o: "Teto falso: a lista do teto falso (tinha a da eletricidade) para 5 m²",
    lista: [{ n: "Levantamento e planeamento da instalação", h: 1 }, { n: "Corte e fixação da estrutura", h: 2.5 }, { n: "Lançamento e ligação dos condutores", h: 0.5 },
      { n: "Montagem das placas", h: 1 }, { n: "Regularização das juntas e barramento total", h: 2 }, { n: "Lixar o excesso, rever as juntas e finalizar (preparar para pintar)", h: 2 }] },
  { tarefa: /revest/, soWc: true, o: "Revestimento: seleção dos materiais 1,5 h, paredes 10 h, pavimento 4 h",
    micro: [{ re: /^selecao e preparacao dos materiais/, h: 1.5 }, { re: /^colocacao de revestimentos em paredes/, h: 10 }, { re: /^colocacao de revestimentos em pavimentos/, h: 4 }] },
  { tarefa: /pintura de teto|pintura do teto/, o: "Pintura do teto de 5 m²: preparação 1 h, duas demãos 3 h, limpeza 0,5 h",
    micro: [{ re: /^preparacao e protecao/, h: 1 }, { re: /^duas demaos/, h: 3 }, { re: /^limpeza/, h: 0.5 }] },
  { tarefa: /pintura e estuque/, o: "Pintura e estuque: sem tetos falsos, sancas nem rodapés (são de outras tarefas)",
    micro: [{ re: /^instalacao de tetos falsos/, tirar: true }, { re: /^montagem de sancas/, tirar: true }, { re: /^instalacao de rodapes/, tirar: true }] },
  { tarefa: /pintura e estuque/, soWc: true, o: "Pintura e estuque da casa de banho: tetos e paredes 8 h, acabamentos 1,5 h",
    micro: [{ re: /^pintura de tetos e paredes/, h: 8 }, { re: /^acabamentos e inspecao final/, h: 1.5 }] },
  { tarefa: /regulariz|reboco/, soWc: true, o: "Regularização e rebocos: preparação 0,5 h, paredes 3 h; o pavimento regulariza-se no revestimento",
    micro: [{ re: /^preparacao das superficies/, h: 0.5 }, { re: /^regularizacao das paredes/, h: 3 }, { re: /^regularizacao dos pavimentos/, tirar: true },
      { re: /^impermeabilizacao/, tirar: true, nota: A_CONFIRMAR }] },
  { tarefa: /montag/, soWc: true, seHouver: BASE, o: "Montagem das louças: a base de duche já está montada na sua tarefa",
    micro: [{ re: /^montagem da base de duche ou banheira/, tirar: true }] },
  { tarefa: /./, fora: BASE, soWc: true, seHouver: BASE, o: "A base de duche já está assente na sua tarefa",
    micro: [{ re: /^assentar a base de duche/, tirar: true }] },
  { tarefa: /./, fora: /suspens|canaliz/, soWc: true, o: "A estrutura da sanita suspensa faz-se na canalização, antes do revestimento",
    micro: [{ re: /^montar a estrutura e a sanita suspensa/, tirar: true }] },
  { tarefa: /coluna de duche/, o: "Coluna de duche: os pontos de água e os tubos fazem-se na canalização, antes do revestimento",
    lista: [{ n: "Montar a coluna de duche nos pontos de água já feitos" }] },
];

/** O que entra na canalização da casa de banho (antes de fechar os roços e antes do revestimento). */
const NA_CANALIZACAO: { n: string; h?: number; seHouver?: RegExp }[] = [
  { n: "Marcar os pontos de água da coluna de duche às alturas do desenho", h: 0.25, seHouver: /coluna de duche/ },
  { n: "Montar a estrutura da sanita suspensa", seHouver: /suspens/ },
  { n: "Fotografar os tubos à vista antes de fechar os roços", h: 0.25 },
];

/** A fase de uma tarefa do plano gerado: a instalação da base de duche ou da banheira vai para os revestimentos (antes deles: o ofício
 *  da canalização vem antes do do revestimento na mesma fase). null: a de sempre. */
export function faseDaGestora(nome: string): number | null {
  const n = sem(nome);
  return /^instalacao de (base de duche|banheira)/.test(n) || (/base de duche|banheira/.test(n) && !/modelo|montag|torneir|resguardo|coluna/.test(n)) ? 3 : null;
}

/* ------------------------------------------------------------------ aplicar */
const nomeDe = (t: Tarefa) => sem(`${t.nome} ${t.nomeObra ?? ""}`);
const curto = (t: Tarefa) => sem(t.nome.split(" · ").slice(-1)[0] ?? t.nome);

/** As correções da gestora numa lista (muda-a no sítio). Devolve o que disse. */
export function corrigirLista(t: Tarefa, lista: Micro[], p: Plano, obraSoWc = false): { L: Micro[]; ditas: string[] } {
  const wc = tarefaDaCasaDeBanho(t, p, obraSoWc);
  const nomes = p.tasks.map((x) => sem(`${x.nome} ${x.nomeObra ?? ""}`));
  const tem = (re: RegExp) => nomes.some((n) => re.test(n));
  const n = nomeDe(t), c = curto(t);
  let L = lista, livre = Math.max(-1, ...lista.map((m) => m.id)) + 1;
  const ditas: string[] = [];
  for (const r of REGRAS_GESTORA) {
    if (!(r.tarefa.test(c) || r.tarefa.test(n)) || (r.fora && (r.fora.test(c) || r.fora.test(n)))) continue;
    if (r.soWc && !wc) continue;
    if (r.seHouver && !nomes.some((x) => x !== n && r.seHouver!.test(x))) continue;
    const antes = JSON.stringify(L);
    if (r.lista) {
      const ja = L.map((m) => sem(m.n)).join("|"), quer = r.lista.map((x) => sem(x.n)).join("|");
      if (ja !== quer) L = r.lista.map((x, k) => ({ id: L[k]?.id ?? livre++, n: x.n, ...(x.h != null ? { h: x.h } : {}) }));
    }
    for (const m of r.micro ?? []) {
      if (m.tirar) { L = L.filter((x) => !m.re.test(sem(x.n))); continue; }
      L = L.map((x) => (m.re.test(sem(x.n)) && x.h !== m.h ? { ...x, ...(x.h != null && x.hBase == null ? { hBase: x.h } : {}), h: m.h } : x));
    }
    if (JSON.stringify(L) !== antes) ditas.push(r.o);
  }
  // a canalização da casa de banho recebe a tubagem da coluna, a estrutura da sanita suspensa e o registo fotográfico
  if (wc && /canaliz/.test(c) && !/gas/.test(c)) {
    const novas = NA_CANALIZACAO.filter((x) => (!x.seHouver || tem(x.seHouver)) && !L.some((m) => sem(m.n) === sem(x.n)));
    if (novas.length) {
      // antes do fecho dos rasgos (o registo fotográfico tem de ser com os tubos à vista)
      const k = L.findIndex((m) => /^fecho|^fechar/.test(sem(m.n)));
      const ins: Micro[] = novas.map((x) => ({ id: livre++, n: x.n, ...(x.h != null ? { h: x.h } : {}) }));
      L = k >= 0 ? [...L.slice(0, k), ...ins, ...L.slice(k)] : [...L, ...ins];
      ditas.push(`Canalização: ${novas.map((x) => x.n.toLowerCase()).join("; ")}`);
    }
  }
  return { L, ditas };
}

/** A medida de uma tarefa cujo serviço se vende em m² (o teto falso, a pintura do teto): a quantidade do orçamento (repartida pelas tarefas
 *  do mesmo serviço). null: o serviço não é em m². */
export function medidaDaLinha(d: Pick<Negocio, "orc">, S: Pick<Estado, "svc">, t: Tarefa, p: Plano): number | null {
  const sid = t.svcs[0];
  const s = sid ? S.svc[sid] : undefined;
  if (!s || !/m²|m2/i.test(s.un ?? "")) return null;
  const q = (d.orc?.linhas ?? []).reduce((a, l) => a + (l.t === "svc" && l.sid === sid && l.q > 0 ? l.q : 0), 0);
  const n = p.tasks.filter((x) => x.svcs[0] === sid).length || 1;
  return q > 0 ? r2(q / n) : null;
}

/** As medidas que um serviço vendido em m² mede, pelo nome: o teto; as paredes (e o revestimento); o chão. */
export function medidasDoServico(nome: string): Set<MedidaRendimento> {
  const x = nome.toLocaleLowerCase("pt-PT").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const out = new Set<MedidaRendimento>();
  if (/\bteto|\btecto/.test(x)) out.add("teto");
  if (/parede|revestimento|azulejo/.test(x)) { out.add("paredes"); out.add("revestimento"); }
  if (/pavimento|\bpiso|\bchao|betonilha/.test(x)) out.add("chao");
  return out;
}

/** A divisão (com as medidas) para os rendimentos de uma tarefa: as da planta; a quantidade da linha em m² entra só na medida que o
 *  serviço mede (11/12, teste no testarh: a linha da demolição, em m² de chão, dava a área do chão às paredes; a do revestimento de
 *  parede dava as paredes ao pavimento). O teto usa sempre a linha (o contrato diz a área do teto falso). */
export function divisaoParaRendimento(d: Negocio, S: Pick<Estado, "svc">, t: Tarefa, p: Plano, M: readonly MedidasDivisao[]): MedidasDivisao | null {
  const div = divisaoDaTarefa(t, M);
  const q = medidaDaLinha(d, S, t, p);
  if (q == null) return div;
  const mede = medidasDoServico(`${S.svc[t.svcs[0]]?.n ?? ""} ${t.nome}`);
  if (!mede.size) return div;
  const tipo = div?.tipo ?? (tarefaDaCasaDeBanho(t, p, obraSoDeCasaDeBanho(M)) ? "casa de banho" : tipoDaDivisao(tiposDaTarefa(t, p)[0] ?? ""));
  const b: MedidasDivisao = div ?? { nome: "", tipo, chao: null, paredes: null, revestimento: null };
  return {
    ...b,
    teto: mede.has("teto") ? q : b.teto ?? null,
    chao: b.chao ?? (mede.has("chao") ? q : null),
    paredes: b.paredes ?? (mede.has("paredes") ? q : null),
    revestimento: b.revestimento ?? (mede.has("revestimento") ? q : null),
  };
}

export interface Corrigida { ti: number; h: number; espera: number; ditas: string[] }
/**
 * As correções da gestora e os rendimentos num plano acabado de gerar (muda-o no sítio): cada tarefa que muda fica com a lista
 * (Tarefa.micro, fixa: o Catálogo e o Infraspeak já não a trocam), as horas que as microtarefas somam e as lições. Um serviço vendido
 * em m² sem rendimento nunca desce abaixo das horas do orçamento (a lista da gestora é de uma casa de banho; a linha pode ser da casa toda).
 * Devolve as tarefas mudadas, com as horas e a espera (para os dias).
 */
export function aplicarAnaliseGestora(p: Plano, d: Negocio, S: Estado, L?: readonly ValorRendimento[], quemDe?: (t: Tarefa) => QuemFaz): Corrigida[] {
  let M: MedidasDivisao[] = [];
  try { M = medidasDoNegocio(d); } catch { M = []; }
  const soWc = obraSoDeCasaDeBanho(M);
  const out: Corrigida[] = [];
  p.tasks.forEach((t, ti) => {
    if (t.exec || t.corrige != null) return;
    let lista: Micro[];
    try { lista = (t.micro ?? listaMicro(t, S, p)).map((m) => ({ ...m })); } catch { return; }
    const { L: corr, ditas } = corrigirLista(t, lista, p, soWc);
    let rend: string[] = [];
    const div = divisaoParaRendimento(d, S, t, p, M);
    if (div) { try { rend = aplicarRendimentosNaLista(t, corr, div, quemDe?.(t) ?? { tec: t.tec }, L); } catch { rend = []; } }
    if (!ditas.length && !rend.length) return;
    const soma = r2(corr.reduce((a, m) => a + (m.h ?? 0), 0));
    const espera = corr.reduce((a, m) => Math.max(a, m.dias ?? 0), 0);
    const emM2 = medidaDaLinha(d, S, t, p) != null;
    const h = soma > 0 ? (emM2 && !rend.length ? Math.max(soma, t.h) : soma) : t.h;
    t.micro = corr;
    t.microFixa = true;
    t.h = r2(h);
    t.licoes = [...(t.licoes ?? []), ...ditas.map((x) => `${x} (${ORIGEM_GESTORA})`), ...rend.map((x) => `Rendimento · ${x}`)];
    out.push({ ti, h: t.h, espera, ditas: [...ditas, ...rend] });
  });
  return out;
}
