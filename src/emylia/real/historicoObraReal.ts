// 04/12/2026 (Rúben: «percebe o porquê deste erro … sinto que a plataforma está lenta»; «Sim, tabela à parte»). O histórico das alterações
// ao plano saiu do estado da obra para ops_obra_historico (migração 20270134600000): no estado ficam só as 40 mais recentes, e a leitura de
// todas as obras deixou de levar megabytes de histórico. O histórico inteiro lê-se aqui, por obra, quando o painel que o mostra abre.
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { modoReal, orgDoModoReal } from "../acessosPortal";
import type { Alteracao } from "../historicoPlano";
import { canonico } from "./juntarObra";

type RespostaRpc = { data: unknown; error: { message: string } | null };
const rpc = (fn: string, args: Record<string, unknown>): PromiseLike<RespostaRpc> =>
  (supabase as unknown as { rpc: (f: string, a: Record<string, unknown>) => PromiseLike<RespostaRpc> }).rpc(fn, args);

/** O histórico inteiro de uma obra, da base (null: sem base, ou a leitura falhou). */
export async function lerHistoricoObra(numero: number): Promise<Alteracao[] | null> {
  const org = orgDoModoReal();
  if (!org) return null;
  const { data, error } = await rpc("obra_historico_ler", { p_org: org, p_numero: numero });
  if (error || !Array.isArray(data)) return null;
  return data as Alteracao[];
}

/** O da base com o que este ecrã tem (as recentes e as que ainda não gravou), sem repetidas, do mais antigo para o mais recente. */
export function juntarHistorico(base: readonly Alteracao[], local: readonly Alteracao[]): Alteracao[] {
  const vistas = new Set<string>(), out: Alteracao[] = [];
  for (const a of [...base, ...local]) {
    const k = canonico(a);
    if (vistas.has(k)) continue;
    vistas.add(k); out.push(a);
  }
  // pela hora (ISO); a ordem de chegada desempata
  return out.map((a, i) => ({ a, i })).sort((x, y) => (x.a.q < y.a.q ? -1 : x.a.q > y.a.q ? 1 : x.i - y.i)).map((x) => x.a);
}

/** O histórico a mostrar: com conta real, o da base junto com o do ecrã; no protótipo, o do ecrã. */
export function useHistoricoObra(numero: number, local: readonly Alteracao[]): { lista: Alteracao[]; aLer: boolean } {
  const [base, setBase] = useState<Alteracao[] | null>(null);
  const [aLer, setALer] = useState(() => modoReal());
  useEffect(() => {
    if (!modoReal()) return;
    let vivo = true;
    setALer(true);
    void lerHistoricoObra(numero).then((l) => { if (vivo) { setBase(l); setALer(false); } });
    return () => { vivo = false; };
  }, [numero]);
  return { lista: base ? juntarHistorico(base, local) : [...local], aLer };
}
