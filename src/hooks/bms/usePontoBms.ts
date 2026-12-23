// A picagem de ponto das quatro empresas (23/12/2026, migração 20270170700000). As picagens são as do RH; a hora é a do servidor.
// Privacidade: a posição lê-se uma vez, quando se toca no botão, e segue só para bmg_beta_ponto_picar. Não se vigia ninguém entre picagens.
import { useQuery } from "@tanstack/react-query";
import { useEscopoBms, useOrgAtivaBms } from "@/hooks/bms/useBms";
import { CHAVE_BMS, dbBms, lerBms, useEscreverBms } from "@/hooks/bms/useOperacao";
import { faltaSqlDoPercurso } from "@/components/bms/percurso/regrasPercurso";
import type { EquipaPonto, MeuPonto } from "@/components/bms/ponto/regrasPonto";
import { erroDoCodigo, type ErroLocalizacao } from "@/components/bms/pulse/regrasPulse";

const REFAZER_MS = 60_000;
/** Devolve null quando a base ainda não tem o ponto (migração por correr). */
async function ouNulo<T>(f: () => PromiseLike<T>): Promise<T | null> { try { return await f(); } catch (e) { if (faltaSqlDoPercurso(e)) return null; throw e; } }

export function useMeuPonto(ligado = true) {
  const org = useOrgAtivaBms();
  return useQuery({ queryKey: [CHAVE_BMS, org, "ponto", "meu"], enabled: !!org && ligado, refetchInterval: REFAZER_MS, queryFn: () => ouNulo(() => lerBms<MeuPonto>(dbBms.rpc("bmg_beta_ponto_meu", { p_org: org }))) });
}

export function useEquipaPonto(dia: string, ligado = true) {
  const { org, pronto } = useEscopoBms();
  return useQuery({
    queryKey: [CHAVE_BMS, org, "ponto", "equipa", dia], enabled: pronto && ligado, refetchInterval: REFAZER_MS,
    queryFn: () => ouNulo(() => lerBms<EquipaPonto>(dbBms.rpc("bmg_beta_ponto_equipa", { p_org: org, p_dia: dia }))),
  });
}

export interface PosicaoLida { lat: number; lng: number; precisao: number | null }
export type LeituraPosicao = { ok: PosicaoLida } | { erro: ErroLocalizacao };
/** Lê a posição uma vez. Nunca rejeita: sem posição também se pica, e fica dito. */
export function lerPosicao(): Promise<LeituraPosicao> {
  const geo = typeof navigator !== "undefined" ? navigator.geolocation : undefined;
  if (!geo || (typeof window !== "undefined" && window.isSecureContext === false)) return Promise.resolve({ erro: "sem_suporte" });
  return new Promise((r) => {
    // há telemóveis que nunca respondem ao pedido: ao fim de 15 s segue-se sem posição
    const limite = window.setTimeout(() => r({ erro: "tempo" }), 15_000), fim = (x: LeituraPosicao) => { window.clearTimeout(limite); r(x); };
    geo.getCurrentPosition(
      (p) => fim({ ok: { lat: p.coords.latitude, lng: p.coords.longitude, precisao: Number.isFinite(p.coords.accuracy) ? Math.round(p.coords.accuracy) : null } }),
      (e) => fim({ erro: erroDoCodigo(e.code) }),
      { enableHighAccuracy: true, maximumAge: 15_000, timeout: 12_000 },
    );
  });
}

export interface Picar { sentido: "entrada" | "saida"; posicao: PosicaoLida | null; /** Só para dizer a que horas se saiu, quando ficou por marcar. */ momento?: string }
export function usePicar() {
  return useEscreverBms<Picar, MeuPonto>((v, org) => lerBms<MeuPonto>(dbBms.rpc("bmg_beta_ponto_picar", {
    p_org: org, p_sentido: v.sentido, p_lat: v.posicao?.lat ?? null, p_lng: v.posicao?.lng ?? null, p_precisao: v.posicao?.precisao ?? null, p_momento: v.momento ?? null,
  })), (_r, v) => (v.momento ? "Saída registada" : v.sentido === "entrada" ? "Entrada marcada. Bom trabalho!" : "Saída marcada. Até à próxima!"));
}

/** A empresa marca o que ficou por marcar a um colaborador. */
export function useAcertarPonto() {
  return useEscreverBms<{ pessoa: string; sentido: "entrada" | "saida"; momento: string }, unknown>(
    (v, org) => lerBms(dbBms.rpc("bmg_beta_ponto_acertar", { p_org: org, p_pessoa: v.pessoa, p_sentido: v.sentido, p_momento: v.momento })), (_r, v) => (v.sentido === "saida" ? "Saída registada" : "Entrada registada"));
}
