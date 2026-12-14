// A obra nas Operações (15/10/2026): o que se mostra e se faz numa obra, com dados de exemplo coerentes com o resto do protótipo.
// · O ciclo da tarefa, como na app das obras (operacao-app), mas muito mais simples: por fazer → em curso → feita (o técnico regista
//   as horas e junta a fotografia) → validada pelo supervisor, ou "a corrigir" (volta ao técnico com o motivo).
// · A equipa (os técnicos do plano, com telefone e custo/hora de exemplo), os equipamentos (das receitas dos serviços, mais os do
//   ofício e a carrinha da Frota), os materiais por fase (da encomenda de cliente e da encomenda a fornecedor), a segurança e as
//   licenças, o diário de obra e os custos previstos e reais.
import { TECS, type Negocio, type Plano, type Tarefa } from "./motor";
import { RECEITAS } from "./receitas";
import { linhaDoResumo, type ResumoEcNeg } from "./inventario/ponteNegocios";
import type { Envio } from "./trabalhoObra";
import { custoHoraDe, fichaTecnico } from "./equipa/tecnicos";
import { itemCatalogo } from "./catalogo";
import { catalogoLigado, consumiveisLigados } from "./produtosVisita";
import { SERVICOS_MODELO, faseDoMaterial, faseDoMaterialNaObra, mesmoNome, servicosDaObra, type ComFases, type FaseObra, type ServicoNaObra } from "./fasesObra";
import { trabalhaNoDia } from "./partesBarra";

/* ------------------------------------------------------------------ o ciclo da tarefa */
export type EstadoExec = "por fazer" | "em curso" | "feita" | "validada" | "corrigir";
export interface ExecTarefa {
  estado: Exclude<EstadoExec, "por fazer">;
  /** As horas registadas pelo técnico (de equipa). */
  horas: number;
  /** As fotografias (dataURL pequeno ou uma das fotografias de exemplo). */
  fotos: string[];
  nota?: string;
  /** Porque o supervisor pediu correção. */
  motivo?: string;
  feita?: string; validada?: string;
  /** 21/10: os registos do técnico, dia a dia, e as respostas do responsável (trabalhoObra.ts); o cliente vê-os no portal. */
  envios?: Envio[];
  /** 21/10: os passos das instruções já marcados pelo técnico (índices). 24/11: os ids das microtarefas marcadas (microtarefas.ts). */
  passos?: number[];
  /** 3/12 (Rúben: «o gestor de obra pode diretamente clicar nas bolinhas das microtarefas para considerar terminado»): as microtarefas que o
   *  gestor deu por feitas, já validadas (pelo id, com quem e quando). O técnico vê-as feitas e validadas e não as desmarca. */
  passosValidados?: Record<string, { quem: string; q: string }>;
  /** 24/11: de onde vinha a lista de microtarefas quando o técnico marcou a primeira (sem lista própria na tarefa): as marcas são dela. */
  microDe?: "servico" | "infraspeak" | "catalogo" | "instrucoes";
  /** 11/11: pausada pelo responsável (o técnico vê-o no Hoje), com o porquê; retomar tira-a. */
  pausa?: { q: string; motivo: string };
  /** 22/10 (fase 3): o €/h do técnico quando as horas foram registadas fora de um envio (mudadas pelo responsável). */
  ch?: number;
}
export const ROTULO_EXEC: Record<EstadoExec, string> = {
  "por fazer": "por fazer", "em curso": "em curso", feita: "feita, por validar", validada: "validada", corrigir: "a corrigir",
};
export const estadoDe = (t: Tarefa): EstadoExec => t.exec?.estado ?? "por fazer";

/** As tarefas de um técnico no dia `dia` do plano (as que ocupam esse dia e ainda não estão validadas). */
export function tarefasDoDia(p: Plano, dia: number, tec?: string): number[] {
  return p.tasks.map((t, i) => ({ t, i }))
    .filter(({ t }) => (!tec || t.tec === tec) && trabalhaNoDia(t, dia) && estadoDe(t) !== "validada")
    .map(({ i }) => i);
}
/** As tarefas feitas à espera do supervisor. */
export const porValidar = (p: Plano): number[] => p.tasks.map((t, i) => (estadoDe(t) === "feita" ? i : -1)).filter((i) => i >= 0);
/** O que falta para o técnico poder marcar como feita. */
export function faltaParaFeita(t: Tarefa): string[] {
  const F: string[] = [];
  if (!(t.exec && t.exec.horas > 0)) F.push("as horas");
  if (!t.exec?.fotos.length) F.push("uma fotografia do trabalho feito");
  return F;
}
/** O progresso da obra: as horas validadas sobre as previstas (0 a 1). */
export function progresso(p: Plano): number {
  const tot = p.tasks.reduce((a, t) => a + t.h, 0);
  if (p.estado === "concluída") return 1;
  if (!tot) return 0;
  const feito = p.tasks.reduce((a, t) => a + (estadoDe(t) === "validada" ? t.h : estadoDe(t) === "feita" ? t.h * 0.8 : estadoDe(t) === "em curso" ? t.h * 0.3 : estadoDe(t) === "corrigir" ? t.h * 0.6 : 0), 0);
  return Math.min(1, feito / tot);
}

