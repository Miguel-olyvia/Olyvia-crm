// 11/12 (análise da gestora de obra): os rendimentos das equipas na base (ops_rendimentos, migration 20270137700000). Lêem-se com o
// Catálogo (carregarCatalogo.ts) e gravam-se no ecrã «Rendimentos das equipas» (/tecnicos?rendimentos=1), que os supervisores preenchem.
// Sem a migration, a leitura falha calada e o plano usa os da gestora (rendimentos.ts: RENDIMENTOS, «a confirmar pelos supervisores»);
// a gravação diz «Ainda não disponível nesta base». No protótipo (sem organização) ficam em memória.
import type { SupabaseClient } from "@supabase/supabase-js";
import { definirRendimentos, rendimentosGuardados, RENDIMENTOS, type AlvoRendimento, type OrigemRendimento, type TipoRendimento, type ValorRendimento } from "../rendimentos";

const TIPOS = new Set<string>(RENDIMENTOS.map((x) => x.tipo));
const ALVO = /^(empresa|(tec|equipa):[A-Za-z0-9_.:@-]{1,80})$/;
const ORIGENS = new Set<string>(["gestora", "supervisor", "obra"]);

/** Um item lido (ou a gravar), limpo; null se não serve. */
export function limparRendimento(x: unknown): ValorRendimento | null {
  const o = x as Partial<Record<keyof ValorRendimento, unknown>> | null;
  if (!o || typeof o !== "object") return null;
  const tipo = typeof o.tipo === "string" ? o.tipo : "", alvo = typeof o.alvo === "string" ? o.alvo : "";
  const valor = typeof o.valor === "number" ? o.valor : typeof o.valor === "string" ? Number(o.valor) : NaN;
  if (!TIPOS.has(tipo) || !ALVO.test(alvo) || !(valor > 0 && valor < 1000)) return null;
  const origem = typeof o.origem === "string" && ORIGENS.has(o.origem) ? (o.origem as OrigemRendimento) : "supervisor";
  return {
    tipo: tipo as TipoRendimento, alvo: alvo as AlvoRendimento, valor, origem, confirmado: o.confirmado === true,
    ...(typeof o.nota === "string" && o.nota.trim() ? { nota: o.nota.trim().slice(0, 500) } : {}),
    ...(typeof o.quem === "string" && o.quem.trim() ? { quem: o.quem.trim().slice(0, 120) } : {}),
    ...(typeof o.em === "string" ? { em: o.em } : {}),
  };
}

/** Lê os rendimentos da organização. Falha calada (sem a migration ou sem permissão: ficam os da gestora). */
export async function lerRendimentos(sb: Pick<SupabaseClient, "rpc">, org: string): Promise<boolean> {
  try {
    const r = (await sb.rpc("ops_ler_rendimentos" as never, { p_org: org } as never)) as { data?: unknown; error?: unknown } | undefined;
    if (!r || r.error) return false;
    const L = (r.data as { itens?: unknown } | null)?.itens;
    if (!Array.isArray(L)) return false;
    definirRendimentos(L.map(limparRendimento).filter((x): x is ValorRendimento => !!x), true);
    return true;
  } catch {
    return false;
  }
}

/** Volta a ler (ao abrir o ecrã do levantamento: outro supervisor pode ter gravado entretanto). Sem organização lida, nada. */
export async function relerRendimentos(): Promise<boolean> {
  try {
    const { orgDoCatalogoLido } = await import("./catalogoLeve");
    const org = orgDoCatalogoLido();
    if (!org) return false;
    const { supabase } = await import("@/integrations/supabase/client");
    return await lerRendimentos(supabase, org);
  } catch {
    return false;
  }
}

/** O que muda: um valor novo, ou `valor: 0` para apagar (volta ao da equipa, da empresa ou da gestora). */
export type MudancaRendimento = Omit<ValorRendimento, "valor" | "origem" | "confirmado"> & { valor: number; origem?: OrigemRendimento; confirmado?: boolean };

/** Grava os rendimentos mudados. Sem organização (protótipo), ficam em memória. */
export async function gravarRendimentos(mudancas: readonly MudancaRendimento[]): Promise<{ ok: true } | { ok: false; erro: string }> {
  const itens = mudancas.map((m) => ({ tipo: m.tipo, alvo: m.alvo, valor: m.valor > 0 ? m.valor : 0, origem: m.origem ?? "supervisor", confirmado: m.confirmado ?? true,
    ...(m.nota ? { nota: m.nota } : {}), ...(m.quem ? { quem: m.quem } : {}) }));
  if (itens.some((x) => !TIPOS.has(x.tipo) || !ALVO.test(x.alvo) || !(x.valor >= 0 && x.valor < 1000))) return { ok: false, erro: "Há um rendimento inválido (tem de ser maior que 0 e menor que 1000)." };
  const { orgDoCatalogoLido } = await import("./catalogoLeve");
  const org = orgDoCatalogoLido();
  if (org) {
    const FRASE = "Não foi possível gravar os rendimentos.";
    const { AINDA_NAO, erroAmigavel, rpcLivre } = await import("../fichaProdutoDados");
    try {
      const { error } = await rpcLivre("ops_gravar_rendimentos", { p_org: org, p_itens: itens });
      if (error) {
        if (/^CT00\d$/.test(error.code ?? "") && error.message) return { ok: false, erro: error.message };
        return { ok: false, erro: erroAmigavel(error, FRASE) === AINDA_NAO ? `${AINDA_NAO}: falta colar o SQL dos rendimentos das equipas.` : FRASE };
      }
    } catch {
      return { ok: false, erro: FRASE };
    }
    // relê o que ficou na base (as datas); sem conseguir, aplica a mudança na memória
    try { const { supabase } = await import("@/integrations/supabase/client"); if (await lerRendimentos(supabase, org)) return { ok: true }; } catch { /* segue */ }
  }
  const atual = new Map(rendimentosGuardados().map((x) => [`${x.tipo}|${x.alvo}`, x]));
  for (const m of itens) {
    const k = `${m.tipo}|${m.alvo}`;
    if (!(m.valor > 0)) { atual.delete(k); continue; }
    const v = limparRendimento({ ...m, em: new Date().toISOString() });
    if (v) atual.set(k, v);
  }
  definirRendimentos([...atual.values()], !!org);
  return { ok: true };
}
