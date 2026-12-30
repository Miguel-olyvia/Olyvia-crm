// O orçamento de um trabalho que se faz uma só vez (30/12/2026, migração 20270188000000): quem vai e quantas horas, o que se gasta, o que se leva,
// e um só preço. Não precisa de levantamento nem de m². Regras puras, com testes. Os custos ficam no rascunho, que só a equipa lê.
import { SERVICOS, type Servico } from "@/lib/bms/tipos";
import { dataPorExtenso, descreverDuracao } from "../../contratos/regrasContratos";
import { UNIDADES_PRODUTO } from "../../produtos/regrasProdutos";
import { CONDICOES_UNICA, centimos, diaUtilDaquiA, type DocumentoProposta, type LinhaProposta } from "../regrasPercurso";
import {
  MARGEM_MAX, ORDEM_SERVICOS, arrumarBlocos, linhasPublicas, margemDe, novoId, paraBase, plural, precoComMargem, problema, somaHora,
  type DadosProposta, type EquipaUnica, type MaterialUnico, type Orcamento, type Passo, type TrabalhoUnico, type Unico,
} from "./contas";

export const MAX_EQUIPAS = 10, MAX_PESSOAS = 50, MAX_DIAS = 60, MAX_LEVA = 80, MAX_TAREFAS = 200;

export interface IdeiaTrabalho { id: string; nome: string; servico: Servico; pessoas: number; min: number; dias?: number; /** O que costuma ir com este trabalho. */ leva: readonly [string, MaterialUnico["tipo"]][] }
export const IDEIAS_TRABALHO: readonly IdeiaTrabalho[] = [
  { id: "vidros", nome: "Lavar vidros", servico: "limpeza", pessoas: 2, min: 480, leva: [["Detergente para vidros", "consumivel"], ["Panos de microfibra", "consumivel"], ["Rodo de vidros", "nosso"], ["Escada", "nosso"], ["Plataforma elevatória", "alugado"]] },
  { id: "obra", nome: "Limpeza depois de obras", servico: "limpeza", pessoas: 3, min: 480, leva: [["Decapante", "consumivel"], ["Sacos de entulho", "consumivel"], ["Aspirador industrial", "nosso"], ["Contentor", "alugado"]] },
  { id: "fundo", nome: "Limpeza a fundo", servico: "limpeza", pessoas: 2, min: 480, leva: [["Desengordurante", "consumivel"], ["Panos de microfibra", "consumivel"], ["Máquina de pressão", "nosso"]] },
  { id: "alcatifas", nome: "Lavar alcatifas e estofos", servico: "limpeza", pessoas: 1, min: 240, leva: [["Champô de alcatifas", "consumivel"], ["Máquina de injeção-extração", "nosso"]] },
  { id: "reparar", nome: "Reparação", servico: "manutencao", pessoas: 1, min: 120, leva: [["Peças", "consumivel"], ["Mala de ferramentas", "nosso"]] },
  { id: "montar", nome: "Montagens e mudanças", servico: "manutencao", pessoas: 2, min: 240, leva: [["Parafusos e buchas", "consumivel"], ["Berbequim", "nosso"], ["Carrinha", "alugado"]] },
  { id: "evento", nome: "Receber num evento", servico: "concierge", pessoas: 2, min: 360, leva: [["Credenciais", "consumivel"], ["Fardas", "nosso"]] },
];
const PARA_O_CLIENTE: Record<string, string> = { "Lavar vidros": "Lavagem de vidros", "Lavar alcatifas e estofos": "Lavagem de alcatifas e estofos", "Receber num evento": "Receção de evento" };

export const unicoAtivo = (o: Pick<Orcamento, "unico">): o is Orcamento & { unico: Unico } => !!o.unico?.ativo;
export const equipaDaIdeia = (i: IdeiaTrabalho): EquipaUnica => ({ id: novoId("q"), servico: i.servico, nome: PARA_O_CLIENTE[i.nome] ?? i.nome, pessoas: i.pessoas, min: i.min, dias: i.dias ?? 1, hora: "08:00", custoHora: null });
export const equipaNova = (servico: Servico): EquipaUnica => ({ id: novoId("q"), servico, nome: "", pessoas: 1, min: 480, dias: 1, hora: "08:00", custoHora: null });
export function materialNovo(tipo: MaterialUnico["tipo"], nome = "", d: Partial<MaterialUnico> = {}): MaterialUnico {
  // o que já é nosso não custa nada neste trabalho, a não ser que se escreva
  return { id: novoId("m"), tipo, nome, qtd: 1, unidade: "un", produto: null, custo: tipo === "nosso" ? 0 : null, ...d };
}
export const unicoNovo = (hoje: string, margem: number): Unico => ({ ativo: true, equipas: [], leva: [], dia: diaUtilDaquiA(hoje, 7), fds: false, margem, preco: null, titulo: null, condicoes: CONDICOES_UNICA, descricoes: {}, mostrarGente: true });

