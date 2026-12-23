// O 3D do edifício feito pelo Claude a partir de imagens (função bmg-edificio-3d). Nada se grava ao gerar: a pessoa vê primeiro.
// Guardar é a gravação de sempre da planta (useGravarPlanta) e, à parte, os equipamentos que ela escolheu juntar.
import { useMutation } from "@tanstack/react-query";
import { ativoDoVisto, montarEdificio, type EdificioGerado, type EquipamentoVisto } from "@/components/bms/gerar/regrasGerado";
import { dbBms, lerBms, useEscreverBms } from "@/hooks/bms/useOperacao";
import type { SalaAMeio } from "@/components/bms/gerar/regrasDetalhe";
import { pedirDesenho, type PedidoDesenho } from "@/hooks/bms/pedirEdificio3d";

/** O que já se pode ver enquanto o desenho não acaba. */
export interface Previa { feito: EdificioGerado & { medidas: string }; salas: SalaAMeio[] }
export type PedidoGerar = Omit<PedidoDesenho, "aoVer"> & { aoMostrar?: (p: Previa) => void };

export function useGerarEdificio() {
  return useMutation<EdificioGerado & { resumo: string; medidas: string; /** Imagens que não seguiram porque a função publicada ainda é a antiga. */ cortadas: number }, Error, PedidoGerar>({
    mutationFn: async ({ aoMostrar, ...pedidoSo }) => {
      const pedido: PedidoDesenho = { ...pedidoSo, aoVer: ({ lido, salas }) => {
        // é só para se ir vendo: se não se conseguir montar a meio, o desenho segue e mostra-se no fim
        try { const f = montarEdificio(lido); if (f) aoMostrar?.({ feito: { ...f, medidas: lido.medidas }, salas }); } catch (e) { console.warn("[edificio 3d] não se conseguiu mostrar a meio", e); }
      } };
      const { lido, cortadas } = await pedirDesenho(pedido), feito = montarEdificio(lido);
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
