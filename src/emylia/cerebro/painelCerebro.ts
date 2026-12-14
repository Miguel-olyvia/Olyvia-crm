// 10/12 (Rúben: «não gosto de bolinhas, quero ver tal como está no Controlo de Gestão mas melhor»). O Cérebro deixa o grafo e passa a
// um painel: números que filtram, os seis agentes com o que pedem, e as decisões por obra, das que mais precisam para as que menos.
// Aqui está só a parte pura (sem ecrã): as contas dos números, os filtros e o agrupar das propostas parecidas («299 tarefas sem técnico»
// em vez de 299 linhas).
import type { AgenteId } from "../estudioObra/agentes";
import type { ModoProposta, ObraCerebro, PropostaCerebro } from "./grafoConhecimento";

/** O que se mostra na lista das obras: as decisões, todas as propostas, as que se aplicam às 18h, ou o que os agentes fizeram hoje. */
export type VistaCerebro = "pede" | "todas" | "prazo" | "feitas";
export const VISTAS: readonly VistaCerebro[] = ["pede", "todas", "prazo", "feitas"];

/** O modo de uma proposta, dito como se lê (curto, para a etiqueta). */
export const ROTULO_MODO: Record<ModoProposta, string> = { pede: "Pede decisão", prazo: "Aplica às 18h", ja: "A aplicar", ver: "Só observa" };

export interface Indicadores {
  /** propostas que pedem decisão */
  pede: number;
  /** todas as propostas */
  todas: number;
  /** as que o agente aplica sozinho às 18h se ninguém recusar */
  prazo: number;
  /** o que os agentes fizeram hoje */
  feitas: number;
  /** obras com alguma decisão à espera */
  obrasComDecisao: number;
  /** obras com alguma proposta */
  obrasComPropostas: number;
}

export function indicadores(obras: ObraCerebro[]): Indicadores {
  let pede = 0, todas = 0, prazo = 0, feitas = 0, obrasComDecisao = 0, obrasComPropostas = 0;
  for (const o of obras) {
    const p = o.propostas.filter((x) => x.modo === "pede").length;
    pede += p;
    todas += o.propostas.length;
    prazo += o.propostas.filter((x) => x.modo === "prazo").length;
    feitas += o.feitos.length;
    if (p) obrasComDecisao++;
    if (o.propostas.length) obrasComPropostas++;
  }
  return { pede, todas, prazo, feitas, obrasComDecisao, obrasComPropostas };
}

/** Os tipos de proposta que se repetem, para as juntar numa linha só. A ordem conta: o primeiro que bate ganha. */
const TIPOS: { re: RegExp; nome: string }[] = [
  // o servidor corta os títulos longos («… não tem téc…»): basta o «não tem»
  // 14/12: as validações (uma por tarefa feita) juntam-se numa linha: «Tarefas por validar»
  { re: /espera pela valida[çc][ãa]o/i, nome: "Tarefas por validar" },
  { re: /n[ãa]o tem\b/i, nome: "Tarefas sem técnico" },
  { re: /atrasad/i, nome: "Tarefas atrasadas" },
  { re: /dias? sem ningu[ée]m|buraco/i, nome: "Dias sem ninguém na obra" },
  { re: /f[ée]rias|aus[êe]ncia|indispon/i, nome: "Técnicos ausentes" },
  { re: /mais [\d,.]+ ?h do que o previsto/i, nome: "Horas a mais nas tarefas" },
  { re: /× as horas do or[çc]amento/i, nome: "Horas acima do orçamento" },
  { re: /rascunho para o cliente/i, nome: "Avisos ao cliente por enviar" },
  { re: /cliente ainda conta com o fim/i, nome: "Fim da obra a combinar com o cliente" },
  { re: /mensage(m|ns) por ler|cliente (escreveu|pediu)/i, nome: "Mensagens do cliente" },
  { re: /mudan[çc]as nesta obra/i, nome: "Mudanças repetidas no plano" },
  { re: /li[çc](ão|ões) de outras obras/i, nome: "Lições de outras obras" },
  { re: /material|materiais|entrega|encomenda/i, nome: "Materiais e entregas" },
  { re: /imprevisto/i, nome: "Imprevistos" },
  { re: /folga|adiant/i, nome: "Folga no plano" },
];

