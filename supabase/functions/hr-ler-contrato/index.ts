// 10/12 (RH, separador Contratos da ficha): depois de se anexar o contrato já assinado (PDF), lê-o com o Gemini e devolve os campos
// do cartão «Novo contrato» para o ecrã os PRÉ-PREENCHER. Nada se grava aqui: quem cria revê e carrega em «Criar» como sempre (a mesma
// gravação, as mesmas validações).
//
// Feita à imagem de importar-obra (o mesmo CORS, a mesma sessão, a mesma chamada ao Gemini com GEMINI_API_KEY e responseSchema, o
// mesmo limite por pessoa em rate_limit_attempts). A parte pura (pedido, esquema, instrução e validação) vive em leitura.ts.
//
// Quem pode: o mesmo que cria o contrato na ficha — `hr.pessoas.vinculos.edit` na organização da pessoa (a política
// pessoas_vinculos_insert usa has_anew_permission_in_org com essa permissão), confirmada aqui com o token de quem chama.
//
// Privacidade: o PDF vai ao Gemini (aceite pelo utilizador), mas o conteúdo do contrato e o que o Gemini devolve NUNCA vão ao registo;
// os erros registam só o tipo e o código HTTP. Os erros devolvem só um código (`error`); o texto para o utilizador é do ecrã.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  bytesDoB64,
  ESQUEMA_GEMINI,
  INSTRUCAO,
  MAX_PDF_BYTES,
  MAX_PEDIDO,
  pareceUmPdf,
  pedidoSchema,
  validarResposta,
} from "./leitura.ts";

const MODELO = Deno.env.get("HR_LER_CONTRATO_GEMINI_MODELO") ?? "gemini-3.8-flash";
// Quantas leituras por pessoa (o Gemini custa): cada contrato anexado é uma leitura
const LIMITE = { bucket: "hr-ler-contrato", max: 30, janelaMin: 60 };
const PERMISSAO = "hr.pessoas.vinculos.edit";
/** Quanto se espera pelo Gemini: passado isto, «ocupado» (tente outra vez) em vez de ficar pendurado. */
const TEMPO_GEMINI_MS = 60_000;

// ---------- CORS (como _shared/cors.ts e importar-obra) ----------
const PRODUCAO = "https://www.olyvia-ai.com";
const OUTRAS = ["https://olyvia-ai.com", "https://app.olyvia.pt"];
const VERCEL = /^https:\/\/olyvia[a-z0-9-]*-bmgest\.vercel\.app$/;
const LOCAL = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;
function cors(req: Request): Record<string, string> {
  const o = req.headers.get("origin");
  const ok = o !== null && (o === PRODUCAO || OUTRAS.includes(o) || o === Deno.env.get("ALLOWED_ORIGIN") || VERCEL.test(o) || LOCAL.test(o));
  return {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": ok ? o! : PRODUCAO,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    Vary: "Origin",
  };
}

/** Um erro com o código que o ecrã traduz (o pormenor técnico, sem dados do contrato, só vai ao registo). */
class ErroCodigo extends Error { constructor(public codigo: string, public status: number, public tecnico = "") { super(codigo); } }

