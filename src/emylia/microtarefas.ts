// 24/11 (Rúben: «cada tarefa do plano pode e deve ter microtarefas, para o técnico ir marcando»). As microtarefas de uma tarefa da obra:
// a lista de verificação que o técnico marca no Hoje dele, uma a uma, e cujo progresso o gestor vê no Estúdio da obra.
//  · De onde vêm: os passos da mão de obra do serviço no Catálogo (a mesma lista que o painel mostrava em «O que se faz»), com as horas
//    repartidas pelas horas da tarefa. Numa parte de um «MO Modelo» (uma tarefa por ofício), só os passos desse ofício.
//  · Sem passos no Catálogo, as instruções de sempre pelo nome da tarefa (trabalhoObra.ts: instrucoesDe).
//  · O gestor muda-as só nesta obra (juntar, mudar o texto, mudar a ordem, tirar): a lista fica na tarefa (Tarefa.micro) e a ficha do
//    Catálogo não muda.
//  · O técnico marca-as pelo id (ExecTarefa.passos). Os ids da lista que vem do Catálogo são 0, 1, 2…, os mesmos índices que o «Passo a
//    passo» já guardava: os registos antigos continuam certos. Uma microtarefa juntada à mão tem um id novo (nunca reaproveitado), por isso
//    mudar a ordem ou tirar uma não troca as marcas do técnico.
// Tudo aqui são funções puras; o motor (A.microtarefas) e os ecrãs chamam-nas. Não há tabela nova: a lista grava-se com o plano da obra
// (obra_guardar_negocio), e o técnico só mexe na execução da tarefa dele (exec.passos), que o servidor já lhe deixa gravar.
import { r2, type Estado, type Plano, type Tarefa } from "./motor";
import { custosDe, receitaDe } from "./v2/custosModelo";
import { instrucoesDe } from "./trabalhoObra";
import { tarefaMudelar, tarefasMudelarDe } from "./microtarefasMudelar";
import { microtarefasDoServico, servicosComMicrotarefas } from "./real/microtarefasServico";
import { FASES_MUDELAR } from "./dados/infraspeakMudelar";
import { TECNICOS } from "./equipa/tecnicos";

/** Uma microtarefa: o id (estável), o texto e as horas previstas (as do Catálogo; as juntadas à mão não têm). 25/11: `ref`, a tarefa da
 *  Mudelar no Infraspeak de onde veio (a checklist e quem faz lêem-se dela: dados/infraspeakMudelar.ts; não se gravam com o plano). */
export interface Micro { id: number; n: string; h?: number; ref?: string;
  /** 25/11 (Rúben: os «1 dia» do Infraspeak «são espera»): dias de espera (secagem, cura): contam nos dias da tarefa, não nas horas */ dias?: number;
  /** 25/11: a checklist e quem faz, quando vêm da ficha do serviço e não são as da tarefa do Infraspeak (`ref`) */ det?: string[]; quem?: string;
  /** 30/11 (Rúben: «as microtarefas divididas por dias»): o dia escolhido à mão, dentro da tarefa (0 = o primeiro dia da tarefa). Sem ele,
   *  o dia sai das horas (diasDasMicro). */ dia?: number;
  /** 30/11 (Rúben: «alterar apenas nessa obra o valor base da duração dessa microtask»): as horas de base (da lista de onde veio), quando
   *  o gestor mudou as horas só nesta obra */ hBase?: number;
  /** 30/11 (Rúben: «meter em cada microtarefa o técnico que vai estar alocado a fazer isso; se levar 2 horas, com 2 técnicos leva só
   *  uma»): quem a faz (ids dos técnicos: o responsável da tarefa e os técnicos dele). Sem ninguém, faz-a o técnico da tarefa. As horas
   *  (`h`) são o trabalho de uma pessoa; com N pessoas demora h ÷ N (horasCorridas) e cada uma faz h ÷ N. */ tecs?: string[];
  /** 2/12 (Rúben: «caso estejam selecionadas divisões, cada uma das áreas fica com as microtarefas»): a divisão da casa desta microtarefa
   *  (Tarefa.areas). As divididas têm o id da base + ID_AREA × a chave da área (a primeira guarda os ids e as marcas do técnico). */ area?: string;
  /** 2/12 (Rúben: «podem acontecer ao mesmo tempo se não houver dependência»): as microtarefas (ids) que têm de acabar antes desta começar.
   *  Sem elas, só espera pela mesma pessoa (agendaDasMicro). */ apos?: number[];
  /** 11/12 (análise da gestora de obra): as horas vieram de um rendimento (rendimentos.ts): qual, o valor, a medida da divisão e de onde */
  rend?: { tipo: string; valor: number; medida: number; origem: string; confirmado: boolean } }

/* ------------------------------------------------------------------ 30/11: quem faz cada microtarefa */
/** Quantas pessoas fazem a microtarefa (pelo menos uma: o técnico da tarefa). */
export const pessoasDaMicro = (m: Pick<Micro, "tecs">): number => Math.max(1, m.tecs?.length ?? 0);
/** O tempo que a microtarefa demora: as horas de trabalho a dividir por quem a faz (2 h com 2 técnicos = 1 h). */
export const duracaoDaMicro = (m: Pick<Micro, "h" | "tecs">): number => (m.h ?? 0) / pessoasDaMicro(m);
/**
 * 2/12 (Rúben: «se um técnico A faz uma e o técnico B faz outra, então elas podem acontecer ao mesmo tempo se não houver dependência,
 * podendo poupar tempo»). Quando cada microtarefa começa e acaba (em horas de trabalho desde o início da tarefa): cada pessoa faz as suas
 * pela ordem da lista; uma microtarefa com várias pessoas espera que todas estejam livres; as que dependem de outras (`apos`) esperam
 * que essas acabem. Sem ninguém escolhido, faz-a `dono` (o técnico da tarefa). Com uma só pessoa é a soma de sempre.
 */
export function agendaDasMicro(L: readonly Micro[], dono?: string | null, dur: (m: Micro) => number = duracaoDaMicro): Map<number, { ini: number; fim: number }> {
  const livre = new Map<string, number>(), res = new Map<number, { ini: number; fim: number }>();
  const eu = dono || "·";
  for (const m of L) {
    const quem = m.tecs?.length ? m.tecs : [eu];
    const dep = (m.apos ?? []).reduce((a, id) => Math.max(a, res.get(id)?.fim ?? 0), 0);
    const ini = quem.reduce((a, q) => Math.max(a, livre.get(q) ?? 0), dep);
    const fim = ini + Math.max(0, dur(m));
    for (const q of quem) livre.set(q, fim);
    res.set(m.id, { ini, fim });
  }
  return res;
}
/** O tempo que a lista demora: com uma pessoa, a soma das durações; com várias a trabalhar ao mesmo tempo, até a última acabar. */
export const horasCorridas = (L: readonly Micro[], dono?: string | null): number => {
  let fim = 0;
  for (const x of agendaDasMicro(L, dono).values()) fim = Math.max(fim, x.fim);
  return r2(fim);
};
/** Quanto do tempo o trabalho demora com as pessoas alocadas (1 = igual às horas de trabalho; 0,5 = metade). */
export function razaoCorrida(L: readonly Micro[], dono?: string | null): number {
  const soma = L.reduce((a, m) => a + (m.h ?? 0), 0);
  return soma > 0 ? horasCorridas(L, dono) / soma : 1;
}
/** O peso de cada microtarefa no tempo da tarefa (0 a 1, pela duração: com mais gente pesa menos); sem horas na lista, todas igual. */
export function pesosDasMicro(L: readonly Micro[]): Map<number, number> {
  const total = L.reduce((a, m) => a + duracaoDaMicro(m), 0);
  return new Map(L.map((m) => [m.id, total > 0 ? duracaoDaMicro(m) / total : L.length ? 1 / L.length : 0]));
}
/** O avanço da tarefa pelo tempo (0 a 1): o peso das microtarefas feitas. */
export function avancoPeloTempo(L: readonly Micro[], feitas: ReadonlySet<number>): number {
  const P = pesosDasMicro(L);
  return Math.min(1, L.reduce((a, m) => a + (feitas.has(m.id) ? P.get(m.id) ?? 0 : 0), 0));
}
/** As horas de trabalho de cada pessoa numa lista: cada microtarefa reparte-se por igual por quem a faz; as sem ninguém são de `dono`
 *  (o técnico da tarefa). */
