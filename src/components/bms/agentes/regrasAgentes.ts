// Os agentes do Overview (30/12/2026). Cada um percorre uma parte do que está na base e diz o que encontrou. As contas são feitas aqui, com
// regras: não há IA nem números inventados. O que se vê a correr é a volta deles por registos que existem mesmo.
import type { Cliente, Edificio } from "@/lib/bms/tipos";
import type { DadosGestao } from "../gestao/contasGestao";
import { avencaPorMes, DIAS_DE_RENOVAR, dinheiroDoMes, mesDe } from "../gestao/contasGestao";
import { eUnica } from "../percurso/regrasPercurso";
import { filtrar, totais, type PorFechar } from "../percurso/porFechar/regrasPorFechar";
import { diaLisboa } from "../tarefas/regrasTarefas";

export type IdAgente = "contratos" | "cobrancas" | "vendas" | "agenda" | "equipamentos" | "clientes";
export interface Achado { texto: string; tom: "ok" | "aviso" | "alerta"; para: string }
export interface Agente {
  id: IdAgente; nome: string; /** O que faz, numa frase. */ faz: string; /** «A ver», «A ligar»… antes do nome do registo. */ verbo: string; unidade: [string, string];
  /** Quantos registos há mesmo; `null` enquanto se lê. */ total: number | null; /** Nomes para mostrar à vez. */ nomes: string[]; achados: Achado[]; falhou?: boolean;
}
export interface FontesAgentes {
  gestao: DadosGestao | null; semCobrancas: boolean; clientes: readonly Cliente[] | undefined; edificios: readonly Edificio[] | undefined;
  ativos: readonly { nome: string; edificio_id: string; estado: string | null }[] | undefined; porFechar: readonly PorFechar[] | undefined; semArquivo: boolean;
  falhas: Partial<Record<IdAgente, boolean>>;
}

const inteiro = (n: number) => n.toLocaleString("pt-PT"), euros0 = (n: number) => `${Math.round(n).toLocaleString("pt-PT")} €`;
export const conta = (n: number, [um, varios]: readonly [string, string]): string => `${inteiro(n)} ${n === 1 ? um : varios}`;
/** Até 40 nomes diferentes (sem o cliente de demonstração), apanhados de ponta a ponta da lista. */
function amostra(l: readonly string[]): string[] {
  const u = [...new Set(l.map((x) => x.trim()).filter((x) => x && !/demonstração/i.test(x)))], passo = Math.max(1, u.length / 40);
  return Array.from({ length: Math.min(40, u.length) }, (_, i) => u[Math.floor(i * passo)]!);
}