/** 14/12 (Rúben, captura: o anel dizia 80% com «15 de 15 terminadas»): o feito dito em duas partes, sem se contradizer. `terminado` conta
 *  as feitas por inteiro (validadas ou à espera da validação; em curso 30%, a corrigir 60%, como no `progresso`); `validado` só as
 *  validadas. O anel desenha as duas: cheio o validado, mais claro o que falta validar. */
export function partesDoFeito(p: Plano): { terminado: number; validado: number } {
  if (p.estado === "concluída") return { terminado: 1, validado: 1 };
  const tot = p.tasks.reduce((a, t) => a + t.h, 0);
  if (!tot) return { terminado: 0, validado: 0 };
  let ter = 0, val = 0;
  for (const t of p.tasks) {
    const e = estadoDe(t);
    if (e === "validada") { ter += t.h; val += t.h; } else if (e === "feita") ter += t.h; else if (e === "em curso") ter += t.h * 0.3; else if (e === "corrigir") ter += t.h * 0.6;
  }
  return { terminado: Math.min(1, ter / tot), validado: Math.min(1, val / tot) };
}

/** Fotografias de exemplo (sem câmara no computador): a divisão desenhada como está nessa fase do trabalho (21/10: demolição com o
 *  tijolo à vista, roços com os tubos, azulejo a meio, louças montadas), com o nome do trabalho em baixo. `k` varia o enquadramento. */