export function horasPorPessoa(L: readonly Micro[], dono: string | null): Map<string, number> {
  const out = new Map<string, number>();
  for (const m of L) {
    const quem = m.tecs?.length ? m.tecs : dono ? [dono] : [];
    for (const x of quem) out.set(x, r2((out.get(x) ?? 0) + (m.h ?? 0) / quem.length));
  }
  return out;
}
/** De onde vem a lista que se mostra. */
export type OrigemMicro = "obra" | "servico" | "infraspeak" | "catalogo" | "instrucoes";

/** 25/11: as tarefas reais da Mudelar no Infraspeak para esta tarefa do plano (microtarefasMudelar.ts). */
export const microDoInfraspeak = (t: Tarefa, p?: Plano | null): Micro[] =>
  tarefasMudelarDe(t, p).map((x, id) => ({ id, n: x.n, ...(x.h ? { h: x.h } : {}), ...(x.dias ? { dias: x.dias } : {}), ref: x.ref }));
/** 25/11: uma microtarefa do Infraspeak que é espera («1 day»), gravada antes como 8 h por dia: passa a dias de espera (sem horas). */
export function comEspera(m: Micro): Micro {
  const x = tarefaMudelar(m.ref);
  if (!x?.dias || m.dias != null) return m;
  if (m.h != null && Math.abs(m.h - 8 * x.dias) > 0.01) return m;
  const { h: _h, ...resto } = m;
  return { ...resto, dias: x.dias };
}
/** A checklist e quem faz de uma microtarefa: os da ficha do serviço, senão os da tarefa do Infraspeak de onde veio. */
export function detalheMicro(m: Micro): { quem?: string; det: string[] } {
  const x = tarefaMudelar(m.ref);
  return { ...(m.quem ?? x?.quem ? { quem: m.quem ?? x?.quem } : {}), det: m.det ?? x?.det ?? [] };
}

/** Uma parte de um «MO Modelo» (várias tarefas do mesmo serviço, uma por ofício): a lista do serviço seria a da obra toda. */
const ehParte = (t: Tarefa, p?: Pick<Plano, "tasks"> | null): boolean => !!t.svcs[0] && !!p && p.tasks.filter((x) => x.svcs[0] === t.svcs[0]).length > 1;

/** 25/11: as microtarefas da ficha do serviço no Catálogo da organização (real/microtarefasServico.ts). A checklist e quem faz só se
 *  guardam na microtarefa quando diferem das da tarefa do Infraspeak de onde vieram. */
export function microDoServico(t: Tarefa, p?: Plano | null): Micro[] {
  if (ehParte(t, p)) return [];
  const L = microtarefasDoServico(t.svcs[0]);
  if (!L) return [];
  return L.map((x, id) => {
    const r = tarefaMudelar(x.ref), igual = !!r && r.det.length === x.checklist.length && r.det.every((d, k) => d === x.checklist[k]);
    return { id, n: x.nome, ...(x.horas != null ? { h: x.horas } : {}), ...(x.ref ? { ref: x.ref } : {}),
      ...(!igual && x.checklist.length ? { det: x.checklist } : {}), ...(x.quem && x.quem !== r?.quem ? { quem: x.quem } : {}) };
  });
}
/** A proposta para uma tarefa: a lista da ficha do serviço; sem ela, as tarefas da Mudelar no Infraspeak para este trabalho. */
function propostaSo(t: Tarefa, p?: Plano | null): { L: Micro[]; origem: "servico" | "infraspeak" } | null {
  const s = microDoServico(t, p);
  if (s.length) return { L: s, origem: "servico" };
  const i = microDoInfraspeak(t, p);
  return i.length ? { L: i, origem: "infraspeak" } : null;
}
/** 25/11 (obra 1048: «Demolição e remoção» e o extra «Demolição de parede» com as mesmas 21 tarefas): numa obra, cada tarefa do Infraspeak
 *  (ref) fica numa só tarefa do plano: na que tem mais horas (empate: a primeira). As outras não a repetem; uma lista que fica vazia
 *  deixa a tarefa com o Catálogo ou as instruções. */
function donoDasRefs(p: Plano): Map<string, Tarefa> {
  const dono = new Map<string, Tarefa>();
  for (const x of p.tasks) {
    for (const m of propostaSo(x, p)?.L ?? []) {
      if (!m.ref) continue;
      const atual = dono.get(m.ref);
      if (!atual || x.h > atual.h) dono.set(m.ref, x);
    }
  }
  return dono;
}
const cacheDono = new WeakMap<Plano, { chave: string; dono: Map<string, Tarefa> }>();
function donoDe(p: Plano): Map<string, Tarefa> {
  const chave = p.tasks.map((x) => `${x.nome}|${x.svcs[0] ?? ""}|${x.h}|${x.fase ?? ""}`).join("~");
  const c = cacheDono.get(p);
  if (c && c.chave === chave) return c.dono;
  const dono = donoDasRefs(p);
  cacheDono.set(p, { chave, dono });
  return dono;
}
export function propostaMicro(t: Tarefa, p?: Plano | null): { L: Micro[]; origem: "servico" | "infraspeak" } | null {
  const r = propostaSo(t, p);
  if (!r || !p || !p.tasks.includes(t)) return r;
  const dono = donoDe(p);
  const L = r.L.filter((m) => !m.ref || dono.get(m.ref) === t).map((m, id) => ({ ...m, id }));
  return L.length ? { L, origem: r.origem } : null;
}

/** Os passos da mão de obra do serviço da tarefa no Catálogo, com as horas repartidas pelas horas da tarefa. [] sem Catálogo. */
export function microDoCatalogo(S: Estado | null | undefined, t: Tarefa, p?: Plano | null): Micro[] {
  const sid = t.svcs[0];
  const s = sid && S ? S.svc[sid] : undefined;
  if (!S || !sid || !s) return [];
  let mo: { n: string; perfil: string; h: number }[];
  try {
    const C = custosDe(S);
    mo = (receitaDe(C, sid, s, S.cfg.alvo)?.mo ?? []).filter((m) => m.h > 0 && (m.n ?? "").trim());
    // numa parte de um «MO Modelo» (várias tarefas do mesmo serviço, uma por ofício), só os passos do ofício dela
    const partes = p ? p.tasks.filter((x) => x.svcs[0] === sid).length : 1;
    if (partes > 1 && mo.length) {
      const nomeDe = (id: string) => C.perfis.find((x) => x.id === id)?.n ?? id;
      const meus = mo.filter((m) => (t.perfilId ? m.perfil === t.perfilId : false) || nomeDe(m.perfil) === t.sk);
      if (meus.length) mo = meus;
    }
  } catch {
    return [];
  }
  const total = mo.reduce((a, m) => a + m.h, 0);
  return mo.map((m, id) => ({ id, n: m.n.trim(), ...(total > 0 && t.h > 0 ? { h: r2((m.h / total) * t.h) } : {}) }));
}

/** As instruções de sempre (pelo nome da tarefa), como microtarefas. */
export const microDasInstrucoes = (t: Tarefa): Micro[] => instrucoesDe(t).passos.map((n, id) => ({ id, n }));

