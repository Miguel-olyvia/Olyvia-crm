// A picagem de ponto das quatro empresas (23/12/2026, migração 20270170700000). As picagens são as do RH; a hora é a do servidor.
// Privacidade: a posição lê-se uma vez, quando se toca no botão, e segue só para bmg_beta_ponto_picar. Não se vigia ninguém entre picagens.
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useEscopoBms, useOrgAtivaBms } from "@/hooks/bms/useBms";
import { CHAVE_BMS, dbBms, lerBms, useEscreverBms } from "@/hooks/bms/useOperacao";
import { toast } from "@/hooks/use-toast";
import { faltaSqlDoPercurso } from "@/components/bms/percurso/regrasPercurso";
import type { EquipaPonto, MeuPonto } from "@/components/bms/ponto/regrasPonto";
import type { AcessosPonto, LinkCriado } from "@/components/bms/ponto/colaborador/regrasAcesso";
import { erroDoCodigo, type ErroLocalizacao } from "@/components/bms/pulse/regrasPulse";

const REFAZER_MS = 60_000;
/** Devolve null quando a base ainda não tem o ponto (migração por correr). */
async function ouNulo<T>(f: () => PromiseLike<T>): Promise<T | null> { try { return await f(); } catch (e) { if (faltaSqlDoPercurso(e)) return null; throw e; } }

/** De quem é a sessão. Entra na chave das leituras: num telemóvel partilhado, quem entra a seguir não vê o ponto de quem saiu. */
export function useConta(): string | null | undefined {
  const [conta, setConta] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let vivo = true;
    const { data } = supabase.auth.onAuthStateChange((_e, s) => { if (vivo) setConta(s?.user?.id ?? null); });
    void supabase.auth.getSession().then(({ data: d }) => { if (vivo) setConta(d.session?.user?.id ?? null); }, () => { if (vivo) setConta(null); });
    return () => { vivo = false; data.subscription.unsubscribe(); };
  }, []);
  return conta;
}

export function useMeuPonto(ligado = true) {
  const org = useOrgAtivaBms(), conta = useConta();
  return useQuery({ queryKey: [CHAVE_BMS, org, "ponto", "meu", conta], enabled: !!org && conta !== undefined && ligado, refetchInterval: REFAZER_MS, queryFn: () => ouNulo(() => lerBms<MeuPonto>(dbBms.rpc("bmg_beta_ponto_meu", { p_org: org }))) });
}

/** Sem dia: hoje, pelo relógio do servidor. */
export function useEquipaPonto(dia: string | null, ligado = true) {
  const { org, pronto } = useEscopoBms(), conta = useConta();
  return useQuery({
    queryKey: [CHAVE_BMS, org, "ponto", "equipa", dia, conta], enabled: pronto && conta !== undefined && ligado, refetchInterval: REFAZER_MS,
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
/** As horas ficam sempre marcadas; se o RH não conseguiu fechar as contas desse dia, diz-se. */
const POR_ACERTAR = "As horas deste dia ficam por acertar com os recursos humanos.";
export function usePicar() {
  const conta = useConta();
  return useEscreverBms<Picar, MeuPonto & { horas_por_acertar?: boolean }>((v, org) => lerBms<MeuPonto>(dbBms.rpc("bmg_beta_ponto_picar", {
    p_org: org, p_sentido: v.sentido, p_lat: v.posicao?.lat ?? null, p_lng: v.posicao?.lng ?? null, p_precisao: v.posicao?.precisao ?? null, p_momento: v.momento ?? null,
  })), (_r, v) => (v.momento ? "Saída registada" : v.sentido === "entrada" ? "Entrada marcada. Bom trabalho!" : "Saída marcada. Até à próxima!"),
  (qc, org, r) => { qc.setQueryData([CHAVE_BMS, org, "ponto", "meu", conta], r); if (r.horas_por_acertar) toast({ title: "Ponto marcado", description: POR_ACERTAR }); });
}

/** A empresa marca o que ficou por marcar a um colaborador. */
export function useAcertarPonto() {
  return useEscreverBms<{ pessoa: string; sentido: "entrada" | "saida"; momento: string }, { horas_por_acertar?: boolean } | null>(
    (v, org) => lerBms(dbBms.rpc("bmg_beta_ponto_acertar", { p_org: org, p_pessoa: v.pessoa, p_sentido: v.sentido, p_momento: v.momento })), (r, v) => `${v.sentido === "saida" ? "Saída registada" : "Entrada registada"}${r?.horas_por_acertar ? `. ${POR_ACERTAR}` : ""}`, () => undefined);
}

// ---------------------------------------------------------------------------------------------------------------- os acessos (28/12, 20270175000000)
/** Quem ainda não tem conta e em que pé está o link de cada um. null: a base ainda não tem os acessos. */
export function useAcessosPonto(ligado = true) {
  const org = useOrgAtivaBms(), conta = useConta();
  return useQuery({ queryKey: [CHAVE_BMS, org, "ponto", "acessos", conta], enabled: !!org && conta !== undefined && ligado, queryFn: () => ouNulo(() => lerBms<AcessosPonto>(dbBms.rpc("bmg_beta_ponto_acessos", { p_org: org }))) });
}
export function useCriarAcessoPonto() {
  return useEscreverBms<{ pessoa: string; email: string }, LinkCriado>((v, org) => lerBms<LinkCriado>(dbBms.rpc("bmg_beta_ponto_acesso_criar", { p_org: org, p_pessoa: v.pessoa, p_email: v.email })), null);
}
export function useTirarAcessoPonto() {
  return useEscreverBms<{ pessoa: string }, null>((v, org) => lerBms<null>(dbBms.rpc("bmg_beta_ponto_acesso_tirar", { p_org: org, p_pessoa: v.pessoa })), "Acesso tirado");
}
