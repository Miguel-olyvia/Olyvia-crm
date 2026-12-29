// Quem trabalha hoje na empresa: as pessoas com um contrato em vigor. É a lista de base dos painéis.
import { useMemo } from "react";
import { lerTudo, useLeitura, type EstadoLeitura } from "../dadosRh";

export interface PessoaAtiva { id: string; nome_completo: string; cargo: string | null; cargo_id: string | null; local_id: string | null; email_pessoal: string | null; desde: string }
interface Contrato { id: string; pessoa_id: string; data_inicio: string }

export function useEquipaAtiva(ligada = true): { estado: EstadoLeitura; pessoas: PessoaAtiva[]; reler: () => void } {
  const contratos = useLeitura<Contrato>(["equipa-contratos"], (org) => lerTudo<Contrato>("pessoas_vinculos", "id, pessoa_id, data_inicio", (q) => q.eq("organization_id", org).in("estado", ["activo", "suspenso"]).is("deleted_at", null)), ligada);
  const pessoas = useLeitura<Omit<PessoaAtiva, "desde">>(["equipa-pessoas"], (org) => lerTudo("pessoas", "id, nome_completo, cargo, cargo_id, local_id, email_pessoal", (q) => q.eq("organization_id", org).is("deleted_at", null)), ligada);
  const lista = useMemo(() => {
    const desde = new Map(contratos.dados.map((c) => [c.pessoa_id, c.data_inicio]));
    return pessoas.dados.filter((p) => desde.has(p.id)).map((p) => ({ ...p, desde: desde.get(p.id) as string })).sort((a, b) => a.nome_completo.localeCompare(b.nome_completo, "pt"));
  }, [contratos.dados, pessoas.dados]);
  const estado = contratos.estado !== "pronto" ? contratos.estado : pessoas.estado;
  return { estado, pessoas: lista, reler: () => { contratos.reler(); pessoas.reler(); } };
}
