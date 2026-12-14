// 2/12 (Rúben, 1050: «tudo o que está a ser alterado no plano tem de ser aprendido pela IA, para no futuro a IA fazer planos a partir do
// contrato bem feitos»). Além dos dias (aprendizagemMotor.ts), o motor aprende a forma do plano com o que os gestores mudam em cada obra:
//  · as microtarefas que juntam ou tiram de cada serviço (a lista da obra contra a do Catálogo);
//  · a preparação antes da demolição (preparacaoDemolicao.ts);
//  · os serviços que se repartem pelas divisões da casa (fica registado; ainda não se escolhem as divisões sozinho).
// 2/12 noite (Rúben: «estamos a fazer muitos ajustes, em microtarefas e tarefas novas, com mais detalhe (pontos) dentro das microtarefas,
// preciso que aprendas»). Aprende também, em cada microtarefa: o nome novo, as horas (a parte das do Catálogo que o gestor deixou), os
// pontos (o detalhe), os dias de espera e a ordem da lista; o nome que a tarefa leva na obra; e as tarefas que o gestor juntou ao plano
// (ao lado do serviço com que têm a ver). Nas tarefas repartidas pelas divisões, lê as listas de todas as divisões (antes só lia a base,
// e o que se corrigia dentro de cada divisão perdia-se); o que só uma divisão tem fica registado por tipo de divisão.
// Uma mudança de estrutura é uma decisão do gestor, não uma medida: vale logo com uma obra, desde que haja mais obras a favor do que contra
// (as obras em que o gestor mexeu na lista desse serviço e não fez o mesmo). O plano gerado do contrato nasce com as que valem
// (preparacaoObra.ts: planoDoOrcamento) e cada tarefa diz o que trouxe (Tarefa.licoes). Numa obra já planeada, o painel das microtarefas
// propõe-nas tarefa a tarefa (licoesParaTarefa; motor: aplicarLicoesTarefa). Sem SQL: calcula-se dos negócios carregados.
import type { Estado, Negocio, Plano, Tarefa } from "./motor";
import { chaveDaTarefa } from "./aprendizagemMotor";
import { ID_AREA, detalheMicro, listaMicro, type Micro } from "./microtarefas";
import { arrumarJuntas, gruposParaJuntar, juntarRepetidos, juntarServicos, repetidosParaJuntar } from "./juntarServicos";
import { NOME_PREPARACAO, PREPARACAO_PADRAO, demolicoesSemPreparacao, eDaPreparacao, eDemolicao, ePreparacao, separarPreparacao } from "./preparacaoDemolicao";

export type TipoLicaoPlano = "preparacao" | "juntaMicro" | "tiraMicro" | "divisoes" | "juntaServicos"
  | "renomeiaMicro" | "horasMicro" | "pontosMicro" | "esperaMicro" | "ordemMicro" | "nomeTarefa" | "novaTarefa" | "divisaoMicro";
export interface LicaoPlano {
  k: string; tipo: TipoLicaoPlano;
  /** o serviço (a chave da lição: aprendizagemMotor.chaveDaTarefa) e o nome dele */
  chave?: string; tarefa?: string;
  /** a microtarefa juntada ou tirada, com as horas (a média das obras) */
  micro?: string; h?: number;
  /** 2/12: o nome novo (da microtarefa, ou da tarefa na obra), as horas a multiplicar pelas do Catálogo, os pontos, a espera, a ordem
   *  (os nomes pela ordem da obra), a microtarefa de antes (onde se junta), a divisão */
  para?: string; /** o nome de antes (nomeTarefa) */ de?: string; razao?: number; det?: string[]; dias?: number; ordem?: string[]; depois?: string; divisao?: string;
  /** 3/12 (1015): a microtarefa juntada só em algumas divisões (a lareira da sala, os eletrodomésticos da cozinha) só se junta numa tarefa
   *  que tenha uma dessas divisões; e em cada tipo de divisão, as horas, a espera e os pontos que o gestor lá deixou */
  soEm?: string[]; porDivisao?: Record<string, ValoresDivisao>;
  /** 2/12: a tarefa que o gestor juntou ao plano (para a pôr igual nos planos novos, depois do serviço `chave`) */
  nova?: Pick<Tarefa, "nome" | "sk" | "perfilId" | "h" | "dur" | "fase"> & { nomeObra?: string; micro?: Micro[] };
  /** as obras que o ensinaram e as que fizeram o contrário */
  obras: number[]; contra: number;
  aplica: boolean;
  texto: string;
}