/** Os serviços deste trabalho, pela ordem da casa. */
export const servicosDoTrabalho = (u: Pick<Unico, "equipas">): Servico[] => ORDEM_SERVICOS.filter((s) => u.equipas.some((e) => e.servico === s));
/** Mexe no trabalho; as partes da proposta acompanham os serviços. */
export function mudarUnico(o: Orcamento, f: (u: Unico) => Unico): Orcamento {
  if (!o.unico) return o;
  const unico = f(o.unico);
  return unico === o.unico ? o : { ...o, unico, documento: unico.ativo ? arrumarBlocos(o.documento, servicosDoTrabalho(unico)) : o.documento };
}
/** Entre «todos os meses» e «uma só vez». O que se escreveu de cada lado não se perde. */
export function trocarModo(o: Orcamento, uma: boolean, hoje: string, margem: number): Orcamento {
  if (uma === unicoAtivo(o)) return o;
  if (!uma) return { ...o, unico: { ...o.unico!, ativo: false }, documento: arrumarBlocos(o.documento, o.servicos) };
  const u: Unico = o.unico ? { ...o.unico, ativo: true, dia: o.unico.dia < hoje ? diaUtilDaquiA(hoje, 7) : o.unico.dia } : unicoNovo(hoje, margem);
  return { ...o, unico: u, documento: arrumarBlocos(o.documento, servicosDoTrabalho(u)) };
}
export const mudarEquipa = (id: string, d: Partial<EquipaUnica>) => (u: Unico): Unico => ({ ...u, equipas: u.equipas.map((e) => (e.id === id ? { ...e, ...d } : e)) });
export const mudarMaterial = (id: string, d: Partial<MaterialUnico>) => (u: Unico): Unico => ({ ...u, leva: u.leva.map((m) => (m.id === id ? { ...m, ...d } : m)) });
/** Tocar outra vez no mesmo produto junta mais um, em vez de repetir a linha. */
export function juntarMaterial(u: Unico, m: MaterialUnico): Unico {
  const igual = u.leva.find((x) => (m.produto ? x.produto === m.produto : !x.produto && x.tipo === m.tipo && !!m.nome && x.nome.trim().toLowerCase() === m.nome.trim().toLowerCase()));
  return igual ? mudarMaterial(igual.id, { qtd: igual.qtd + 1 })(u) : u.leva.length >= MAX_LEVA ? u : { ...u, leva: [...u.leva, m] };
}

// ---------------------------------------------------------------------------------------------------------------- as contas
export const horasDaEquipa = (e: Pick<EquipaUnica, "pessoas" | "min" | "dias">): number => (e.pessoas * e.min * e.dias) / 60;
export const taxaDaEquipa = (o: Pick<Orcamento, "taxas">, e: EquipaUnica): number | null => e.custoHora ?? (o.taxas[e.servico] || null);
export function custoDaEquipa(o: Pick<Orcamento, "taxas">, e: EquipaUnica): number | null { const t = taxaDaEquipa(o, e); return t == null ? null : centimos(horasDaEquipa(e) * t); }
export const custoDoMaterial = (m: Pick<MaterialUnico, "qtd" | "custo">): number | null => (m.custo == null ? null : centimos(m.qtd * m.custo));

