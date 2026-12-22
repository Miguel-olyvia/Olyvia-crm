// O 3D do edifício feito pelo Claude a partir de imagens (função bmg-edificio-3d). Nada se grava ao gerar: a pessoa vê primeiro.
// Guardar é a gravação de sempre da planta (useGravarPlanta) e, à parte, os equipamentos que ela escolheu juntar.
import { useMutation } from "@tanstack/react-query";
import type { ImagemPronta } from "@/components/bms/gerar/imagens";
import { escolherParaDesenho } from "@/components/bms/percurso/regrasVias";
import { ativoDoVisto, lerResposta, montarEdificio, type EdificioGerado, type EquipamentoVisto } from "@/components/bms/gerar/regrasGerado";
import { dbBms, lerBms, useEscreverBms } from "@/hooks/bms/useOperacao";
import { supabase } from "@/integrations/supabase/client";

/** O que a função aceitava antes de 22/12/2026. */
const MAX_ANTES = 20;
const pedir = (edificioId: string, imagens: readonly ImagemPronta[], notas: string) => supabase.functions.invoke("bmg-edificio-3d", { body: { edificio_id: edificioId, imagens, notas } });
type ErroFuncao = { name?: string; context?: { status?: number; json?: () => Promise<{ error?: unknown }> } };

export function useGerarEdificio() {
  return useMutation<EdificioGerado & { resumo: string; medidas: string; /** Imagens que não seguiram porque a função publicada ainda é a antiga. */ cortadas: number }, Error, { edificioId: string; imagens: ImagemPronta[]; notas: string }>({
    mutationFn: async ({ edificioId, imagens, notas }) => {
      let { data, error } = await pedir(edificioId, imagens, notas), cortadas = 0;
      // a função antiga recusa mais de 20 antes de gastar seja o que for: vai outra vez só com as que ela aceita
      if ((error as ErroFuncao | null)?.context?.status === 400 && imagens.length > MAX_ANTES) {
        console.warn("[edificio 3d] a função publicada ainda é a antiga: seguem só", MAX_ANTES, "imagens");
        const menos = escolherParaDesenho(imagens, MAX_ANTES);
        cortadas = imagens.length - menos.length;
        ({ data, error } = await pedir(edificioId, menos, notas));
      }
      if (error) {
        const { name, context } = error as ErroFuncao, status = context?.status;
        let texto: unknown;
        try { texto = (await context?.json?.())?.error; } catch (e) { console.warn("[edificio 3d] resposta sem JSON", status, e); }
        console.warn("[edificio 3d] a função respondeu com erro", name, status);
        // a função ainda não está publicada: o Supabase responde 404 sem o nosso texto, ou o pedido nem passa (CORS)
        if (status === 404 && typeof texto !== "string") throw new Error("O gerador ainda não está ligado nesta base: falta publicar a função bmg-edificio-3d.");
        if (typeof texto === "string" && texto) throw new Error(texto);
        if (status === 504 || status === 546) throw new Error("Demorou demais. Tenta outra vez com menos imagens.");
        if (name === "FunctionsFetchError") throw new Error("Não foi possível chegar ao gerador. Vê a ligação à internet; se estiver boa, a função bmg-edificio-3d ainda não está publicada nesta base.");
        // a resposta começou e não chegou ao fim
        if (!status && name !== "FunctionsHttpError") throw new Error("A ligação caiu a meio do desenho. Tenta outra vez.");
        throw new Error(`Não foi possível criar o 3D${status ? ` (erro ${status})` : ""}. Tenta outra vez.`);
      }
      // depois de começar a responder, a função já só pode dizer o erro no texto
      const dito = (data as { error?: unknown } | null)?.error;
      if (typeof dito === "string" && dito) throw new Error(dito);
      const lido = lerResposta(data), feito = lido ? montarEdificio(lido) : null;
      if (!lido) throw new Error("O desenho veio num formato inesperado. Tenta outra vez.");
      if (!feito) throw new Error("Não se conseguiu desenhar nenhuma sala com estas imagens. Experimenta com uma fotografia por sala, ou com uma planta.");
      return { ...feito, resumo: lido.resumo, medidas: lido.medidas, cortadas };
    },
  });
}

/** Junta de uma vez os equipamentos escolhidos (ou ficam todos, ou nenhum). */
export function useJuntarVistos() {
  return useEscreverBms<{ edificioId: string; vistos: readonly (EquipamentoVisto & { id: string })[]; /** No levantamento de um negócio: ficam ligados a ele e só entram no contrato quando for pago. */ negocioId?: string }, number>(async ({ edificioId, vistos, negocioId }, org) => {
    const l = await lerBms<{ id: string }[]>(dbBms.from("bmg_beta_ativos").insert(vistos.map((v) => ({ id: v.id, ...ativoDoVisto(v), edificio_id: edificioId, organization_id: org, ...(negocioId ? { negocio_id: negocioId, incluido_contrato: false } : {}) }))).select("id"));
    return l.length;
  }, (n) => (n === 1 ? "1 equipamento junto" : `${n} equipamentos juntos`));
}