export interface ValoresDivisao { h?: number; dias?: number; det?: string[] }
const norm = (s: string) => s.replace(/\s+/g, " ").trim().toLocaleLowerCase("pt-PT");
const r2 = (n: number) => Math.round(n * 100) / 100;
const nfmt = (n: number) => n.toLocaleString("pt-PT", { maximumFractionDigits: 2 });
const mediana = (v: number[]) => { const s = [...v].sort((a, b) => a - b), k = Math.floor(s.length / 2); return s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2; };
/** 2/12: o nome sem a medida desta casa («Demolição e remoção (13,8 m²)» → «Demolição e remoção»), para servir noutras obras. */
export const semMedida = (s: string) => s.replace(/\s*\(\s*[\d.,]+\s*(?:m²|m2|m³|m3|ml|m|un|uni)\.?\s*\)\s*$/i, "").trim();
const iguais = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x, i) => norm(x) === norm(b[i]));
/** O tipo de uma divisão («Casa de banho suite» e «Casa de banho comum» são casas de banho). */
export const tipoDivisao = (n: string) => {
  const x = norm(n);
  for (const t of ["casa de banho", "cozinha", "sala", "quarto", "hall", "corredor", "lavandaria", "varanda", "escritório", "garagem"]) if (x.includes(t)) return t;
  return x;
};
const TIPOS_DIVISAO = ["casa de banho", "cozinha", "sala", "quarto", "hall", "corredor", "lavandaria", "varanda", "escritório", "garagem"];
/** 3/12: o tipo de divisão que um nome diz, ou nada («MO Modelo Remodelação Completa - Casa de Banho Comum · demolição» → casa de banho). */
const tipoNoNome = (n: string) => { const x = norm(n); return TIPOS_DIVISAO.find((t) => x.includes(t)) ?? null; };
/** 3/12: as divisões em que se faz a tarefa: as dela; senão a do nome; senão as que o plano todo diz. Vazio quando não se sabe. */
export function tiposDaTarefa(t: Tarefa, p?: Plano): string[] {
  if (t.areas?.length) return [...new Set(t.areas.map((a) => tipoDivisao(a.nome)))];
  const n = tipoNoNome(`${t.nome} ${t.nomeObra ?? ""}`);
  if (n) return [n];
  const s = new Set<string>();
  for (const x of p?.tasks ?? []) {
    for (const a of x.areas ?? []) s.add(tipoDivisao(a.nome));
    const y = tipoNoNome(`${x.nome} ${x.nomeObra ?? ""}`); if (y) s.add(y);
  }
  return [...s];
}
/** 3/12: menos de um quarto de hora numa divisão é a parte de uma divisão pequena; junta-se com 15 min. */
const H_MIN = 0.25;

/** A lista do Catálogo para a tarefa (sem o que se mudou nesta obra). A preparação vem da lista de sempre (preparacaoDemolicao.ts). */
export function listaDoCatalogo(t: Tarefa, S: Estado, p: Plano): Micro[] {
  if (ePreparacao(t)) return PREPARACAO_PADRAO.map((n, id) => ({ id, n }));
  const limpa: Tarefa = { ...t, micro: undefined, microMao: undefined, microFixa: undefined, microBase: undefined, areas: undefined, exec: undefined, nomeObra: undefined };
  try { return listaMicro(limpa, S, p); } catch { return []; }
}
/** Uma microtarefa da obra, juntando as cópias das divisões: as horas postas à mão (razão), os pontos, a espera mais vista. */
interface MicroObra { n: string; ref?: string; h?: number; razoes: number[]; det?: string[]; dias?: number; areas: string[]; porTipo: Record<string, ValoresDivisao> }
/** A lista da obra, uma vez cada microtarefa (as das divisões são cópias da mesma, pela ordem em que aparecem). */
/** 3/12 (1015): numa tarefa repartida, uma divisão sem uma hora em nenhuma microtarefa ficou com os passos genéricos (trabalhoObra.ts):
 *  o gestor não a trabalhou, e não ensina nada (na 1050, a eletricidade da casa de banho). */