export function agentes(f: FontesAgentes): Agente[] {
  const g = f.gestao, nome = new Map((f.clientes ?? []).map((c) => [c.id, c.nome])), de = (l: readonly { cliente_id: string }[]) => amostra(l.map((x) => nome.get(x.cliente_id) ?? ""));
  const vivos = (g?.contratos ?? []).filter((c) => c.estado === "ativo" && !eUnica(c.periodicidade_pagamento)), r: Agente[] = [];

  { const a: Achado[] = [];
    if (g) {
      const ate = new Date(Date.parse(`${g.hoje}T12:00:00Z`) + DIAS_DE_RENOVAR * 864e5).toISOString().slice(0, 10);
      const acabam = vivos.filter((c) => c.data_fim && c.data_fim >= g.hoje && c.data_fim <= ate).length, semValor = vivos.filter((c) => !c.tem_avenca || !(Number(c.valor_avenca) > 0)).length, mes = vivos.reduce((s, c) => s + (avencaPorMes(c) ?? 0), 0);
      if (acabam) a.push({ texto: `${conta(acabam, ["contrato acaba", "contratos acabam"])} nos próximos ${DIAS_DE_RENOVAR} dias`, tom: "aviso", para: "/bmg/gestao" });
      if (semValor) a.push({ texto: `${conta(semValor, ["contrato ativo", "contratos ativos"])} sem valor escrito`, tom: "aviso", para: "/bmg/gestao" });
      if (mes > 0) a.push({ texto: `As avenças ativas somam ${euros0(mes)} por mês`, tom: "ok", para: "/bmg/gestao" });
    }
    r.push({ id: "contratos", nome: "Contratos", faz: "Vigia prazos e valores", verbo: "A ver o contrato", unidade: ["contrato", "contratos"], total: g ? g.contratos.length : null, nomes: de(g?.contratos ?? []), achados: a, falhou: f.falhas.contratos }); }

  { const a: Achado[] = [];
    if (g && !f.semCobrancas) {
      const d = dinheiroDoMes(g.faturas, mesDe(g.hoje), g.hoje);
      if (d.nAtraso) a.push({ texto: `${conta(d.nAtraso, ["pagamento passou", "pagamentos passaram"])} do prazo: ${euros0(d.emAtraso)}`, tom: "alerta", para: "/bmg/cobrancas" });
      if (d.porReceber > 0) a.push({ texto: `${euros0(d.porReceber)} por receber`, tom: "aviso", para: "/bmg/cobrancas" });
      const cobrados = new Set(g.faturas.filter((x) => x.estado !== "anulada").map((x) => x.contrato_id)), sem = vivos.filter((c) => (avencaPorMes(c) ?? 0) > 0 && !cobrados.has(c.id)).length;
      if (sem) a.push({ texto: `${conta(sem, ["contrato ainda não tem", "contratos ainda não têm"])} cobranças feitas aqui`, tom: "aviso", para: "/bmg/cobrancas" });
      if (!a.length) a.push({ texto: "Não há nada por receber", tom: "ok", para: "/bmg/cobrancas" });
    }
    // sem cobranças ainda, o que ele percorre são os contratos a cobrar
    const l = g?.faturas.length ? g.faturas : vivos;
    r.push({ id: "cobrancas", nome: "Cobranças", faz: "Segue cada pagamento", verbo: "A conferir", unidade: g?.faturas.length ? ["cobrança", "cobranças"] : ["contrato por cobrar", "contratos por cobrar"], total: g ? l.length : null, nomes: de(l), achados: a, falhou: f.falhas.cobrancas }); }

  { const a: Achado[] = [], l = f.porFechar ?? [];
    if (f.porFechar && g) {
      const novos = l.filter((x) => x.grupo === "novo"), ano = filtrar(l, { grupo: "novo", texto: "", quando: "12m", servico: "", ordem: "recente" }, g.hoje), t = totais(ano), aceites = l.filter((x) => x.grupo === "aceite").length;
      const para = "/bmg/pipeline?ver=por-fechar";
      if (aceites) a.push({ texto: `${conta(aceites, ["cliente aceitou", "clientes aceitaram"])} e não ${aceites === 1 ? "tem" : "têm"} contrato`, tom: "alerta", para });
      if (t.clientes) a.push({ texto: `${conta(t.clientes, ["cliente recebeu", "clientes receberam"])} proposta no último ano e não ${t.clientes === 1 ? "fechou" : "fecharam"}`, tom: "aviso", para });
      else if (novos.length) a.push({ texto: `${conta(novos.length, ["cliente com proposta", "clientes com proposta"])} por fechar`, tom: "aviso", para });
      if (!a.length) a.push({ texto: "Não há propostas por fechar", tom: "ok", para });
    }
    r.push({ id: "vendas", nome: "Vendas", faz: "Procura propostas por fechar", verbo: "A reler a proposta de", unidade: ["proposta", "propostas"], total: f.semArquivo ? 0 : f.porFechar ? l.reduce((s, x) => s + x.propostas.length, 0) : null, nomes: amostra(l.map((x) => x.cliente.nome)), achados: a, falhou: f.falhas.vendas }); }

  { const a: Achado[] = [];
    if (g) {
      const sem = g.marcadas.filter((t) => t.estado === "por_atribuir").length, hoje = g.marcadas.filter((t) => diaLisboa(t.inicio_previsto) === g.hoje).length;
      if (sem) a.push({ texto: `${conta(sem, ["serviço", "serviços"])} sem técnico nos próximos 28 dias`, tom: "alerta", para: "/bmg/tarefas" });
      if (hoje) a.push({ texto: `${conta(hoje, ["serviço por fazer", "serviços por fazer"])} hoje`, tom: "ok", para: "/bmg/agenda" });
      if (!a.length) a.push({ texto: g.marcadas.length ? "Todos os serviços têm técnico" : "Não há serviços marcados", tom: "ok", para: "/bmg/agenda" });
    }
    r.push({ id: "agenda", nome: "Agenda", faz: "Olha para os próximos 28 dias", verbo: "A verificar o serviço de", unidade: ["serviço", "serviços"], total: g ? g.marcadas.length : null, nomes: de(g?.marcadas ?? []), achados: a, falhou: f.falhas.agenda }); }

  { const a: Achado[] = [], l = f.ativos ?? [], onde = new Map((f.edificios ?? []).map((e) => [e.id, e.nome])), mal = l.filter((x) => !!x.estado && x.estado !== "ok").length;
    if (f.ativos) {
      if (mal) a.push({ texto: `${conta(mal, ["equipamento precisa", "equipamentos precisam"])} de atenção`, tom: "alerta", para: "/bmg/servicos" });
      else a.push({ texto: l.length ? "Nenhum equipamento com avaria registada" : "Ainda não há equipamentos", tom: "ok", para: "/bmg/servicos" });
      const casas = new Set(l.map((x) => x.edificio_id)).size; if (casas) a.push({ texto: `Conhece o que há em ${conta(casas, ["edifício", "edifícios"])}`, tom: "ok", para: "/bmg/clientes" });
    }
    r.push({ id: "equipamentos", nome: "Equipamentos", faz: "Procura avarias em cada edifício", verbo: "A inspecionar", unidade: ["equipamento", "equipamentos"], total: f.ativos ? l.length : null, nomes: amostra(l.map((x) => { const e = onde.get(x.edificio_id); return e ? `${x.nome}, ${e}` : x.nome; })), achados: a, falhou: f.falhas.equipamentos }); }

  { const a: Achado[] = [], l = f.clientes ?? [];
    if (f.clientes && g) {
      const ativos = new Set(vivos.map((c) => c.cliente_id)), sem = l.filter((c) => ativos.has(c.id) && !c.contacto_telefone?.trim() && !c.contacto_email?.trim()).length, semMorada = (f.edificios ?? []).filter((e) => !e.morada?.trim()).length;
      if (sem) a.push({ texto: `${conta(sem, ["cliente ativo", "clientes ativos"])} sem telefone nem email`, tom: "aviso", para: "/bmg/clientes" });
      if (semMorada) a.push({ texto: `${conta(semMorada, ["edifício", "edifícios"])} sem morada`, tom: "aviso", para: "/bmg/clientes" });
      a.push({ texto: `${conta(ativos.size, ["cliente", "clientes"])} com contrato ativo`, tom: "ok", para: "/bmg/clientes" });
    }
    r.push({ id: "clientes", nome: "Clientes", faz: "Confere fichas e contactos", verbo: "A conferir a ficha de", unidade: ["ficha", "fichas"], total: f.clientes ? l.length : null, nomes: amostra(l.map((c) => c.nome)), achados: a, falhou: f.falhas.clientes }); }
  return r;
}

