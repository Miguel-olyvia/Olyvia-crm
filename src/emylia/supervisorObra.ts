// 30/11 (Rúben: «no Estúdio da obra falta o gestor de obra atribuir o supervisor de obra; por baixo dos KPIs, com botão direto para ligar.
// Esta função só tem permissão para validar as tarefas, criar imprevistos e falar com o cliente»).
// O supervisor de uma obra é uma pessoa do RH guardada no negócio (f.supervisor_obra, o id da pessoa), escolhida por quem planeia a obra.
// Quem entra com a conta ligada a essa pessoa pode, nessa obra e só nela: validar as tarefas feitas (e pedir correção), registar
// imprevistos e falar com o cliente (a conversa e os avisos no portal), mesmo sem negocios.obra.planear. O servidor faz a mesma regra
// (SQL 20270130500000: fn_neg_sou_supervisor). Sem imports em tempo de execução além das permissões (o motor importa este ficheiro).
import { podeNeg } from "./permissoes";
import type { Papel } from "./motor";

/** A chave no negócio. */
export const CHAVE_SUPERVISOR_OBRA = "supervisor_obra";

let pessoaConta: string | null = null;
/** A pessoa do RH ligada à conta de quem está a usar (NegociosEmylia, ao ler a conta); null sem conta ligada. */
export function definirPessoaDaConta(id: string | null | undefined): void { pessoaConta = id || null; }
export const pessoaDaConta = (): string | null => pessoaConta;

/** O supervisor da obra do negócio (o id da pessoa), ou null. */
export const supervisorDaObra = (d: { f?: Record<string, string | undefined> }): string | null => d.f?.[CHAVE_SUPERVISOR_OBRA] || null;

/** Se quem está a usar é o supervisor desta obra. */
export function souSupervisorDe(d: { f?: Record<string, string | undefined> }, eu: string | null = pessoaConta): boolean {
  const s = supervisorDaObra(d);
  return !!s && !!eu && s === eu;
}

/** O que o supervisor pode fazer na obra dele. */
export type AcaoSupervisor = "validar" | "imprevistos" | "cliente";

/** Se o papel (ou, sem ele, ser o supervisor desta obra) deixa fazer a ação. Pelo papel é o de sempre: validar e falar com o cliente
 *  pedem negocios.obra.planear; registar imprevistos, negocios.obra.executar ou negocios.obra.imprevistos. */
export function podeNaObra(role: Papel, d: { f?: Record<string, string | undefined> }, acao: AcaoSupervisor, eu: string | null = pessoaConta): boolean {
  const peloPapel = acao === "imprevistos" ? podeNeg(role, "obra.executar") || podeNeg(role, "obra.imprevistos") || podeNeg(role, "obra.planear") : podeNeg(role, "obra.planear");
  return peloPapel || souSupervisorDe(d, eu);
}