function divisoesCuradas(t: Tarefa): Set<string> | null {
  const L = t.micro?.length ? t.micro : t.microBase ?? [];
  if (!L.some((m) => m.area)) return null;
  const porArea = new Map<string, Micro[]>();
  for (const m of L) if (m.area) (porArea.get(m.area) ?? porArea.set(m.area, []).get(m.area)!).push(m);
  return new Set([...porArea].filter(([, ms]) => ms.some((m) => m.h != null && m.h > 0)).map(([a]) => a));
}
function listaDaObra(t: Tarefa): MicroObra[] {
  const curadas = divisoesCuradas(t);
  const L = (t.micro?.length ? t.micro : t.microBase ?? []).filter((m) => !curadas || !m.area || curadas.has(m.area));
  const porK = new Map<string, MicroObra & { esperas: number[] }>(), ordem: string[] = [];
  for (const m of L) {
    const k = m.ref ? `r:${m.ref}` : `n:${norm(m.n)}`;
    let x = porK.get(k);
    if (!x) { x = { n: m.n.trim(), ...(m.ref ? { ref: m.ref } : {}), ...(m.h != null ? { h: m.h } : {}), razoes: [], areas: [], esperas: [], porTipo: {} }; porK.set(k, x); ordem.push(k); }
    if (m.hBase != null && m.hBase > 0 && m.h != null) x.razoes.push(m.h / m.hBase);
    if (m.det && !x.det) x.det = m.det;
    x.esperas.push(m.dias ?? 0);
    if (m.area) {
      x.areas.push(m.area);
      // a primeira cópia de cada tipo de divisão: o que o gestor lá deixou
      const tp = tipoDivisao(m.area);
      if (!x.porTipo[tp]) x.porTipo[tp] = { ...(m.h != null ? { h: m.h } : {}), ...(m.dias ? { dias: m.dias } : {}), ...(m.det ? { det: m.det } : {}) };
    }
  }
  return ordem.map((k) => {
    const { esperas, ...x } = porK.get(k)!;
    // a espera que mais se vê nas divisões (empate: a maior)
    const conta = new Map<number, number>();
    for (const e of esperas) conta.set(e, (conta.get(e) ?? 0) + 1);
    const dias = [...conta].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0]?.[0] ?? 0;
    return { ...x, ...(dias ? { dias } : {}) };
  });
}
/** A tarefa do plano com que uma tarefa nova tem a ver: a que partilha mais palavras raras do nome (sem a «instalação», a «mão de obra»). */
const COMUNS = new Set(["instalação", "instalacao", "obra", "modelo", "remodelação", "remodelacao", "completa", "materiais", "serviço", "servico"]);
const palavras = (s: string) => new Set(norm(s).split(/[^a-z0-9à-ÿ]+/i).filter((w) => w.length > 3 && !COMUNS.has(w)).map((w) => w.replace(/s$/, "")));
export function ancoraDaNova(t: Pick<Tarefa, "nome" | "nomeObra">, tarefas: readonly Tarefa[]): Tarefa | null {
  const P = palavras(`${t.nomeObra ?? ""} ${t.nome}`);
  let melhor: Tarefa | null = null, n = 0;
  for (const x of tarefas) {
    if (x.nova || x.interna || x === t) continue;
    const Q = palavras(`${x.nomeObra ?? ""} ${x.nome}`);
    const c = [...P].filter((w) => Q.has(w)).length;
    if (c > n) { n = c; melhor = x; }
  }
  return melhor;
}

type Base = Omit<LicaoPlano, "obras" | "contra" | "aplica" | "texto" | "k">;

