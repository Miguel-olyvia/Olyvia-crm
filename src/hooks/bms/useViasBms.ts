// O levantamento por duas vias, do lado da equipa (22/12/2026, migração 20270169700000): saber se a base já o tem, pedir ao cliente
// que mostre os imóveis dele no portal, e ver as imagens que ele mandou.
import { useQuery } from "@tanstack/react-query";
import type { ImagemPronta, Origem } from "@/components/bms/gerar/imagens";
import { escolherParaDesenho } from "@/components/bms/percurso/regrasVias";
import { faltaSqlDoPercurso } from "@/components/bms/percurso/regrasPercurso";
import { useEscopoBms } from "@/hooks/bms/useBms";
import { CHAVE_BMS, dbBms, lerBms, useEscreverBms } from "@/hooks/bms/useOperacao";
import { supabase } from "@/integrations/supabase/client";
import { BUCKET_ENVIOS } from "@/lib/bms/tiposOperacao";

/** `true` quando a base já tem as duas vias. Sem elas, o Pipeline trabalha como antes. */
export function useTemVias(): { tem: boolean; lidas: boolean; error: unknown } {
  const { org, ehMae, pronto } = useEscopoBms();
  const q = useQuery({
    queryKey: [CHAVE_BMS, org, "tem-vias"], enabled: pronto && ehMae, staleTime: 5 * 60_000,
    queryFn: async () => {
      try { await lerBms(dbBms.from("bmg_beta_negocios").select("id, levantamento_via").limit(1)); return true; } catch (e) { if (faltaSqlDoPercurso(e)) return false; throw e; }
    },
  });
  return { tem: q.data === true, lidas: q.data != null, error: q.error };
}

/** Dá ao cliente o portal dele para mostrar os imóveis. `codigo` só vem quando a ligação é nova. */
export const usePedirAoCliente = () => useEscreverBms<{ negocioId: string; clienteId: string | null; nova: boolean }, { cliente_id: string; codigo: string | null }>(
  (v) => lerBms(dbBms.rpc("bmg_beta_levantamento_pedir", { p_negocio: v.negocioId, p_cliente: v.clienteId, p_nova: v.nova })), null);

export interface Envio { id: string; origem: Origem; caminho: string; created_at: string }
export function useEnvios(negocioId: string) {
  const { org, ehMae, pronto } = useEscopoBms();
  return useQuery({
    // o cliente pode ter acabado de enviar: ao abrir, lê-se sempre
    queryKey: [CHAVE_BMS, org, "envios", negocioId], enabled: pronto && ehMae, refetchOnMount: "always",
    queryFn: () => lerBms<Envio[]>(dbBms.from("bmg_beta_envios").select("id, origem, caminho, created_at").eq("negocio_id", negocioId).not("carregado_em", "is", null).is("deleted_at", null).order("created_at")),
  });
}

const VALE_S = 3600;
/** Os endereços das imagens, que valem uma hora. Uma que não se consiga abrir fica sem endereço em vez de esconder as outras. */
export function useVerEnvios(envios: readonly Envio[] | undefined) {
  const caminhos = (envios ?? []).map((e) => e.caminho);
  return useQuery({
    queryKey: [CHAVE_BMS, "envios-ver", caminhos.join(",")], enabled: caminhos.length > 0, staleTime: (VALE_S - 600) * 1000, gcTime: (VALE_S - 600) * 1000,
    queryFn: async (): Promise<Map<string, string>> => {
      const { data, error } = await supabase.storage.from(BUCKET_ENVIOS).createSignedUrls(caminhos, VALE_S);
      if (error) throw error;
      const maus = data.filter((d) => d.error || !d.signedUrl);
      if (maus.length) console.warn("[envios] imagens que não abrem", maus.length, maus[0]?.error);
      return new Map(data.flatMap((d) => (d.path && d.signedUrl && !d.error ? [[d.path, d.signedUrl] as const] : [])));
    },
  });
}

const paraBase64 = (b: Blob) => new Promise<string>((ok, mau) => { const l = new FileReader(); l.onload = () => ok(String(l.result).split(",")[1] ?? ""); l.onerror = () => mau(l.error ?? new Error("ficheiro")); l.readAsDataURL(b); });
/** As imagens do cliente prontas para o desenho. Se alguma não vier, falha: um 3D com salas em falta enganava. */
export async function imagensParaDesenho(envios: readonly Envio[], max: number): Promise<ImagemPronta[]> {
  return Promise.all(escolherParaDesenho(envios, max).map(async (e) => {
    const { data, error } = await supabase.storage.from(BUCKET_ENVIOS).download(e.caminho);
    if (error || !data) { console.warn("[envios] não se conseguiu descarregar", error); throw new Error("Não se conseguiram abrir as imagens do cliente. Tenta outra vez."); }
    return { origem: e.origem, dados: await paraBase64(data) };
  }));
}
