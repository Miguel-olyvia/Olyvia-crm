// 11/12 (análise da gestora de obra ao 1.º plano gerado da obra 1048, Tiago Bandarra: «o rendimento depende de quem executa: experiência,
// prática e aptidão»; «cada obra tem particularidades»). Os rendimentos das equipas: em vez de horas fixas por microtarefa, o tempo sai da
// medida da divisão (as plantas do negócio) a dividir pelo rendimento (m² por hora), ou de um tempo médio por divisão.
//  · Os rendimentos são da empresa (ops_rendimentos, migration 20270137700000) e podem ser de um técnico ou de uma equipa (a aptidão de
//    cada um). Lêem-se com o Catálogo (real/rendimentosBase.ts); sem a migration, ficam os da gestora (RENDIMENTOS).
//  · Os valores que ainda ninguém confirmou são os da gestora (tirados da obra 1048), marcados «a confirmar pelos supervisores».
//  · O plano gerado (preparacaoObra.ts: planoDoOrcamento) usa-os nas tarefas de uma só divisão com planta; cada microtarefa guarda de onde
//    veio a hora (Micro.rend) e a tarefa diz o que trouxe (Tarefa.licoes).
//  · Os agentes da Obra Viva (estudioObra/agentes.ts) avisam quando uma tarefa foge muito do rendimento conhecido e a Aprendizagem mede o
//    rendimento real das obras acabadas (os registos do Hoje), por empresa e por técnico.
// Funções puras, sem React.
import type { Negocio, Plano, Tarefa } from "./motor";
import type { Micro } from "./microtarefas";
import { areaChaoM2, areaParedesM2, lerPlanta, peDireitoDoCampo, type Planta } from "./planta";
import { divisoesDoNegocio, fDaDivisao } from "./divisoesNegocio";

export const ORIGEM_GESTORA = "análise da gestora de obra, 11 de dezembro";
export const A_CONFIRMAR = "a confirmar pelos supervisores";

export type TipoRendimento = "demolicaoRevestimento" | "demolicaoPavimento" | "entulhoWc" | "aplicacaoRevestimento" | "aplicacaoPavimento"
  | "tetoFalso" | "pinturaTeto" | "selagens";
/** m²/h: metros quadrados por hora; h5m2: horas para 5 m² (até 6 m² conta como 5); hDivisao: horas por divisão de 4 a 6 m²; hWc: horas
 *  por casa de banho. */
export type UnidadeRendimento = "m2h" | "h5m2" | "hDivisao" | "hWc";
/** A medida da divisão que o rendimento usa: as paredes (pé-direito inteiro), as paredes com revestimento (até à altura do revestimento),
 *  o chão, o teto (= o chão) ou a divisão inteira. */
export type MedidaRendimento = "paredes" | "revestimento" | "chao" | "teto" | "divisao";

export interface DefRendimento {
  tipo: TipoRendimento; nome: string;
  /** a pergunta aos supervisores (o levantamento) */ pergunta: string;
  unidade: UnidadeRendimento; medida: MedidaRendimento;
  /** a tarefa (pelo nome) e as microtarefas que o rendimento dá */ tarefa: RegExp; micro: RegExp;
  /** só nas casas de banho */ soWc?: boolean;
  /** o valor da gestora (obra 1048) e a conta de onde saiu */ gestora: number; conta: string;
}

/** A casa de banho da obra 1048 (planta 1,73 × 1,97 m; pé-direito 2,5 m): o chão, as paredes (menos a porta) e o revestimento do contrato
 *  (15 m²: até ao teto no duche e 1,20 m no resto). Daqui saem os rendimentos da gestora. */
export const WC_1048 = { chao: 3.41, paredes: 17.1, revestimento: 15 } as const;

const r2 = (n: number) => Math.round(n * 100) / 100;