/** O que os planos das obras ensinam sobre a forma do plano (menos `exceto`, a obra que se está a planear). */
export function aprenderPlanos(deals: readonly Negocio[], S: Estado, exceto?: number): LicaoPlano[] {
  const prep = new Set<number>();
  const juntou = new Set<number>();
  const div = new Map<string, { tarefa: string; obras: Set<number> }>();
  // por serviço: as obras em que o gestor mexeu na lista e, por lição, as obras que a ensinaram e o que ensinaram (a obra mais recente manda)
  const mexidas = new Map<string, Set<number>>();
  type Ac = Base & { k: string; obras: Set<number>; hs: number[]; razoes: number[]; ultima: number };
  const ac = new Map<string, Ac>();
  const junta = (k: string, d: Negocio, base: Base, extra?: { h?: number; razoes?: number[] }) => {
    let x = ac.get(k);
    if (!x) { x = { k, ...base, obras: new Set(), hs: [], razoes: [], ultima: -Infinity }; ac.set(k, x); }
    x.obras.add(d.id);
    if (extra?.h) x.hs.push(extra.h);
    if (extra?.razoes) x.razoes.push(...extra.razoes);
    // os valores (o nome, os pontos, a espera, a ordem) são os da obra mais recente
    if (d.id >= x.ultima) { x.ultima = d.id; Object.assign(x, base); }
  };
  const em = (m: Map<string, Set<number>>, k: string) => m.get(k) ?? m.set(k, new Set()).get(k)!;
  // as obras com cada serviço, num plano em que o gestor mexeu (para as tarefas novas: as que o têm e não a juntaram estão contra)
  const comServico = new Map<string, Set<number>>();
  for (const d of deals) {
    const p = d.obra?.plano;
    // 9/12: as obras vindas do Infraspeak não foram curadas por um gestor na Olyvia: não ensinam
    if (!p || d.id === exceto || d.perdido || d.obra.infraspeak) continue;
    try {
      if (p.tasks.some(eDemolicao) && p.tasks.some(ePreparacao)) prep.add(d.id);
      if (p.tasks.some((t) => t.juntadas?.length)) juntou.add(d.id);
      const curada = p.tasks.some((t) => t.microMao);
      for (const t of p.tasks) {
        if (t.corrige != null) continue;
        const chave = chaveDaTarefa(t);
        if (curada && !t.nova) em(comServico, chave).add(d.id);
        // 2/12: a tarefa que o gestor juntou ao plano, ao lado do serviço com que tem a ver
        if (t.nova) {
          const a = ancoraDaNova(t, p.tasks);
          if (a) {
            const nome = t.nomeObra ?? t.nome;
            junta(`n:${chaveDaTarefa(a)}|${norm(nome)}`, d, { tipo: "novaTarefa", chave: chaveDaTarefa(a), tarefa: a.nomeObra ?? a.nome, para: nome,
              nova: { nome: t.nome, ...(t.nomeObra ? { nomeObra: t.nomeObra } : {}), sk: t.sk, ...(t.perfilId ? { perfilId: t.perfilId } : {}), h: t.h, dur: t.dur, fase: t.fase,
                ...(t.micro?.length ? { micro: t.micro.filter((m) => !m.area).map((m) => ({ id: m.id, n: m.n, ...(m.h != null ? { h: m.h } : {}), ...(m.det ? { det: m.det } : {}), ...(m.dias ? { dias: m.dias } : {}) })) } : {}) } });
          }
          continue;
        }
        if (t.interna && !ePreparacao(t)) continue;
        // 2/12: o nome que a tarefa leva na obra («MO Modelo … · eletricidade» → «Eletricidade», «Preparação da obra» → «Preparação e proteção»)
        // (sem a medida desta casa, e no grupo do nome novo)
        const nomeT = semMedida(t.nomeObra ?? t.nome);
        if (t.nomeObra && norm(nomeT) !== norm(semMedida(t.nome))) junta(`nt:${chave}`, d, { tipo: "nomeTarefa", chave, tarefa: nomeT, de: t.nome, para: nomeT });
        if (t.areas?.length) { const x = div.get(chave) ?? { tarefa: nomeT, obras: new Set<number>() }; x.obras.add(d.id); div.set(chave, x); }
        if (!t.microMao) continue;
        const cat = listaDoCatalogo(t, S, p), obra = listaDaObra(t);
        if (!cat.length && !obra.length) continue;
        em(mexidas, chave).add(d.id);
        // cada microtarefa da obra com a do Catálogo: pela referência (mesmo com o nome mudado), senão pelo nome
        const catRef = new Map(cat.filter((m) => m.ref).map((m) => [m.ref!, m] as const)), catNome = new Map(cat.map((m) => [norm(m.n), m] as const));
        const par = new Map<MicroObra, Micro>(), usados = new Set<Micro>();
        for (const m of obra) {
          const c = (m.ref ? catRef.get(m.ref) : undefined) ?? catNome.get(norm(m.n));
          if (c && !usados.has(c)) { par.set(m, c); usados.add(c); }
        }
        let antes: string | undefined;
        // 3/12 (1015): as divisões da tarefa; o que só algumas têm leva-as consigo (a lareira da sala não vai para uma casa de banho)
        const tiposT = [...new Set((t.areas ?? []).map((a) => tipoDivisao(a.nome)))];
        // as divisões que o gestor trabalhou (as outras ficaram com os passos genéricos)
        const curadas = divisoesCuradas(t), tiposCurados = curadas ? [...new Set([...curadas].map(tipoDivisao))] : tiposT;
        for (const m of obra) {
          const c = par.get(m);
          const temT = [...new Set(m.areas.map(tipoDivisao))];
          const porDivisao = Object.keys(m.porTipo).length ? { porDivisao: m.porTipo } : {};
          // 3/12 (1015): sem divisão numa tarefa repartida com serviços juntados é um serviço do contrato (o quadro elétrico, a deslocação
          // do esgoto: juntarServicos.ts), não uma decisão do gestor
          if (!c && tiposT.length && !m.areas.length && t.juntadas?.length) { antes = m.n; continue; }
          if (!c) {
            const soEm = tiposT.length && temT.length && tiposT.some((a) => !temT.includes(a)) ? { soEm: temT } : {};
            junta(`j:${chave}|${norm(m.n)}`, d, { tipo: "juntaMicro", chave, tarefa: nomeT, micro: m.n, ...(antes ? { depois: antes } : {}), ...(m.det ? { det: m.det } : {}), ...(m.dias ? { dias: m.dias } : {}), ...soEm, ...porDivisao }, { h: m.h });
          } else {
            if (norm(c.n) !== norm(m.n)) junta(`r:${chave}|${norm(c.n)}`, d, { tipo: "renomeiaMicro", chave, tarefa: nomeT, micro: c.n, para: m.n });
            if (m.razoes.length) { const r = mediana(m.razoes); if (Math.abs(r - 1) > 0.05) junta(`h:${chave}|${norm(c.n)}`, d, { tipo: "horasMicro", chave, tarefa: nomeT, micro: c.n, ...(c.h != null ? { h: c.h } : {}) }, { razoes: [r] }); }
            if (m.det && !iguais(m.det, detalheMicro(c).det)) junta(`p:${chave}|${norm(c.n)}`, d, { tipo: "pontosMicro", chave, tarefa: nomeT, micro: c.n, det: m.det });
            if ((m.dias ?? 0) !== (c.dias ?? 0)) junta(`e:${chave}|${norm(c.n)}`, d, { tipo: "esperaMicro", chave, tarefa: nomeT, micro: c.n, dias: m.dias ?? 0, ...porDivisao });
          }
          antes = m.n;
        }
        // as de preparação que saíram da demolição foram para a tarefa da preparação: não se tiraram
        // 3/12 (1015): numa tarefa repartida, o que se tirou vale para as divisões que o gestor trabalhou
        const soEmT = tiposT.length && tiposT.some((a) => !tiposCurados.includes(a)) ? { soEm: tiposCurados } : {};
        if (curadas && !curadas.size) continue;
        for (const c of cat) if (!usados.has(c) && !(eDemolicao(t) && eDaPreparacao(c)))
          junta(`t:${chave}|${norm(c.n)}`, d, { tipo: "tiraMicro", chave, tarefa: nomeT, micro: c.n, ...soEmT });
        // a ordem: as do Catálogo que ficaram, pela ordem da obra, contra a ordem do Catálogo
        const ficaram = obra.filter((m) => par.has(m)).map((m) => norm(par.get(m)!.n)), doCat = cat.filter((c) => usados.has(c)).map((c) => norm(c.n));
        if (ficaram.length > 1 && !iguais(ficaram, doCat)) junta(`o:${chave}`, d, { tipo: "ordemMicro", chave, tarefa: nomeT, ordem: obra.map((m) => norm(par.get(m)?.n ?? m.n)) });
        // o que só algumas divisões têm (fica registado por tipo de divisão: ainda não se aplica sozinho)
        const tipos = [...new Set((t.areas ?? []).map((a) => tipoDivisao(a.nome)))];
        if (tipos.length > 1) for (const m of obra) {
          if (!m.areas.length) continue;
          const tem = new Set(m.areas.map(tipoDivisao));
          for (const a of tipos) if (!tem.has(a)) junta(`dv:${chave}|${a}|${norm(m.n)}`, d, { tipo: "divisaoMicro", chave, tarefa: nomeT, micro: m.n, divisao: a });
        }
      }
    } catch { /* um plano estragado não para a aprendizagem */ }
  }
  const L: LicaoPlano[] = [];
  if (prep.size) L.push({ k: "preparacao", tipo: "preparacao", obras: [...prep], contra: 0, aplica: true,
    texto: `A demolição leva antes a «${NOME_PREPARACAO}» (delimitar a zona, proteger o chão, as paredes e as instalações).` });
  if (juntou.size) L.push({ k: "juntaServicos", tipo: "juntaServicos", obras: [...juntou], contra: 0, aplica: true,
    texto: "Os serviços do mesmo ofício com divisões («Eletricidade · cozinha», «Eletricidade · casa de banho») ficam numa tarefa com as divisões; o quadro, as horas do contrato e os outros serviços sem divisão vão como microtarefas." });
  for (const x of ac.values()) {
    const { hs, razoes, ultima: _u, obras, ...l } = x;
    const contra = x.tipo === "novaTarefa" ? Math.max(0, (comServico.get(x.chave!)?.size ?? 0) - obras.size)
      : x.tipo === "nomeTarefa" ? 0 : Math.max(0, (mexidas.get(x.chave!)?.size ?? 0) - obras.size);
    const h = hs.length ? r2(hs.reduce((a, b) => a + b, 0) / hs.length) : l.h;
    const lic: LicaoPlano = { ...l, ...(h != null ? { h } : {}), ...(razoes.length ? { razao: r2(mediana(razoes)) } : {}), obras: [...obras], contra,
      aplica: x.tipo === "divisaoMicro" ? false : obras.size > contra, texto: "" };
    lic.texto = textoLicao(lic);
    L.push(lic);
  }
  for (const [chave, x] of div) L.push({ k: `d:${chave}`, tipo: "divisoes", chave, tarefa: x.tarefa, obras: [...x.obras], contra: 0, aplica: false,
    texto: `«${x.tarefa}» reparte-se pelas divisões da casa (por agora escolhem-se no Gantt).` });
  return L.sort((a, b) => Number(b.aplica) - Number(a.aplica) || b.obras.length - a.obras.length);
}

