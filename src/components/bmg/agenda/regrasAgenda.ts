// BMG-Services (16/12): as regras da Agenda operacional (puras, para os testes). A semana começa à segunda-feira. Desde a fase 4 os
// blocos vêm do servidor (bmg_ler_agenda); daqui usam-se os dias da semana e os cabeçalhos. blocosDaSemana/pessoasDaAgenda ficam
// como referência da regra da fase 1 (protótipo, blocosSemana): o bloco vai para o dia em que a ocorrência foi registada; se foi registada antes desta semana e a
// semana mostrada é a de hoje, vai para hoje (ainda está por fazer). «Em atraso» = prazo de resposta (sla_limite) já passado.
import type { OcorrenciaResumo } from "@/hooks/bmg/tipos";

const doisDigitos = (n: number) => String(n).padStart(2, "0");

/** YYYY-MM-DD no fuso local. */
export const diaLocal = (d: Date): string => `${d.getFullYear()}-${doisDigitos(d.getMonth() + 1)}-${doisDigitos(d.getDate())}`;

/** Os 7 dias (YYYY-MM-DD) da semana `deslocamento` semanas depois da de `hoje` (0 = esta, -1 = anterior). */
export function diasDaSemana(deslocamento: number, hoje: Date = new Date()): string[] {
  const seg = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate());
  seg.setDate(seg.getDate() - ((seg.getDay() + 6) % 7) + deslocamento * 7);
  return Array.from({ length: 7 }, (_, i) => diaLocal(new Date(seg.getFullYear(), seg.getMonth(), seg.getDate() + i)));
}

const DIAS_CURTOS = ["dom.", "seg.", "ter.", "qua.", "qui.", "sex.", "sáb."];
/** «seg. 15» de YYYY-MM-DD. */
export function cabecalhoDia(dia: string): string {
  const [a, m, d] = dia.split("-").map(Number);
  const dt = new Date(a ?? 0, (m ?? 1) - 1, d ?? 1);
  return `${DIAS_CURTOS[dt.getDay()]} ${dt.getDate()}`;
}

/** «15/12/2026» de YYYY-MM-DD. */
export const diaCurto = (dia: string): string => dia.split("-").reverse().join("/");

export interface BlocoAgenda {
  id: string;
  pessoaId: string;
  dia: string;
  titulo: string;
  subtitulo: string;
  empresa: string | null;
  atraso: boolean;
}

type Oc = Pick<OcorrenciaResumo, "id" | "titulo" | "estado" | "responsavel_pessoa_id" | "criada_em" | "sla_limite" | "edificio_nome" | "empresa">;

/** Os blocos da semana `dias` (as ocorrências por resolver com responsável). */
export function blocosDaSemana(ocorrencias: readonly Oc[], dias: readonly string[], agora: Date = new Date()): BlocoAgenda[] {
  const ini = dias[0], fim = dias[dias.length - 1], hj = diaLocal(agora);
  if (!ini || !fim) return [];
  const temHoje = dias.includes(hj);
  const out: BlocoAgenda[] = [];
  for (const o of ocorrencias) {
    if (!o.responsavel_pessoa_id || o.estado === "resolvida") continue;
    const criada = new Date(o.criada_em);
    if (Number.isNaN(criada.getTime())) continue;
    const c = diaLocal(criada);
    const dia = c < ini && temHoje ? hj : c;
    if (dia < ini || dia > fim) continue;
    const limite = o.sla_limite ? new Date(o.sla_limite) : null;
    out.push({
      id: o.id,
      pessoaId: o.responsavel_pessoa_id,
      dia,
      titulo: o.titulo,
      subtitulo: `${o.edificio_nome ?? ""} · ocorrência`.replace(/^ · /, ""),
      empresa: o.empresa,
      atraso: !!limite && !Number.isNaN(limite.getTime()) && limite.getTime() < agora.getTime(),
    });
  }
  return out;
}

export interface PessoaAgenda { id: string; nome: string; cargo: string | null; empresa: string | null }

/** As linhas da agenda: as pessoas da empresa e os responsáveis das ocorrências (sem repetir), por nome. */
export function pessoasDaAgenda(
  pessoas: readonly { id: string; nome: string; cargo: string | null }[],
  empresaAtiva: string | null,
  ocorrencias: readonly Pick<OcorrenciaResumo, "responsavel_pessoa_id" | "responsavel_nome" | "empresa" | "estado">[],
): PessoaAgenda[] {
  const m = new Map<string, PessoaAgenda>();
  for (const p of pessoas) m.set(p.id, { id: p.id, nome: p.nome, cargo: p.cargo, empresa: empresaAtiva });
  for (const o of ocorrencias) {
    if (!o.responsavel_pessoa_id || o.estado === "resolvida" || m.has(o.responsavel_pessoa_id)) continue;
    m.set(o.responsavel_pessoa_id, { id: o.responsavel_pessoa_id, nome: o.responsavel_nome ?? "Sem nome", cargo: null, empresa: o.empresa });
  }
  return [...m.values()].sort((a, b) => a.nome.localeCompare(b.nome, "pt"));
}
