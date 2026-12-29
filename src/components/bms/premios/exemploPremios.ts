// Um técnico inventado, já com várias indicações, para quem gere mostrar como fica a carteira de quem traz pessoas e clientes.
// Usa as regras verdadeiras da casa e o dia de hoje. Nada disto vem da base nem vai para lá.
import { hojeLisboa } from "../tarefas/regrasTarefas";
import { centimos } from "../percurso/regrasPercurso";
import type { Indicacao, LinhaPremio, MeusPremios, NovaIndicacao, RegrasPremios } from "./regrasPremios";

export const PCT_EXEMPLO = 20;
/** `n` meses depois de `dia`; a 31 de um mês mais curto fica no último dia dele. */
export function somaMeses(dia: string, n: number): string {
  const [a, m, d] = dia.split("-").map(Number) as [number, number, number], ultimo = new Date(Date.UTC(a, m + n, 0)).getUTCDate();
  return new Date(Date.UTC(a, m - 1 + n, Math.min(d, ultimo))).toISOString().slice(0, 10);
}
const BASE: Omit<Indicacao, "id" | "tipo" | "nome" | "criada_em"> = { empresa: null, servicos: [], por_confirmar: false, recusada: false, motivo: null, pct: null, meses: null, entrou: false, saiu: false, assinou: false, fase: null, linhas: [] };

export function indicacaoDeExemplo(id: string, d: Pick<NovaIndicacao, "tipo" | "nome" | "empresa" | "servicos">, r: RegrasPremios, hoje: string): Indicacao {
  return d.tipo === "pessoa" ? { ...BASE, id, tipo: "pessoa", nome: d.nome, criada_em: `${hoje}T12:00:00Z`, linhas: linhasPessoa(r, null, 0, hoje) }
    : { ...BASE, id, tipo: "cliente", nome: d.nome, empresa: d.empresa, servicos: d.servicos, criada_em: `${hoje}T12:00:00Z`, pct: r.cliente_pct, meses: r.cliente_meses, fase: "lead" };
}
/** `pagos`: quantos dos prémios já ganhos estão pagos. */
function linhasPessoa(r: RegrasPremios, entrou: string | null, pagos: number, hoje: string): LinhaPremio[] {
  return ([["entrada", 0, r.pessoa_entrada], ["6m", 6, r.pessoa_6m], ["12m", 12, r.pessoa_12m]] as const).map(([marco, meses, valor], k) => linha(marco, 1, entrou && somaMeses(entrou, meses), Number(valor), k < pagos, hoje));
}
function linha(marco: LinhaPremio["marco"], numero: number, quando: string | null, valor: number, pago: boolean, hoje: string): LinhaPremio {
  const ganho = !!quando && quando <= hoje;
  return { marco, numero, quando, valor, estado: ganho ? (pago ? "pago" : "ganho") : "previsto", pago_em: ganho && pago ? quando : null };
}

export function exemploPremios(regras: RegrasPremios, hoje: string = hojeLisboa()): MeusPremios {
  const r: RegrasPremios = { ...regras, ativo: true, cliente_pct: regras.cliente_pct ?? PCT_EXEMPLO }, ha = (meses: number) => somaMeses(hoje, -meses),
    // as indicações não caem todas no mesmo dia do mês
    indicada = (meses: number, id: string) => new Date(Date.parse(`${ha(meses)}T12:00:00Z`) - ((id.charCodeAt(0) + id.charCodeAt(1) * 5) % 13) * 864e5).toISOString();
  const cliente = (id: string, empresa: string, nome: string, servicos: Indicacao["servicos"], fase: Indicacao["fase"], criada: number, mensal: number | null, comecou: number | null, pagos = 0): Indicacao => ({
    ...BASE, id, tipo: "cliente", nome, empresa, servicos, fase, criada_em: indicada(criada, id), pct: r.cliente_pct, meses: r.cliente_meses,
    linhas: mensal === null ? [] : Array.from({ length: r.cliente_meses }, (_, k) => linha("cliente", k + 1, comecou === null ? null : somaMeses(ha(comecou), k), centimos((mensal * Number(r.cliente_pct)) / 100), k < pagos, hoje)),
  });
  const pessoa = (id: string, nome: string, criada: number, entrou: number | null, pagos: number): Indicacao => ({ ...BASE, id, tipo: "pessoa", nome, criada_em: indicada(criada, id), entrou: entrou !== null, assinou: entrou !== null, linhas: linhasPessoa(r, entrou === null ? null : ha(entrou), pagos, hoje) });
  return {
    gere: false, regras: r, pessoa: { id: "exemplo", nome: "Carlos Exemplo", empresa: "BM24" },
    indicacoes: [
      cliente("c1", "Clínica do Jardim", "Helena, da receção", ["limpeza", "manutencao"], "em_servico", 3, 2400, 0),
      pessoa("p1", "Bruno, técnico de manutenção", 7, 6, 1),
      cliente("c2", "Hotel da Praia", "Diretor do hotel", ["concierge"], "contrato", 2, 3200, null),
      pessoa("p2", "Carla, empregada de limpeza", 1, 0, 0),
      cliente("c3", "Condomínio das Flores", "Administrador", ["limpeza"], "proposta", 1, 950, null),
      cliente("c4", "Escritórios do Centro", "Gestora do edifício", ["limpeza", "concierge"], "qualificacao", 0, null, null),
      pessoa("p3", "Duarte, front desk", 0, null, 0),
      cliente("c5", "Edifício Aurora", "Senhor da portaria", ["limpeza"], "em_servico", 9, 1850, 7, 24),
      pessoa("p4", "Ana, supervisora", 14, 13, 3),
      cliente("c6", "Loja da Esquina", "Dono da loja", ["limpeza"], "perdido", 5, null, null),
    ],
  };
}
