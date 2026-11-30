/**
 * O estado de uso do documento dos Ativos (P2): sete estados que o ecrã mostra, derivados do que a base guarda sem lhe acrescentar nada.
 *  - desativado por perda é «perdido»; desativado por outro motivo (abatido, vendido, outro) é «abatido»;
 *  - uma requisição aberta (só nas máquinas) é «emprestado»;
 *  - senão, a situação da base: em uso, em armazém, em reparação ou a devolver.
 * Sem a situação da base (a base antiga, ainda sem a migration) não há estado de uso, `null`: o ecrã fica com a etiqueta de antes e nunca se
 * inventa um estado por omissão.
 */
import type { Ativo } from "./tipos";

export const ESTADOS_USO = ["emUso", "emArmazem", "emReparacao", "aDevolver", "emprestado", "perdido", "abatido"] as const;
export type EstadoUso = (typeof ESTADOS_USO)[number];

export function estadoDeUso(a: Pick<Ativo, "estado" | "desativadoMotivo" | "situacao" | "requisicaoAberta">): EstadoUso | null {
  if (!a.situacao) return null;
  if (a.estado === "desativado") return a.desativadoMotivo === "perdido" ? "perdido" : "abatido";
  if (a.requisicaoAberta) return "emprestado";
  switch (a.situacao) {
    case "em_armazem": return "emArmazem";
    case "em_reparacao": return "emReparacao";
    case "a_devolver": return "aDevolver";
    default: return "emUso";
  }
}