export function fotoExemplo(nome: string, cor = "#7c5ce0", k = 0): string {
  const s = nome.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const W = 480, H = 360, dx = (k % 3) * 18 - 18, fundo = 170 + dx; // a esquina da divisão anda um pouco de fotografia para fotografia
  const parede = (c: string) => `<polygon points="0,0 ${fundo},40 ${fundo},250 0,${H}" fill="${c}" opacity="0.88"/><rect x="${fundo}" y="40" width="${W - fundo}" height="210" fill="${c}"/>`;
  const chao = (c: string) => `<polygon points="0,${H} ${fundo},250 ${W},250 ${W},${H}" fill="${c}"/>`;
  const azulejos = (x0: number, y0: number, x1: number, y1: number, t: number, c: string, j = "#d6d0c4") => {
    let g = `<rect x="${x0}" y="${y0}" width="${x1 - x0}" height="${y1 - y0}" fill="${c}"/>`;
    for (let x = x0; x <= x1; x += t) g += `<line x1="${x}" y1="${y0}" x2="${x}" y2="${y1}" stroke="${j}" stroke-width="2"/>`;
    for (let y = y0; y <= y1; y += t / 2) g += `<line x1="${x0}" y1="${y}" x2="${x1}" y2="${y}" stroke="${j}" stroke-width="2"/>`;
    return g;
  };
  let cena = "";
  if (/demol|remoc|picar/.test(s)) {
    cena = parede("#c98b6b") + chao("#9b9284");
    for (let y = 48; y < 250; y += 16) for (let x = fundo + ((y / 16) % 2) * 14; x < W; x += 28) cena += `<rect x="${x}" y="${y}" width="26" height="14" rx="1" fill="#b56f4f" stroke="#a55f40"/>`;
    cena += `<rect x="${fundo + 40}" y="60" width="90" height="70" fill="#e9e3d8" opacity="0.85"/>`; // restos de reboco
    for (let i = 0; i < 9; i++) cena += `<ellipse cx="${60 + ((i * 53 + k * 31) % 380)}" cy="${300 + ((i * 17) % 40)}" rx="${14 + (i % 3) * 6}" ry="8" fill="#7d7468"/>`;
    cena += `<rect x="${330 + dx}" y="232" width="56" height="62" rx="8" fill="#e8e2d6" stroke="#bfb6a6"/><text x="${340 + dx}" y="268" font-size="11" font-family="sans-serif" fill="#7d7468">entulho</text>`;
  } else if (/canaliz|agua|esgoto|tubag/.test(s)) {
    cena = parede("#d9d4cb") + chao("#a79f92");
    cena += `<rect x="${fundo + 60}" y="40" width="22" height="210" fill="#b9b2a5"/><rect x="${fundo + 60}" y="150" width="${W - fundo - 60}" height="22" fill="#b9b2a5"/>`;
    cena += `<path d="M${fundo + 66} 40 V160 H${W}" stroke="#d64545" stroke-width="7" fill="none"/><path d="M${fundo + 76} 40 V166 H${W}" stroke="#3b7dd8" stroke-width="7" fill="none"/>`;
    cena += `<path d="M${fundo + 150} 250 V205" stroke="#8a8f99" stroke-width="16"/><circle cx="${fundo + 66}" cy="160" r="6" fill="#9aa1ab"/><circle cx="${fundo + 76}" cy="166" r="6" fill="#9aa1ab"/>`;
    cena += `<rect x="${360 + dx}" y="110" width="12" height="20" fill="#c0c5cc"/><rect x="${384 + dx}" y="110" width="12" height="20" fill="#c0c5cc"/>`;
  } else if (/revest|pavim|azulej|ceram/.test(s)) {
    cena = parede("#e6e1d7") + chao("#b8b0a2");
    const ate = 250 - 70 - (k % 3) * 40; // o azulejo vai subindo
    cena += azulejos(fundo, ate, W, 250, 44, "#f4f1ea");
    cena += `<polygon points="0,${H} ${fundo},250 ${W},250 ${W},${H}" fill="#cfc8ba"/>`;
    for (let i = 1; i < 6; i++) cena += `<line x1="${(fundo * (6 - i)) / 6 + (i * W) / 6 - 40}" y1="250" x2="${(i * W) / 5 - 60}" y2="${H}" stroke="#b0a897" stroke-width="2"/>`;
    cena += `<rect x="${60 + dx}" y="270" width="54" height="48" rx="6" fill="#f2a33a"/><rect x="${66 + dx}" y="262" width="42" height="10" rx="4" fill="#d98b25"/>`;
    cena += `<line x1="${fundo + 10}" y1="${ate - 6}" x2="${W}" y2="${ate - 6}" stroke="#ff3b3b" stroke-width="2" stroke-dasharray="6 4" opacity="0.8"/>`;
  } else if (/louc|acabam|mont|sanita/.test(s)) {
    cena = azulejos(fundo, 40, W, 250, 52, "#f5f3ee") + `<polygon points="0,0 ${fundo},40 ${fundo},250 0,${H}" fill="#ebe7df"/>` + chao("#c9c1b2");
    cena += `<rect x="${fundo + 40}" y="150" width="70" height="44" rx="20" fill="#ffffff" stroke="#d8d3ca" stroke-width="2"/><rect x="${fundo + 55}" y="120" width="40" height="26" rx="4" fill="#f0eee9" stroke="#d8d3ca"/>`;
    cena += `<rect x="${fundo + 170}" y="232" width="${W - fundo - 180}" height="18" fill="#fafafa" stroke="#d8d3ca"/><rect x="${W - 60}" y="70" width="6" height="150" fill="#b8bec7"/><circle cx="${W - 57}" cy="66" r="14" fill="#c9ced6"/>`;
    cena += `<rect x="${fundo + 160}" y="60" width="4" height="190" fill="#cfe3f0" opacity="0.8"/>`;
  } else cena = parede("#e3dfd6") + chao("#b9b1a3");
  const luz = `<radialGradient id="l" cx="0.65" cy="0.2" r="0.9"><stop offset="0" stop-color="#fff" stop-opacity="0.35"/><stop offset="1" stop-color="#000" stop-opacity="0.18"/></radialGradient>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><defs>${luz}<linearGradient id="r" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.65"/></linearGradient></defs>`
    + cena + `<rect width="${W}" height="${H}" fill="url(#l)"/><rect y="${H - 64}" width="${W}" height="64" fill="url(#r)"/>`
    + `<rect x="16" y="${H - 38}" width="10" height="10" rx="5" fill="${cor}"/><text x="34" y="${H - 28}" font-family="sans-serif" font-size="18" font-weight="600" fill="#fff">${nome.replace(/[<&>]/g, "")}</text></svg>`;
  return "data:image/svg+xml;utf8," + encodeURIComponent(svg);
}