/**
 * A lista de microtarefas de uma tarefa e de onde vem:
 *  1. a desta obra (o gestor mudou-a, ou fixou-a ao abrir o Estúdio);
 *  2. a que o técnico estava a ver quando marcou a primeira (exec.microDe): as marcas são dessa lista;
 *  3. com marcas antigas (de antes de 24/11, sem exec.microDe): as instruções, onde foram marcadas;
 *  4. 25/11: a lista da ficha do serviço no Catálogo; sem ela, as tarefas da Mudelar no Infraspeak para este trabalho;
 *  5. os passos do Catálogo (dois ou mais);
 *  6. as instruções pelo nome da tarefa.
 * Uma tarefa de correção tem sempre as instruções do pedido.
 */
export function microtarefasDe(t: Tarefa, S?: Estado | null, p?: Plano | null): { L: Micro[]; origem: OrigemMicro } {
  const r = microtarefasCru(t, S, p);
  return { ...r, L: r.L.map(comEspera) };
}
function microtarefasCru(t: Tarefa, S?: Estado | null, p?: Plano | null): { L: Micro[]; origem: OrigemMicro } {
  if (t.micro) return { L: t.micro.map((m) => ({ ...m })), origem: "obra" };
  const instrucoes = { L: microDasInstrucoes(t), origem: "instrucoes" as const };
  if (t.corrige != null || t.exec?.microDe === "instrucoes") return instrucoes;
  if (t.exec?.passos?.length && !t.exec.microDe) return instrucoes;
  const prop = t.exec?.microDe === "catalogo" ? null : propostaMicro(t, p);
  if (prop) return prop;
  // uma lista de verificação de um item só («Execução») não ajuda o técnico: aí ficam as instruções
  const c = microDoCatalogo(S, t, p);
  return c.length >= 2 ? { L: c, origem: "catalogo" } : instrucoes;
}
/** A lista a gravar na tarefa ao abrir o Estúdio (ou null se não muda):
 *  · sem lista própria e sem marcas: a que se mostra, se vem do Infraspeak ou do Catálogo (o técnico pode não ler o Catálogo);
 *  · 25/11 (Rúben: «refaz todos os serviços, faz overwrite sem comprometer o que já existe nos planos de obras: apenas alterar nomes e
 *    adicionar novos»): com as tarefas do Infraspeak para este trabalho, a lista que já existe (a da obra, ou aquela em que o técnico
 *    marcou) passa a elas pela ordem: cada microtarefa fica com o seu id e muda só o nome (e as horas); as que o técnico já marcou ficam
 *    como estão; as do Infraspeak que sobram juntam-se no fim, com ids novos; nada se apaga. Só uma vez (depois já têm a referência). */
export function porFixar(t: Tarefa, S?: Estado | null, p?: Plano | null): Micro[] | null {
  if (t.exec?.estado === "validada" || t.corrige != null) return null;
  // 2/12: a obra ficou com a lista que tinha quando o serviço mudou no Catálogo (servicoNasObras.ts)
  if (t.microFixa && t.micro) return null;
  // 30/11: as que o gestor tirou desta tarefa não voltam
  const fora = new Set(t.microTiradas ?? []);
  const inf = (propostaMicro(t, p)?.L ?? []).filter((x) => !fora.has(x.ref ?? "n:" + x.n));
  const marcas = t.exec?.passos ?? [];
  if (!inf.length) {
    // 25/11: uma lista posta pela app (do Infraspeak) que esta tarefa já não tem (outra tarefa da obra ficou com essas tarefas): volta à
    // lista de sempre (os passos do Catálogo ou as instruções)
    if (t.micro && !t.microMao && !marcas.length && !t.exec && t.micro.length && t.micro.every((m) => m.ref)) {
      const c = microDoCatalogo(S, t, p);
      return c.length >= 2 ? c : microDasInstrucoes(t);
    }
    if (t.micro) return null;
    const r = microtarefasDe(t, S, p);
    return r.origem === "catalogo" && !marcas.length ? r.L : null;
  }
  // 25/11 (obra 1048): uma lista posta pela app (nem mudada à mão, nem marcada pelo técnico) troca-se pela proposta certa, por inteiro
  const chaveP = (m: Micro) => m.ref ?? 'n:' + m.n;
  if (t.micro && !t.microMao && !marcas.length && !t.exec) {
    const iguais = t.micro.length === inf.length && t.micro.every((m, k) => chaveP(m) === chaveP(inf[k]) && m.n === inf[k].n);
    return iguais ? null : inf;
  }
  // a lista que existe: a da obra; sem ela, aquela em que o técnico marcou (se marcou)
  const base = t.micro ? t.micro.map((m) => ({ ...m })) : marcas.length ? microtarefasDe(t, S, p).L : [];
  if (!base.length) return inf;
  // cada microtarefa da proposta pela sua chave (a tarefa do Infraspeak; sem ela, o nome)
  const chave = (m: Micro) => m.ref ?? "n:" + m.n;
  const jaTem = new Set(base.map(chave));
  if (inf.every((x) => jaTem.has(chave(x)))) return null;
  const feitas = microFeitas(t, base);
  let livre = Math.max(-1, ...base.map((m) => m.id), ...marcas) + 1;
  const usadas = new Set<string>();
  const L = base.map((m, k) => {
    const x = inf[k];
    if (!x || feitas.has(m.id) || (m.ref && jaTem.has(m.ref)) || jaTem.has(chave(x))) return m;
    usadas.add(chave(x));
    const { id: _id, ...resto } = x;
    return { ...resto, id: m.id };
  });
  for (const x of inf) if (!usadas.has(chave(x)) && !jaTem.has(chave(x))) L.push({ ...x, id: livre++ });
  return L;
}
export const listaMicro = (t: Tarefa, S?: Estado | null, p?: Plano | null): Micro[] => microtarefasDe(t, S, p).L;

/** 25/11 (Rúben: «30 microtarefas que somam mais de 20 h e o plano diz 2 dias: está errado; cria uma regra que ajusta o plano»). As horas
 *  que as microtarefas da tarefa somam (as do Infraspeak ou da ficha do serviço); null sem horas nelas ou com as instruções gerais.
 *  A regra (motor: ajustarHorasPelasMicro): uma tarefa nunca tem menos horas no plano do que esta soma. */
export function horasDasMicro(t: Tarefa, S?: Estado | null, p?: Plano | null): number | null {
  const r = microtarefasDe(t, S, p);
  if (r.origem === "instrucoes" || r.origem === "catalogo") return null;
  const h = r.L.reduce((a, m) => a + (m.h ?? 0), 0);
  return h > 0 ? r2(h) : null;
}
/** Os dias de espera das microtarefas (secagens e curas: os «1 day» do Infraspeak). 25/11 (Rúben: «só a maior»): as esperas de uma
 *  tarefa correm ao mesmo tempo (as paredes e o chão secam juntos): conta a maior, não a soma. */
export function esperaDasMicro(t: Tarefa, S?: Estado | null, p?: Plano | null): number {
  const r = microtarefasDe(t, S, p);
  if (r.origem === "instrucoes" || r.origem === "catalogo") return 0;
  return r.L.reduce((a, m) => Math.max(a, m.dias ?? 0), 0);
}
/** A soma das esperas (como a regra as contava antes de 25/11, para corrigir os dias que ficaram a mais). */
function esperaSomada(t: Tarefa, S?: Estado | null, p?: Plano | null): number {
  const r = microtarefasDe(t, S, p);
  if (r.origem === "instrucoes" || r.origem === "catalogo") return 0;
  return r.L.reduce((a, m) => a + (m.dias ?? 0), 0);
}
const meia = (h: number) => Math.max(0.5, Math.round(h * 2) / 2);
const diasDe = (h: number) => Math.max(1, Math.ceil(h / 8 - 1e-9));
/**
 * O ajuste que a regra pede a uma tarefa por começar (ou null):
 *  · as horas nunca abaixo das que as microtarefas somam (só trabalho);
 *  · os dias nunca abaixo dos dias desse trabalho mais os dias de espera;
 *  · 25/11 (Rúben: «são espera»): horas que a regra subiu antes contando a espera como 8 h por dia voltam ao trabalho real (sem descer
 *    abaixo das horas do orçamento, `hOrc`).
 */