export interface ResumoUnico {
  gente: number; consumiveis: number; equipamento: number; custo: number; /** Sem IVA. */ preco: number; /** `null` enquanto houver alguma coisa sem custo. */ margem: number | null; ganho: number;
  horas: number; pessoas: number; dias: number; tarefas: number; semCusto: number;
}
export function resumirUnico(o: Pick<Orcamento, "taxas"> & { unico: Unico }): ResumoUnico {
  const u = o.unico, r: ResumoUnico = { gente: 0, consumiveis: 0, equipamento: 0, custo: 0, preco: 0, margem: null, ganho: 0, horas: 0, pessoas: 0, dias: 0, tarefas: 0, semCusto: 0 };
  for (const e of u.equipas) {
    const c = custoDaEquipa(o, e);
    if (c == null) r.semCusto++; else r.gente += c;
    r.horas += horasDaEquipa(e); r.pessoas += e.pessoas; r.tarefas += e.pessoas * e.dias; r.dias = Math.max(r.dias, e.dias);
  }
  for (const m of u.leva) {
    const c = custoDoMaterial(m);
    if (c == null) r.semCusto++; else if (m.tipo === "consumivel") r.consumiveis += c; else r.equipamento += c;
  }
  r.gente = centimos(r.gente); r.consumiveis = centimos(r.consumiveis); r.equipamento = centimos(r.equipamento); r.custo = centimos(r.gente + r.consumiveis + r.equipamento);
  r.preco = u.preco ?? (r.custo ? precoComMargem(r.custo, u.margem) : 0); r.ganho = centimos(r.preco - r.custo);
  r.margem = r.semCusto ? null : margemDe(r.custo, r.preco);
  return r;
}
/** A margem que a barra mostra: a que se escolheu, ou a que sobra do preço escrito. */
export const margemAVista = (o: Orcamento & { unico: Unico }): number => (o.unico.preco == null ? o.unico.margem : Math.max(0, Math.min(MARGEM_MAX, resumirUnico(o).margem ?? o.unico.margem)));

// ---------------------------------------------------------------------------------------------------------------- os dias
const somaDias = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
export const fimDeSemana = (d: string): boolean => [0, 6].includes(new Date(`${d}T12:00:00Z`).getUTCDay());
/** Os dias de trabalho, como a base os conta: o primeiro é o combinado, e os seguintes saltam o fim de semana (a não ser que se trabalhe nele). */
export function diasDeTrabalho(dia: string, n: number, fds: boolean): string[] {
  if (!/^\d{4}-\d\d-\d\d$/.test(dia) || n < 1) return [];
  const out = [dia];
  for (let d = somaDias(dia, 1); out.length < Math.min(n, MAX_DIAS); d = somaDias(d, 1)) if (fds || !fimDeSemana(d)) out.push(d);
  return out;
}
export const ultimoDia = (u: Pick<Unico, "dia" | "fds"> & { equipas: readonly { dias: number }[] }): string => diasDeTrabalho(u.dia, Math.max(1, ...u.equipas.map((e) => e.dias)), u.fds).slice(-1)[0] ?? u.dia;
/** Quantos dias tem o cliente para responder. Num trabalho com dia marcado, responde o mais tardar na véspera. */
export const diasParaResponder = (o: Orcamento, hoje: string): number =>
  unicoAtivo(o) && o.unico.dia ? Math.min(o.validade_dias, Math.max(1, Math.round((Date.parse(`${o.unico.dia}T12:00:00Z`) - Date.parse(`${hoje}T12:00:00Z`)) / 864e5) - 1)) : o.validade_dias;
/** «12 de janeiro de 2027» ou «12 de janeiro de 2027 a 14 de janeiro de 2027». */
export const entreDias = (de: string, ate: string | null | undefined): string => (!ate || ate === de ? dataPorExtenso(de) : `${dataPorExtenso(de)} a ${dataPorExtenso(ate)}`);

// ---------------------------------------------------------------------------------------------------------------- o que o cliente vê
/** «8 horas», «1 hora», «7 h 30 min». */
export const horasPorExtenso = (min: number): string => (min >= 60 && min % 60 === 0 ? plural(min / 60, "hora", "horas") : descreverDuracao(min));
/** «2 técnicos, 8 horas cada um», «1 técnico, 3 dias de 8 horas». */
export function genteDaEquipa(e: Pick<EquipaUnica, "pessoas" | "min" | "dias">): string {
  const h = horasPorExtenso(e.min);
  return `${plural(e.pessoas, "técnico", "técnicos")}, ${e.dias > 1 ? `${e.dias} dias de ${h}` : h}${e.pessoas > 1 ? " cada um" : ""}`;
}
export const horarioDaEquipa = (e: Pick<EquipaUnica, "hora" | "min">): string => (e.min >= 1440 ? "24 horas" : `das ${e.hora} às ${somaHora(e.hora, e.min)}`);
const juntar = (l: readonly string[]) => (l.length < 2 ? l[0] ?? "" : `${l.slice(0, -1).join(", ")} e ${l[l.length - 1]!.replace(/^./, (c) => c.toLowerCase())}`);
export const tituloDoTrabalho = (u: Unico): string => (u.titulo ?? juntar([...new Set(u.equipas.map((e) => e.nome.trim()).filter(Boolean))])).slice(0, 200);
export const descricaoDoTrabalho = (u: Unico, s: Servico): string => (u.descricoes[s] ?? juntar([...new Set(u.equipas.filter((e) => e.servico === s).map((e) => e.nome.trim()).filter(Boolean))])).trim().slice(0, 500);

