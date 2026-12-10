import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { resolveCallerIdentity, authErrorResponse, validateOrgScope, requireServiceRoleOrCronSecret } from "../_shared/auth.ts";
import { orgScoped, type OrgScopedQueryBuilder } from "../_shared/orgScopedQuery.ts";
import { detectSignature, toHex } from "../_shared/fileSignature.ts";
import {
  SUPPLIER_DELIVERY_NOTE_MAX_BYTES,
  httpStatusForSpHint,
  isSupplierDeliveryNotePath,
  parseSupplierDeliveryNotePath,
  supplierDeliveryNoteFileName,
  supplierDeliveryNoteMime,
} from "./supplierDeliveryNote.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const HEAD_BYTES_TO_READ = 64;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type QuarantineBucket =
  | "documents-quarantine"
  | "company-logos-quarantine"
  | "media-quarantine"
  | "hr-documentos-quarantine";
type FinalBucket = "documents" | "company-logos" | "media" | "hr-documentos";

interface ValidateUploadRequestBody {
  quarantineBucket: QuarantineBucket;
  finalBucket: FinalBucket;
  path: string;
  /** Só no anexo da guia do Portal do Fornecedor: nome original a mostrar. */
  fileName?: string;
}

const QUARANTINE_TO_FINAL_BUCKET: Record<QuarantineBucket, FinalBucket> = {
  "documents-quarantine": "documents",
  "company-logos-quarantine": "company-logos",
  "media-quarantine": "media",
  "hr-documentos-quarantine": "hr-documentos",
};

const ALLOWED_SIGNATURES_BY_BUCKET: Record<FinalBucket, ReadonlySet<string>> = {
  // mp4 = vídeos da obra (MP4 e QuickTime, ambos com a caixa «ftyp»); ver ehVideoIsoBmff
  documents: new Set(["pdf", "zip-office", "ole2-office", "png", "jpeg", "gif", "webp", "mp4"]),
  "company-logos": new Set(["png", "jpeg", "webp"]),
  media: new Set(["png", "jpeg", "gif", "webp", "mp4", "webm", "mp3", "pdf", "zip-office", "ole2-office"]),
  // Sem HEIC aqui de proposito: detectSignature nao sabe reconhecer esse
  // formato, e aceitar um mime type que a validacao binaria nunca confirma
  // deixaria esse tipo passar sem confirmacao real.
  "hr-documentos": new Set(["pdf", "png", "jpeg"]),
};

// A deteccao de assinaturas vive em _shared/fileSignature.ts (partilhada com os
// anexos do convite de admissao); re-exportada para o index.test.ts nao mudar.
export { detectSignature };

/**
 * A caixa «ftyp» (assinatura "mp4") também abre imagens HEIC/AVIF, áudio M4A e outros formatos. Em documents só entram
 * vídeos: a marca (bytes 8–11) tem de ser uma das marcas de vídeo dos telemóveis e câmaras (lista fechada).
 */
const MARCAS_FTYP_VIDEO = new Set([
  "isom", "iso2", "iso4", "iso5", "iso6", "mp41", "mp42", "avc1", "qt  ", "M4V ", "M4VH", "M4VP", "3gp4", "3gp5", "3gp6", "3g2a", "MSNV", "XAVC",
]);
export function ehVideoIsoBmff(bytes: Uint8Array): boolean {
  if (bytes.length < 12) return false;
  const marca = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]);
  return MARCAS_FTYP_VIDEO.has(marca);
}

export function isSignatureAllowedForBucket(signature: string | null, finalBucket: string): boolean {
  if (!signature) return false;
  const allowed = ALLOWED_SIGNATURES_BY_BUCKET[finalBucket as FinalBucket];
  return allowed ? allowed.has(signature) : false;
}

function isValidRequestBody(body: unknown): body is ValidateUploadRequestBody {
  if (!body || typeof body !== "object") return false;
  const candidate = body as Record<string, unknown>;
  if (typeof candidate.path !== "string" || candidate.path.length === 0) return false;
  if (typeof candidate.quarantineBucket !== "string") return false;
  if (typeof candidate.finalBucket !== "string") return false;

  const expectedFinalBucket = QUARANTINE_TO_FINAL_BUCKET[candidate.quarantineBucket as QuarantineBucket];
  return !!expectedFinalBucket && expectedFinalBucket === candidate.finalBucket;
}

