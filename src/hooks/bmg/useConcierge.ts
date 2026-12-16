// BMG-Services (fase 4): a portaria de um edifício, feita pela BMConcierge (bmg_ler_concierge): turnos, quem está de serviço hoje,
// encomendas, visitas e o livro da portaria. O livro só aceita entradas novas: um erro anula-se com motivo (fica visível, riscado).
// Escritas (o servidor decide): turnos, apagar e retenção = bmg.concierge.editar; encomendas, visitas e livro =
// bmg.concierge.registar (ou editar). Erros em toast com a mensagem do servidor.
import { useQuery } from "@tanstack/react-query";
import { chaveBmg, opcoesLeitura, rpcBmg } from "./rpcBmg";
import { useEscritaBmg, useOrgAtiva } from "./escritaBmg";
import { estadoLeitura } from "./useLimpeza";
import type { LeituraConcierge, TipoLivro } from "./tiposF4";

export function useConcierge(edificio: string | null | undefined, ativo = true) {
  const org = useOrgAtiva();
  const on = !!org && !!edificio && ativo;
  const q = useQuery({
    queryKey: chaveBmg(org, "concierge", edificio),
    enabled: on,
    ...opcoesLeitura,
    queryFn: () => rpcBmg<LeituraConcierge>("bmg_ler_concierge", { p_edificio: edificio }),
  });
  return estadoLeitura(q, on);
}

export type DadosTurno = Partial<{
  id: string; edificio_id: string; organization_id: string; dia_semana: number; hora_inicio: string; hora_fim: string;
  pessoa_id: string | null; valido_de: string | null; valido_ate: string | null; notas: string | null;
}>;

export const useGuardarTurno = () =>
  useEscritaBmg((d: DadosTurno) => rpcBmg<string>("bmg_guardar_turno", { p_dados: d }), { ok: (_r, v) => (v.id ? "Turno guardado." : "Turno criado.") });

export const useApagarTurno = () => useEscritaBmg((id: string) => rpcBmg<void>("bmg_apagar_turno", { p_id: id }), { ok: "Turno apagado." });

export type DadosEncomenda = Partial<{
  id: string; edificio_id: string; destinatario: string; transportadora: string | null; referencia: string | null; recebida_em: string | null; notas: string | null;
}>;

export const useRegistarEncomenda = () =>
  useEscritaBmg((d: DadosEncomenda) => rpcBmg<string>("bmg_registar_encomenda", { p_dados: d }), {
    ok: (_r, v) => (v.id ? "Encomenda corrigida." : "Encomenda registada na portaria."),
  });

export const useEntregarEncomenda = () =>
  useEscritaBmg((v: { id: string; entregue_a?: string | null }) => rpcBmg<void>("bmg_entregar_encomenda", { p_id: v.id, p_entregue_a: v.entregue_a ?? null }), {
    ok: "Encomenda entregue.",
  });

export const useApagarEncomenda = () => useEscritaBmg((id: string) => rpcBmg<void>("bmg_apagar_encomenda", { p_id: id }), { ok: "Encomenda apagada." });

export type DadosVisita = Partial<{
  id: string; edificio_id: string; visitante_nome: string; fracao: string | null; data: string; hora: string | null; motivo: string | null; notas: string | null;
}>;

export const useRegistarVisita = () =>
  useEscritaBmg((d: DadosVisita) => rpcBmg<string>("bmg_registar_visita", { p_dados: d }), { ok: (_r, v) => (v.id ? "Visita corrigida." : "Visita registada.") });

export const useApagarVisita = () => useEscritaBmg((id: string) => rpcBmg<void>("bmg_apagar_visita", { p_id: id }), { ok: "Visita apagada." });

export interface DadosLivro { edificio_id: string; texto: string; tipo: TipoLivro; pessoa_id?: string | null; registado_em?: string | null }

/** Só cria: o livro não se edita. */
export const useRegistarLivro = () =>
  useEscritaBmg((d: DadosLivro) => rpcBmg<string>("bmg_registar_livro", { p_dados: d }), { ok: "Registo acrescentado ao livro da portaria." });

export const useAnularLivro = () =>
  useEscritaBmg((v: { id: string; motivo: string }) => rpcBmg<void>("bmg_anular_livro", { p_id: v.id, p_motivo: v.motivo }), {
    ok: "Registo anulado (continua visível no livro).",
  });

export const useDefinirRetencao = () =>
  useEscritaBmg((v: { org: string; meses: number }) => rpcBmg<void>("bmg_definir_retencao_portaria", { p_org: v.org, p_meses: v.meses }), {
    ok: (_r, v) => `Retenção da portaria: ${v.meses} ${v.meses === 1 ? "mês" : "meses"}.`,
  });
