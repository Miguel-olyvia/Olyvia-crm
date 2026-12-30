// O mapa de orçamento (28/12/2026): o que cada cliente paga por mês, o que se prevê gastar com ele e a margem que fica. É o plano de agora, com os
// contratos em vigor e os que começam nos próximos dois meses; o que já aconteceu está em «Clientes». Regras puras, com testes.
// Cada custo diz de onde vem: escrito à mão, pelas pessoas que lá trabalham, pelas horas das rotinas ou pela regra da casa. O que falta diz-se.
import { feriadosPorAno } from "@/lib/bms/feriados";
import { euros, type Servico } from "@/lib/bms/tipos";
import type { Frequencia } from "@/lib/bms/tiposOperacao";
import { MARGEM_MAX, precoComMargem, vezesPorMes } from "../percurso/orcamento/contas";
import { eUnica } from "../percurso/regrasPercurso";
import { avencaPorMes, contaVazia, partesDoContrato, type Conta, type ContratoGestao, type Lado } from "./contasGestao";

export const TIPOS_CUSTO = [
  { id: "pessoas", nome: "Pessoas", ajuda: "Salários com encargos", exemplo: "Equipa da manhã", cor: "#E8743B" },
  { id: "fora", nome: "Subcontratados", ajuda: "Trabalho feito por fornecedores", exemplo: "Elevadores", cor: "#8A5CF0" },
  { id: "consumiveis", nome: "Consumíveis", ajuda: "Produtos, papel, sacos", exemplo: "Produtos de limpeza", cor: "#1F9D8B" },
  { id: "equipamento", nome: "Equipamento", ajuda: "Máquinas, fardas, peças", exemplo: "Aspirador", cor: "#C98500" },
  { id: "deslocacoes", nome: "Deslocações", ajuda: "Carrinha, combustível, portagens", exemplo: "Carrinha", cor: "#C2478F" },
  { id: "outro", nome: "Outros", ajuda: "O que não cabe nos anteriores", exemplo: "Seguro", cor: "#737A94" },
] as const;
export type TipoCusto = (typeof TIPOS_CUSTO)[number]["id"];
export const nomeDoTipo = (t: TipoCusto): string => TIPOS_CUSTO.find((x) => x.id === t)!.nome;
export const CADA = [{ id: "mes", nome: "Por mês", meses: 1 }, { id: "trimestre", nome: "Por trimestre", meses: 3 }, { id: "semestre", nome: "Por semestre", meses: 6 }, { id: "ano", nome: "Por ano", meses: 12 }] as const;
export type Cada = (typeof CADA)[number]["id"];

export interface CustoPrevisto { id: string; /** Sem cliente é da estrutura da casa. */ cliente_id: string | null; servico: Servico | null; tipo: TipoCusto; nome: string; valor: number; cada: Cada; fornecedor_id: string | null; /** O fornecedor faz o serviço todo, em vez da nossa gente. Sem isto é um extra. */ faz_tudo: boolean; desde: string; ate: string | null; notas: string | null }
export interface RotinaMapa { contrato_id: string; servico: Servico; frequencia: Frequencia; dias_semana: number[]; duracao_min: number; data_inicio: string; data_fim: string | null; feriados?: boolean; pausa_min?: number }
/** O que a base soma sobre as pessoas. Nunca traz nomes nem salários. */
export interface CustoPessoas {
  com_lugares: boolean;
  lugares: { edificio_id: string; cliente_id: string; servico: Servico; custo: number; pessoas: number; sem_custo: number; /** Alguma destas pessoas trabalha também noutros edifícios: o custo dela foi dividido. */ repartido: boolean }[];
  sem_lugar: { custo: number; pessoas: number }; estrutura: { custo: number; pessoas: number }; sem_custo: number; escondidas: number;
}
export interface DadosMapa { contratos: readonly ContratoGestao[]; rotinas: readonly RotinaMapa[]; custos: readonly CustoPrevisto[]; pessoas: CustoPessoas | null; /** O custo de uma hora em cada serviço. */ taxas: Partial<Record<Servico, number>>; hoje: string; /** Clientes que não são clientes, como a demonstração. */ semContar?: ReadonlySet<string> }