export function ajustePorFazer(t: Tarefa, S?: Estado | null, p?: Plano | null, hOrc?: number): { h: number; dur: number } | null {
  if (t.exec || t.corrige != null) return null;
  // as horas do orçamento (a base do plano), quando a base está alinhada com as tarefas: o motor e os contadores contam igual
  if (hOrc == null && p?.base && p.base.length === p.tasks.length) hOrc = p.base[p.tasks.indexOf(t)]?.h;
  const soma = horasDasMicro(t, S, p), espera = esperaDasMicro(t, S, p);
  if (soma == null && !espera) return null;
  // 25/11: só se mexe quando as microtarefas pedem mais horas (arredonda para cima, à meia hora) ou na correção da espera; nunca só por
  // arredondar (antes, 4,66 h passavam a 4,5 h e a tarefa perdia um dia)
  const cima = (x: number) => Math.max(0.5, Math.ceil(x * 2 - 1e-9) / 2);
  let h = t.h;
  // a correção: as horas que a regra antiga subiu com as esperas a 8 h (somadas) voltam ao orçamento, ou ao trabalho se for mais
  const somada = esperaSomada(t, S, p);
  if (somada && soma != null && Math.abs(t.h - meia(soma + 8 * somada)) < 0.51 && t.h > soma + 0.25) h = hOrc != null && hOrc >= soma ? hOrc : cima(soma);
  if (soma != null && soma > h + 0.25) h = cima(soma);
  // a subir (ou igual), os dias nunca encolhem; a corrigir para baixo (a espera contada como horas), os dias são o trabalho mais a espera
  // sem horas novas nem espera, os dias ficam (uma tarefa com mais pessoas tem menos dias do que horas ÷ 8)
  // 30/11: com várias pessoas numa microtarefa, os dias contam o tempo que o trabalho demora (as horas ÷ quem as faz), não as horas
  const rz = soma != null ? razaoCorrida(microtarefasDe(t, S, p).L, t.tec) : 1;
  let dur = h < t.h ? diasDe(h * rz) + espera : h > t.h || espera ? Math.max(diasDe(h * rz) + espera, t.dur) : t.dur;
  // 25/11: dias que a regra pôs com as esperas somadas descem para a maior espera
  if (somada > espera && h === t.h && t.dur === diasDe(h) + somada) dur = diasDe(h) + espera;
  return h !== t.h || dur !== t.dur ? { h, dur } : null;
}
/** 25/11 (Rúben: «a empresa absorve»): as horas acima do orçamento que vêm da regra das microtarefas (as horas da tarefa são as que as
 *  microtarefas pedem). null: não se sabe (sem base alinhada, ou as horas não vêm da regra); 0: nenhuma. */
export function horasDaEmpresa(t: Tarefa, S?: Estado | null, p?: Plano | null): number | null {
  if (!p?.base || p.base.length !== p.tasks.length) return null;
  const baseH = p.base[p.tasks.indexOf(t)]?.h;
  if (baseH == null) return null;
  if (t.h <= baseH + 0.001) return t.hNossa ? 0 : null;
  const soma = horasDasMicro(t, S, p);
  if (soma == null) return null;
  const cima = Math.max(0.5, Math.ceil(soma * 2 - 1e-9) / 2);
  return Math.abs(t.h - cima) < 0.01 ? r2(t.h - baseH) : null;
}
/** Há alguma coisa a ajustar nesta tarefa (para os contadores). */
export const horasPorSubir = (t: Tarefa, S?: Estado | null, p?: Plano | null): number | null => ajustePorFazer(t, S, p)?.h ?? null;

/** As microtarefas marcadas pelo técnico (os ids), só as que ainda estão na lista. */
export function microFeitas(t: Tarefa, L: Micro[]): Set<number> {
  const ids = new Set(L.map((m) => m.id));
  return new Set((t.exec?.passos ?? []).filter((k) => ids.has(k)));
}

/** Quantas estão feitas e quantas são (uma tarefa validada conta tudo como feito). */
export function progressoMicro(t: Tarefa, S?: Estado | null, p?: Plano | null): { feitas: number; total: number } {
  const L = listaMicro(t, S, p);
  if (t.exec?.estado === "validada") return { feitas: L.length, total: L.length };
  return { feitas: microFeitas(t, L).size, total: L.length };
}

/** O texto das microtarefas marcadas (pela ordem da lista), para o registo do dia. */
export const nomesFeitos = (t: Tarefa, L: Micro[]): string[] => { const f = microFeitas(t, L); return L.filter((m) => f.has(m.id)).map((m) => m.n); };

/* ------------------------------------------------------------------ o gestor muda a lista desta obra */
export type MudancaMicro =
  // 30/11: juntar da lista (a biblioteca): com as horas de base, a referência, os pontos e a espera
  | { k: "juntar"; n: string; h?: number; ref?: string; det?: string[]; dias?: number; quem?: string; /** 2/12: na lista de uma divisão */ area?: string }
  // 30/11 (Rúben: «alterar apenas nessa obra o valor base da duração dessa microtask»)
  | { k: "horas"; id: number; h: number }
  // 2/12 (Rúben: «permitir editar dias de espera»): os dias de espera (secagem, cura) de uma microtarefa, só nesta obra (0 tira-a)
  | { k: "espera"; id: number; dias: number }
  | { k: "mudar"; id: number; n: string }
  | { k: "mover"; id: number; para: number }
  | { k: "tirar"; id: number }
  // 27/11 (Rúben: «ao editar as tasks também devemos poder editar os pontos, o tal detalhe por bullets»)
  | { k: "pontos"; id: number; det: string[] }
  // 30/11 (Rúben: «as microtarefas divididas por dias»): o dia dentro da tarefa (0 = o primeiro); null volta ao dia pelas horas
  | { k: "dia"; id: number; dia: number | null }
  // 30/11 (Rúben: «em cada microtarefa o técnico que vai estar alocado»): quem a faz ([] volta ao técnico da tarefa)
  | { k: "tecs"; id: number; tecs: string[] }
  // 2/12 (Rúben: «ao mesmo tempo se não houver dependência»): só começa depois destas (ids); [] tira a dependência
  | { k: "apos"; id: number; apos: number[] }
  // 2/12 (Rúben: «caso tenha técnicos dentro do técnico, selecionar um ou vários dos seus técnicos para esta função, o que diminui o tempo
  // da tarefa»): os técnicos do responsável que o ajudam na tarefa toda (todas as microtarefas); [] volta a ser só o responsável
  | { k: "ajudantes"; tecs: string[] }
  // 2/12 (Rúben: «temos de ser super flexíveis»): a microtarefa passa para outra divisão da tarefa (null: para nenhuma, as «outras»)
  | { k: "area"; id: number; area: string | null }
  // 2/12: quem faz uma divisão inteira (todas as microtarefas dela); [] volta ao técnico da tarefa
  | { k: "quemArea"; area: string; tecs: string[] };

const limpo = (s: string) => s.replace(/\s+/g, " ").trim().slice(0, 200);

/** Fixa na tarefa a lista que se mostra (antes de a mudar). */
export function fixarMicro(t: Tarefa, S?: Estado | null, p?: Plano | null): Micro[] {
  if (!t.micro) t.micro = listaMicro(t, S, p);
  return t.micro;
}