const DIVISAO: Record<string, string> = { "casa de banho": "na casa de banho", cozinha: "na cozinha", sala: "na sala", quarto: "no quarto", hall: "no hall", corredor: "no corredor" };
function textoLicao(x: LicaoPlano): string {
  const em = `Em «${x.tarefa}»`;
  switch (x.tipo) {
    case "juntaMicro": return `${em} junta-se «${x.micro}»${x.depois ? ` depois de «${x.depois}»` : ""}${x.h ? ` (${nfmt(x.h)} h)` : ""}${x.soEm?.length ? ` (só ${x.soEm.map((a) => DIVISAO[a] ?? `em ${a}`).join(" e ")})` : ""}.`;
    case "tiraMicro": return `${em} tira-se «${x.micro}»${x.soEm?.length ? ` (${x.soEm.map((a) => DIVISAO[a] ?? `em ${a}`).join(" e ")})` : ""}.`;
    case "renomeiaMicro": return `${em}, «${x.micro}» chama-se «${x.para}».`;
    case "horasMicro": return `${em}, «${x.micro}» leva ${Math.round((x.razao ?? 1) * 100)}% das horas que o Catálogo dá.`;
    case "pontosMicro": return `${em}, «${x.micro}» leva estes pontos: ${(x.det ?? []).join("; ")}.`;
    case "esperaMicro": return `${em}, «${x.micro}» ${x.dias ? `tem ${x.dias} ${x.dias === 1 ? "dia" : "dias"} de espera a seguir` : "não tem espera"}.`;
    case "ordemMicro": return `${em}, as microtarefas vão pela ordem da obra.`;
    case "nomeTarefa": return `«${x.de ?? x.tarefa}» chama-se «${x.para}» na obra.`;
    case "novaTarefa": return `Com «${x.tarefa}», junta-se a tarefa «${x.para}»${x.nova?.h ? ` (${nfmt(x.nova.h)} h)` : ""}.`;
    case "divisaoMicro": return `${em}, «${x.micro}» não se fez ${DIVISAO[x.divisao ?? ""] ?? `em ${x.divisao}`} (fica registado; não se aplica sozinho).`;
    default: return x.texto;
  }
}