/* ------------------------------------------------------------------ a equipa */
// 22/10: o telefone e o custo/hora de cada técnico vêm da ficha dos técnicos (equipa/tecnicos.ts, bloco "Obra" na ficha da pessoa do RH), que se edita;
// antes estavam fixos aqui (FICHA_TEC). O custo/hora só a Direção e as Operações o veem.
export const RESPONSAVEL_OBRA = { n: "Filipe Rocha", papel: "Responsável de obra", tel: "917 300 210" };
// 26/10: sem o que está entre parênteses ("Servente (teste)" dava "S(")
export const iniciais = (n: string) => n.replace(/\([^)]*\)/g, " ").split(" ").filter((x) => /^\p{L}/u.test(x)).map((x) => x[0]).slice(0, 2).join("").toUpperCase();

export interface Membro { id: string; n: string; sk: string; tel: string; custoH: number; dias: number; horas: number; tarefas: string[] }
export function equipaDaObra(p: Plano): Membro[] {
  const M = new Map<string, Membro & { ds: Set<number>; sks: Set<string> }>();
  for (const t of p.tasks) {
    const tec = TECS.find((x) => x.id === t.tec);
    if (!tec) continue;
    const m = M.get(tec.id) ?? { id: tec.id, n: tec.n, sk: tec.sk, tel: fichaTecnico(tec.id)?.tel ?? "—", custoH: custoHoraDe(tec.id), dias: 0, horas: 0, tarefas: [], ds: new Set<number>(), sks: new Set<string>() };
    for (let k = t.dia; k < t.dia + t.dur; k++) if (trabalhaNoDia(t, k)) m.ds.add(k);
    m.horas += t.h; m.tarefas.push(t.nome);
    if (t.sk) m.sks.add(t.sk);
    M.set(tec.id, m);
  }
  // 30/10 (visto no browser): o ofício de cada um nesta obra é o das tarefas dele (o Sérgio, ladrilhador aqui, aparecia "técnico de vidro",
  // o primeiro ofício da ficha); sem ofício nas tarefas, o da ficha
  return [...M.values()].map(({ ds, sks, ...m }) => ({ ...m, sk: sks.size ? [...sks].join(" · ") : m.sk, dias: ds.size, horas: Math.round(m.horas * 10) / 10 }));
}
/** O custo/hora de quem faz a tarefa, pela ficha do técnico (16 €/h sem técnico ou sem ficha). */
export { custoHoraDe };

/* ------------------------------------------------------------------ os equipamentos */
type Origem = "Armazém" | "Aluguer" | "Frota";
/** Os do ofício (além dos das receitas dos serviços): de onde vêm. */
const DO_OFICIO: Record<string, { n: string; origem: Origem; de?: string }[]> = {
  "Servente · demolição": [{ n: "Aspirador industrial", origem: "Armazém" }],
  Canalizador: [{ n: "Detetor de tubagens", origem: "Armazém" }],
  Ladrilhador: [{ n: "Misturadora de cola", origem: "Armazém" }, { n: "Nível laser", origem: "Armazém" }, { n: "Rebarbadora", origem: "Armazém" },
    { n: "Cortadora de azulejo 120 cm", origem: "Aluguer", de: "Alugatudo Equipamentos (exemplo)" }],
  Montador: [{ n: "Aparafusadora", origem: "Armazém" }, { n: "Nível laser", origem: "Armazém" }],
};
/** Os nomes curtos dos serviços do pacote nas receitas (o plano antigo guarda-os em svcs). */
export interface Equip { n: string; origem: Origem; de?: string; tarefas: string[]; dia: number; fim: number }
/** 30/10: a carrinha da Frota que leva a equipa (a do exemplo). Na Olyvia a Frota ainda não está ligada às obras: a página real tira-a
 *  (definirViaturaObra(null)) e o Hoje do técnico deixa de mostrar a "Renault Master" do exemplo. */
const VIATURA_V1 = "Renault Master · AA-12-BC";
let viatura: string | null = VIATURA_V1;
export const definirViaturaObra = (v: string | null | undefined): void => { viatura = v === undefined ? VIATURA_V1 : v; };

