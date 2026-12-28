// 03/12/2026: a ligação de uma organização ao TOConline, do lado do servidor (erp-fatura e erp-verificar-pagamentos). Lê o Vault
// (fn_erp_toc_ler) e a erp_ligacoes; os tokens novos voltam ao Vault (fn_erp_toc_gravar). Sem import do supabase-js (recebe o cliente).
import { clienteToc, erroDaConfig, ErroToc, lerEstado, type SegredoToc } from "./toconline.ts";

// deno-lint-ignore no-explicit-any
type Sb = { rpc: (f: string, a: Record<string, unknown>) => PromiseLike<{ data: any; error: any }>; from: (t: string) => any };

export type LeituraToc = { ok: true; resposta: Record<string, unknown> } | { ok: false; erro: string; /** Só este número é que não serve: as outras faturas podem ler-se. */ recusada?: boolean };

/** As organizações ligadas ao TOConline (as outras ficam com a ponte do Eticadata, enquanto existir). */
export async function orgsDoToconline(sb: Sb): Promise<string[]> {
  const { data } = await sb.from("erp_ligacoes").select("organization_id").in("estado", ["ligado", "erro"]);
  return ((data ?? []) as { organization_id: string }[]).map((x) => x.organization_id);
}

/** Um leitor do TOConline para a organização (null: não está ligada). Guarda os tokens novos e o último erro. */
export async function leitorToc(sb: Sb, org: string): Promise<((numero: string, id?: string | null) => Promise<LeituraToc>) | null> {
  const [{ data: seg }, { data: lig }] = await Promise.all([
    sb.rpc("fn_erp_toc_ler", { p_org: org }),
    sb.from("erp_ligacoes").select("estado").eq("organization_id", org).maybeSingle(),
  ]);
  const s = (seg ?? null) as SegredoToc | null;
  if (!s || erroDaConfig(s) || !lig || !["ligado", "erro"].includes(lig.estado)) return null;
  const { pedir } = clienteToc(s, fetch, async (novo) => { await sb.rpc("fn_erp_toc_gravar", { p_org: org, p_dados: novo }); });
  return async (numero, id) => {
    try {
      return { ok: true, resposta: await lerEstado(pedir, numero, id) as Record<string, unknown> };
    } catch (e) {
      const erro = e instanceof Error ? e.message : "O TOConline não respondeu.";
      await sb.from("erp_ligacoes").update({ ultimo_erro: erro.slice(0, 500), ultimo_erro_em: new Date().toISOString() }).eq("organization_id", org);
      return { ok: false, erro, ...(e instanceof ErroToc && [400, 404, 422].includes(e.status) && !/identificador|código de autorização/.test(erro) ? { recusada: true } : {}) };
    }
  };
}

/** A leitura de uma fatura pelo TOConline (null: a organização não está ligada; lê-se pela ponte). */
export async function lerPeloToconline(sb: Sb, org: string, numero: string): Promise<LeituraToc | null> {
  const ler = await leitorToc(sb, org);
  return ler ? ler(numero) : null;
}