/** O preço reparte-se pelos serviços conforme o trabalho de cada um, ao cêntimo. */
export function repartirPreco(preco: number, pesos: readonly number[]): number[] {
  const alvo = Math.round(preco * 100), soma = pesos.reduce((a, b) => a + b, 0);
  if (!pesos.length) return [];
  const partes = pesos.map((p) => (soma > 0 ? (alvo * p) / soma : alvo / pesos.length)), feito = partes.map((p) => Math.floor(p + 1e-9));
  let falta = alvo - feito.reduce((a, b) => a + b, 0);
  for (const k of partes.map((p, i) => [p - Math.floor(p), i] as const).sort((a, b) => b[0] - a[0] || a[1] - b[1]).map((x) => x[1])) { if (falta <= 0) break; feito[k]!++; falta--; }
  return feito.map((c) => c / 100);
}
/** As linhas da proposta. `comValores`: a base confere que somam o total de cada serviço; o cliente vê só o do serviço. */
export function linhasDoTrabalho(o: Orcamento & { unico: Unico }, comValores = false): LinhaProposta[] {
  const u = o.unico, servicos = servicosDoTrabalho(u), peso = (e: EquipaUnica) => custoDaEquipa(o, e) || horasDaEquipa(e);
  const valores = repartirPreco(resumirUnico(o).preco, servicos.map((s) => u.equipas.filter((e) => e.servico === s).reduce((t, e) => t + peso(e), 0)));
  const base = { qtd: 1, m2: null, freq: null, dias: [], hora: null, min: null, ativos: [] }, consumiveis = u.leva.some((m) => m.tipo === "consumivel"), equipamento = u.leva.some((m) => m.tipo !== "consumivel");
  return servicos.map((s, k) => {
    const l = u.equipas.filter((e) => e.servico === s), partes = repartirPreco(valores[k]!, l.map(peso));
    return {
      servico: s, descricao: descricaoDoTrabalho(u, s), valor: valores[k]!,
      itens: [
        ...l.map((e, i) => ({ ...base, nome: e.nome.trim(), detalhe: u.mostrarGente ? `${genteDaEquipa(e)}, ${horarioDaEquipa(e)}` : "", valor: comValores ? partes[i]! : null })),
        ...(k === 0 && u.leva.length ? [{ ...base, nome: consumiveis && equipamento ? "Produtos e equipamento" : consumiveis ? "Produtos" : "Equipamento", detalhe: consumiveis ? "Já incluídos no preço" : "Já incluído no preço", valor: comValores ? 0 : null }] : []),
      ],
    };
  });
}
/** A unidade como se lê na tarefa do técnico: «5 litros de detergente». As que não se conhecem ficam como estão. */
const unidadeEscrita = (m: Pick<MaterialUnico, "qtd" | "unidade">): string => { const x = m.unidade === "un" ? null : UNIDADES_PRODUTO.find((y) => y.id === m.unidade); return x ? (m.qtd === 1 ? x.um : x.varios) : m.unidade; };
const unidadeLida = (t: string): string => UNIDADES_PRODUTO.find((x) => x.id === t || x.um === t || x.varios === t)?.id ?? "un";
/** O que vai para a agenda. Escolhe-se campo a campo: um custo nunca passa. */
export const trabalhoParaBase = (u: Unico): TrabalhoUnico => ({
  equipas: u.equipas.map((e) => ({ nome: e.nome.trim(), servico: e.servico, pessoas: e.pessoas, min: e.min, dias: e.dias, hora: e.hora })), fds: u.fds,
  leva: u.leva.filter((m) => m.nome.trim() && m.qtd > 0).map((m) => ({ nome: m.nome.trim(), qtd: m.qtd, unidade: unidadeEscrita(m), tipo: m.tipo })),
});
export const documentoDe = (o: Orcamento): DocumentoProposta => (unicoAtivo(o) ? { ...arrumarBlocos(o.documento, servicosDoTrabalho(o.unico)), precos: "servicos" } : o.documento);