/** Uma volta: vê os registos e depois mostra o que encontrou. Cada agente começa num ponto diferente, para nunca estarem todos iguais. */
export const PASSOS_A_VER = 16, PASSOS_A_MOSTRAR = 7;
export interface Momento { fase: "a_ler" | "a_ver" | "encontrou" | "falhou" | "vazio"; vistos: number; /** 0 a 1 */ parte: number; linha: string; achado: Achado | null }
export function momento(a: Agente, passo: number, i: number, quieto = false): Momento {
  if (a.falhou) return { fase: "falhou", vistos: 0, parte: 0, linha: "Não conseguiu ler. Tenta outra vez daqui a pouco.", achado: null };
  if (a.total === null) return { fase: "a_ler", vistos: 0, parte: 0, linha: "A abrir os ficheiros…", achado: null };
  if (!a.total) return { fase: "vazio", vistos: 0, parte: 0, linha: a.achados[0]?.texto ?? "Ainda não há nada para ver", achado: a.achados[0] ?? null };
  const volta = PASSOS_A_VER + PASSOS_A_MOSTRAR, t = passo + i * 5, p = t % volta, n = Math.floor(t / volta);
  if (quieto || p >= PASSOS_A_VER) { const x = a.achados.length ? a.achados[quieto ? 0 : n % a.achados.length]! : null; return { fase: "encontrou", vistos: a.total, parte: 1, linha: x?.texto ?? "Está tudo em ordem", achado: x }; }
  const parte = (p + 1) / PASSOS_A_VER;
  return { fase: "a_ver", vistos: Math.max(1, Math.round(a.total * parte)), parte, linha: a.nomes.length ? `${a.verbo} ${a.nomes[(n * PASSOS_A_VER + p) % a.nomes.length]}` : a.faz, achado: null };
}
const PESO = { alerta: 0, aviso: 1, ok: 2 } as const;
/** O que pede atenção primeiro; dentro do mesmo, um de cada agente antes de repetir. */
export const resumoDosAchados = (l: readonly Agente[], max = 6): { agente: Agente; achado: Achado }[] =>
  l.flatMap((agente) => agente.achados.map((achado, k) => ({ agente, achado, k }))).sort((a, b) => PESO[a.achado.tom] - PESO[b.achado.tom] || a.k - b.k).slice(0, max).map(({ agente, achado }) => ({ agente, achado }));