/**
 * Reads only the first `byteCount` bytes of a private storage object through
 * the Storage REST API with a Range header, so a 100MB media file never has
 * to be fully downloaded just to inspect its magic bytes. Some intermediaries
 * strip Range support and reply 200 with the full body instead of 206; the
 * reader below is stopped as soon as enough bytes are collected either way,
 * so the rest of the stream is never pulled into memory.
 */
async function readObjectHeadBytes(
  supabaseUrl: string,
  serviceRoleKey: string,
  bucket: string,
  path: string,
  byteCount: number,
): Promise<Uint8Array> {
  const objectUrl = `${supabaseUrl}/storage/v1/object/${bucket}/${path}`;
  const response = await fetch(objectUrl, {
    headers: {
      Authorization: `Bearer ${serviceRoleKey}`,
      apikey: serviceRoleKey,
      Range: `bytes=0-${byteCount - 1}`,
    },
  });

  if (!response.ok || !response.body) {
    throw new Error(`Failed to read quarantined object head bytes: ${response.status}`);
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalRead = 0;

  while (totalRead < byteCount) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    totalRead += value.length;
  }

  await reader.cancel().catch(() => {});

  const merged = new Uint8Array(Math.min(totalRead, byteCount));
  let offset = 0;
  for (const chunk of chunks) {
    const remaining = merged.length - offset;
    if (remaining <= 0) break;
    const slice = chunk.subarray(0, remaining);
    merged.set(slice, offset);
    offset += slice.length;
  }

  return merged;
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

/**
 * Anexo da guia de remessa carregado no Portal do Fornecedor:
 *   {org}/supplier-delivery-notes/{guia}/{ficheiro}  (documents-quarantine → documents)
 *
 * Quem carrega é um utilizador do portal (sem anew_users nem membro da
 * organização), por isso validateOrgScope não se aplica. A autorização é a da
 * RPC sp_attach_delivery_note_file, chamada com o JWT DO PRÓPRIO UTILIZADOR
 * (fn_sp_actor() + fn_sp_po_publication() — o mesmo controlo das outras sp_*):
 *   1. modo de verificação (p_dry_run) ANTES de tocar no bucket final — a guia
 *      é do portal, de uma encomenda publicada a este fornecedor, não está
 *      cancelada, e o caminho é dessa guia;
 *   2. tipo real pelos bytes (só PDF/JPEG/PNG/WEBP) e tamanho real (≤ 10 MB);
 *   3. promove com upsert:false (nunca escreve por cima de outro objeto);
 *   4. grava o anexo (mime e tamanho do objeto, não os declarados); se falhar,
 *      apaga o objeto acabado de promover.
 * Nunca é aceite com service_role/cron: tem de haver um fornecedor real.
 */
async function handleSupplierDeliveryNote(
  req: Request,
  // deno-lint-ignore no-explicit-any
  supabase: any,
  supabaseUrl: string,
  supabaseServiceKey: string,
  body: ValidateUploadRequestBody,
): Promise<Response> {
  const { quarantineBucket, finalBucket, path } = body;
  const removeQuarantined = async () => {
    const { error } = await supabase.storage.from(quarantineBucket).remove([path]);
    if (error) console.error("validate-upload[guia]: failed to remove quarantined object:", error);
  };

  const authHeader = req.headers.get("Authorization");
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return jsonResponse({ error: "Authorization header required" }, 401);
  }
  if (requireServiceRoleOrCronSecret(req)) {
    return jsonResponse({ error: "O anexo da guia exige um utilizador do portal, não service_role/cron." }, 403);
  }
  const { data: userData, error: userError } = await supabase.auth.getUser(authHeader.replace("Bearer ", ""));
  if (userError || !userData?.user) {
    return jsonResponse({ error: "Invalid or expired token" }, 401);
  }

  if (quarantineBucket !== "documents-quarantine" || finalBucket !== "documents") {
    return jsonResponse({ error: "O anexo da guia vai sempre de documents-quarantine para documents.", hint: "validation" }, 400);
  }
  const parsed = parseSupplierDeliveryNotePath(path);
  if (!parsed) {
    return jsonResponse({ error: "Caminho inválido para o anexo da guia.", hint: "validation" }, 400);
  }
  const fileName = supplierDeliveryNoteFileName(body.fileName, parsed.leaf);

  // Cliente com o JWT do utilizador: auth.uid() dentro da RPC é o do fornecedor.
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  if (!anonKey) {
    console.error("validate-upload[guia]: SUPABASE_ANON_KEY em falta");
    return jsonResponse({ error: "Configuração do servidor incompleta." }, 500);
  }
  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // 1. Verificação antes de tocar no bucket final.
  const { error: checkError } = await userClient.rpc("sp_attach_delivery_note_file", {
    p_note_id: parsed.noteId,
    p_path: path,
    p_name: fileName,
    p_mime: null,
    p_size: null,
    p_dry_run: true,
  });
  if (checkError) {
    await removeQuarantined();
    return jsonResponse({ error: checkError.message, hint: checkError.hint ?? null }, httpStatusForSpHint(checkError.hint));
  }

  // 2. Tipo real pelos bytes.
  let mime: string | null;
  try {
    const headBytes = await readObjectHeadBytes(supabaseUrl, supabaseServiceKey, quarantineBucket, path, HEAD_BYTES_TO_READ);
    mime = supplierDeliveryNoteMime(detectSignature(headBytes));
  } catch (error) {
    console.error("validate-upload[guia]: failed to read object head bytes:", error);
    return jsonResponse({ error: "Não foi possível ler o ficheiro em quarentena." }, 500);
  }
  if (!mime) {
    await removeQuarantined();
    return jsonResponse({ ok: false, error: "A guia tem de ser PDF, JPEG, PNG ou WEBP.", hint: "validation" }, 422);
  }

  try {
    const { data: fileData, error: downloadError } = await supabase.storage.from(quarantineBucket).download(path);
    if (downloadError || !fileData) throw downloadError || new Error("Empty download result");

    if (fileData.size <= 0 || fileData.size > SUPPLIER_DELIVERY_NOTE_MAX_BYTES) {
      await removeQuarantined();
      return jsonResponse({ ok: false, error: "O ficheiro tem de ter até 10 MB.", hint: "validation" }, 422);
    }

    // 3. Promove sem upsert: o nome final é um uuid novo por carregamento.
    const { error: uploadError } = await supabase.storage
      .from(finalBucket)
      .upload(path, fileData, { upsert: false, contentType: mime });
    if (uploadError) throw uploadError;

    // 4. Grava o anexo no histórico da guia (mime/tamanho reais).
    const { data: attachment, error: attachError } = await userClient.rpc("sp_attach_delivery_note_file", {
      p_note_id: parsed.noteId,
      p_path: path,
      p_name: fileName,
      p_mime: mime,
      p_size: fileData.size,
      p_dry_run: false,
    });
    if (attachError) {
      console.error("validate-upload[guia]: sp_attach_delivery_note_file failed:", attachError);
      // upsert:false → este objeto foi criado agora por nós; removê-lo não apaga bytes de ninguém.
      const { error: cleanupError } = await supabase.storage.from(finalBucket).remove([path]);
      if (cleanupError) console.error("validate-upload[guia]: failed to clean up promoted object:", cleanupError);
      await removeQuarantined();
      return jsonResponse({ error: attachError.message, hint: attachError.hint ?? null }, httpStatusForSpHint(attachError.hint));
    }

    await removeQuarantined();
    return jsonResponse({ ok: true, finalPath: path, attachment });
  } catch (error) {
    console.error("validate-upload[guia]: failed to move object to final bucket:", error);
    return jsonResponse({ error: "Falha ao mover o ficheiro validado para o destino final." }, 500);
  }
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const supabase = createClient(supabaseUrl, supabaseServiceKey);

  try {
    // O corpo lê-se uma vez, antes da identidade, só para decidir o ramo do
    // anexo da guia do Portal do Fornecedor: esse utilizador não tem
    // anew_users, por isso resolveCallerIdentity recusá-lo-ia (403). Um corpo
    // inválido segue o caminho de sempre (identidade primeiro, depois o erro).
    let parsedBody: unknown = undefined;
    let bodyError: unknown = null;
    try {
      parsedBody = await req.json();
    } catch (e) {
      bodyError = e;
    }

    if (!bodyError && isValidRequestBody(parsedBody) && isSupplierDeliveryNotePath(parsedBody.path)) {
      return await handleSupplierDeliveryNote(req, supabase, supabaseUrl, supabaseServiceKey, parsedBody);
    }

    let caller;
    try {
      caller = await resolveCallerIdentity(req, supabase);
    } catch (e) {
      return authErrorResponse(e, corsHeaders);
    }

    if (bodyError) throw bodyError;
    const body = parsedBody;
    if (!isValidRequestBody(body)) {
      return new Response(
        JSON.stringify({ error: "quarantineBucket, finalBucket e path são obrigatórios e devem corresponder a um par válido." }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const { quarantineBucket, finalBucket, path } = body;

    // Every upload path is namespaced as `${organizationId}/...` (see DocumentsTab,
    // Gallery, DocumentHeaderSettings, ProposalTemplateEditor, ContractsDocumentsView).
    // Without this check any authenticated caller who knows/guesses another
    // organization's quarantined path could promote it into the shared final bucket.
    const pathOrgId = path.split("/")[0];
    const hasOrgScope = pathOrgId ? await validateOrgScope(supabase, caller, pathOrgId) : false;
    if (!hasOrgScope) {
      return new Response(
        JSON.stringify({ error: "Não tem permissão para validar este ficheiro." }),
        { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // hr-documentos exige verificações a mais além do escopo de organização
    // genérico acima: nunca chamado por service_role/cron directamente (tem
    // de haver sempre um utilizador real por trás de um anexo de RH), a
    // permissão de documentos de RH de quem carrega, que a pessoa da 2ª pasta
    // pertença mesmo à organização da 1ª (a política de storage em
    // 20261130055000 só consegue impor a FORMA do caminho, não essa relação,
    // que só é visível a partir da tabela `pessoas`), e que o DOCUMENTO da 3ª
    // pasta exista, pertença à mesma pessoa/organização e ainda esteja à
    // espera de assinatura — confirmado ANTES de tocar no bucket final, para
    // nunca sequer tentar fazer upload por cima do ficheiro de um documento
    // já assinado (só a RPC repete esta verificação depois seria tarde
    // demais: o objecto já estaria substituído em hr-documentos).
    let documentoId: string | null = null;
    if (finalBucket === "hr-documentos") {
      if (caller.isServiceRole) {
        return new Response(
          JSON.stringify({ error: "hr-documentos exige um utilizador real, não service_role/cron." }),
          { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } },
        );
      }

      const [orgId, pessoaId, docId] = path.split("/");
      if (!orgId || !pessoaId || !docId || !UUID_RE.test(orgId) || !UUID_RE.test(pessoaId) || !UUID_RE.test(docId)) {
        return new Response(
          JSON.stringify({ error: "Caminho inválido para hr-documentos: esperava-se organização/pessoa/documento/ficheiro." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
        );
      }
      documentoId = docId;

      const { data: hasHrPermission, error: erroPermissao } = await supabase.rpc("has_anew_permission_in_org", {
        _auth_uid: caller.authUid,
        _permission_code: "hr.pessoas.documentos.edit",
        _organization_id: orgId,
      });
      if (erroPermissao) {
        console.error("validate-upload: has_anew_permission_in_org failed:", erroPermissao);
        return new Response(
          JSON.stringify({ error: "Não foi possível confirmar a permissão." }),
          { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
        );
      }
      if (hasHrPermission !== true) {
        return new Response(
          JSON.stringify({ error: "Sem permissão hr.pessoas.documentos.edit nesta organização." }),
          { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } },
        );
      }

      // REGRA CRÍTICA do projecto: toda a query com SUPABASE_SERVICE_ROLE_KEY
      // contra uma tabela com organization_id tem de filtrar explicitamente
      // por essa organização — orgScoped() rebenta em vez de devolver linhas
      // de outra organização quando o id vem vazio.
      //
      // orgScoped() espera um cliente cujo from() já devolva algo com .eq() —
      // o builder do supabase-js só ganha .eq() DEPOIS de .select(), por isso
      // a adaptação é aqui (mesmo padrão de criar-acesso-pessoa).
      const orgScopedSelect = (tabela: string, colunas: string) =>
        orgScoped(
          {
            from: (t: string) =>
              supabase.from(t).select(colunas) as unknown as OrgScopedQueryBuilder,
          },
          tabela,
          orgId,
          // deno-lint-ignore no-explicit-any
        ) as any;

      const { data: pessoaNaOrg, error: erroPessoa } = await orgScopedSelect("pessoas", "id")
        .eq("id", pessoaId)
        .is("deleted_at", null)
        .maybeSingle();

      if (erroPessoa) {
        console.error("validate-upload: falha ao confirmar organização da pessoa:", erroPessoa);
        return new Response(
          JSON.stringify({ error: "Não foi possível confirmar a organização da pessoa." }),
          { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
        );
      }
      if (!pessoaNaOrg) {
        return new Response(
          JSON.stringify({ error: "A pessoa do caminho não pertence a esta organização." }),
          { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } },
        );
      }

      // Confirma o documento ANTES de tocar no Storage: nunca chegar a fazer
      // upload por cima do ficheiro de um documento já assinado ou anulado.
      // A RPC (chamada só depois de promover) volta a verificar isto — mas a
      // essa altura o objecto em hr-documentos já teria sido escrito.
      const { data: documento, error: erroDocumento } = await orgScopedSelect(
        "pessoas_documentos",
        "id, pessoa_id, estado",
      )
        .eq("id", documentoId)
        .is("deleted_at", null)
        .maybeSingle();

      if (erroDocumento) {
        console.error("validate-upload: falha ao confirmar o documento:", erroDocumento);
        return new Response(
          JSON.stringify({ error: "Não foi possível confirmar o documento." }),
          { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
        );
      }
      if (!documento || documento.pessoa_id !== pessoaId) {
        return new Response(
          JSON.stringify({ error: "O documento do caminho não existe ou não pertence a esta pessoa/organização." }),
          { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } },
        );
      }
      if (documento.estado !== "a_aguardar_assinatura") {
        return new Response(
          JSON.stringify({ error: "Só se anexa ficheiro a um documento a aguardar assinatura." }),
          { status: 409, headers: { ...corsHeaders, "Content-Type": "application/json" } },
        );
      }
    }

    let signature: string | null;
    let headBytes: Uint8Array;
    try {
      headBytes = await readObjectHeadBytes(
        supabaseUrl,
        supabaseServiceKey,
        quarantineBucket,
        path,
        HEAD_BYTES_TO_READ,
      );
      signature = detectSignature(headBytes);
    } catch (error) {
      console.error("validate-upload: failed to read object head bytes:", error);
      return new Response(
        JSON.stringify({ error: "Não foi possível ler o ficheiro em quarentena." }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const videoRecusado = finalBucket === "documents" && signature === "mp4" && !ehVideoIsoBmff(headBytes);
    if (!isSignatureAllowedForBucket(signature, finalBucket) || videoRecusado) {
      try {
        await supabase.storage.from(quarantineBucket).remove([path]);
      } catch (error) {
        console.error("validate-upload: failed to remove rejected quarantined object:", error);
      }

      return new Response(
        JSON.stringify({ ok: false, error: "Conteúdo do ficheiro não corresponde a um tipo permitido." }),
        { status: 422, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // Vídeos da obra (até 200 MB): cópia feita pelo próprio Storage, sem passar os bytes pela memória da função.
    // A cópia não escreve por cima (sem upsert): um destino que já existe dá erro.
    if (finalBucket === "documents" && signature === "mp4") {
      const { error: copyError } = await supabase.storage
        .from(quarantineBucket)
        .copy(path, path, { destinationBucket: finalBucket });
      // a quarentena não se pode apagar do lado do utilizador: sai sempre daqui, com ou sem cópia
      const limparQuarentena = async () => {
        const { error: removeError } = await supabase.storage.from(quarantineBucket).remove([path]);
        if (removeError) console.error("validate-upload: vídeo ficou na quarentena", quarantineBucket, path, removeError);
      };
      if (copyError) {
        console.error("validate-upload: failed to copy video to final bucket:", path, copyError);
        await limparQuarentena();
        return new Response(
          JSON.stringify({ error: "Falha ao mover o ficheiro validado para o destino final." }),
          { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
        );
      }
      await limparQuarentena();
      return new Response(
        JSON.stringify({ ok: true, finalPath: path }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // The signature is confirmed valid before the full object is downloaded,
    // so bandwidth is never spent moving a file that would just be rejected.
    try {
      const { data: fileData, error: downloadError } = await supabase.storage
        .from(quarantineBucket)
        .download(path);

      if (downloadError || !fileData) {
        throw downloadError || new Error("Empty download result");
      }

      // hr-documentos nunca faz upsert: o segmento final do caminho é sempre
      // um uuid novo gerado pelo cliente a cada upload, por isso um caminho
      // já existente só pode significar uma tentativa de escrever exactamente
      // por cima de um objecto já promovido (nomeadamente o de um documento
      // já assinado) — upsert:true aceitaria essa sobreposição silenciosamente.
      // documents também nunca: todos os anexos (negócios, contratos, frota, obra) usam um uuid novo por carregamento,
      // e com upsert quem é da empresa podia substituir o ficheiro de outro negócio escolhendo o caminho dele.
      const { error: uploadError } = await supabase.storage
        .from(finalBucket)
        .upload(path, fileData, { upsert: finalBucket !== "hr-documentos" && finalBucket !== "documents" });

      if (uploadError) {
        throw uploadError;
      }

      // hr-documentos: liga o ficheiro já promovido ao registo em
      // pessoas_documentos, via a única porta de escrita que existe para essa
      // coluna (ficheiro_caminho tem UPDATE bloqueado a authenticated por
      // política). O hash é calculado aqui a partir do MESMO objecto já
      // descarregado para a cópia acima — não se lê o ficheiro uma segunda
      // vez só para o hash.
      if (finalBucket === "hr-documentos" && documentoId) {
        const hashBytes = await crypto.subtle.digest("SHA-256", await fileData.arrayBuffer());
        const hashHex = toHex(hashBytes);

        const { data: caminhoAnterior, error: anexarError } = await supabase.rpc(
          "rpc_hr_documento_anexar_ficheiro",
          {
            p_documento_id: documentoId,
            p_ficheiro_caminho: path,
            p_ficheiro_hash_sha256: hashHex,
            p_auth_uid: caller.authUid,
          },
        );

        if (anexarError) {
          console.error("validate-upload: rpc_hr_documento_anexar_ficheiro failed:", anexarError);
          // O ficheiro já está no bucket final mas sem registo ligado a ele:
          // remove-o, para não deixar um objecto órfão que ninguém consegue
          // alcançar (não há política de SELECT em hr-documentos). upsert
          // era false, por isso este objecto foi mesmo criado agora por nós
          // — removê-lo nunca apaga bytes de outro documento.
          const { error: cleanupError } = await supabase.storage.from(finalBucket).remove([path]);
          if (cleanupError) {
            console.error("validate-upload: failed to clean up orphaned hr-documentos object:", cleanupError);
          }
          return new Response(
            JSON.stringify({ error: "Não foi possível anexar o ficheiro ao documento." }),
            { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
          );
        }

        // Um novo anexo antes de assinar SUBSTITUI o anterior no registo; o
        // OBJECTO antigo em hr-documentos fica órfão (sem política de SELECT,
        // ninguém o alcançaria) a menos que seja apagado aqui. A RPC devolve
        // o caminho anterior (NULL na 1ª vez) exactamente para isto.
        if (typeof caminhoAnterior === "string" && caminhoAnterior && caminhoAnterior !== path) {
          const { error: erroLimpezaAntigo } = await supabase.storage.from(finalBucket).remove([caminhoAnterior]);
          if (erroLimpezaAntigo) {
            console.error("validate-upload: failed to clean up superseded hr-documentos object:", erroLimpezaAntigo);
          }
        }
      }

      // Only remove from quarantine after the final bucket upload succeeds,
      // so a failure here never leaves the file unreachable in either bucket.
      const { error: removeError } = await supabase.storage.from(quarantineBucket).remove([path]);
      if (removeError) {
        console.error("validate-upload: failed to clean up quarantined object after move:", removeError);
      }

      return new Response(
        JSON.stringify({ ok: true, finalPath: path }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    } catch (error) {
      console.error("validate-upload: failed to move object to final bucket:", error);
      return new Response(
        JSON.stringify({ error: "Falha ao mover o ficheiro validado para o destino final." }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }
  } catch (error: unknown) {
    console.error("validate-upload error:", error);
    const message = error instanceof Error ? error.message : "Falha ao validar upload";
    return new Response(
      JSON.stringify({ error: message }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});
