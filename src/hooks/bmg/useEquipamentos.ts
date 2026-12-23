// BMG-Services (fase 1): equipamentos e inspeções do edifício. A leitura vem com a ficha (bmg_ler_edificio); aqui as escritas
// (bmg_guardar_/apagar_equipamento, bmg_guardar_/apagar_inspecao) e as contas da revisão em atraso.
import { rpcBmg } from "./rpcBmg";
import { useEscritaBmg } from "./escritaBmg";
import type { EstadoEquipamento, TipoEquipamento } from "./tipos";

export type DadosGuardarEquipamento = Partial<{
  id: string; edificio_id: string; organization_id: string; espaco_id: string | null; nome: string; tipo: TipoEquipamento | null;
  marca: string | null; ultima_revisao: string | null; proxima_revisao: string | null; estado: EstadoEquipamento | null;
  tecnico_pessoa_id: string | null; visitas_ano: number | null; subcontratado: boolean; custo_visita: number | null; notas: string | null; duracao_min: number | null; hora_prevista: string | null;
}>;

export type DadosGuardarInspecao = Partial<{
  id: string; edificio_id: string; organization_id: string; tipo: string; equipamento_id: string | null; entidade_inspetora: string | null;
  ultima: string | null; validade: string | null; tecnico_pessoa_id: string | null; notas: string | null; duracao_min: number | null; hora_prevista: string | null;
}>;

export const useGuardarEquipamento = () =>
  useEscritaBmg((d: DadosGuardarEquipamento) => rpcBmg<string>("bmg_guardar_equipamento", { p_dados: d }), {
    ok: (_r, v) => (v.id ? "Equipamento guardado." : "Equipamento criado."),
  });
export const useApagarEquipamento = () =>
  useEscritaBmg((id: string) => rpcBmg<void>("bmg_apagar_equipamento", { p_id: id }), { ok: "Equipamento apagado." });

export const useGuardarInspecao = () =>
  useEscritaBmg((d: DadosGuardarInspecao) => rpcBmg<string>("bmg_guardar_inspecao", { p_dados: d }), {
    ok: (_r, v) => (v.id ? "Inspeção guardada." : "Inspeção criada."),
  });
export const useApagarInspecao = () =>
  useEscritaBmg((id: string) => rpcBmg<void>("bmg_apagar_inspecao", { p_id: id }), { ok: "Inspeção apagada." });

/** Dias até uma data (YYYY-MM-DD); negativo = passou. null sem data. */
export function diasAte(data: string | null | undefined, hoje: Date = new Date()): number | null {
  if (!data || !/^\d{4}-\d{2}-\d{2}/.test(data)) return null;
  const [y, m, d] = data.slice(0, 10).split("-").map(Number) as [number, number, number];
  const alvo = Date.UTC(y, m - 1, d);
  const h = Date.UTC(hoje.getFullYear(), hoje.getMonth(), hoje.getDate());
  return Math.round((alvo - h) / 864e5);
}

/** «hoje», «daqui a 3 dias», «há 2 dias». */
export function relativoDias(d: number | null): string {
  if (d === null) return "—";
  if (d === 0) return "hoje";
  if (d === 1) return "amanhã";
  if (d === -1) return "ontem";
  return d > 0 ? `daqui a ${d} dias` : `há ${-d} dias`;
}
