// 5/11: as permissões de quem entrou nos Negócios, lidas por `fn_cat_pode(org, código)` (a MESMA função com que o servidor decide) e
// postas no motor da Emylia (definirPermissoesReais, `simular: false`). Usado pela ficha da pessoa (permissoesPosContrato.ts) e por
// /negocios (NegociosEmylia.tsx). Três estados, nunca confundidos: a ler, falhou, lidas. Uma leitura que falha NÃO vale por «sem
// permissões»: diz-se, com repetir. Enquanto não há leitura bem-sucedida o motor recebe um conjunto vazio (nada se dá por concedido).
// O ecrã não é a guarda: a base recusa na mesma.
import { useCallback, useEffect, useState } from "react";
import { definirPermissoesReais } from "@/emylia/permissoes";
import { CODIGOS_NEGOCIOS } from "@/emylia/permissoesReais";
import { supabase } from "@/integrations/supabase/client";

/**
 * As permissões de quem entrou, lidas por `fn_cat_pode(org, código)`: a MESMA função com que o servidor decide nas funções do Negócio
 * (neg_guardar_negocio, obra_guardar_negocio, neg_perder_negocio, …; 20270101340000 e 20270105200000) e que dá EXECUTE a authenticated.
 * Junta o perfil da Olyvia (has_anew_permission_in_org) e o admin do sistema (17/11: o Papel no Negócio do RH, fn_neg_papel_permite,
 * saiu). Antes lia-se `fn_neg_tem_permissao_org`, que ignora o Papel no Negócio e o admin do sistema e escondia ações que o
 * servidor deixa fazer (3/11). O `tem_permissao(org, perm)` que o código da Emylia pergunta não existe nesta base. `null`: a leitura falhou.
 */
export async function lerPermissoesReais(org: string, fresco = false): Promise<ReadonlySet<string> | null> {
  // 04/12 (Rúben: «sinto que a plataforma está lenta»): eram cerca de 50 pedidos fn_cat_pode por leitura, e /negocios lia duas vezes ao
  // abrir. Agora: uma leitura a decorrer (ou lida há menos de LIDAS_MS) serve quem pedir a seguir, e vai tudo num pedido só
  // (fn_cat_pode_varios, 20270134800000), que pergunta a mesma fn_cat_pode por cada código. Sem essa função na base, um pedido por código.
  ouvirContas();
  const k = org;
  const ja = lidas.get(k);
  if (!fresco && ja && (ja.fim === null || Date.now() - ja.fim < LIDAS_MS)) return ja.p;
  const e: { p: Promise<ReadonlySet<string> | null>; fim: number | null } = { p: Promise.resolve(null), fim: null };
  e.p = lerTodas(org).then((r) => {
    // uma leitura falhada não fica guardada: a seguinte pergunta outra vez
    if (r === null) { if (lidas.get(k) === e) lidas.delete(k); } else e.fim = Date.now();
    return r;
  });
  lidas.set(k, e);
  return e.p;
}

/** Quanto tempo uma leitura bem-sucedida serve quem pedir a seguir (nos testes, só a que está a decorrer). */
const LIDAS_MS = import.meta.env.MODE === "test" ? 0 : 15_000;
const lidas = new Map<string, { p: Promise<ReadonlySet<string> | null>; fim: number | null }>();
/** false depois de a base dizer que não tem fn_cat_pode_varios (a migration por aplicar): não se pergunta outra vez nesta sessão. */
let comLote = true;

async function lerTodas(org: string): Promise<ReadonlySet<string> | null> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = supabase as any;
  try {
    if (comLote) {
      const r = (await db.rpc("fn_cat_pode_varios", { p_org: org, p_perms: [...CODIGOS_NEGOCIOS] })) as { data: unknown; error: { code?: string } | null };
      const d = r?.data;
      if (!r?.error && d && typeof d === "object" && !Array.isArray(d)) {
        const m = d as Record<string, unknown>;
        return new Set(CODIGOS_NEGOCIOS.filter((c) => m[c] === true));
      }
      if (r?.error?.code === "PGRST202" || r?.error?.code === "42883") comLote = false;
    }
    const r = await Promise.all(CODIGOS_NEGOCIOS.map((codigo) => db.rpc("fn_cat_pode", { p_org: org, p_perm: codigo }) as Promise<{ data: unknown; error: unknown }>));
    if (r.some((x) => x.error)) return null;
    return new Set(CODIGOS_NEGOCIOS.filter((_, i) => r[i].data === true));
  } catch {
    return null;
  }
}

/** Esquece as leituras guardadas (a troca de conta). */
export function esquecerPermissoesLidas(): void { lidas.clear(); }

let aOuvir = false;
/** Com outra conta (ou sem nenhuma) as leituras guardadas deixam de valer. */
function ouvirContas(): void {
  if (aOuvir) return;
  aOuvir = true;
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (supabase as any).auth?.onAuthStateChange?.((ev: string) => { if (ev !== "TOKEN_REFRESHED" && ev !== "INITIAL_SESSION") lidas.clear(); });
  } catch { /* sem auth (testes): nada a ouvir */ }
}

export type LeituraDePermissoes = { k: "a-ler" } | { k: "falhou" } | { k: "lidas"; codigos: ReadonlySet<string> };

/** Lê as permissões de `org`, põe-nas no motor enquanto o componente está montado (e tira-as ao sair: `null`) e devolve a leitura e como
 *  repetir. O papel da Emylia (`S.role`) não se toca aqui: na ficha fixa-o permissoesPosContrato.ts; em /negocios escolhe-o o «A ver como». */
export function usePermissoesReaisNegocio(org: string | null, simulados: ReadonlySet<string> | null = null): { leitura: LeituraDePermissoes; repetir: () => void } {
  const [lida, setLida] = useState<{ org: string; tentativa: number; leitura: LeituraDePermissoes } | null>(null);
  const [tentativa, setTentativa] = useState(0);
  useEffect(() => {
    if (!org) return;
    let cancelado = false;
    void lerPermissoesReais(org, tentativa > 0).then((codigos) => {
      if (!cancelado) setLida({ org, tentativa, leitura: codigos ? { k: "lidas", codigos } : { k: "falhou" } });
    });
    return () => { cancelado = true; };
  }, [org, tentativa]);
  const leitura: LeituraDePermissoes = lida && lida.org === org && lida.tentativa === tentativa ? lida.leitura : { k: "a-ler" };
  // 5/11: também já no render, para que o que se desenha nesta passagem (podeVerCustos, podeNeg) use a leitura que acabou de chegar e
  // não a anterior; o efeito abaixo continua a ser quem a deixa posta (e a tira ao sair)
  // 12/11 («Simular função», só no ecrã): com `simulados` o motor recebe esses códigos no lugar dos lidos (a leitura devolvida, e quem a
  // usa para ler e gravar, continua a ser a real). Sem ele (a ficha da pessoa, e /negocios sem simular) nada muda.
  const noMotor = (): ReadonlySet<string> => simulados ?? (leitura.k === "lidas" ? leitura.codigos : new Set<string>());
  definirPermissoesReais({ codigos: noMotor(), simular: false });
  useEffect(() => {
    // sem leitura bem-sucedida fica um conjunto vazio: a Emylia não dá nada por concedido
    definirPermissoesReais({ codigos: noMotor(), simular: false });
    return () => definirPermissoesReais(null);
  }, [leitura, simulados]); // eslint-disable-line react-hooks/exhaustive-deps -- noMotor só lê leitura e simulados
  const repetir = useCallback(() => { setTentativa((n) => n + 1); }, []);
  return { leitura, repetir };
}