const obrasTxt = (n: number) => `${n} ${n === 1 ? "obra" : "obras"}`;

/**
 * 2/12: o que as lições mudam numa tarefa (a lista de microtarefas e o nome), e o que disseram. `t` muda-se no sítio. Numa tarefa repartida
 * pelas divisões, as mudanças a uma microtarefa (o nome, as horas, os pontos, a espera, tirá-la) fazem-se em todas as divisões; juntar e
 * a ordem só numa lista sem divisões. O que o gestor já mudou nesta tarefa (horas à mão, os mesmos pontos) não se mexe.
 */
export function aplicarLicoesTarefa(t: Tarefa, S: Estado, p: Plano, valem: readonly LicaoPlano[]): string[] {
  if (t.exec || t.corrige != null) return [];
  const chave = chaveDaTarefa(t);
  const M = valem.filter((x) => x.chave === chave && x.aplica);
  if (!M.length) return [];
  const ditas: string[] = [];
  const nt = M.find((x) => x.tipo === "nomeTarefa");
  if (nt?.para && !t.nomeObra) { t.nomeObra = nt.para; ditas.push(`Chama-se «${nt.para}»`); }
  const deMicro = M.filter((x) => x.micro || x.tipo === "ordemMicro");
  if (!deMicro.length) return ditas;
  let lista: Micro[];
  try { lista = (t.micro ?? listaMicro(t, S, p)).map((m) => ({ ...m })); } catch { return ditas; }
  const comArea = lista.some((m) => m.area);
  const de = (n: string) => (m: Micro) => norm(m.n) === norm(n);
  // 3/12 (1015): as divisões desta tarefa, para o que só algumas divisões têm e para os valores de cada tipo de divisão
  const tiposAqui = tiposDaTarefa(t, p);
  const daDivisao = (x: LicaoPlano): ValoresDivisao | undefined => { for (const a of tiposAqui) if (x.porDivisao?.[a]) return x.porDivisao[a]; return undefined; };
  const antes = JSON.stringify(lista);
  for (const x of deMicro) {
    const tem = lista.some(de(x.micro ?? ""));
    if (x.tipo === "renomeiaMicro" && tem && x.para && !lista.some(de(x.para))) {
      lista = lista.map((m) => (de(x.micro!)(m) ? { ...m, n: x.para! } : m)); ditas.push(`«${x.micro}» passa a «${x.para}»`);
    } else if (x.tipo === "tiraMicro" && tem && (!x.soEm?.length || x.soEm.some((a) => tiposAqui.includes(a)))) {
      lista = lista.filter((m) => !de(x.micro!)(m)); ditas.push(`Tira «${x.micro}»`);
    } else if (x.tipo === "horasMicro" && tem && x.razao) {
      let mudou = false;
      lista = lista.map((m) => { if (!de(x.micro!)(m) || m.hBase != null || m.h == null) return m; mudou = true; return { ...m, h: r2(m.h * x.razao!), hBase: m.h }; });
      if (mudou) ditas.push(`«${x.micro}» com ${Math.round(x.razao * 100)}% das horas`);
    } else if (x.tipo === "pontosMicro" && tem && x.det?.length) {
      let mudou = false;
      lista = lista.map((m) => { if (!de(x.micro!)(m) || iguais(detalheMicro(m).det, x.det!)) return m; mudou = true; return { ...m, det: [...x.det!] }; });
      if (mudou) ditas.push(`Pontos de «${x.micro}» (${x.det.length})`);
    } else if (x.tipo === "esperaMicro" && tem && x.dias != null) {
      let mudou = false;
      // a espera da mesma divisão, se a obra a tinha (na cozinha 1 dia, na casa de banho nenhum)
      const v = x.porDivisao ? daDivisao(x) : undefined, dias = v ? v.dias ?? 0 : x.dias;
      lista = lista.map((m) => { if (!de(x.micro!)(m) || (m.dias ?? 0) === dias) return m; mudou = true; return { ...m, dias }; });
      if (mudou) ditas.push(dias ? `«${x.micro}» com ${dias} ${dias === 1 ? "dia" : "dias"} de espera` : `«${x.micro}» sem espera`);
    }
  }
  if (!comArea) {
    let id = Math.max(0, ...lista.map((m) => m.id % ID_AREA));
    for (const x of deMicro.filter((y) => y.tipo === "juntaMicro")) {
      if (lista.some(de(x.micro!))) continue;
      // o que só algumas divisões tinham só entra aqui se esta tarefa tiver uma delas (sem saber as divisões, não entra)
      if (x.soEm?.length && !x.soEm.some((a) => tiposAqui.includes(a))) continue;
      const v = daDivisao(x);
      const h = v ? v.h : x.h, det = v ? v.det ?? x.det : x.det, dias = v ? v.dias : x.dias;
      const m: Micro = { id: ++id, n: x.micro!, ...(h ? { h: r2(Math.max(H_MIN, h)) } : {}), ...(det ? { det: [...det] } : {}), ...(dias ? { dias } : {}) };
      const i = x.depois ? lista.findIndex(de(x.depois)) : -1;
      if (i >= 0) lista.splice(i + 1, 0, m); else lista.push(m);
      ditas.push(`Junta «${x.micro}»`);
    }
    const o = deMicro.find((y) => y.tipo === "ordemMicro")?.ordem;
    if (o?.length) {
      const pos = new Map(o.map((n, i) => [n, i] as const));
      // as que a ordem aprendida não conhece ficam logo a seguir à anterior que conhece
      let ult = -1;
      const k = lista.map((m) => { const p0 = pos.get(norm(m.n)); if (p0 != null) ult = p0; return p0 ?? ult + 0.5; });
      const nova = lista.map((m, i) => ({ m, k: k[i], i })).sort((a, b) => a.k - b.k || a.i - b.i).map((x) => x.m);
      if (nova.some((m, i) => m !== lista[i])) { lista = nova; ditas.push("A ordem da obra"); }
    }
  }
  if (JSON.stringify(lista) !== antes) { t.micro = lista; t.microFixa = true; t.microMao = true; }
  return ditas;
}