/** O custo de uma hora com encargos nas tabelas salariais de 2026 do método de orçamentação da BMG. Vale enquanto a equipa não guardar outros. */
export const TAXAS_DA_CASA: Record<Servico, number> = { limpeza: 9.13, manutencao: 12.17, concierge: 9.13 };
/** Produtos de limpeza, em percentagem da mão de obra: a regra do mesmo método. */
export const CONSUMIVEIS_PCT = 3;
export const DIAS_A_FRENTE = 60;

export type Origem = "mao" | "pessoas" | "horas" | "casa" | "rh";
export const NOME_ORIGEM: Record<Origem, string> = { mao: "Escrito pela equipa", pessoas: "Pelas pessoas que lá trabalham", horas: "Pelas horas das rotinas", casa: "Pela regra da casa", rh: "Pelos custos dos recursos humanos" };
export interface LinhaMapa { chave: string; tipo: TipoCusto; nome: string; /** Por mês. */ valor: number; origem: Origem; servico: Servico | null; nota: string | null; /** Só as escritas à mão se podem mudar. */ custo: CustoPrevisto | null }
export type Certeza = "certo" | "estimado" | "porsaber";
export interface ClienteMapa { id: string; avenca: number; linhas: LinhaMapa[]; custo: number; margem: number; /** `null` sem avença ou enquanto faltar algum custo. */ pct: number | null; certeza: Certeza; /** O que falta para se saber a margem. */ falta: string[]; horas: number }
export interface Mapa {
  clientes: ClienteMapa[]; avenca: number; porTipo: { tipo: TipoCusto; valor: number }[];
  /** As contas de quem já se sabe tudo: são estas que dão a margem. */ sabidos: { n: number; avenca: number; custo: number; margem: number; pct: number | null; estimados: number };
  porSaber: { n: number; avenca: number };
  estrutura: LinhaMapa[]; custoEstrutura: number;
}