export const RENDIMENTOS: DefRendimento[] = [
  { tipo: "demolicaoRevestimento", nome: "Demolição de revestimento", pergunta: "Demolição de revestimento de parede (picar o azulejo): quantos m² por hora?",
    unidade: "m2h", medida: "paredes", tarefa: /demoli|remo[cç]/i, micro: /demoli[cç][aã]o de paredes/i,
    gestora: r2(WC_1048.paredes / 8), conta: "8 h para as paredes da casa de banho da 1048 (17,1 m²)" },
  { tipo: "demolicaoPavimento", nome: "Demolição de pavimento", pergunta: "Demolição de pavimento (revestimento e betonilha): quantos m² por hora?",
    unidade: "m2h", medida: "chao", tarefa: /demoli|remo[cç]/i, micro: /demoli[cç][aã]o de pisos/i,
    gestora: r2(WC_1048.chao / 4), conta: "4 h para o chão da casa de banho da 1048 (3,41 m²)" },
  { tipo: "entulhoWc", nome: "Entulho e resíduos da casa de banho", pergunta: "Entulho de uma casa de banho de 4 a 6 m² (separar, ensacar e levar ao contentor): quantas horas?",
    unidade: "hDivisao", medida: "divisao", tarefa: /demoli|remo[cç]/i, micro: /recolha|triagem|transporte interno|destino final/i, soWc: true,
    gestora: 7.75, conta: "recolha e triagem 2 h + triagem inicial 0,75 h + transporte interno 3 h + destino final 2 h" },
  { tipo: "aplicacaoRevestimento", nome: "Aplicação de revestimento", pergunta: "Aplicação de revestimento cerâmico em parede: quantos m² por hora?",
    unidade: "m2h", medida: "revestimento", tarefa: /revestimento/i, micro: /coloca[cç][aã]o de revestimentos em paredes/i,
    gestora: r2(WC_1048.revestimento / 10), conta: "10 h para os 15 m² de revestimento da 1048" },
  { tipo: "aplicacaoPavimento", nome: "Aplicação de pavimento", pergunta: "Aplicação de pavimento cerâmico: quantos m² por hora?",
    unidade: "m2h", medida: "chao", tarefa: /revestimento|pavimento/i, micro: /coloca[cç][aã]o de revestimentos em pavimentos/i,
    gestora: r2(WC_1048.chao / 4), conta: "4 h para o chão da casa de banho da 1048 (3,41 m²)" },
  { tipo: "tetoFalso", nome: "Teto falso de 5 m²", pergunta: "Teto falso de 5 m² (estrutura, placas, juntas e barramento total, lixagem): quantas horas?",
    unidade: "h5m2", medida: "teto", tarefa: /teto falso|tecto falso|pladur/i, micro: /estrutura|placas|juntas|barramento|lixa/i,
    gestora: 7.5, conta: "estrutura 2,5 h + placas 1 h + juntas e barramento 2 h + lixar e preparar para pintar 2 h" },
  { tipo: "pinturaTeto", nome: "Pintura do teto de 5 m²", pergunta: "Pintura desse teto de 5 m² (preparar, proteger, duas demãos, limpar): quantas horas?",
    unidade: "h5m2", medida: "teto", tarefa: /pintura de teto|pintura do teto/i, micro: /./,
    gestora: 4.5, conta: "preparação e proteção 1 h + duas demãos 3 h + limpeza 0,5 h" },
  { tipo: "selagens", nome: "Selagens técnicas", pergunta: "Selagens técnicas de uma casa de banho (base de duche, resguardo, sanitários e mobiliário): quantas horas?",
    unidade: "hWc", medida: "divisao", tarefa: /./, micro: /selagens? t[ée]cnicas|selar com silicone/i, soWc: true,
    gestora: 1, conta: "o tempo de hoje («Selagens técnicas e decorativas»: 1 h); a gestora pediu para apurar" },
];
export const defRendimento = (tipo: TipoRendimento): DefRendimento => RENDIMENTOS.find((x) => x.tipo === tipo)!;

export const UNIDADE: Record<UnidadeRendimento, string> = { m2h: "m²/h", h5m2: "h por 5 m²", hDivisao: "h por divisão", hWc: "h por casa de banho" };
const nfmt = (n: number) => n.toLocaleString("pt-PT", { maximumFractionDigits: 2 });
export const textoValor = (v: number, u: UnidadeRendimento) => `${nfmt(v)} ${UNIDADE[u]}`;