/** 2/12: as lições que mudariam esta tarefa de uma obra já planeada (sem a mexer), e o que diriam. */
export function licoesParaTarefa(t: Tarefa, S: Estado, p: Plano, L: readonly LicaoPlano[]): string[] {
  const copia: Tarefa = JSON.parse(JSON.stringify(t));
  try { return aplicarLicoesTarefa(copia, S, p, L.filter((x) => x.aplica)); } catch { return []; }
}

/** O plano gerado com o que os planos anteriores ensinaram: as microtarefas de cada serviço e a preparação antes da demolição. */
export function aplicarLicoesPlano(p: Plano, S: Estado, L: readonly LicaoPlano[]): number {
  const valem = L.filter((x) => x.aplica);
  if (!valem.length) return 0;
  let n = 0;
  if (valem.some((x) => x.tipo === "juntaServicos")) {
    const ensinou = valem.find((x) => x.tipo === "juntaServicos")!;
    for (let k = 0; k < 40; k++) {
      const g = gruposParaJuntar(p)[0];
      if (!g) break;
      // ao gerar ainda não há índices guardados no plano: tirar é só tirar da lista
      const ti = juntarServicos(p, g, S, (q, i) => { q.tasks.splice(i, 1); return true; });
      if (ti == null) break;
      p.tasks[ti].licoes = [...(p.tasks[ti].licoes ?? []), `Serviços juntos por divisões (${obrasTxt(ensinou.obras.length)})`];
      n++;
    }
    // 8/12: o mesmo serviço repetido (uma vez por casa de banho) fica numa tarefa
    for (let k = 0; k < 40; k++) {
      const g = repetidosParaJuntar(p)[0];
      if (!g) break;
      const ti = juntarRepetidos(p, g, S, (q, i) => { q.tasks.splice(i, 1); return true; });
      if (ti == null) break;
      p.tasks[ti].licoes = [...(p.tasks[ti].licoes ?? []), `O mesmo serviço numa tarefa (${obrasTxt(ensinou.obras.length)})`];
      n++;
    }
    // 8/12: as juntas nascem arrumadas (duram o que têm, as divisões umas a seguir às outras), como o gestor as deixou na 1050 com «Arrumar»
    n += arrumarJuntas(p).length;
  }
  const prep = valem.find((x) => x.tipo === "preparacao");
  if (prep) {
    for (let k = 0; k < 20; k++) {
      const ti = demolicoesSemPreparacao(p)[0];
      if (ti == null) break;
      let lista: Micro[] = [];
      try { lista = listaMicro(p.tasks[ti], S, p); } catch { lista = []; }
      const np = separarPreparacao(p, ti, lista, { gerar: true });
      if (np == null) break;
      p.tasks[np].licoes = [`Antes da demolição (${obrasTxt(prep.obras.length)})`];
      n++;
    }
  }
  // 2/12: as tarefas que os gestores juntaram (depois do serviço com que têm a ver), uma vez cada
  for (const x of valem.filter((y) => y.tipo === "novaTarefa" && y.nova)) {
    if (p.tasks.some((t) => norm(t.nomeObra ?? t.nome) === norm(x.para ?? ""))) continue;
    const ai = p.tasks.findIndex((t) => chaveDaTarefa(t) === x.chave);
    if (ai < 0) continue;
    const a = p.tasks[ai], v = x.nova!;
    p.tasks.splice(ai + 1, 0, { nome: v.nome, ...(v.nomeObra ? { nomeObra: v.nomeObra } : {}), svcs: [], sk: v.sk, ...(v.perfilId ? { perfilId: v.perfilId } : {}), h: v.h, dur: Math.max(1, v.dur),
      fase: v.fase ?? a.fase, dia: a.dia + a.dur, tec: a.tec ?? null, mats: [], nova: true, interna: true,
      ...(v.micro?.length ? { micro: v.micro.map((m) => ({ ...m })), microMao: true, microFixa: true } : {}),
      licoes: [`Juntada com «${x.tarefa}» (${obrasTxt(x.obras.length)})`] } as Tarefa);
    n++;
  }
  // as microtarefas e o nome de cada tarefa (também das que a preparação e os serviços juntos criaram)
  for (const t of p.tasks) {
    const ditas = aplicarLicoesTarefa(t, S, p, valem);
    if (!ditas.length) continue;
    t.licoes = [...(t.licoes ?? []), ...ditas.map((x) => `${x} (aprendido)`)];
    n++;
  }
  return n;
}