/** Aplica uma mudança à lista desta obra. Devolve o texto do que mudou (para o histórico), ou null se nada mudou. */
export function mudarMicro(t: Tarefa, m: MudancaMicro, S?: Estado | null, p?: Plano | null): string | null {
  const antes = t.micro;
  const L = [...fixarMicro(t, S, p)];
  const i = "id" in m ? L.findIndex((x) => x.id === m.id) : -1;
  let texto: string | null = null;
  if (m.k === "juntar") {
    const n = limpo(m.n);
    if (n) {
      // um id que nunca foi usado (nem na lista, nem nas marcas antigas do técnico)
      const id = Math.max(-1, ...L.map((x) => x.id), ...(t.exec?.passos ?? [])) + 1;
      const h = m.h != null && Number.isFinite(m.h) && m.h > 0 ? r2(m.h) : undefined;
      const k = m.ref ?? "n:" + n;
      if (t.microTiradas?.includes(k)) { t.microTiradas = t.microTiradas.filter((x) => x !== k); if (!t.microTiradas.length) delete t.microTiradas; }
      L.push({ id, n, ...(h != null ? { h } : {}), ...(m.ref ? { ref: m.ref } : {}), ...(m.det?.length ? { det: m.det.map(limpo).filter(Boolean) } : {}),
        ...(m.dias ? { dias: m.dias } : {}), ...(m.quem ? { quem: m.quem } : {}), ...(m.area ? { area: m.area } : {}) });
      texto = `juntou «${n}»${h != null ? ` (${String(h).replace(".", ",")} h)` : ""}`;
    }
  } else if (i >= 0 && m.k === "mudar") {
    const n = limpo(m.n);
    if (n && n !== L[i].n) {
      // 2/12 (Rúben: «quando se edita o nome, muda em todo o lado»): a mesma microtarefa nas outras divisões da tarefa (a mesma da
      // lista base, ou o mesmo nome) e na lista base (as divisões novas já vêm com o nome novo)
      const velho = L[i].n, daBase = new Set((t.microBase ?? []).map((b) => b.id % ID_AREA)), chave = L[i].id % ID_AREA;
      const igual = (x: Micro) => x.n === velho || (!!L[i].area && !!x.area && daBase.has(chave) && x.id % ID_AREA === chave);
      let k = 0;
      for (let j = 0; j < L.length; j++) if (j === i || igual(L[j])) { L[j] = { ...L[j], n }; k++; }
      if (t.microBase) t.microBase = t.microBase.map((b) => (b.n === velho || (daBase.has(chave) && b.id % ID_AREA === chave) ? { ...b, n } : b));
      texto = `«${velho}» passou a «${n}»${k > 1 ? ` (em ${k} divisões)` : ""}`;
    }
  } else if (i >= 0 && m.k === "mover") {
    const para = Math.max(0, Math.min(L.length - 1, m.para));
    if (para !== i) { const [x] = L.splice(i, 1); L.splice(para, 0, x); texto = `«${x.n}» mudou de lugar`; }
  } else if (i >= 0 && m.k === "pontos") {
    const det = m.det.map((x) => limpo(x)).filter(Boolean).slice(0, 30);
    const agora = detalheMicro(L[i]).det;
    if (JSON.stringify(det) !== JSON.stringify(agora)) { L[i] = { ...L[i], det }; texto = `os pontos de «${L[i].n}» mudaram (${det.length})`; }
  } else if (i >= 0 && m.k === "dia") {
    const dia = m.dia == null ? undefined : Math.max(0, Math.min(Math.max(1, t.dur) - 1, Math.round(m.dia)));
    if (dia !== L[i].dia) {
      const { dia: _d, ...resto } = L[i];
      L[i] = dia == null ? resto : { ...resto, dia };
      texto = dia == null ? `«${L[i].n}» volta ao dia pelas horas` : `«${L[i].n}» passou para o dia ${dia + 1} da tarefa`;
    }
  } else if (i >= 0 && m.k === "tecs") {
    const tecs = [...new Set(m.tecs.filter((x) => typeof x === "string" && x))].slice(0, 12);
    if (JSON.stringify(tecs) !== JSON.stringify(L[i].tecs ?? [])) {
      const { tecs: _t, ...resto } = L[i];
      L[i] = tecs.length ? { ...resto, tecs } : resto;
      const nomes = tecs.map((x) => (TECNICOS.find((y) => y.id === x)?.n ?? x).split(" ")[0]);
      const f = (x: number) => String(r2(x)).replace(".", ",");
      texto = !tecs.length ? `«${L[i].n}» volta ao técnico da tarefa`
        : `«${L[i].n}» com ${nomes.join(" e ")}${tecs.length > 1 && (L[i].h ?? 0) > 0 ? ` (${f(L[i].h!)} h ÷ ${tecs.length} = ${f(duracaoDaMicro(L[i]))} h)` : ""}`;
    }
  } else if (m.k === "ajudantes") {
    const dono = t.tec;
    const aj = dono ? [...new Set(m.tecs.filter((x) => typeof x === "string" && x && x !== dono))].slice(0, 11) : [];
    const L2 = L.map((x): Micro => { const { tecs: _t, ...resto } = x; return aj.length && dono ? { ...resto, tecs: [dono, ...aj] } : resto; });
    if (L.length && JSON.stringify(L2) !== JSON.stringify(L)) {
      L.splice(0, L.length, ...L2);
      const nome = (x: string) => (TECNICOS.find((y) => y.id === x)?.n ?? x).split(" ")[0];
      texto = aj.length ? `${nome(dono!)} com ${aj.map(nome).join(" e ")} na tarefa toda (${aj.length + 1} pessoas)` : `só ${dono ? nome(dono) : "o técnico da tarefa"} na tarefa toda`;
    }
  } else if (i >= 0 && m.k === "apos") {
    const ok = new Set(L.map((x) => x.id));
    const apos = [...new Set(m.apos)].filter((x) => x !== L[i].id && ok.has(x)).slice(0, 10);
    if (JSON.stringify(apos) !== JSON.stringify(L[i].apos ?? [])) {
      const { apos: _a, ...resto } = L[i];
      L[i] = apos.length ? { ...resto, apos } : resto;
      const nomes = apos.map((x) => `«${L.find((y) => y.id === x)?.n ?? x}»`);
      texto = apos.length ? `«${L[i].n}» só começa depois de ${nomes.join(" e ")}` : `«${L[i].n}» já não espera por outra microtarefa`;
    }
  } else if (i >= 0 && m.k === "horas") {
    const h = Math.max(0, Math.round((Number.isFinite(m.h) ? m.h : 0) * 4) / 4);
    if (h !== (L[i].h ?? 0)) {
      const base = L[i].hBase ?? L[i].h;
      const { hBase: _b, ...resto } = L[i];
      L[i] = { ...resto, h, ...(base != null && base !== h ? { hBase: base } : {}) };
      const f = (x: number) => String(x).replace(".", ",");
      texto = `«${L[i].n}»: ${f(base ?? 0)} → ${f(h)} h (só nesta obra)`;
    }
  } else if (i >= 0 && m.k === "espera") {
    const N = Math.max(0, Math.min(30, Math.round(Number.isFinite(m.dias) ? m.dias : 0)));
    const e0 = L[i].dias ?? 0;
    if (N !== e0) {
      L[i] = { ...L[i], dias: N };
      const f = (x: number) => (x ? `${x} ${x === 1 ? "dia" : "dias"}` : "sem espera");
      texto = `«${L[i].n}»: espera de ${f(e0)} para ${f(N)} (só nesta obra)`;
    }
  } else if (i >= 0 && m.k === "tirar") {
    texto = `tirou «${L[i].n}»`;
    // 30/11: fica registada, para a atualização pelo Infraspeak não a voltar a juntar
    const k = L[i].ref ?? "n:" + L[i].n;
    if (!(t.microTiradas ?? []).includes(k)) t.microTiradas = [...(t.microTiradas ?? []), k];
    L.splice(i, 1);
  }
  else if (i >= 0 && m.k === "area") {
    const para = m.area == null ? null : (t.areas ?? []).find((a) => a.nome === m.area) ?? null;
    if ((m.area == null || para) && (L[i].area ?? null) !== (para?.nome ?? null) && !(t.exec?.passos ?? []).includes(L[i].id)) {
      // um id novo no lugar da divisão (os ids das divisões são a chave × ID_AREA + o da base)
      const k = para ? para.k ?? (t.areas ?? []).indexOf(para) : 0;
      const novo = Math.max(0, ...L.map((x) => x.id % ID_AREA), ...(t.exec?.passos ?? []).map((x) => x % ID_AREA)) + 1 + (para ? ID_AREA * k : 0);
      const { area: _a, dia: _d, apos: _p, ...resto } = L[i];
      const velho = L[i].id;
      L[i] = { ...resto, id: novo, ...(para ? { area: para.nome } : {}) };
      for (const x of L) if (x.apos?.includes(velho)) { x.apos = x.apos.filter((y) => y !== velho); if (!x.apos.length) delete x.apos; }
      texto = para ? `«${L[i].n}» passou para ${para.nome}` : `«${L[i].n}» já não é de nenhuma divisão`;
    }
  } else if (m.k === "quemArea") {
    const tecs = [...new Set(m.tecs.filter((x) => typeof x === "string" && x))].slice(0, 12);
    let n = 0;
    for (let j = 0; j < L.length; j++) {
      if (L[j].area !== m.area) continue;
      const { tecs: _t, ...resto } = L[j];
      const novo = tecs.length && !(tecs.length === 1 && tecs[0] === t.tec) ? { ...resto, tecs } : resto;
      if (JSON.stringify(novo) !== JSON.stringify(L[j])) { L[j] = novo; n++; }
    }
    if (n) {
      const nomes = tecs.map((x) => (TECNICOS.find((y) => y.id === x)?.n ?? x).split(" ")[0]);
      texto = tecs.length ? `${m.area} com ${nomes.join(" e ")} (${n} ${n === 1 ? "microtarefa" : "microtarefas"})` : `${m.area} volta ao técnico da tarefa`;
    }
  }
  if (!texto) { if (antes === undefined) delete t.micro; return null; }
  t.micro = L;
  return texto;
}

