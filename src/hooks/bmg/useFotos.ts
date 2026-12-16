// BMG-Services (fase 5): as fotografias do edifício (bmg_ler_fotos): paragens 360°, fotografias normais e fachadas. O bucket
// `bmg-fotos` é privado: mostrar = URL assinado; carregar = primeiro o ficheiro ({dona}/{edificio}/{uuid}.ext), depois a RPC
// bmg_registar_foto (que confirma o objeto no bucket). Quando a RPC devolve um `caminho` (ou `caminho_substituido`), o ficheiro
// sai do bucket. Escrever só com bmg.edificios.editar na dona (as políticas do bucket e as RPC decidem).
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { chaveBmg, invalidarBmg, mensagemBmg, opcoesLeitura, rpcBmg } from "./rpcBmg";
import { useEscritaBmg, useOrgAtiva } from "./escritaBmg";
import { estadoLeitura } from "./useLimpeza";
import type { CorteFachada, FaceFachada, LeituraFotos } from "./tiposF5";

export const BUCKET_FOTOS = "bmg-fotos";
export const MAX_BYTES_FOTO = 25 * 1024 * 1024;
const EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

/** Recusa no ecrã o que o bucket recusaria (o servidor volta a verificar). null = ficheiro aceite. */
export function validarFicheiroFoto(f: { type: string; size: number }): string | null {
  if (!EXT[f.type]) return "Formato não aceite: use JPEG, PNG ou WebP.";
  if (f.size <= 0 || f.size > MAX_BYTES_FOTO) return "A fotografia tem de ter até 25 MB.";
  return null;
}

/** {prefixo}{uuid}.{ext}, com o prefixo que o servidor devolve ({dona}/{edificio}/). */
export function caminhoNovo(prefixo: string, tipo: string, uuid: string = crypto.randomUUID()): string {
  return `${prefixo}${uuid}.${EXT[tipo] ?? "jpg"}`;
}

async function removerDoBucket(caminho: string | null | undefined): Promise<void> {
  if (!caminho) return;
  const { error } = await supabase.storage.from(BUCKET_FOTOS).remove([caminho]);
  if (error) console.warn("bmg-fotos: não foi possível remover o ficheiro antigo", error.message);
}

export function useFotos(edificio: string | null | undefined, ativo = true) {
  const org = useOrgAtiva();
  const on = !!org && !!edificio && ativo;
  const q = useQuery({
    queryKey: chaveBmg(org, "fotos", edificio),
    enabled: on,
    ...opcoesLeitura,
    queryFn: () => rpcBmg<LeituraFotos>("bmg_ler_fotos", { p_edificio: edificio }),
  });
  return estadoLeitura(q, on);
}

/** URLs assinados (1 h) dos caminhos, por caminho. */
export function useUrlsAssinados(caminhos: readonly (string | null | undefined)[]) {
  const lista = [...new Set(caminhos.filter((c): c is string => !!c))].sort();
  const q = useQuery({
    queryKey: ["bmg-fotos-url", lista],
    enabled: lista.length > 0,
    staleTime: 50 * 60_000,
    refetchOnWindowFocus: false,
    retry: 1,
    queryFn: async () => {
      const { data, error } = await supabase.storage.from(BUCKET_FOTOS).createSignedUrls(lista, 3600);
      if (error) throw error;
      const m: Record<string, string> = {};
      for (const x of data ?? []) if (x.path && x.signedUrl) m[x.path] = x.signedUrl;
      return m;
    },
  });
  return q.data ?? {};
}

export const useGarantirParagens = () =>
  useEscritaBmg((edificio: string) => rpcBmg<number>("bmg_garantir_paragens", { p_edificio: edificio }), {
    ok: (n) => (n ? `${n} ${n === 1 ? "paragem criada" : "paragens criadas"}.` : "O edifício já tem paragens."),
  });

export const useGuardarParagem = () =>
  useEscritaBmg((d: { id?: string; edificio_id?: string; nome: string; espaco_id: string | null; ordem?: number }) =>
    rpcBmg<string>("bmg_guardar_paragem", { p_dados: d }), { ok: (_r, v) => (v.id ? "Paragem guardada." : "Paragem criada.") });

export function useApagarParagem() {
  return useEscritaBmg(async (id: string) => {
    const r = await rpcBmg<{ caminho: string | null }>("bmg_apagar_paragem", { p_id: id });
    await removerDoBucket(r?.caminho);
    return r;
  }, { ok: "Paragem apagada." });
}

export const useGuardarFoto = () =>
  useEscritaBmg((v: { id: string; legenda?: string | null; tirada_em?: string | null; espaco_id?: string | null; corte?: CorteFachada }) => {
    const { id, ...d } = v;
    return rpcBmg<void>("bmg_guardar_foto", { p_id: id, p_dados: d });
  }, { ok: (_r, v) => (v.corte ? "Enquadramento da fachada ajustado." : "Fotografia guardada.") });

export function useApagarFoto() {
  return useEscritaBmg(async (id: string) => {
    const r = await rpcBmg<{ caminho: string | null }>("bmg_apagar_foto", { p_id: id });
    await removerDoBucket(r?.caminho);
    return r;
  }, { ok: "Fotografia removida." });
}

export interface PedidoCarregar {
  edificio: string;
  prefixo: string;
  ficheiro: File;
  tipo: "360" | "normal" | "fachada";
  paragem_id?: string;
  face?: FaceFachada;
  legenda?: string | null;
  espaco_id?: string | null;
}

/** Carrega o ficheiro no bucket e regista-o. Se o registo falhar, o ficheiro carregado sai do bucket. */
export async function carregarFoto(p: PedidoCarregar): Promise<{ foto_id: string; caminho_substituido: string | null }> {
  const erroFicheiro = validarFicheiroFoto(p.ficheiro);
  if (erroFicheiro) throw new Error(erroFicheiro);
  const caminho = caminhoNovo(p.prefixo, p.ficheiro.type);
  const { error: upErr } = await supabase.storage.from(BUCKET_FOTOS).upload(caminho, p.ficheiro, { contentType: p.ficheiro.type, upsert: false });
  if (upErr) throw new Error(`Não foi possível carregar a fotografia: ${upErr.message}`);
  let r: { foto_id: string; caminho_substituido: string | null };
  try {
    r = await rpcBmg<{ foto_id: string; caminho_substituido: string | null }>("bmg_registar_foto", {
      p_dados: {
        edificio_id: p.edificio, tipo: p.tipo, caminho, legenda: p.legenda ?? null, espaco_id: p.espaco_id ?? null,
        tirada_em: new Date().toISOString().slice(0, 10),
        ...(p.paragem_id ? { paragem_id: p.paragem_id } : {}), ...(p.face ? { face: p.face } : {}),
      },
    });
  } catch (e) {
    await removerDoBucket(caminho);
    throw e;
  }
  await removerDoBucket(r?.caminho_substituido);
  return r;
}

export function useCarregarFoto() {
  const qc = useQueryClient();
  const org = useOrgAtiva();
  return useMutation<{ foto_id: string; caminho_substituido: string | null }, unknown, PedidoCarregar>({
    mutationFn: carregarFoto,
    onSuccess: async (_r, v) => {
      await invalidarBmg(qc, org);
      toast({ title: "Edifícios", description: v.tipo === "fachada" ? "Fotografia da fachada carregada." : v.tipo === "360" ? "Fotografia 360° carregada." : "Fotografia carregada." });
    },
    onError: (e) => toast({ title: "Não foi possível", description: mensagemBmg(e), variant: "destructive" }),
  });
}