/* ------------------------------------------------------------------ os valores da empresa (e de cada técnico ou equipa) */
/** Quem: a empresa, um técnico (o id do RH) ou uma equipa (o id da equipa de obra). */
export type AlvoRendimento = "empresa" | `tec:${string}` | `equipa:${string}`;
export type OrigemRendimento = "gestora" | "supervisor" | "obra";
export interface ValorRendimento {
  tipo: TipoRendimento; alvo: AlvoRendimento; valor: number; origem: OrigemRendimento;
  /** confirmado por quem conhece a equipa (o levantamento); o da gestora fica por confirmar */ confirmado: boolean;
  nota?: string; quem?: string; em?: string;
}

let valores: ValorRendimento[] = [];
let naBase = false;
const ouvintes = new Set<() => void>();
let versao = 0;
export const ouvirRendimentos = (f: () => void): (() => void) => { ouvintes.add(f); return () => { ouvintes.delete(f); }; };
export const versaoRendimentos = () => versao;
/** Os valores lidos da base (ou do levantamento, no protótipo). */
export function definirRendimentos(L: readonly ValorRendimento[] | null, daBase = false): void {
  valores = (L ?? []).filter((x) => x.valor > 0 && RENDIMENTOS.some((d) => d.tipo === x.tipo)).map((x) => ({ ...x }));
  naBase = daBase; versao++;
  for (const f of ouvintes) f();
}
export const rendimentosGuardados = (): ValorRendimento[] => valores.map((x) => ({ ...x }));
export const rendimentosNaBase = () => naBase;

export interface RendimentoUsado { tipo: TipoRendimento; valor: number; de: "tec" | "equipa" | "empresa" | "gestora"; origem: string; confirmado: boolean; quem?: string }
/** O rendimento que vale para uma tarefa: o do técnico; senão o da equipa dele; senão o da empresa; senão o da gestora (a confirmar). */
export function rendimentoPara(tipo: TipoRendimento, tec?: string | null, equipa?: string | null, L: readonly ValorRendimento[] = valores): RendimentoUsado {
  const de = (a: AlvoRendimento) => L.find((x) => x.tipo === tipo && x.alvo === a);
  const t = tec ? de(`tec:${tec}`) : undefined, e = equipa ? de(`equipa:${equipa}`) : undefined, o = de("empresa");
  const x = t ?? e ?? o;
  if (x) return { tipo, valor: x.valor, de: t ? "tec" : e ? "equipa" : "empresa", origem: x.origem === "gestora" ? ORIGEM_GESTORA : x.origem === "supervisor" ? "levantamento dos supervisores" : "obras acabadas", confirmado: x.confirmado, ...(x.quem ? { quem: x.quem } : {}) };
  return { tipo, valor: defRendimento(tipo).gestora, de: "gestora", origem: ORIGEM_GESTORA, confirmado: false };
}

/* ------------------------------------------------------------------ as medidas */
/** `teto`: a área do teto quando a linha do orçamento a diz (o teto falso, a pintura do teto); sem ela, vale o chão. */
export interface MedidasDivisao { nome: string; tipo: string; chao: number | null; paredes: number | null; revestimento: number | null; teto?: number | null }
const norm = (s: string) => s.replace(/\s+/g, " ").trim().toLocaleLowerCase("pt-PT");
const TIPOS = ["casa de banho", "cozinha", "sala", "quarto", "hall", "corredor", "lavandaria", "varanda", "escritório", "garagem"];
export const tipoDaDivisao = (n: string) => { const x = norm(n); return TIPOS.find((t) => x.includes(t)) ?? (/\bwc\b|suite/.test(x) ? "casa de banho" : x); };
function plantaDe(fx: Record<string, string>): Planta | null {
  const p = lerPlanta(fx.retif_planta) ?? lerPlanta(fx.planta);
  if (p) return p;
  try { const e = fx.estudio ? (JSON.parse(fx.estudio) as { antes?: unknown }) : null; return e?.antes ? lerPlanta(JSON.stringify(e.antes)) : null; } catch { return null; }
}
/** A altura do revestimento (m) do campo da visita («1,20 m», «Até ao teto»); null: não se sabe (conta a parede inteira). */
export function alturaRevestimento(v: string | undefined, peDireito: number): number | null {
  const s = norm(v ?? "");
  if (!s) return null;
  if (/teto|tecto|total|inteir/.test(s)) return peDireito;
  const n = peDireitoDoCampo(s);
  return n != null && n > 0 ? Math.min(n > 10 ? n / 100 : n, peDireito) : null;
}
/** As medidas de cada divisão do negócio, pelas plantas: o chão, as paredes (pé-direito inteiro, menos portas e janelas) e as paredes com
 *  revestimento (até à altura do revestimento, se a visita a disser; senão a parede inteira). */