/* ------------------------------------------------------------------ 2/12: as microtarefas pelas divisões da casa */
/** O salto dos ids de cada divisão (a chave da área × ID_AREA + o id da base). */
export const ID_AREA = 100000;
/** A lista da tarefa repartida pelas divisões: cada uma com a lista da base, as horas pela parte dela (0 a 1). O que o gestor mudou numa
 *  microtarefa de uma divisão (o texto, quem a faz, o dia, os pontos, as horas à mão) fica; as juntadas à mão numa divisão também. */
export function dividirPelasAreas(base: readonly Micro[], atual: readonly Micro[], areas: readonly { nome: string; k: number; parte: number }[]): Micro[] {
  const porId = new Map(atual.map((m) => [m.id, m]));
  const baseDe = new Map(base.map((b) => [b.id % ID_AREA, b]));
  const out: Micro[] = [];
  for (const a of areas) {
    // 2/12 (Rúben, 1050: «ao editar e adicionar onde se faz, todas as correções que fizemos nas microtarefas voltam atrás, perdemos tudo»):
    // a divisão que já tem a lista dela fica com ela como está (o que se tirou, juntou, mudou de ordem, de nome, de dia, as pessoas, a
    // espera, as horas postas à mão); só as horas que vêm da base se repartem pela parte nova. Só uma divisão nova recebe a lista da base.
    const ja = atual.filter((m) => m.area === a.nome);
    if (ja.length) {
      for (const v of ja) {
        const b = Math.floor(v.id / ID_AREA) === a.k ? baseDe.get(v.id % ID_AREA) : undefined;
        if (!b || b.h == null || (v.hBase != null && v.h != null && v.hBase !== b.hBase)) { out.push(v); continue; }
        const { hBase: _h, ...r } = v;
        out.push({ ...r, h: r2(b.h * a.parte) });
      }
      continue;
    }
    for (const b of base) {
    const id = (b.id % ID_AREA) + ID_AREA * a.k, v0 = porId.get(id), v = v0 && (!v0.area || v0.area === a.nome) ? v0 : undefined;
    const { hBase: _b, area: _a, ...limpa } = b;
    const h = b.h != null ? r2(b.h * a.parte) : undefined;
    const novo: Micro = { ...limpa, id, area: a.nome, ...(h != null ? { h } : {}) };
    if (!v) { out.push(novo); continue; }
    out.push({ ...novo, n: v.n, ...(v.tecs ? { tecs: v.tecs } : {}), ...(v.dia != null ? { dia: v.dia } : {}), ...(v.det ? { det: v.det } : {}),
      // as horas postas à mão numa divisão ficam; as da tarefa inteira (antes de repartir) repartem-se como as outras
      ...(v.dias != null ? { dias: v.dias } : {}), ...(v.area === a.nome && v.hBase != null && v.h != null && v.hBase !== b.hBase ? { h: v.h, hBase: v.hBase } : {}) });
    }
  }
  const ids = new Set(out.map((m) => m.id)), daBase = new Set(base.map((b) => b.id % ID_AREA));
  for (const m of atual) if (m.area && areas.some((a) => a.nome === m.area) && !ids.has(m.id)) out.push(m);
  // 2/12: as que não são de nenhuma divisão (os serviços sem divisão de uma tarefa junta) ficam como estão
  for (const m of atual) if (!m.area && !daBase.has(m.id % ID_AREA) && !ids.has(m.id)) out.push(m);
  return out;
}
/** 2/12: se a lista da tarefa tem de se repartir pelas divisões: ainda não se repartiu, ou repartiu-se com as horas da tarefa inteira
 *  numa divisão (antes de 0d816419 a primeira divisão ficava com as horas postas à mão na tarefa toda). */
export function porRepartir(t: Pick<Tarefa, "areas" | "micro" | "microBase">, lista: readonly Micro[]): boolean {
  if (!t.areas?.length || !lista.length) return false;
  const M = t.micro ?? [];
  if (!M.some((m) => m.area)) return true;
  const base = new Map((t.microBase ?? []).map((b) => [b.id, b]));
  return M.some((m) => m.area && m.hBase != null && base.get(m.id % ID_AREA)?.hBase === m.hBase);
}
/** A lista sem divisões: a base, com o que o gestor mudou nas da primeira divisão (os mesmos ids). */
export function juntarAsAreas(base: readonly Micro[], atual: readonly Micro[]): Micro[] {
  const porId = new Map(atual.map((m) => [m.id, m]));
  return base.map((b) => { const v = porId.get(b.id); const { area: _a, ...x } = b; return v ? { ...x, n: v.n, ...(v.tecs ? { tecs: v.tecs } : {}), ...(v.det ? { det: v.det } : {}) } : x; });
}

/* ------------------------------------------------------------------ 30/11: os dias de espera de uma tarefa (secagens, curas) */
// Rúben: «há tarefas que estão a gerar dias de espera […] quando há dias de espera, identificar no Gantt e permitir clicar para retirar ou
// aumentar, e isso muda dinamicamente todo o plano». A espera de uma tarefa é a maior das microtarefas (`dias`).
/** A espera da tarefa na barra do plano: quantos dias são e onde ficam dentro da tarefa (`ini`: 0 = o primeiro dia; `len` dias). A lista
 *  é a desta obra (t.micro, que o Estúdio fixa ao abrir). null: sem espera. */