export function equipamentosDaObra(p: Plano): Equip[] {
  const E = new Map<string, Equip>();
  const juntar = (n: string, origem: Origem, t: Tarefa, de?: string) => {
    const e = E.get(n) ?? { n, origem, de, tarefas: [], dia: t.dia, fim: t.dia + t.dur };
    if (!e.tarefas.includes(t.nome)) e.tarefas.push(t.nome);
    e.dia = Math.min(e.dia, t.dia); e.fim = Math.max(e.fim, t.dia + t.dur);
    E.set(n, e);
  };
  for (const t of p.tasks) {
    const chaves = t.svcs.length ? t.svcs : /demol/i.test(t.nome) ? ["demol"] : [];
    for (const k of chaves) for (const q of RECEITAS[k]?.equip ?? []) juntar(q.n, "Armazém", t);
    for (const q of DO_OFICIO[t.sk] ?? []) juntar(q.n, q.origem, t, q.de);
  }
  const fim = Math.max(1, ...p.tasks.map((t) => t.dia + t.dur));
  const L = [...E.values()].sort((a, b) => a.dia - b.dia || a.n.localeCompare(b.n));
  // a carrinha da Frota leva a equipa e o material todos os dias
  return viatura ? [{ n: viatura, origem: "Frota", tarefas: ["Transporte da equipa e do material"], dia: 0, fim }, ...L] : L;
}

/* ------------------------------------------------------------------ os materiais, por fase */
export type EstadoMat = "na obra" | "na carrinha" | "reservado" | "recebido" | "a chegar" | "encomendado" | "por encomendar" | "em falta";
export interface Mat { n: string; q: number; un: string; estado: EstadoMat; quando?: string; forn?: string;
  /** 23/11: a data prometida pelo fornecedor (ISO), para comparar com o dia da tarefa que precisa do material */ chega?: string;
  /** 27/11: a encomenda de ajuste de onde vem (EC-<id>-A<k>), nas linhas das tarefas novas; sem ela, é da encomenda inicial */ ec?: string;
  /** 10/12: o estado foi posto à mão (matManual) por cima do Inventário; `doInv`: o que o Inventário (ou a encomenda) dizia */
  manual?: true; doInv?: EstadoMat }

/** 10/12 (Rúben: «eu podia simplesmente clicar nas tags dos materiais e mudar para outra, por vezes eu já tenho o material mas o sistema
 *  ainda está atrasado porque alguém não atualizou»): o que o gestor escreve à mão num material da obra (o nome é a chave). `estado` manda
 *  por cima do Inventário, nos dois sentidos, até alguém o tirar («Como o Inventário diz»). `recebido` e `chega` são os de 27/11. */
export interface MatManual { chega?: string; recebido?: string; nota?: string; estado?: EstadoMat; em?: string }
/** 10/12: o rótulo de cada estado, o mesmo em todo o lado (a etiqueta, o menu e o histórico). */
export const ROTULO_ESTADO_MAT: Record<EstadoMat, string> = {
  "na obra": "na obra", "na carrinha": "na carrinha", reservado: "no armazém", recebido: "no armazém", "a chegar": "a caminho",
  encomendado: "encomendado", "por encomendar": "por encomendar", "em falta": "em falta",
};
/** 10/12: os estados que o gestor pode escolher na etiqueta (reservado e recebido são o mesmo «no armazém»: à mão fica «recebido»). */
export const ESTADOS_MAT_A_MAO: readonly EstadoMat[] = ["recebido", "na carrinha", "na obra", "a chegar", "encomendado", "em falta"];

/** 10/12: o estado de um equipamento na obra, posto à mão (obra.eqManual). Sem ele, a etiqueta diz de onde vem (armazém, aluguer, Frota). */
export type EstadoEq = "por receber" | "no armazém" | "já saiu" | "na obra" | "devolvido";
export const ESTADOS_EQ: readonly EstadoEq[] = ["por receber", "no armazém", "já saiu", "na obra", "devolvido"];
/** 10/12: os estados de um equipamento que contam como recebido (para o destaque das tarefas novas). */
export const EQ_RECEBIDO = new Set<EstadoEq>(["no armazém", "já saiu", "na obra"]);
/** A fase em que o material entra, só pelo nome. 02/11: mora em fasesObra.ts (a regra única); fica aqui para os imports de sempre. */
export { faseDoMaterial };