export function medidasDoNegocio(d: Pick<Negocio, "f" | "linha">): MedidasDivisao[] {
  return divisoesDoNegocio(d.f ?? {}, d.linha).map((div) => {
    const fx = fDaDivisao(d.f ?? {}, div), pl = plantaDe(fx);
    const pd = peDireitoDoCampo(fx.diag_pe_direito_m) ?? 2.5;
    const chao = pl ? areaChaoM2(pl.paredes) : null, paredes = pl ? areaParedesM2(pl, pd) : null;
    const alt = alturaRevestimento(fx.diag_altura_revestimento, pd);
    // até à altura do revestimento: a mesma parte das paredes (as portas e as janelas descontam na mesma proporção)
    const revestimento = paredes != null ? (alt != null && alt < pd ? r2(paredes * (alt / pd)) : paredes) : null;
    return { nome: div.nome, tipo: tipoDaDivisao(div.nome), chao, paredes, revestimento };
  });
}

/** O tipo de divisão que o nome da tarefa diz, ou null. */
const tipoNoNome = (n: string): string | null => { const x = norm(n); if (/\bwc\b|casa de banho|sanita|base de duche|lavat[oó]rio|bid[eé]|resguardo|coluna de duche|ventax/.test(x)) return "casa de banho"; return TIPOS.find((t) => x.includes(t)) ?? null; };
/** A divisão de uma tarefa (com planta): a única que ela tem; a do nome, se o negócio só tiver uma desse tipo; ou a única do negócio. */
export function divisaoDaTarefa(t: Pick<Tarefa, "nome" | "nomeObra" | "areas">, M: readonly MedidasDivisao[]): MedidasDivisao | null {
  if (t.areas?.length === 1) return M.find((m) => norm(m.nome) === norm(t.areas![0].nome)) ?? null;
  if ((t.areas?.length ?? 0) > 1) return null;
  if (M.length === 1) return M[0];
  const tp = tipoNoNome(`${t.nome} ${t.nomeObra ?? ""}`);
  if (!tp) return null;
  const L = M.filter((m) => m.tipo === tp);
  return L.length === 1 ? L[0] : null;
}

/** A medida que um rendimento usa numa divisão (null: a planta não a dá). */
export function medidaPara(def: DefRendimento, m: MedidasDivisao): number | null {
  switch (def.medida) {
    case "paredes": return m.paredes;
    case "revestimento": return m.revestimento;
    case "chao": return m.chao;
    case "teto": return m.teto ?? m.chao;
    case "divisao": return m.chao ?? 5;
  }
}
/** As horas que o rendimento dá para uma medida. «Até 6 m²» conta como os 5 m² (ou a divisão de 4 a 6 m²) da pergunta. */
export function horasPelo(def: DefRendimento, valor: number, medida: number): number {
  if (!(valor > 0)) return 0;
  if (def.unidade === "m2h") return medida / valor;
  if (def.unidade === "hWc") return valor;
  return valor * (medida <= 6 ? 1 : medida / 5);
}
/** A conta, em palavras: «15 m² ÷ 1,5 m²/h = 10 h». */
export function contaDe(def: DefRendimento, valor: number, medida: number): string {
  const h = r2(horasPelo(def, valor, medida));
  if (def.unidade === "m2h") return `${nfmt(medida)} m² ÷ ${nfmt(valor)} m²/h = ${nfmt(h)} h`;
  if (def.unidade === "hWc") return `${nfmt(valor)} h por casa de banho`;
  return medida <= 6 ? `${nfmt(valor)} h (${nfmt(medida)} m², até 6 m²)` : `${nfmt(valor)} h × ${nfmt(medida)} m² ÷ 5 = ${nfmt(h)} h`;
}

/* ------------------------------------------------------------------ no plano gerado */
export interface QuemFaz { tec?: string | null; equipa?: string | null }
/** O que o rendimento pôs numa microtarefa (Micro.rend). */
export interface RendMicro { tipo: TipoRendimento; valor: number; medida: number; origem: string; confirmado: boolean }

