// 9/12 (Rúben: «permitas importar um contrato e a planta e fotos e ele gera todo o plano de obra»). A parte da importação que fala com a base:
// ler os documentos e as fotografias (a função importar-obra, Gemini), procurar no Catálogo do servidor os produtos pelo SKU e, com o negócio
// já criado e gravado, anexar-lhe os ficheiros (a proposta e o contrato como documentos internos, as plantas, e as fotografias na visita).
import { supabase } from "@/integrations/supabase/client";
import { anexarAoNegocio, DOC_CONTRATO_ASSINADO } from "../contratoRealDados";
import { escolherProdutoDoServidor } from "./pesquisaProdutos";
import { SEM_FILTRO_SERVIDOR, lerProdutosPagina } from "./produtosPaginados";
import { fotoParaEnvio } from "./conversaReal";
import { fotoPequena, parteDoFicheiro, type Papel, type ParteEnvio } from "../importarObra/ficheiros";
import type { FotoLida, ObraLida } from "../importarObra/tipos";
import type { Produto } from "../v2/catalogoModelo";

export interface FicheiroObra { f: File; papel: Papel }

type Resposta = { data: unknown; error: unknown };
async function mensagemDe(error: unknown): Promise<string> {
  const ctx = (error as { context?: Response })?.context;
  if (ctx && typeof ctx.json === "function") {
    try { const j = await ctx.clone().json(); if (j?.error) return String(j.error); } catch { /* sem corpo */ }
    if (ctx.status === 404) return "A leitura de obras ainda não está publicada nesta base (função importar-obra).";
  }
  return (error as Error)?.message ?? "Não foi possível ler os documentos.";
}
async function chamar(corpo: unknown): Promise<Record<string, unknown>> {
  const r = (await supabase.functions.invoke("importar-obra", { body: corpo })) as Resposta;
  if (r.error) throw new Error(await mensagemDe(r.error));
  const d = r.data as Record<string, unknown> | null;
  if (!d || typeof d !== "object") throw new Error("A leitura não devolveu nada.");
  if (d.error) throw new Error(String(d.error));
  return d;
}

/** Os contratos, propostas e plantas lidos de uma vez (o Gemini cruza a proposta com as plantas para nomear as divisões). */
export async function lerDocumentosDaObra(org: string, fs: readonly FicheiroObra[], aoPasso?: (t: string) => void): Promise<{ obra: ObraLida; motor: string }> {
  const partes: ParteEnvio[] = [];
  for (const x of fs.filter((y) => y.papel !== "foto")) {
    aoPasso?.(`A preparar ${x.f.name}…`);
    partes.push(await parteDoFicheiro(x.f, x.papel));
  }
  if (!partes.length) throw new Error("Junte pelo menos a proposta ou o contrato.");
  aoPasso?.("A Olyvia está a ler os documentos (pode demorar um minuto)…");
  const d = await chamar({ tarefa: "documentos", organization_id: org, partes });
  const obra = d.obra as ObraLida | undefined;
  if (!obra || !Array.isArray(obra.linhas)) throw new Error("A leitura não trouxe as linhas da proposta.");
  return { obra: { ...obra, divisoes: obra.divisoes ?? [], avisos: obra.avisos ?? [], pagamento: obra.pagamento ?? [], totais: obra.totais ?? {} }, motor: String(d.motor ?? "") };
}

/** De que divisão é cada fotografia (em grupos de 12). Uma falha num grupo não pára os outros: essas ficam sem divisão, e `erros` diz porquê. */
export async function lerFotosDaObra(org: string, fotos: readonly File[], divisoes: readonly string[], aoPasso?: (t: string) => void): Promise<{ fotos: FotoLida[]; erros: string[] }> {
  const out: FotoLida[] = [], erros: string[] = [];
  for (let i = 0; i < fotos.length; i += 12) {
    const grupo = fotos.slice(i, i + 12);
    aoPasso?.(`A ver as fotografias ${i + 1} a ${i + grupo.length} de ${fotos.length}…`);
    try {
      const d = await chamar({ tarefa: "fotos", organization_id: org, fotos: await Promise.all(grupo.map(fotoPequena)), divisoes });
      for (const x of (d.fotos as FotoLida[] | undefined) ?? []) if (x.i >= 0 && x.i < grupo.length) out.push({ ...x, i: x.i + i });
    } catch (e) { erros.push(`fotografias ${i + 1} a ${i + grupo.length}: ${(e as Error).message}`); }
  }
  return { fotos: out, erros };
}