/** 02/11: os serviços de uma obra (mora em fasesObra.ts, sem o motor: a Frota também a usa). */
export { servicosDaObra };
/** 02/11: o que a regra única das fases (fasesObra.ts faseDoMaterialNaObra) precisa para os materiais de uma obra: o Catálogo ligado
 *  (os produtos, com o serviço que os instala, e as fases das fichas) e os serviços da obra com os consumíveis da receita
 *  (receitaDe, com os custos ligados: produtosVisita.ts consumiveisLigados). Sem Catálogo ligado ou sem serviços: null, e os materiais
 *  ficam pelo nome, como antes.
 *  O nome e o ofício do serviço: os do Catálogo (itemCatalogo) ou, nos do modelo, os de SERVICOS_MODELO. Não usa o Estado, para todos os
 *  ecrãs da obra (o Hoje do técnico, a obra, o relatório, a Frota) porem o mesmo material na mesma fase. */
export interface FasesDaObra { K: ComFases & { produtos?: { id: string; n: string; servico?: string; img?: string }[] }; servicos: ServicoNaObra[] }
export function fasesDaObra(sids: readonly string[] | null | undefined): FasesDaObra | null {
  const K = catalogoLigado();
  if (!K || !sids?.length) return null;
  const servicos = sids.map((sid): ServicoNaObra => {
    const c = itemCatalogo(sid), m = SERVICOS_MODELO[sid];
    // os do modelo (canal, revest…) não estão no itemCatalogo e a receitaDe sem o Estado não os vê: a receita deles é a de receitas.ts
    const cons: { id?: string; n: string }[] = consumiveisLigados(sid) ?? RECEITAS[sid]?.cons ?? [];
    return { sid, nome: c?.n ?? m?.n ?? sid, oficio: m?.oficio ?? c?.cat ?? "", cons: cons.map((x) => ({ id: x.id ?? null, n: x.n })) };
  });
  return { K, servicos };
}
/** 02/11: a fase de um material da obra pela regra única (fasesObra.ts); sem `F` (sem Catálogo ou sem serviços), pelo nome. O produto do
 *  Catálogo procura-se pelo id (o da visita) e, sem ele, pelo nome. */
export function faseNaObra(F: FasesDaObra | null, m: { id?: string | null; n: string }): FaseObra {
  if (!F) return faseDoMaterial(m.n);
  const P = F.K.produtos ?? [];
  const p = (m.id ? P.find((x) => x.id === m.id) : undefined) ?? P.find((x) => mesmoNome(x.n, m.n));
  return faseDoMaterialNaObra(F.K, { id: p?.id ?? m.id ?? null, n: m.n, servico: p?.servico ?? null, img: p?.img }, F.servicos).fase;
}

/** Os materiais da obra por fase. `inv`: o estado da encomenda no Inventário novo (16/10); sem ele, o das obras antigas do exemplo.
 *  02/11: a fase é a da regra única (faseNaObra: o serviço da obra que instala o produto, a receita que o gasta, ou o nome). */
