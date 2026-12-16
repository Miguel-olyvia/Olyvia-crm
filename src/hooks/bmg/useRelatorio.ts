// BMG-Services (fase 5): o relatório mensal de FM (bmg_ler_relatorio, bmg_ler_relatorios e as escritas). Ler com bmg.relatorio.ver ou
// bmg.relatorio.publicar na dona do edifício; escrever, enviar e reabrir com bmg.relatorio.publicar (o servidor decide e devolve
// `permissoes`). Enviar congela o documento (é o que o cliente vê); corrigir = reabrir com motivo (versão seguinte).
import { useQuery } from "@tanstack/react-query";
import { chaveBmg, opcoesLeitura, rpcBmg } from "./rpcBmg";
import { useEscritaBmg, useOrgAtiva } from "./escritaBmg";
import { estadoLeitura } from "./useLimpeza";
import type { LeituraRelatorio, LeituraRelatorios, TipoItemRelatorio } from "./tiposF5";

/** O primeiro dia do mês («YYYY-MM-01») de uma data, ou do mês corrente. */
export function inicioMes(d: Date = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
}

/** «dezembro de 2026» a partir de «2026-12-01». */
export function nomeMes(mes: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})/.exec(mes ?? "");
  if (!m) return "—";
  return new Date(Number(m[1]), Number(m[2]) - 1, 1).toLocaleDateString("pt-PT", { month: "long", year: "numeric" });
}

/** Os últimos `n` meses (o corrente primeiro), em «YYYY-MM-01»: não há relatório de meses futuros. */
export function mesesRecentes(n = 12, hoje: Date = new Date()): string[] {
  return Array.from({ length: n }, (_, i) => inicioMes(new Date(hoje.getFullYear(), hoje.getMonth() - i, 1)));
}

export function useRelatorios(mes: string | null, ativo = true) {
  const org = useOrgAtiva();
  const on = !!org && ativo;
  const q = useQuery({
    queryKey: chaveBmg(org, "relatorios", mes),
    enabled: on,
    ...opcoesLeitura,
    queryFn: () => rpcBmg<LeituraRelatorios>("bmg_ler_relatorios", { p_org: org, p_mes: mes }),
  });
  return estadoLeitura(q, on);
}

export function useRelatorio(edificio: string | null | undefined, mes: string | null, ativo = true) {
  const org = useOrgAtiva();
  const on = !!org && !!edificio && ativo;
  const q = useQuery({
    queryKey: chaveBmg(org, "relatorio", edificio, mes),
    enabled: on,
    ...opcoesLeitura,
    staleTime: 0,
    queryFn: () => rpcBmg<LeituraRelatorio>("bmg_ler_relatorio", { p_edificio: edificio, p_mes: mes }),
  });
  return estadoLeitura(q, on);
}

export const useGuardarRelatorio = () =>
  useEscritaBmg((v: { edificio: string; mes: string; resumo?: string | null; satisfacao?: number | null }) => {
    const d: Record<string, unknown> = {};
    if (v.resumo !== undefined) d.resumo = v.resumo;
    if (v.satisfacao !== undefined) d.satisfacao = v.satisfacao;
    return rpcBmg<string>("bmg_guardar_relatorio", { p_edificio: v.edificio, p_mes: v.mes, p_dados: d });
  }, { ok: "Rascunho do relatório guardado." });

export const useGuardarItemRelatorio = () =>
  useEscritaBmg((v: { relatorio: string; id?: string; tipo: TipoItemRelatorio; texto: string; detalhe: string | null; ordem?: number }) =>
    rpcBmg<string>("bmg_guardar_item_relatorio", {
      p_relatorio: v.relatorio,
      p_dados: { ...(v.id ? { id: v.id } : {}), tipo: v.tipo, texto: v.texto, detalhe: v.detalhe, ...(v.ordem != null ? { ordem: v.ordem } : {}) },
    }), { ok: (_r, v) => (v.id ? "Linha alterada." : "Linha acrescentada ao relatório.") });

export const useApagarItemRelatorio = () =>
  useEscritaBmg((id: string) => rpcBmg<void>("bmg_apagar_item_relatorio", { p_id: id }), { ok: "Linha apagada." });

export const useEnviarRelatorio = () =>
  useEscritaBmg((v: { edificio: string; mes: string }) =>
    rpcBmg<{ relatorio_id: string; versao: number; enviado_em: string }>("bmg_enviar_relatorio", { p_edificio: v.edificio, p_mes: v.mes }), {
    ok: (r) => `Relatório enviado ao cliente (versão ${r.versao}).`,
  });

export const useReabrirRelatorio = () =>
  useEscritaBmg((v: { id: string; motivo: string }) =>
    rpcBmg<{ relatorio_id: string; versao: number }>("bmg_reabrir_relatorio", { p_id: v.id, p_motivo: v.motivo }), {
    ok: (r) => `Relatório reaberto na versão ${r.versao}. O cliente continua a ver a versão enviada até enviar esta.`,
  });