// ---------------------------------------------------------------------------------------------------------------- os dois modos, numa só porta
export const linhasDe = (o: Orcamento): LinhaProposta[] => (unicoAtivo(o) ? linhasDoTrabalho(o) : linhasPublicas(o));
export function dadosDaProposta(o: Orcamento, simples: boolean, hoje: string): DadosProposta {
  if (!unicoAtivo(o)) return paraBase(o, simples);
  const u = o.unico, d = documentoDe(o);
  return {
    titulo: tituloDoTrabalho(u), trabalho: trabalhoParaBase(u), linhas: linhasDoTrabalho(o, true), documento: { ...d, blocos: d.blocos.filter((b) => b.tipo !== "texto" || b.titulo.trim() || b.texto.trim()) },
    periodicidade: "Única", data_inicio: u.dia, iva_taxa: o.iva_taxa, duracao_meses: 1, validade_dias: diasParaResponder(o, hoje), mensagem: o.mensagem.trim(), condicoes: u.condicoes.trim(),
  };
}
export function problemaDoOrcamento(o: Orcamento, hoje: string): { passo: Passo; texto: string; item?: string } | null {
  if (!unicoAtivo(o)) return problema(o, hoje);
  const u = o.unico, r = resumirUnico(o);
  if (!u.equipas.length) return { passo: "equipa", texto: "Escolhe o trabalho a fazer." };
  for (const e of u.equipas) {
    const onde = { passo: "equipa" as const, item: e.id };
    if (!e.nome.trim()) return { ...onde, texto: "Diz o que se vai fazer." };
    if (!Number.isInteger(e.pessoas) || e.pessoas < 1 || e.pessoas > MAX_PESSOAS) return { ...onde, texto: "Quantas pessoas vão?" };
    if (!Number.isInteger(e.min) || e.min < 5 || e.min > 1440) return { ...onde, texto: "Quantas horas por dia?" };
    if (!Number.isInteger(e.dias) || e.dias < 1 || e.dias > MAX_DIAS) return { ...onde, texto: "Quantos dias?" };
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(e.hora)) return { ...onde, texto: "A que horas começam?" };
    if (u.preco == null && custoDaEquipa(o, e) == null) return { ...onde, texto: `Falta o custo de uma hora em «${e.nome}».` };
  }
  if (r.tarefas > MAX_TAREFAS) return { passo: "equipa", texto: `São ${r.tarefas} tarefas na agenda, e o limite é ${MAX_TAREFAS}. Divide em dois orçamentos.` };
  if (!u.dia) return { passo: "equipa", texto: "Escolhe o dia." };
  if (u.dia < hoje) return { passo: "equipa", texto: "O dia escolhido já passou." };
  for (const m of u.leva) {
    const onde = { passo: "material" as const, item: m.id };
    if (!m.nome.trim()) return { ...onde, texto: "Há um material sem nome." };
    if (!(m.qtd > 0) || m.qtd > 100_000) return { ...onde, texto: `Quanto levas de «${m.nome}»?` };
    if (u.preco == null && m.custo == null) return { ...onde, texto: `Falta o custo de «${m.nome}».` };
  }
  if (r.preco <= 0) return { passo: "linhas", texto: "O preço está a zero." };
  if (r.preco > 1_000_000) return { passo: "linhas", texto: "O preço é demasiado alto. Confirma os números." };
  if (!Number.isInteger(o.validade_dias) || o.validade_dias < 1 || o.validade_dias > 180) return { passo: "linhas", texto: "A validade vai de 1 a 180 dias." };
  if (!tituloDoTrabalho(u).trim()) return { passo: "documento", texto: "Falta o título da proposta." };
  if (!u.condicoes.trim()) return { passo: "documento", texto: "Faltam as condições." };
  return null;
}

/** Uma proposta que já seguiu, sem o rascunho dela: o preço fica o que o cliente viu; os custos escrevem-se outra vez. */
export function unicoDaProposta(p: { trabalho: TrabalhoUnico; linhas: readonly LinhaProposta[]; data_inicio: string; condicoes: string; titulo?: string }, hoje: string, margem: number): Unico {
  return {
    ...unicoNovo(hoje, margem), ...(p.data_inicio >= hoje ? { dia: p.data_inicio } : {}), fds: p.trabalho.fds, condicoes: p.condicoes, titulo: p.titulo || null, preco: centimos(p.linhas.reduce((t, l) => t + Number(l.valor), 0)),
    equipas: p.trabalho.equipas.map((e) => ({ ...e, id: novoId("q"), custoHora: null })), leva: p.trabalho.leva.map((m) => materialNovo(m.tipo, m.nome, { qtd: Number(m.qtd), unidade: unidadeLida(m.unidade) })),
    descricoes: Object.fromEntries(p.linhas.filter((l) => l.descricao).map((l) => [l.servico, l.descricao])),
  };
}
export const nomeDoServico = (s: Servico): string => SERVICOS.find((x) => x.id === s)?.nome ?? s;