/** Os rendimentos que valem numa tarefa (pela tarefa e pela divisão). */
export function rendimentosDaTarefa(t: Pick<Tarefa, "nome" | "nomeObra">, div: MedidasDivisao): DefRendimento[] {
  const n = `${t.nome} ${t.nomeObra ?? ""}`;
  return RENDIMENTOS.filter((x) => x.tarefa.test(n) && (!x.soWc || div.tipo === "casa de banho"));
}

/**
 * As horas das microtarefas de uma tarefa pelos rendimentos (a lista muda-se no sítio). Cada rendimento reparte as suas horas pelas
 * microtarefas que lhe correspondem (na proporção das horas que já tinham; sem horas, por igual). Devolve o que disse (para Tarefa.licoes).
 */
export function aplicarRendimentosNaLista(t: Pick<Tarefa, "nome" | "nomeObra">, lista: Micro[], div: MedidasDivisao, quem: QuemFaz = {}, L?: readonly ValorRendimento[]): string[] {
  const ditas: string[] = [];
  const usadas = new Set<Micro>();
  for (const def of rendimentosDaTarefa(t, div)) {
    const ms = lista.filter((m) => !usadas.has(m) && def.micro.test(m.n));
    if (!ms.length) continue;
    const medida = medidaPara(def, div);
    if (medida == null || !(medida > 0)) continue;
    const r = rendimentoPara(def.tipo, quem.tec, quem.equipa, L);
    const total = horasPelo(def, r.valor, medida);
    if (!(total > 0)) continue;
    const soma = ms.reduce((a, m) => a + (m.h ?? 0), 0);
    for (const m of ms) {
      const parte = soma > 0 ? (m.h ?? 0) / soma : 1 / ms.length;
      const h = Math.max(0.25, Math.round(total * parte * 4) / 4);
      if (m.hBase == null && m.h != null && Math.abs(m.h - h) > 0.01) m.hBase = m.h;
      m.h = h;
      m.rend = { tipo: def.tipo, valor: r.valor, medida: r2(medida), origem: r.origem, confirmado: r.confirmado };
      usadas.add(m);
    }
    ditas.push(`${def.nome}: ${contaDe(def, r.valor, medida)} (${r.origem}${r.confirmado ? "" : `; ${A_CONFIRMAR}`})`);
  }
  return ditas;
}

/* ------------------------------------------------------------------ os avisos e a aprendizagem (Obra Viva) */
/** Fugir muito: mais de 35% acima ou abaixo do que o rendimento dá. */
export const DESVIO_AVISO = 0.35;

export interface DesvioRendimento { ti: number; micro: string; tipo: TipoRendimento; h: number; esperado: number; conta: string; razao: number }
/** As microtarefas por fazer cujas horas fogem do rendimento conhecido (o de quem faz a tarefa). */
export function desviosDoPlano(p: Plano, M: readonly MedidasDivisao[], equipaDe?: (tec: string) => string | null, L?: readonly ValorRendimento[]): DesvioRendimento[] {
  const out: DesvioRendimento[] = [];
  p.tasks.forEach((t, ti) => {
    if (t.corrige != null || t.exec?.estado === "feita" || t.exec?.estado === "validada" || !t.micro?.length) return;
    const div = divisaoDaTarefa(t, M);
    if (!div) return;
    for (const def of rendimentosDaTarefa(t, div)) {
      const ms = t.micro!.filter((m) => def.micro.test(m.n) && !m.area);
      const h = ms.reduce((a, m) => a + (m.h ?? 0), 0);
      const medida = medidaPara(def, div);
      if (!ms.length || !(h > 0) || medida == null || !(medida > 0)) continue;
      const r = rendimentoPara(def.tipo, t.tec, t.tec && equipaDe ? equipaDe(t.tec) : null, L);
      const esperado = horasPelo(def, r.valor, medida);
      if (!(esperado > 0)) continue;
      const razao = h / esperado;
      if (Math.abs(razao - 1) > DESVIO_AVISO) out.push({ ti, micro: ms.map((m) => m.n).join(", "), tipo: def.tipo, h: r2(h), esperado: r2(esperado), conta: contaDe(def, r.valor, medida), razao: r2(razao) });
    }
  });
  return out;
}