const c2 = (n: number): number => Math.round(n * 100) / 100, soma = (l: readonly number[]): number => l.reduce((a, b) => a + b, 0);
const maisDias = (dia: string, n: number): string => new Date(Date.parse(`${dia}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
/** Em vigor, ou já marcado para começar nos próximos dois meses. */
const vigora = (hoje: string, de: string, ate: string | null): boolean => de <= maisDias(hoje, DIAS_A_FRENTE) && (!ate || ate >= hoje);
export const porMes = (c: Pick<CustoPrevisto, "valor" | "cada">): number => Number(c.valor) / CADA.find((x) => x.id === c.cada)!.meses;
/** Só o título de um contrato em papel diz de que é; se falar de dois serviços, não se escolhe. */
export function servicoDoTitulo(t: string): Servico | null {
  const l = ([["limpeza", /limpeza|vidros/i], ["manutencao", /manuten|avac|caixilh|elevador/i], ["concierge", /portaria|concierge|rece[cç][aã]o|front ?desk/i]] as const).filter(([, r]) => r.test(t));
  return l.length === 1 ? l[0]![0] : null;
}
const NOMES: Record<Servico, string> = { limpeza: "limpeza", manutencao: "manutenção", concierge: "concierge" };
const nPessoas = (n: number): string => (n === 1 ? "1 pessoa" : `${n} pessoas`);
export const horasTexto = (h: number): string => `${h.toLocaleString("pt-PT", { maximumFractionDigits: h < 10 ? 1 : 0 })} h`;

/** As contas de todos os clientes. `so`: uma só empresa; o que não diz de que serviço é divide-se pelo peso desse serviço na avença. */
/** As pessoas colocadas e as horas das rotinas contam a mesma história? Se forem muito diferentes, contam as horas:
 *  ou falta lá alguém, ou a parte de quem anda por vários edifícios saiu grande demais para este. */
const POUCO = 0.6, DEMAIS = 1.6;
export function porqueHoras(p: { custo: number; sem_custo: number; repartido: boolean }, pelasHoras: number): string | null {
  if (!(pelasHoras > 0) || !(p.custo > 0) || p.sem_custo) return null;
  const r = p.custo / pelasHoras, v = euros(p.custo);
  if (r < POUCO) return `Quem lá está colocado custa ${v}: não chega para estas horas`;
  return r > DEMAIS && p.repartido ? `Quem lá trabalha anda por vários edifícios e a divisão dava ${v}: é demais para estas horas` : null;
}

export function fazerMapa(d: DadosMapa, so?: Servico): Mapa {
  interface Meio { avencas: Map<Lado, number>; horas: Map<Servico, number>; pessoas: Map<Servico, CustoPessoas["lugares"][number]>; semPrazo: boolean; semValor: boolean }
  const meios = new Map<string, Meio>(), de = (id: string): Meio => { let m = meios.get(id); if (!m) meios.set(id, (m = { avencas: new Map(), horas: new Map(), pessoas: new Map(), semPrazo: false, semValor: false })); return m; };
  const mais = <K,>(m: Map<K, number>, k: K, v: number) => m.set(k, (m.get(k) ?? 0) + v);

  const contratos = d.contratos.filter((c) => c.estado === "ativo" && !eUnica(c.periodicidade_pagamento) && vigora(d.hoje, c.data_inicio, c.data_fim)), dono = new Map(contratos.map((c) => [c.id, c.cliente_id])), horasDo = new Map<string, Map<Servico, number>>();
  for (const r of d.rotinas) {
    const cliente = dono.get(r.contrato_id);
    if (!cliente || !vigora(d.hoje, r.data_inicio, r.data_fim)) continue;
    const vezes = vezesPorMes({ freq: r.frequencia, dias: r.dias_semana, hora: "" }) - (r.feriados === false ? feriadosPorAno(`${d.hoje.slice(0, 4)}-01-01`, r.dias_semana) / 12 : 0), h = (Math.max(0, vezes) * Math.max(0, r.duracao_min - (r.pausa_min ?? 0))) / 60, m = horasDo.get(r.contrato_id) ?? new Map<Servico, number>();
    mais(m, r.servico, h); horasDo.set(r.contrato_id, m); mais(de(cliente).horas, r.servico, h);
  }
  for (const c of contratos) {
    const v = avencaPorMes(c), m = de(c.cliente_id);
    if (v === null) { m.semPrazo = true; continue; }
    if (!v) { m.semValor ||= c.tem_avenca; continue; }
    // de que serviço é: o que o cliente aceitou, senão o título, senão as horas marcadas
    const linhas = partesDoContrato(c.linhas), titulo = servicoDoTitulo(c.titulo), horas = horasDo.get(c.id), total = horas ? soma([...horas.values()]) : 0;
    const partes: Map<Lado, number> = !linhas.has("outro") ? linhas : titulo ? new Map([[titulo, 1]]) : total > 0 ? new Map([...horas!].map(([s, h]) => [s, h / total])) : linhas;
    for (const [s, p] of partes) mais(m.avencas, s, v * p);
  }
  for (const l of d.pessoas?.lugares ?? []) {
    const m = de(l.cliente_id).pessoas, a = m.get(l.servico);
    m.set(l.servico, a ? { ...a, custo: a.custo + l.custo, pessoas: a.pessoas + l.pessoas, sem_custo: a.sem_custo + l.sem_custo, repartido: a.repartido || l.repartido } : l);
  }
  const vivos = d.custos.filter((c) => vigora(d.hoje, c.desde, c.ate)), porCliente = new Map<string, CustoPrevisto[]>();
  for (const c of vivos) if (c.cliente_id) { de(c.cliente_id); porCliente.set(c.cliente_id, [...(porCliente.get(c.cliente_id) ?? []), c]); }
  const escrita = (c: CustoPrevisto, parte = 1): LinhaMapa => ({ chave: c.id, tipo: c.tipo, nome: c.nome, valor: c2(porMes(c) * parte), origem: "mao", servico: c.servico, nota: c.notas, custo: c });

  const clientes: ClienteMapa[] = [];
  for (const [id, m] of meios) {
    if (d.semContar?.has(id)) continue;
    const avencaToda = soma([...m.avencas.values()]), avenca = so ? m.avencas.get(so) ?? 0 : avencaToda, parte = avencaToda > 0 ? avenca / avencaToda : 0;
    const daMao = (porCliente.get(id) ?? []).filter((c) => !so || !c.servico || c.servico === so), linhas = daMao.map((c) => escrita(c, so && !c.servico ? parte : 1)).filter((l) => l.valor > 0 || !so), falta: string[] = [];
    const tem = (t: TipoCusto, s: Servico): boolean => daMao.some((c) => c.tipo === t && (!c.servico || c.servico === s));
    const feitoFora = (s: Servico): boolean => daMao.some((c) => c.tipo === "fora" && c.faz_tudo && (!c.servico || c.servico === s));
    const servicos = [...new Set<Servico>([...[...m.avencas.keys()].filter((s): s is Servico => s !== "outro"), ...m.horas.keys(), ...m.pessoas.keys()])].filter((s) => !so || s === so);
    if (so && !servicos.length && !linhas.length) continue;
    let incerto = false;
    for (const s of servicos) {
      const p = m.pessoas.get(s), h = m.horas.get(s) ?? 0, taxa = d.taxas[s] ?? TAXAS_DA_CASA[s], varios = servicos.length > 1 ? ` (${NOMES[s]})` : "";
      if (!tem("pessoas", s)) {
        const razao = p && !feitoFora(s) ? porqueHoras(p, h * taxa) : null;
        if (p && !razao) {
          if (p.sem_custo) falta.push(p.sem_custo === 1 ? "o salário de 1 pessoa" : `o salário de ${p.sem_custo} pessoas`);
          if (p.custo > 0) { linhas.push({ chave: `p-${s}`, tipo: "pessoas", nome: `${nPessoas(p.pessoas)}${varios}`, valor: c2(p.custo), origem: "pessoas", servico: s, nota: p.repartido ? "Quem trabalha em vários edifícios conta só pela parte deste" : null, custo: null }); incerto ||= p.repartido; }
        } else if (feitoFora(s)) { /* a conta do fornecedor já lá está */ } else if (h > 0) {
          linhas.push({ chave: `h-${s}`, tipo: "pessoas", nome: `${horasTexto(h)} por mês${varios}`, valor: c2(h * taxa), origem: "horas", servico: s, nota: `A ${taxa.toLocaleString("pt-PT", { minimumFractionDigits: 2 })} € cada hora${razao ? `. ${razao}` : ""}`, custo: null }); incerto = true;
        } else if ((m.avencas.get(s) ?? 0) > 0) falta.push(s === "concierge" ? "quem está na portaria" : `quem faz a ${NOMES[s]}`);
      }
      const gente = soma(linhas.filter((l) => l.tipo === "pessoas" && (l.servico === "limpeza" || (!l.servico && servicos.length === 1))).map((l) => l.valor));
      if (s === "limpeza" && gente > 0 && !tem("consumiveis", s)) { linhas.push({ chave: "c-limpeza", tipo: "consumiveis", nome: "Produtos de limpeza", valor: c2((gente * CONSUMIVEIS_PCT) / 100), origem: "casa", servico: s, nota: `${CONSUMIVEIS_PCT} % da mão de obra`, custo: null }); incerto = true; }
    }
    if ((m.avencas.get("outro") ?? 0) > 0 && !so && !linhas.length) falta.push("o que inclui o contrato e quem o faz");
    if (m.semPrazo) falta.push("de quanto em quanto tempo paga"); if (m.semValor) falta.push("o valor da avença");
    linhas.sort((a, b) => b.valor - a.valor);
    const custo = c2(soma(linhas.map((l) => l.valor))), margem = c2(avenca - custo), certeza: Certeza = falta.length || (!linhas.length && avenca > 0) ? "porsaber" : incerto ? "estimado" : "certo";
    if (!avenca && !linhas.length && !falta.length) continue;
    clientes.push({ id, avenca: c2(avenca), linhas, custo, margem, pct: certeza === "porsaber" || !(avenca > 0) ? null : (margem / avenca) * 100, certeza, falta, horas: soma(servicos.map((s) => m.horas.get(s) ?? 0)) });
  }
  const sabe = clientes.filter((c) => c.certeza !== "porsaber"), avencaS = c2(soma(sabe.map((c) => c.avenca))), custoS = c2(soma(sabe.map((c) => c.custo))), resto = clientes.filter((c) => c.certeza === "porsaber");
  const estrutura = so ? [] : vivos.filter((c) => !c.cliente_id).map((c) => escrita(c));
  if (!so && d.pessoas) {
    const { estrutura: e, sem_lugar: s } = d.pessoas;
    if (e.custo > 0 && !estrutura.some((l) => l.tipo === "pessoas")) estrutura.push({ chave: "e-pessoas", tipo: "pessoas", nome: `Equipa da BMG Services, ${nPessoas(e.pessoas)}`, valor: c2(e.custo), origem: "rh", servico: null, nota: "Quem não trabalha num cliente só", custo: null });
    if (s.custo > 0) estrutura.push({ chave: "e-sem-lugar", tipo: "pessoas", nome: `${nPessoas(s.pessoas)} sem edifício`, valor: c2(s.custo), origem: "rh", servico: null, nota: "São das empresas do grupo, mas não se sabe onde trabalham", custo: null });
  }
  estrutura.sort((a, b) => b.valor - a.valor);
  return {
    clientes, avenca: c2(soma(clientes.map((c) => c.avenca))), estrutura, custoEstrutura: c2(soma(estrutura.map((l) => l.valor))),
    porTipo: TIPOS_CUSTO.map((t) => ({ tipo: t.id, valor: c2(soma(sabe.flatMap((c) => c.linhas.filter((l) => l.tipo === t.id).map((l) => l.valor)))) })).filter((x) => x.valor > 0),
    sabidos: { n: sabe.length, avenca: avencaS, custo: custoS, margem: c2(avencaS - custoS), pct: avencaS > 0 ? ((avencaS - custoS) / avencaS) * 100 : null, estimados: sabe.filter((c) => c.certeza === "estimado").length },
    porSaber: { n: resto.length, avenca: c2(soma(resto.map((c) => c.avenca))) },
  };
}

/** O mesmo orçamento com outros preços, custos por hora e tempos, em percentagem. O que os fornecedores cobram e os materiais escritos à mão ficam iguais. */
export function simularMapa(d: DadosMapa, s: { preco: number; custo: number; tempo: number }): DadosMapa {
  const x = (n: number) => 1 + n / 100, gente = x(s.custo) * x(s.tempo);
  if (!s.preco && !s.custo && !s.tempo) return d;
  return {
    ...d, contratos: d.contratos.map((c) => ({ ...c, valor_avenca: c.valor_avenca == null ? null : Number(c.valor_avenca) * x(s.preco) })), rotinas: d.rotinas.map((r) => ({ ...r, duracao_min: r.duracao_min * x(s.tempo) })),
    taxas: Object.fromEntries(Object.entries({ ...TAXAS_DA_CASA, ...d.taxas }).map(([k, v]) => [k, v * x(s.custo)])), custos: d.custos.map((c) => (c.tipo === "pessoas" ? { ...c, valor: Number(c.valor) * gente } : c)),
    pessoas: d.pessoas && { ...d.pessoas, lugares: d.pessoas.lugares.map((l) => ({ ...l, custo: l.custo * gente })) },
  };
}
/** Os clientes com contas feitas, no formato das contas do mês: para o fecho e o simulador. `null` se ainda não há nenhum. */
export const contaDoMapa = (m: Pick<Mapa, "sabidos"> | null): Conta | null => (m && m.sabidos.pct !== null ? { ...contaVazia(), avencas: m.sabidos.avenca, receita: m.sabidos.avenca, custoPorFazer: m.sabidos.custo, custo: m.sabidos.custo, margem: m.sabidos.margem, percentagem: m.sabidos.pct } : null);
/** De quantos clientes são as contas: «nos 93 clientes» ou «em 46 de 93 clientes». */
export const quantosDoMapa = (m: Pick<Mapa, "sabidos" | "porSaber">): string => { const n = m.sabidos.n, todos = n + m.porSaber.n; return m.porSaber.n ? `em ${n} de ${todos} clientes` : todos === 1 ? "no único cliente" : `nos ${todos} clientes`; };

export type Cor = "ok" | "aviso" | "alerta" | "neutro";
/** A cor de um cliente: sem margem sabida é neutro; a perder é alerta; abaixo do objetivo é aviso. */
export const corDoCliente = (c: Pick<ClienteMapa, "pct" | "margem" | "avenca" | "certeza">, alvo: number | null): Cor => (c.certeza === "porsaber" ? "neutro" : c.margem < 0 ? "alerta" : c.pct === null ? "neutro" : alvo !== null && c.pct < alvo ? "aviso" : "ok");
export const VERES = [{ id: "todos", nome: "Todos" }, { id: "abaixo", nome: "Abaixo do objetivo" }, { id: "certos", nome: "No objetivo" }, { id: "porsaber", nome: "Por saber" }] as const;
export type Ver = (typeof VERES)[number]["id"];
export const cabeEm = (c: ClienteMapa, ver: Ver, alvo: number | null): boolean => { const cor = corDoCliente(c, alvo); return ver === "todos" || (ver === "abaixo" ? cor === "alerta" || cor === "aviso" : ver === "certos" ? cor === "ok" : cor === "neutro"); };
export const ORDENS = [{ id: "margem", nome: "Pior margem primeiro" }, { id: "avenca", nome: "Maior avença primeiro" }, { id: "nome", nome: "Nome" }] as const;
export type Ordem = (typeof ORDENS)[number]["id"];
export function ordenar(l: readonly ClienteMapa[], o: Ordem, nome: (id: string) => string): ClienteMapa[] {
  const pior = (c: ClienteMapa): number => (c.certeza === "porsaber" ? Infinity : c.pct ?? -Infinity), n = (a: ClienteMapa, b: ClienteMapa) => nome(a.id).localeCompare(nome(b.id), "pt");
  return [...l].sort((a, b) => (o === "nome" ? 0 : o === "avenca" ? b.avenca - a.avenca : pior(a) === pior(b) ? b.avenca - a.avenca : pior(a) - pior(b)) || n(a, b));
}
/** Quanto teria de pagar a mais, ou custar a menos, para chegar ao objetivo. `null` se já lá está ou não se sabe. */
export function paraOObjetivo(c: ClienteMapa, alvo: number | null): { preco: number; subir: number; cortar: number } | null {
  if (alvo === null || c.certeza === "porsaber" || !(c.custo > 0) || (c.pct !== null && c.pct >= alvo)) return null;
  const preco = precoComMargem(c.custo, alvo), subir = c2(preco - c.avenca), cortar = c2(c.custo - c.avenca * (1 - Math.min(alvo, MARGEM_MAX) / 100));
  return subir > 0 ? { preco, subir, cortar } : null;
}

// ---------------------------------------------------------------------------------------------------------------- o mosaico
export interface Azulejo { id: string; x: number; y: number; w: number; h: number }
/** Divide um retângulo em azulejos com a área de cada valor, o mais quadrados possível. Tudo em percentagem; `forma` é a largura a dividir pela altura. */
export function mosaico(l: readonly { id: string; valor: number }[], forma: number): Azulejo[] {
  const itens = l.filter((x) => x.valor > 0).sort((a, b) => b.valor - a.valor), total = soma(itens.map((x) => x.valor)), r: Azulejo[] = [];
  if (!total) return r;
  let x = 0, y = 0, w = forma, h = 1, i = 0;
  const area = (v: number) => (v / total) * forma, pior = (f: number[], lado: number) => { const s = soma(f); return Math.max(...f.map((a) => Math.max((lado * lado * a) / (s * s), (s * s) / (lado * lado * a)))); };
  while (i < itens.length) {
    const lado = Math.min(w, h), fila = [area(itens[i]!.valor)]; let n = i + 1;
    while (n < itens.length && pior([...fila, area(itens[n]!.valor)], lado) <= pior(fila, lado)) fila.push(area(itens[n++]!.valor));
    const grosso = soma(fila) / lado; let p = 0;
    for (const [k, a] of fila.entries()) { const c = a / grosso; r.push({ id: itens[i + k]!.id, ...(w >= h ? { x, y: y + p, w: grosso, h: c } : { x: x + p, y, w: c, h: grosso }) }); p += c; }
    if (w >= h) { x += grosso; w -= grosso; } else { y += grosso; h -= grosso; }
    i = n;
  }
  return r.map((a) => ({ id: a.id, x: (a.x / forma) * 100, y: a.y * 100, w: (a.w / forma) * 100, h: a.h * 100 }));
}

// ---------------------------------------------------------------------------------------------------------------- escrever um custo
export interface FormCusto { tipo: TipoCusto; nome: string; valor: string; cada: Cada; servico: Servico | null; fornecedor_id: string | null; faz_tudo: boolean; desde: string; ate: string; notas: string }
export const formCusto = (c: CustoPrevisto | null, hoje: string, tipo: TipoCusto = "fora"): FormCusto => ({ tipo: c?.tipo ?? tipo, nome: c?.nome ?? "", valor: c ? String(c.valor).replace(".", ",") : "", cada: c?.cada ?? "mes", servico: c?.servico ?? null, fornecedor_id: c?.fornecedor_id ?? null, faz_tudo: c?.faz_tudo ?? false, desde: c?.desde ?? `${hoje.slice(0, 7)}-01`, ate: c?.ate ?? "", notas: c?.notas ?? "" });
/** Escrever o valor certo por cima de uma conta automática: o que se escreve passa a valer no lugar dela. */
export const formDaLinha = (l: LinhaMapa, hoje: string): FormCusto => (l.custo ? formCusto(l.custo, hoje) : { ...formCusto(null, hoje, l.tipo), nome: l.tipo === "pessoas" ? "Equipa" : l.nome, valor: String(l.valor).replace(".", ","), servico: l.servico });
/** «1.234,50», «1234.5» ou «1 234,5 €». `null` se não for um número. */
export function lerValor(t: string): number | null {
  const s = t.replace(/[\s€]/g, ""), n = /^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s) ? s.replace(/\./g, "").replace(",", ".") : s.replace(",", ".");
  return /^\d+(\.\d+)?$/.test(n) ? c2(Number(n)) : null;
}
export function erroCusto(f: FormCusto): string | null {
  const v = lerValor(f.valor);
  return !f.nome.trim() ? "Falta dizer o que é." : v === null ? "O valor não está bem escrito." : v <= 0 ? "O valor tem de ser maior do que zero." : v > 9_999_999 ? "O valor é grande demais." : !f.desde ? "Falta a data de início." : f.ate && f.ate < f.desde ? "O fim é antes do início." : null;
}

/** As linhas do Excel: uma por cliente, por mês e sem IVA. */
export function paraExcel(m: Mapa, nome: (id: string) => string): { colunas: string[]; linhas: (string | number | null)[][] } {
  const certeza: Record<Certeza, string> = { certo: "Certo", estimado: "Estimado", porsaber: "Por saber" };
  return {
    colunas: ["Cliente", "Avença", ...TIPOS_CUSTO.map((t) => t.nome), "Custo", "Margem", "Margem (%)", "Certeza", "O que falta"],
    linhas: ordenar(m.clientes, "avenca", nome).map((c) => { const sabe = c.certeza !== "porsaber"; return [nome(c.id), c.avenca, ...TIPOS_CUSTO.map((t) => c2(soma(c.linhas.filter((l) => l.tipo === t.id).map((l) => l.valor)))), c.custo, sabe ? c.margem : null, c.pct === null ? null : Math.round(c.pct * 10) / 10, certeza[c.certeza], c.falta.join(", ")]; }),
  };
}