export function materiaisPorFase(d: Negocio, inv?: ResumoEcNeg | null, lidas?: readonly { id?: string | null; n: string; q: number; un: string; falta: number; ec?: string }[] | null): { fase: number; itens: Mat[] }[] {
  // 09/11: `lidas`: as linhas de obra_materiais_ler (real/materiaisObraReal.ts), para quem não vê as encomendas de cliente; `inv` é o resumo delas
  // 23/11 (Rúben, no 1015: «Sem materiais na encomenda desta obra», com a EC emitida e as compras recebidas): a encomenda emitida no
  // servidor chega à obra sem linhas (d.obra.ec.linhas vazio); as linhas são as da encomenda lida da base (`inv`, encomendaReal.ts)
  // 27/11 (Rúben: «adicionar novas tarefas … atualizar a tab de materiais»): com as linhas das encomendas de ajuste (as tarefas novas, as
  // adendas, os materiais mudados à mão), cada uma com a sua encomenda (o estado lê-se na linha dela no Inventário). Antes só a inicial.
  const ajustes = (d.obra.ecsAjuste ?? []).filter((a) => !a.anulada);
  const daObra = d.obra.ec?.linhas.length ? [
    ...d.obra.ec.linhas.map((x) => ({ id: x.id, n: x.n, q: x.q, un: x.un, falta: x.falta } as { id?: string | null; n: string; q: number; un: string; falta: number; ec?: string })),
    ...ajustes.flatMap((a) => a.linhas.map((x) => ({ id: x.id, n: x.n, q: x.q, un: x.un, falta: x.falta, ec: a.n }))),
  ] : null;
  const daBase = !daObra && inv?.linhas.length ? inv.linhas.map((l) => ({ id: undefined, n: l.n, q: l.q, un: l.un, falta: Math.max(0, l.q - l.pronto - l.saida), ec: l.ec })) : null;
  const linhas: { id?: string | null; n: string; q: number; un: string; falta: number; ec?: string }[] = lidas ? [...lidas]
    : daObra ?? daBase ?? d.obra.mats?.map((x) => ({ id: undefined, n: x.n, q: x.q, un: x.un, falta: x.falta })) ?? [];
  const F = fasesDaObra(servicosDaObra(d));
  const itens: (Mat & { fase: number })[] = linhas.map((x) => {
    let estado: EstadoMat = "reservado", quando: string | undefined, forn: string | undefined;
    const li = linhaDoResumo(inv, x.n, x.ec);
    if (li) {
      const pr = li.pos.find((p) => p.prometida)?.prometida ?? null;
      forn = li.pos[0]?.forn;
      const porAprovar = li.pos.length > 0 && li.pos.every((x) => x.fase === "por aprovar");
      estado = li.st === "served" ? "na obra" : li.aBordo ? "na carrinha" : li.st === "ready" || li.st === "recvpo" ? "reservado" : li.aChegar > 0 ? (porAprovar ? "por encomendar" : pr ? "a chegar" : "encomendado") : "em falta";
      quando = estado === "a chegar" && pr ? `${pr.slice(8, 10)}/${pr.slice(5, 7)}` : undefined;
    } else if (x.falta > 0) estado = d.obra.ec?.ref ? "por encomendar" : "em falta";
    const chega = li?.pos.find((p) => p.prometida)?.prometida ?? undefined;
    const ecAj = x.ec && ajustes.some((a) => a.n === x.ec) ? x.ec : undefined;
    return { n: x.n, q: x.q, un: x.un, estado, quando, forn, ...(chega && estado === "a chegar" ? { chega } : {}), ...(ecAj ? { ec: ecAj } : {}), fase: faseNaObra(F, x) };
  });
  // 27/11 (Rúben: «ajustar à mão os materiais»): o que o gestor escreveu à mão (a data prevista e o recebido) por cima do Inventário
  const M = d.obra.matManual ?? {};
  const comMao = itens.map((x) => aplicarManual(x, M[x.n]));
  return [1, 2, 3, 4].map((f) => ({ fase: f, itens: comMao.filter((x) => x.fase === f).map(({ fase: _f, ...m }) => m) })).filter((g) => g.itens.length);
}

const PRONTO_MAT = new Set<EstadoMat>(["na obra", "na carrinha", "reservado", "recebido"]);
/** 27/11: um material com o que se escreveu à mão: recebido passa a «recebido»; com data prevista e ainda por receber, «a chegar» nessa data. */
export function aplicarManual<T extends Mat>(x: T, m?: MatManual): T & { manual?: true } {
  if (!m) return x;
  // 10/12: o estado escolhido na etiqueta manda, para a frente ou para trás (o Inventário pode estar atrasado ou adiantado)
  if (m.estado) {
    const chega = m.estado === "a chegar" ? m.chega : undefined;
    return { ...x, estado: m.estado, quando: chega ? `${chega.slice(8, 10)}/${chega.slice(5, 7)}` : undefined, chega, manual: true, doInv: x.estado };
  }
  if (m.recebido && !PRONTO_MAT.has(x.estado)) return { ...x, estado: "recebido", quando: undefined, chega: undefined, manual: true, doInv: x.estado };
  if (m.chega && !PRONTO_MAT.has(x.estado)) return { ...x, estado: "a chegar", quando: `${m.chega.slice(8, 10)}/${m.chega.slice(5, 7)}`, chega: m.chega, manual: true, doInv: x.estado };
  return x;
}