/** Um rendimento visto numa obra acabada: as horas registadas na tarefa, na parte das microtarefas desse rendimento. */
export interface ObsRendimento { tipo: TipoRendimento; obra: number; tec: string | null; valor: number }
/** O rendimento real das tarefas acabadas de uma obra (com horas registadas e medida da divisão). As horas registadas são da tarefa toda:
 *  a parte do rendimento é a parte das horas previstas que as suas microtarefas tinham. */
export function observacoesRendimento(d: Pick<Negocio, "id" | "f" | "linha" | "obra">): ObsRendimento[] {
  const p = d.obra?.plano, out: ObsRendimento[] = [];
  if (!p || d.obra.infraspeak) return out;
  const acabada = (t: Tarefa) => (t.exec?.horas ?? 0) > 0 && (t.exec?.estado === "feita" || t.exec?.estado === "validada") && !!t.micro?.some((m) => m.rend || RENDIMENTOS.some((x) => x.micro.test(m.n)));
  // as medidas (as plantas) só se leem se houver alguma tarefa acabada que conte (os agentes correm isto sobre todos os negócios)
  if (!p.tasks.some(acabada)) return out;
  const M = medidasDoNegocio(d);
  for (const t of p.tasks) {
    const reg = t.exec?.horas ?? 0;
    if (!acabada(t)) continue;
    const div = divisaoDaTarefa(t, M);
    if (!div) continue;
    const hTot = t.micro.reduce((a, m) => a + (m.h ?? 0), 0);
    if (!(hTot > 0)) continue;
    for (const def of rendimentosDaTarefa(t, div)) {
      const h = t.micro.filter((m) => def.micro.test(m.n)).reduce((a, m) => a + (m.h ?? 0), 0);
      const medida = medidaPara(def, div);
      if (!(h > 0) || medida == null || !(medida > 0)) continue;
      const real = reg * (h / hTot);
      const valor = def.unidade === "m2h" ? medida / real : def.unidade === "hWc" ? real : real / (medida <= 6 ? 1 : medida / 5);
      if (valor > 0 && Number.isFinite(valor)) out.push({ tipo: def.tipo, obra: d.id, tec: t.tec, valor: r2(valor) });
    }
  }
  return out;
}

export interface RendimentoAprendido { tipo: TipoRendimento; alvo: AlvoRendimento; valor: number; obras: number; atual: number; razao: number }
const mediana = (v: number[]) => { const s = [...v].sort((a, b) => a - b), k = Math.floor(s.length / 2); return s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2; };
/** O que as obras acabadas ensinam: a mediana do rendimento real, da empresa e de cada técnico, com 3 obras ou mais e um desvio de 15% ou
 *  mais face ao rendimento que vale hoje. Fica como proposta (quem decide é o gestor ou o supervisor). */
export function rendimentosAprendidos(deals: readonly Pick<Negocio, "id" | "f" | "linha" | "obra" | "perdido">[], L?: readonly ValorRendimento[], minObras = 3): RendimentoAprendido[] {
  const obs: ObsRendimento[] = [];
  for (const d of deals) { if (d.perdido) continue; try { obs.push(...observacoesRendimento(d)); } catch { /* um plano estragado não para */ } }
  const out: RendimentoAprendido[] = [];
  const grupos = new Map<string, ObsRendimento[]>();
  for (const o of obs) {
    for (const k of [`${o.tipo}|empresa`, ...(o.tec ? [`${o.tipo}|tec:${o.tec}`] : [])]) grupos.set(k, [...(grupos.get(k) ?? []), o]);
  }
  for (const [k, G] of grupos) {
    const [tipo, alvo] = k.split("|") as [TipoRendimento, AlvoRendimento];
    const obras = new Set(G.map((x) => x.obra)).size;
    if (obras < minObras) continue;
    const valor = r2(mediana(G.map((x) => x.valor)));
    const atual = rendimentoPara(tipo, alvo.startsWith("tec:") ? alvo.slice(4) : null, null, L).valor;
    const razao = r2(valor / atual);
    if (Math.abs(razao - 1) >= 0.15) out.push({ tipo, alvo, valor, obras, atual, razao });
  }
  return out.sort((a, b) => Math.abs(b.razao - 1) - Math.abs(a.razao - 1));
}