export function esperaNaTarefa(t: Pick<Tarefa, "dur" | "micro">): { dias: number; ini: number; len: number } | null {
  const L = (t.micro ?? []).map(comEspera);
  const dias = L.reduce((a, m) => Math.max(a, m.dias ?? 0), 0);
  if (!dias) return null;
  const D = Math.max(1, Math.round(t.dur || 1)), len = Math.min(dias, D);
  // a espera são os dias antes da microtarefa de trabalho que vem a seguir a ela (a espera empurra-a); sem nenhuma, os últimos dias
  const k = L.findIndex((x) => x.dias === dias), seguinte = L.slice(k + 1).find((x) => !x.dias);
  const fim = seguinte ? diasDasMicro(t, L).get(seguinte.id) ?? D : D;
  return { dias, ini: Math.max(0, Math.min(D - len, fim - len)), len };
}
/** A lista com a espera da tarefa em `n` dias: as microtarefas com a maior espera ficam com `n`; as outras nunca acima. Tirar (0) deixa
 *  `dias: 0` na microtarefa, para a espera da lista de onde veio (o Infraspeak) não voltar (comEspera). */
export function listaComEspera(L: readonly Micro[], n: number): Micro[] {
  const N = Math.max(0, Math.round(Number.isFinite(n) ? n : 0)), max = L.reduce((a, m) => Math.max(a, m.dias ?? 0), 0);
  return L.map((m) => (m.dias ? { ...m, dias: m.dias === max ? N : Math.min(m.dias, N) } : m));
}

/* ------------------------------------------------------------------ 30/11: a tarefa segue as microtarefas desta obra */
/** As mudanças que mexem nas horas da lista (e, por isso, nas horas e nos dias da tarefa). */
export const mexeNasHoras = (m: MudancaMicro): boolean => m.k === "horas" || m.k === "espera" || m.k === "tirar" || m.k === "tecs" || m.k === "ajudantes" || m.k === "quemArea" || m.k === "apos" || (m.k === "juntar" && ((m.h ?? 0) > 0 || (m.dias ?? 0) > 0));
/** 2/12: os técnicos que ajudam o responsável na tarefa toda (estão em todas as microtarefas), e os que só estão nalgumas. */
export function ajudantesDaLista(L: readonly Micro[], dono: string | null): { todos: string[]; alguns: string[] } {
  if (!L.length) return { todos: [], alguns: [] };
  const conta = new Map<string, number>();
  for (const m of L) for (const x of new Set(m.tecs ?? [])) if (x !== dono) conta.set(x, (conta.get(x) ?? 0) + 1);
  const todos = [...conta].filter(([, n]) => n === L.length).map(([x]) => x), alguns = [...conta].filter(([, n]) => n < L.length).map(([x]) => x);
  return { todos, alguns };
}
/** O que, na lista, decide as horas e os dias da tarefa: as horas de trabalho, o tempo que demoram (com quem as faz) e a maior espera. */
export const pesoDaLista = (L: readonly Micro[], dono?: string | null): string =>
  `${r2(L.reduce((x, y) => x + (y.h ?? 0), 0))}|${horasCorridas(L, dono)}|${L.reduce((x, y) => Math.max(x, y.dias ?? 0), 0)}`;
/** O ritmo da tarefa (horas por dia de trabalho), para os dias acompanharem as horas: nunca menos de 8 h (um técnico); uma tarefa com
 *  mais gente (menos dias do que horas ÷ 8) guarda esse ritmo. */
export const ritmoDaTarefa = (t: Pick<Tarefa, "h" | "dur"> & { tec?: string | null }, L: readonly Micro[]): number => {
  const espera = L.reduce((a, m) => Math.max(a, m.dias ?? 0), 0);
  // 30/11: o ritmo mede-se no tempo que o trabalho demora (com várias pessoas numa microtarefa, menos do que as horas)
  return Math.max(8, (t.h * razaoCorrida(L, t.tec)) / Math.max(1, t.dur - espera));
};
/**
 * 30/11 (Rúben: «a duração está a ser calculada a partir das microtarefas […] esta obra vai ser menor do que o total das microtarefas»).
 * As horas e os dias da tarefa pela lista desta obra: as horas são a soma das microtarefas; os dias, essas horas ao ritmo da tarefa mais a
 * maior espera (nunca menos de `min`). null: a lista não tem horas.
 */
export function tarefaPelasMicro(t: Pick<Tarefa, "h" | "dur"> & { tec?: string | null }, L: readonly Micro[], ritmo: number, min = 1): { h: number; dur: number } | null {
  const soma = r2(L.reduce((a, m) => a + (m.h ?? 0), 0));
  if (!(soma > 0)) return null;
  const espera = L.reduce((a, m) => Math.max(a, m.dias ?? 0), 0);
  // 30/11 (Rúben: «se levar 2 horas, com 2 técnicos leva só uma»): as horas da tarefa são o trabalho (a soma); os dias, o tempo que demora
  return { h: soma, dur: Math.max(min, Math.max(1, Math.ceil(horasCorridas(L, t.tec) / Math.max(8, ritmo) - 1e-9)) + espera) };
}

/** Uma microtarefa da lista (a biblioteca): as das fichas dos serviços (na base) e as da Mudelar no Infraspeak, sem repetidas. */
export interface MicroDaLista { chave: string; n: string; h?: number; dias?: number; ref?: string; det: string[]; quem?: string; de: string }
const semAc = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
export const chaveMicro = (m: { ref?: string; n: string }): string => m.ref ?? "n:" + semAc(m.n);
export function bibliotecaMicro(S?: Estado | null): MicroDaLista[] {
  const out: MicroDaLista[] = [], vistas = new Set<string>();
  const por = (x: MicroDaLista) => { if (vistas.has(x.chave)) return; vistas.add(x.chave); out.push(x); };
  for (const sid of servicosComMicrotarefas()) {
    const de = S?.svc[sid]?.n ?? "Serviço do Catálogo";
    for (const x of microtarefasDoServico(sid) ?? []) por({ chave: chaveMicro({ ref: x.ref, n: x.nome }), n: x.nome, ...(x.horas != null ? { h: x.horas } : {}), ...(x.ref ? { ref: x.ref } : {}), det: x.checklist, ...(x.quem ? { quem: x.quem } : {}), de });
  }
  for (const f of FASES_MUDELAR) {
    const de = `${f.obra === "wc" ? "Casa de banho" : "Cozinha"} · ${f.nome}`;
    f.tarefas.forEach((x, k) => { const ref = `${f.obra}.${f.fase}.${k}`; por({ chave: ref, n: x.n, ...(x.h ? { h: x.h } : {}), ...(x.dias ? { dias: x.dias } : {}), ref, det: x.det, quem: x.quem, de }); });
  }
  return out;
}
/** Procura na lista (as palavras todas, sem acentos), sem as que a tarefa já tem. */
export function procurarNaLista(B: readonly MicroDaLista[], q: string, ja: readonly Micro[]): MicroDaLista[] {
  const tem = new Set(ja.map(chaveMicro)), pal = semAc(q).split(" ").filter(Boolean);
  return B.filter((x) => !tem.has(x.chave) && pal.every((w) => semAc(`${x.n} ${x.de}`).includes(w)));
}