/* ------------------------------------------------------------------ segurança e licenças */
export interface ItemSeg { k: string; t: string; sub: string; ok: boolean }
export function seguranca(d: Negocio): ItemSeg[] {
  const tratado = d.obra.seg ?? {};
  const via = !!(d.orc?.demolicao as { r?: { licenca?: boolean } } | undefined)?.r?.licenca || /via p[úu]blica/i.test(Object.values(d.f).join(" "));
  // 17/11 (A-Z: «Pedido à Câmara de da zona»): o concelho é a localidade da obra; sem ela, a câmara municipal sem nome
  const cam = (d.f.localidade || "").trim();
  const camara = cam ? `Câmara de ${cam}` : "Câmara Municipal";
  const L: ItemSeg[] = [
    // 17/11 (Rúben, «resolve tudo»): antes uma apólice inventada (sempre «certa»); agora confirma-se em cada obra, como os outros
    { k: "seguro", t: "Seguro de responsabilidade civil", sub: tratado.seguro ? `Confirmado · ${tratado.seguro}` : "Confirme que a apólice de responsabilidade civil da empresa cobre esta obra.", ok: !!tratado.seguro },
    { k: "pss", t: "Plano de segurança e saúde", sub: tratado.pss ? `Feito · ${tratado.pss}` : "Riscos da obra, EPI e regras de estaleiro. Fica na carrinha.", ok: !!tratado.pss || d.obra.plano?.estado === "em curso" || d.obra.plano?.estado === "concluída" },
    { k: "condominio", t: "Aviso ao condomínio", sub: tratado.condominio ? `Afixado · ${tratado.condominio}` : "Horário das obras e contacto do responsável, na entrada do prédio.", ok: !!tratado.condominio },
  ];
  if (via) L.push({ k: "via", t: "Licença de ocupação da via pública", sub: tratado.via ? `Aprovada pela ${camara} · ${tratado.via}` : `Para o contentor de entulho. Pedido à ${camara}.`, ok: !!tratado.via });
  return L;
}

/* ------------------------------------------------------------------ o diário de obra */
export interface EntradaDiario { q: string; quem: string; t: string; k: "horas" | "foto" | "nota" | "ocorrencia" | "validacao" | "correcao" | "marco"; fotos?: string[];
  /** 19/11 (auditoria): «O cliente pediu uma alteração» no Hoje do técnico: o pedido (PC-<negócio>-<n>), a tarefa (pelo nome) e quando o gestor
   *  o abriu no Estúdio da obra. Vai no diário (uma ocorrência) porque é o que a base deixa o técnico gravar (fn_obra_execucao_permitida). */
  pedido?: { id: string; tarefa: string; texto: string; tratado?: string };
  /** 9/12 (o separador Observações, estudioObra/observacoesDados.ts): as secções da observação («problemas», «retificacoes», «material»,
   *  «atrasos», «cliente», «calendario», «notas»), a principal primeiro. Sem elas, a secção vem das etiquetas do Infraspeak ou do tipo. */
  sec?: string[] }

/* ------------------------------------------------------------------ custos previstos e reais (Direção e Operações) */
// 22/10 (fase 3): o previsto e o real da mão de obra da obra estão em custoObra.ts (o previsto da proposta congelada, o real das horas
// registadas × o €/h do técnico no registo): custosObra(p), que media as horas do plano ao €/h de hoje, saiu.

/** 26/10: o nome curto, para a coluna estreita do plano (o nome inteiro fica no title): sem "Mão de Obra -", e o «MO Modelo
 *  Remodelação Completa - Cozinha» como "Remodelação · Cozinha". 27/10: mudou de ObraOperacoes.tsx para aqui (o plano do
 *  orçamento também o usa). */
export function nomeCurtoTarefa(n: string): string {
  // uma parte de um «MO Modelo» sozinha na sua fase: a zona e o passo ("Cozinha · Demolição e remoção")
  const parte = /^MO Modelo Remodela[çc][ãa]o Completa\s*-\s*(.+) · (.+)$/i.exec(n);
  if (parte) return `${parte[1]} · ${parte[2].charAt(0).toUpperCase()}${parte[2].slice(1)}`;
  const x = n.replace(/^MO Modelo Remodela[çc][ãa]o Completa\s*-\s*/i, "Remodelação · ").replace(/^M[ãa]o de Obra\s*-?\s*/i, "").trim();
  return x.charAt(0).toUpperCase() + x.slice(1);
}

/** 17/11: o nome de cada ponto de segurança, para o histórico («Obra: segurança · aviso ao condomínio tratado»). */
export const NOME_SEGURANCA: Record<string, string> = {
  seguro: "seguro de responsabilidade civil", pss: "plano de segurança e saúde", condominio: "aviso ao condomínio", via: "licença de ocupação da via pública",
};

/** 17/11: a obra em curso sem nada para hoje e com as tarefas por fazer mais à frente (arrancou antes do plano): pode adiantar-se (motor.adiantarPlano). */
export function adiantavel(p: { dia: number; tasks: { dia: number; exec?: { estado: EstadoExec } }[] }): boolean {
  const est = (t: { exec?: { estado: EstadoExec } }) => t.exec?.estado ?? "por fazer";
  const pf = p.tasks.filter((t) => est(t) === "por fazer");
  if (!pf.length || p.tasks.some((t) => est(t) === "em curso")) return false;
  return Math.min(...pf.map((t) => t.dia)) > p.dia;
}
