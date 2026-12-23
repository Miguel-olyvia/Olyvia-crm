// O levantamento feito pelo próprio cliente, no portal aberto com a ligação dele (22/12/2026, migração 20270169700000). As imagens
// preparam-se no telemóvel (o vídeo não sai de lá); a base autoriza cada ficheiro antes de ele subir e só conta os que chegaram.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ImagemPronta, Origem } from "@/components/bms/gerar/imagens";
import { faltaSqlDoPercurso } from "@/components/bms/percurso/regrasPercurso";
import { CHAVE_BMS } from "@/hooks/bms/useOperacao";
import { supabase } from "@/integrations/supabase/client";
import { portalAberto } from "@/lib/bms/ligacaoPortal";
import type { Servico, TipoEdificio } from "@/lib/bms/tipos";
import { BUCKET_ENVIOS } from "@/lib/bms/tiposOperacao";

export interface ItemDoCliente { id: string; nome: string; tipo: "espaco" | "equipamento" | "posto"; area_m2: number | null; uso: string | null ; horario?: string | null }
export interface ImovelDoCliente {
  negocio_id: string; servicos: Servico[]; tipo: TipoEdificio | null; enviado_em: string | null; validado_em: string | null; falta: string | null;
  /** Falta enquanto o cliente ainda não disse que imóvel é. */
  edificio: { id: string; nome: string; morada: string | null } | null;
  imagens: number; ativos: ItemDoCliente[]; /** A base já recebe postos de front desk (migração 20270170600000). */ aceita_postos?: boolean;
}
interface Leitura { imoveis: ImovelDoCliente[]; negocio_id?: string }

async function pedir<T>(acao: string, dados: Record<string, unknown> = {}): Promise<T> {
  const p = portalAberto();
  if (!p) throw new Error("O portal fechou-se. Abra outra vez a ligação.");
  const { data, error } = await p.levantamento(acao, dados);
  if (error) throw error;
  return data as T;
}
const CHAVE = [CHAVE_BMS, "levantamento-cliente"];

/** O que o cliente ainda tem para mostrar. Vazio para a equipa e enquanto a base não tiver as duas vias. */
export function useLevantamentoDoCliente() {
  return useQuery({
    queryKey: CHAVE, enabled: !!portalAberto(),
    queryFn: async (): Promise<ImovelDoCliente[]> => {
      try { return (await pedir<Leitura>("ver")).imoveis; } catch (e) { if (faltaSqlDoPercurso(e)) return []; throw e; }
    },
  });
}

/** Uma ação do cliente. A base devolve logo tudo como ficou. */
export function useAgirNoLevantamento() {
  const qc = useQueryClient();
  return useMutation<Leitura, unknown, { acao: "imovel" | "tirar_imovel" | "lista" | "tirar" | "enviar"; dados: Record<string, unknown> }>({
    mutationFn: ({ acao, dados }) => pedir<Leitura>(acao, dados),
    onSuccess: (r) => { qc.setQueryData(CHAVE, r.imoveis); void qc.invalidateQueries({ queryKey: [CHAVE_BMS], predicate: (q) => q.queryKey[1] !== CHAVE[1] }); },
  });
}

const ficheiro = (base64: string): Blob => { const b = atob(base64), v = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) v[i] = b.charCodeAt(i); return new Blob([v], { type: "image/jpeg" }); };
const AO_MESMO_TEMPO = 3;
async function insistir<T>(fazer: () => Promise<T>, vezes = 3): Promise<T> {
  for (let v = 1; ; v++) { try { return await fazer(); } catch (e) { if (v >= vezes) throw e; await new Promise((k) => setTimeout(k, v * 1000)); } }
}

/** Envia as imagens já preparadas e devolve as que não chegaram, para se tentar só com essas. */
export function useEnviarImagens() {
  const qc = useQueryClient();
  return useMutation<{ porChegar: ImagemPronta[] }, unknown, { negocioId: string; imagens: readonly ImagemPronta[]; aoAndar: (feitas: number, total: number) => void }>({
    mutationFn: async ({ negocioId, imagens, aoAndar }) => {
      const { envios } = await pedir<{ envios: { id: string; origem: Origem; caminho: string }[] }>("envios", { negocio_id: negocioId, origens: imagens.map((i) => i.origem) });
      // a base não promete a ordem: cada imagem fica com um lugar da mesma origem
      const livres = [...envios], pares = imagens.map((imagem) => { const i = livres.findIndex((e) => e.origem === imagem.origem); return { imagem, envio: livres.splice(i, 1)[0]! }; });
      const ids: string[] = [], porChegar: ImagemPronta[] = [], fila = [...pares];
      let feitas = 0;
      await Promise.all(Array.from({ length: AO_MESMO_TEMPO }, async () => {
        for (let p = fila.shift(); p; p = fila.shift()) {
          const { error } = await supabase.storage.from(BUCKET_ENVIOS).upload(p.envio.caminho, ficheiro(p.imagem.dados), { contentType: "image/jpeg", upsert: false });
          if (error) { console.warn("[levantamento] uma imagem não subiu", error.message); porChegar.push(p.imagem); } else ids.push(p.envio.id);
          aoAndar(++feitas, pares.length);
        }
      }));
      if (ids.length) {
        // as imagens já subiram: uma falha de rede só na confirmação não pode obrigar a mandá-las todas outra vez
        const r = await insistir(() => pedir<Leitura & { chegaram: number }>("envios_feitos", { negocio_id: negocioId, ids }));
        qc.setQueryData(CHAVE, r.imoveis);
        if (r.chegaram < ids.length) { console.warn("[levantamento] a base não encontrou todas as imagens", r.chegaram, ids.length); throw new Error("Algumas imagens não chegaram. Tente outra vez."); }
      }
      return { porChegar };
    },
  });
}