/** O tipo de uma proposta pelo título; sem tipo conhecido, o próprio título (sem números, para juntar as iguais). */
export function tipoDaProposta(titulo: string): string {
  const t = TIPOS.find((x) => x.re.test(titulo));
  if (t) return t.nome;
  const limpo = titulo.replace(/\s+/g, " ").trim();
  return limpo.length > 80 ? `${limpo.slice(0, 79).trimEnd()}…` : limpo || "Outra proposta";
}

export interface GrupoPropostas {
  tipo: string;
  agente: AgenteId;
  /** o modo mais forte do grupo (pede > prazo > a aplicar > observa) */
  modo: ModoProposta;
  propostas: PropostaCerebro[];
}
const PESO_MODO: Record<ModoProposta, number> = { pede: 0, prazo: 1, ja: 2, ver: 3 };

/** Junta as propostas do mesmo agente e do mesmo tipo; as que pedem decisão primeiro, depois as maiores. */
export function agruparPropostas(P: PropostaCerebro[]): GrupoPropostas[] {
  const m = new Map<string, GrupoPropostas>();
  for (const p of P) {
    const tipo = tipoDaProposta(p.titulo), k = `${p.agente}|${tipo}`;
    const g = m.get(k);
    if (g) { g.propostas.push(p); if (PESO_MODO[p.modo] < PESO_MODO[g.modo]) g.modo = p.modo; }
    else m.set(k, { tipo, agente: p.agente, modo: p.modo, propostas: [p] });
  }
  return [...m.values()].sort((a, b) => PESO_MODO[a.modo] - PESO_MODO[b.modo] || b.propostas.length - a.propostas.length || a.tipo.localeCompare(b.tipo, "pt"));
}

/** O que mais aparece nas propostas de um agente (por todas as obras): «299 tarefas sem técnico». */
export function oQuePede(obras: ObraCerebro[], a: AgenteId, max = 3): { tipo: string; n: number; pede: number }[] {
  const g = agruparPropostas(obras.flatMap((o) => o.propostas.filter((x) => x.agente === a)));
  return g.slice(0, max).map((x) => ({ tipo: x.tipo, n: x.propostas.length, pede: x.propostas.filter((p) => p.modo === "pede").length }));
}

export interface FiltroCerebro { vista: VistaCerebro; agente: AgenteId | null; texto: string }

const semAcentos = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** As propostas de uma obra que entram na vista e no agente escolhidos. */
export function propostasDaVista(o: ObraCerebro, f: Pick<FiltroCerebro, "vista" | "agente">): PropostaCerebro[] {
  return o.propostas.filter((p) => (!f.agente || p.agente === f.agente) && (f.vista === "todas" || f.vista === "feitas" || p.modo === f.vista));
}

export interface ObraNaLista { obra: ObraCerebro; propostas: PropostaCerebro[]; pede: number; prazo: number }

/** As obras a mostrar, das que mais precisam (decisões, depois o que se aplica às 18h, depois o total) para as que menos. */
export function obrasDaVista(obras: ObraCerebro[], f: FiltroCerebro): ObraNaLista[] {
  const q = semAcentos(f.texto).trim();
  return obras
    .filter((o) => !q || semAcentos(`${o.numero} ${o.nome}`).includes(q))
    .map((obra) => {
      const P = propostasDaVista(obra, f);
      return { obra, propostas: P, pede: P.filter((x) => x.modo === "pede").length, prazo: P.filter((x) => x.modo === "prazo").length };
    })
    .filter((x) => x.propostas.length > 0)
    .sort((a, b) => b.pede - a.pede || b.prazo - a.prazo || b.propostas.length - a.propostas.length || a.obra.numero - b.obra.numero);
}

/** O que os agentes fizeram hoje, do mais recente para o mais antigo (só do agente escolhido, se houver). */
export function feitosDaVista(obras: ObraCerebro[], agente: AgenteId | null): (ObraCerebro["feitos"][number] & { obra: ObraCerebro })[] {
  return obras.flatMap((o) => o.feitos.filter((x) => !agente || x.agente === agente).map((x) => ({ ...x, obra: o })))
    .sort((a, b) => (b.quando ?? "").localeCompare(a.quando ?? ""));
}
