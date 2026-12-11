// 04/12/2026 (Rúben: «percebe o porquê deste erro … sinto que a plataforma está lenta»; «Sim, tabela à parte»). O histórico das alterações
// ao plano saiu do estado da obra para ops_obra_historico (migração 20270134600000): no estado ficam só as 40 mais recentes, e a leitura de
// todas as obras deixou de levar megabytes de histórico. O histórico inteiro lê-se aqui, por obra, quando o painel que o mostra abre.
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { modoReal, orgDoModoReal } from "../acessosPortal";
import type { Alteracao } from "../historicoPlano";
import type { RegistoPlano } from "../planoAntesDepois";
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
  // 11/12 (20270138500000): as entradas «_leve» são cópias resumidas das da base (a obra leve da lista): fica a da base, inteira
  for (const a of [...base, ...local.filter((x) => !x._leve)]) {
    const k = canonico(a);
    if (vistas.has(k)) continue;
    vistas.add(k); out.push(a);
  }
  // pela hora (ISO); a ordem de chegada desempata
  return out.map((a, i) => ({ a, i })).sort((x, y) => (x.a.q < y.a.q ? -1 : x.a.q > y.a.q ? 1 : x.i - y.i)).map((x) => x.a);
}

/** O histórico a mostrar: com conta real, o da base junto com o do ecrã; no protótipo, o do ecrã. */
/** 11/12 (20270138500000): a aprendizagem inteira de uma obra (a obra leve da lista traz só o último «aprovado»). null: sem base, ou falhou. */
export async function lerAprendizagemObra(numero: number): Promise<RegistoPlano[] | null> {
  const org = orgDoModoReal();
  if (!org) return null;
  const { data, error } = await rpc("obra_ler_negocios_parte", { p_org: org, p_desde: null, p_concluidas: null, p_leve: false, p_numero: numero });
  const obras = (data as { obras?: { emylia?: { aprendizagem?: unknown } }[] } | null)?.obras;
  if (error || !Array.isArray(obras)) return null;
  const a = obras[0]?.emylia?.aprendizagem;
  return Array.isArray(a) ? (a as RegistoPlano[]) : [];
}

/** Os registos da base com os deste ecrã que ela ainda não tem (o mesmo registo: a mesma hora e o mesmo motivo), pela ordem da base. */
export function juntarAprendizagem(base: readonly RegistoPlano[], local: readonly RegistoPlano[]): RegistoPlano[] {
  const ja = new Set(base.map((r) => `${r.q}|${r.motivo}`));
  return [...base, ...local.filter((r) => !ja.has(`${r.q}|${r.motivo}`))];
}

/** Os registos da aprendizagem a mostrar: numa obra leve, os da base inteiros com os deste ecrã; senão, os do ecrã. */
export function useAprendizagemObra(numero: number, leve: boolean, local: readonly RegistoPlano[]): RegistoPlano[] {
  const [base, setBase] = useState<RegistoPlano[] | null>(null);
  useEffect(() => {
    setBase(null);
    if (!leve || !modoReal()) return;
    let vivo = true;
    void lerAprendizagemObra(numero).then((l) => { if (vivo) setBase(l); }).catch(() => undefined);
    return () => { vivo = false; };
  }, [numero, leve]);
  return base ? juntarAprendizagem(base, local) : [...local];
}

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