async function lerComGemini(b64: string): Promise<unknown> {
  const chave = Deno.env.get("GEMINI_API_KEY");
  if (!chave) throw new ErroCodigo("nao_configurado", 500, "GEMINI_API_KEY em falta");
  // a chave vai no cabeçalho (x-goog-api-key), não no endereço, para não aparecer em registos
  let r: Response;
  try {
    r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODELO}:generateContent`, {
    method: "POST",
    signal: AbortSignal.timeout(TEMPO_GEMINI_MS),
    headers: { "Content-Type": "application/json", "x-goog-api-key": chave },
    body: JSON.stringify({
      contents: [{ role: "user", parts: [
        { inline_data: { mime_type: "application/pdf", data: b64 } },
        { text: "Lê o contrato de trabalho acima e devolve o JSON pedido." },
      ] }],
      systemInstruction: { parts: [{ text: INSTRUCAO }] },
      generationConfig: { responseMimeType: "application/json", responseSchema: ESQUEMA_GEMINI, temperature: 0, maxOutputTokens: 8192, thinkingConfig: { thinkingLevel: "LOW" } },
    }),
    });
  } catch (e) {
    const nome = e instanceof Error ? e.name : "?";
    if (nome === "TimeoutError" || nome === "AbortError") throw new ErroCodigo("ocupado", 503, "Gemini: tempo esgotado");
    throw new ErroCodigo("ocupado", 503, `Gemini: rede (${nome})`);
  }
  if (!r.ok) {
    // o corpo do erro do Gemini não se regista (pode ecoar parte do pedido): só o código
    await r.body?.cancel().catch(() => {});
    if (r.status === 429 || r.status >= 500) throw new ErroCodigo("ocupado", 503, `Gemini ${r.status}`);
    throw new ErroCodigo("nao_lido", 502, `Gemini ${r.status}`);
  }
  let j: { candidates?: { finishReason?: string; content?: { parts?: { text?: string }[] } }[] };
  try { j = await r.json(); } catch { throw new ErroCodigo("ocupado", 503, "Gemini: resposta cortada"); }
  const fim = j?.candidates?.[0]?.finishReason ?? "?";
  const texto: string = j?.candidates?.[0]?.content?.parts?.map((x: { text?: string }) => x.text ?? "").join("") ?? "";
  if (!texto) throw new ErroCodigo("nao_lido", 502, `sem texto (${fim})`);
  try { return JSON.parse(texto); } catch { throw new ErroCodigo("nao_lido", 502, `JSON partido (${fim})`); }
}

/** O corpo como texto, parando (e devolvendo null) mal passe de `max` bytes. */
async function lerCorpoComLimite(req: Request, max: number): Promise<string | null> {
  if (!req.body) return "";
  const leitor = req.body.getReader();
  const partes: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await leitor.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await leitor.cancel().catch(() => {});
      return null;
    }
    partes.push(value);
  }
  const tudo = new Uint8Array(total);
  let i = 0;
  for (const p of partes) { tudo.set(p, i); i += p.byteLength; }
  return new TextDecoder().decode(tudo);
}

Deno.serve(async (req) => {
  const h = cors(req);
  if (req.method === "OPTIONS") return new Response(null, { headers: h });
  const json = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status, headers: h });
  if (req.method !== "POST") return json({ error: "pedido_invalido" }, 405);
  try {
    // só quem entrou na Olyvia (o token da sessão)
    const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
      auth: { autoRefreshToken: false, persistSession: false },
      global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
    });
    const { data: u, error: eu } = await sb.auth.getUser();
    if (eu || !u?.user) return json({ error: "sessao" }, 401);

    // o tamanho primeiro, pelo Content-Length, antes de ler o corpo; sem ele (envio aos bocados) recusa-se, para nunca ler
    // um corpo sem tamanho conhecido. E mesmo com ele, a leitura para no limite (o cabeçalho pode mentir).
    const cl = req.headers.get("content-length");
    if (cl === null) return json({ error: "pedido_invalido" }, 411);
    const tam = Number(cl);
    if (!Number.isFinite(tam) || tam < 0) return json({ error: "pedido_invalido" }, 400);
    if (tam > MAX_PEDIDO) return json({ error: "grande" }, 413);
    const texto = await lerCorpoComLimite(req, MAX_PEDIDO);
    if (texto === null) return json({ error: "grande" }, 413);
    let corpo: unknown;
    try { corpo = JSON.parse(texto); } catch { return json({ error: "pedido_invalido" }, 400); }
    const lido = pedidoSchema.safeParse(corpo);
    if (!lido.success) {
      const b64 = (corpo as { b64?: unknown } | null)?.b64;
      if (typeof b64 === "string" && b64.length > 0 && bytesDoB64(b64) > MAX_PDF_BYTES) return json({ error: "grande" }, 413);
      return json({ error: "pedido_invalido" }, 400);
    }
    const p = lido.data;
    if (bytesDoB64(p.b64) > MAX_PDF_BYTES) return json({ error: "grande" }, 413);
    if (!pareceUmPdf(p.b64)) return json({ error: "nao_pdf" }, 415);

    // a permissão na organização (no servidor: o botão escondido no ecrã não chega), com o token de quem chama
    const { data: pode, error: ep } = await sb.rpc("has_anew_permission_in_org", {
      _auth_uid: u.user.id, _permission_code: PERMISSAO, _organization_id: p.organizationId,
    });
    if (ep) throw new ErroCodigo("erro", 500, `permissão: ${ep.code ?? "?"}`);
    if (pode !== true) return json({ error: "sem_permissao" }, 403);

    // a pessoa tem de ser dessa organização («não existe» e «sem permissão» dão o mesmo erro)
    const adm = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { autoRefreshToken: false, persistSession: false } });
    const { data: pessoa, error: epe } = await adm.from("pessoas").select("id")
      .eq("id", p.pessoaId).eq("organization_id", p.organizationId).is("deleted_at", null).maybeSingle();
    if (epe) throw new ErroCodigo("erro", 500, `pessoa: ${epe.code ?? "?"}`);
    if (!pessoa) return json({ error: "sem_permissao" }, 403);

    // o limite por pessoa (rate_limit_attempts, como importar-obra e _shared/rateLimit.ts); se a tabela falhar, deixa passar e regista
    const desde = new Date(Date.now() - LIMITE.janelaMin * 60_000).toISOString();
    const { count, error: el } = await adm.from("rate_limit_attempts").select("created_at", { count: "exact", head: true })
      .eq("bucket", LIMITE.bucket).eq("identifier", u.user.id).gte("created_at", desde);
    if (el) console.error("[hr-ler-contrato] limite por ler", el.code ?? "?");
    else if ((count ?? 0) >= LIMITE.max) return json({ error: "limite" }, 429);
    const { error: er } = await adm.from("rate_limit_attempts").insert({ bucket: LIMITE.bucket, identifier: u.user.id });
    if (er) console.error("[hr-ler-contrato] limite por gravar", er.code ?? "?");

    const bruto = await lerComGemini(p.b64);
    const { campos, avisos } = validarResposta(bruto);
    return json({ motor: `gemini:${MODELO}`, campos, avisos });
  } catch (e) {
    if (e instanceof ErroCodigo) {
      console.error("[hr-ler-contrato]", e.codigo, e.tecnico);
      return json({ error: e.codigo, ...(e.status === 503 ? { retry: true } : {}) }, e.status);
    }
    console.error("[hr-ler-contrato] inesperado", e instanceof Error ? e.name : "?");
    return json({ error: "erro" }, 500);
  }
});