/* ------------------------------------------------------------------ 30/11: as microtarefas pelos dias da tarefa */
/**
 * 30/11 (Rúben: «preciso que as microtarefas estejam divididas por dias»). O dia de cada microtarefa dentro da tarefa (0 = o primeiro
 * dia da tarefa, até t.dur − 1), pela ordem da lista:
 *  · com horas: as horas de trabalho enchem os dias de trabalho por igual (dias da tarefa menos os de espera); a microtarefa fica no dia
 *    em que começa;
 *  · uma espera (secagem, cura: `dias`) fica no dia em que começa e empurra as seguintes esses dias (as esperas correm juntas: a maior);
 *  · sem horas (as instruções), repartem-se pelo número;
 *  · o dia escolhido à mão (`dia`) manda nessa microtarefa e não mexe nas outras.
 * Tudo limitado ao último dia da tarefa.
 */
/** 2/12: os dias de trabalho de uma microtarefa (pelas horas de cada pessoa, 8 h por dia); uma espera sem horas não tem trabalho. */
export function diasDeTrabalhoDaMicro(m: Pick<Micro, "h" | "tecs" | "dias">): number {
  const h = duracaoDaMicro(m);
  return h > 0 ? Math.max(1, Math.ceil(h / 8 - 1e-9)) : m.dias ? 0 : 1;
}

export function diasDasMicro(t: Pick<Tarefa, "dur"> & { tec?: string | null; areas?: Tarefa["areas"] }, L: readonly Micro[]): Map<number, number> {
  return diasDasMicroAte(t, L, false);
}
/** 2/12: os dias que as microtarefas precisam, com as esperas (a tarefa estica quando uma espera empurra as seguintes para lá do fim). */
export function diasPrecisosDasMicro(t: Pick<Tarefa, "dur"> & { tec?: string | null; areas?: Tarefa["areas"] }, L: readonly Micro[]): number {
  const d = diasDasMicroAte(t, L, true);
  return L.reduce((a, m) => Math.max(a, (d.get(m.id) ?? 0) + Math.max(1, (m.dias ? diasDeTrabalhoDaMicro(m) : 1) + (m.dias ?? 0))), 0);
}
function diasDasMicroAte(t: Pick<Tarefa, "dur"> & { tec?: string | null; areas?: Tarefa["areas"] }, L: readonly Micro[], solto: boolean): Map<number, number> {
  const D = Math.max(1, Math.round(t.dur || 1));
  const ultimo = D - 1, res = new Map<number, number>();
  if (!L.length) return res;
  // as esperas correm ao mesmo tempo (esperaDasMicro: conta a maior)
  const espera = L.reduce((a, m) => Math.max(a, m.dias ?? 0), 0);
  const trabalho = Math.max(1, D - Math.min(espera, D - 1));
  const comH = L.filter((m) => (m.h ?? 0) > 0 && !m.dias);
  // 30/11: cada microtarefa ocupa o tempo que demora (as horas ÷ quem a faz)
  const media = comH.length ? comH.reduce((a, m) => a + duracaoDaMicro(m), 0) / comH.length : 0;
  const hDe = (m: Micro) => (m.dias ? 0 : (m.h ?? 0) > 0 ? duracaoDaMicro(m) : media);
  // 2/12: pela agenda (cada pessoa pela sua ordem; pessoas diferentes ao mesmo tempo); com uma pessoa, é a soma de antes
  const ag = agendaDasMicro(L, t.tec, hDe);
  let total = 0;
  for (const x of ag.values()) total = Math.max(total, x.fim);
  const nTrab = L.filter((m) => !m.dias).length;
  let cursor = 0, k = 0, empurra = 0;
  for (const m of L) {
    if (!m.dias && total > 0) cursor = ag.get(m.id)?.ini ?? cursor;
    const base = total > 0 ? Math.floor((cursor / total) * trabalho + 1e-9) : Math.floor((k * trabalho) / Math.max(1, nTrab));
    const auto = Math.min(ultimo, base + empurra);
    res.set(m.id, m.dia != null ? Math.max(0, Math.min(ultimo, m.dia)) : auto);
    if (m.dias) empurra = Math.max(empurra, m.dias);
    else { cursor = ag.get(m.id)?.fim ?? cursor + hDe(m); k++; }
  }
  // 2/12 (1050: a Cozinha dizia «15 a 20 jan» e as microtarefas dela «8, 11 e 12 jan»): uma divisão com os dias marcados (à mão, ou
  // ao juntar serviços) leva as microtarefas dela para dentro desses dias, pela ordem e pelas horas (as de dia escolhido à mão ficam)
  for (const a of t.areas ?? []) {
    if (a.de == null) continue;
    const de = Math.max(0, Math.min(ultimo, Math.round(a.de))), n = Math.max(1, Math.min(D - de, Math.round(a.dias ?? D - de)));
    const ms = L.filter((m) => m.area === a.nome && m.dia == null);
    const tot = ms.reduce((s, m) => s + hDe(m), 0);
    let c = 0;
    ms.forEach((m, j) => {
      const pos = tot > 0 ? c / tot : j / Math.max(1, ms.length);
      res.set(m.id, Math.min(ultimo, de + Math.min(n - 1, Math.floor(pos * n + 1e-9))));
      c += hDe(m);
    });
  }
  // 2/12 (Rúben, 1050: «ao esperar dois dias, deve criar um espaço temporal para as próximas microtarefas»): numa lista (a de cada
  // divisão, ou a das outras), as que vêm depois de uma espera só começam quando ela acaba (o trabalho, depois os dias de espera).
  // As seguintes andam juntas, com o mesmo espaço entre elas; também as de dia posto à mão (não se começa durante uma secagem).
  const listas = new Map<string, Micro[]>();
  for (const m of L) listas.set(m.area ?? "", [...(listas.get(m.area ?? "") ?? []), m]);
  for (const ms of listas.values()) {
    if (!ms.some((m) => m.dias)) continue;
    let minimo = 0, anda = 0;
    for (const m of ms) {
      let d = res.get(m.id) ?? 0;
      if (m.dia == null) d += anda;
      if (d < minimo) { if (m.dia == null) anda += minimo - d; d = minimo; }
      if (!solto) d = Math.min(ultimo, d);
      res.set(m.id, d);
      if (m.dias) minimo = Math.max(minimo, d + diasDeTrabalhoDaMicro(m) + m.dias);
    }
  }
  return res;
}

/** As microtarefas agrupadas pelo dia da tarefa (só os dias que têm alguma), pela ordem dos dias; cada uma com o número na lista. */
export function microPorDia(t: Pick<Tarefa, "dur"> & { tec?: string | null; areas?: Tarefa["areas"] }, L: readonly Micro[]): { dia: number; L: { m: Micro; k: number }[] }[] {
  const dias = diasDasMicro(t, L);
  const grupos = new Map<number, { m: Micro; k: number }[]>();
  L.forEach((m, k) => { const x = dias.get(m.id) ?? 0; grupos.set(x, [...(grupos.get(x) ?? []), { m, k }]); });
  return [...grupos.entries()].sort((a, b) => a[0] - b[0]).map(([dia, G]) => ({ dia, L: G }));
}

/** 30/11: o ritmo da tarefa pelos dias das microtarefas, no dia `hoje` da tarefa (0 = o primeiro): as que ficaram por fazer de dias
 *  anteriores (passam para o Hoje do técnico, em cima), quantas deviam estar feitas até ontem e quantas estão, as de hoje e as dos
 *  dias que faltam. */
export function ritmoMicro(t: Pick<Tarefa, "dur">, L: readonly Micro[], feitas: ReadonlySet<number>, hoje: number) {
  const dias = diasDasMicro(t, L), dia = (m: Micro) => dias.get(m.id) ?? 0;
  const atrasadas = L.filter((m) => dia(m) < hoje && !feitas.has(m.id));
  return {
    atrasadas,
    deHoje: L.filter((m) => dia(m) === hoje),
    proximas: L.filter((m) => dia(m) > hoje),
    deviam: L.filter((m) => dia(m) < hoje).length,
    feitas: L.filter((m) => feitas.has(m.id)).length,
  };
}