/** Os produtos do Catálogo pelo SKU (a pesquisa do servidor por texto; só conta o SKU igual), lidos inteiros. */
/** `semConsulta`: os SKUs que não se conseguiram procurar (rede, base): não se diz que o Catálogo não os tem. */
export async function produtosPorSku(org: string, skus: readonly string[], aoPasso?: (t: string) => void): Promise<{ produtos: Map<string, Produto>; semConsulta: Set<string> }> {
  const out = new Map<string, Produto>(), semConsulta = new Set<string>();
  const fila = [...skus];
  let feitos = 0;
  const um = async () => {
    for (let sku = fila.shift(); sku; sku = fila.shift()) {
      try {
        const r = await lerProdutosPagina(org, { ...SEM_FILTRO_SERVIDOR, q: sku }, 1);
        if (!r.ok) { semConsulta.add(sku); continue; }
        const p = r.v.produtos.find((x) => (x.sku ?? "").replace(/\s+/g, "").toUpperCase() === sku);
        if (p) { const f = await escolherProdutoDoServidor(org, p.id); if (f.ok) out.set(sku, f.v); else semConsulta.add(sku); }
      } catch { semConsulta.add(sku); } finally { aoPasso?.(`A procurar os produtos no Catálogo (${++feitos} de ${skus.length})…`); }
    }
  };
  await Promise.all([um(), um(), um(), um()]);
  return { produtos: out, semConsulta };
}

/** O negócio acabado de gravar pode ainda não ter a proposta ou o contrato ligados quando se lê: tenta-se de novo umas vezes. */
async function comEspera<T>(fn: () => Promise<T>): Promise<T> {
  for (let k = 0; ; k++) {
    try { return await fn(); } catch (e) {
      if (k >= 4 || !/ainda não (tem|está)/.test((e as Error).message)) throw e;
      await new Promise((r) => setTimeout(r, 1500));
    }
  }
}

/** O nome do contrato assinado entre os ficheiros: o primeiro PDF de contrato sem «proposta» no nome (null: venda direta, sem contrato). */
export function contratoAssinadoDe(fs: readonly FicheiroObra[]): string | null {
  return fs.find((x) => x.papel === "contrato" && /\.pdf$/i.test(x.f.name) && !/propost/i.test(x.f.name))?.f.name ?? null;
}

/** 9/12 (teste do MD 1586): a venda fechou fora da Olyvia. A gravação normal não aceita a proposta nem assina o contrato (só o portal
 *  decide); neg_importar_venda_fechada (migração 20270136700000) dá a versão atual como aceite e, com o contrato em papel, o contrato
 *  como assinado (signature_reference «IMPORTADO · ficheiro»). O ganho e a fase seguem os gatilhos da base. */
export async function fecharVendaImportada(org: string, negocioUuid: string, contrato: string | null): Promise<{ fase: number; faltaEmpresa: boolean }> {
  const { data, error } = await (supabase as unknown as { rpc: (f: string, a: unknown) => PromiseLike<{ data: unknown; error: { message: string } | null }> })
    .rpc("neg_importar_venda_fechada", { p_org: org, p_negocio_id: negocioUuid, p_assinado: !!contrato, p_documento: contrato ?? "" });
  if (error) throw new Error(error.message);
  // a prova do contrato em papel é a assinatura da empresa: só quem pode assinar contratos a dá; sem ela o negócio fica aberto
  const r = (data ?? {}) as { fase?: number; assinado_empresa?: boolean };
  return { fase: Number(r.fase ?? 0), faltaEmpresa: !!contrato && r.assinado_empresa !== true };
}

/** Com o negócio criado e gravado: os ficheiros no negócio. Devolve o que não ficou (o resto ficou). */
export async function anexarFicheirosDaObra(org: string, numero: number, fs: readonly FicheiroObra[], aoPasso?: (t: string) => void): Promise<string[]> {
  const falhas: string[] = [];
  const docs = fs.filter((x) => x.papel !== "foto"), fotos = fs.filter((x) => x.papel === "foto");
  let contratoFeito = false;
  for (const x of docs) {
    aoPasso?.(`A anexar ${x.f.name}…`);
    // o contrato assinado é o PDF digitalizado (o primeiro PDF de contrato sem «proposta» no nome); a proposta original fica como documento à parte
    const ehContrato = x.papel === "contrato" && /\.pdf$/i.test(x.f.name) && !/propost/i.test(x.f.name) && !contratoFeito;
    try {
      await comEspera(() => anexarAoNegocio(org, numero, x.f, ehContrato
        ? { tipo: DOC_CONTRATO_ASSINADO, notas: `Contrato assinado (PDF) do negócio ${numero}, importado com a obra` }
        : x.papel === "planta" ? { tipo: "planta", notas: `Planta do negócio ${numero}, importada com a obra` }
        : { tipo: "proposta_original", notas: `Proposta original do negócio ${numero}, importada com a obra` }));
      if (ehContrato) contratoFeito = true;
    } catch (e) { falhas.push(`${x.f.name}: ${(e as Error).message}`); }
  }
  // 9/12: sem o contrato assinado não é falha: o negócio fica como venda direta (o ecrã já o disse antes de criar)
  for (const [k, x] of fotos.entries()) {
    aoPasso?.(`A guardar as fotografias (${k + 1} de ${fotos.length})…`);
    try {
      const foto = await fotoParaEnvio(x.f);
      const { error } = await (supabase as unknown as { rpc: (f: string, a: unknown) => PromiseLike<{ error: { message: string } | null }> })
        .rpc("neg_visita_foto_juntar", { p_organization_id: org, p_numero: numero, p_etapa: "area", p_foto: foto });
      if (error) throw new Error(error.message);
    } catch (e) { falhas.push(`${x.f.name}: ${(e as Error).message}`); }
  }
  return falhas;
}
