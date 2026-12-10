/**
 * Ler com IA o PDF do contrato que se acabou de anexar no separador Contratos, para pre-preencher o cartao «Novo contrato».
 * Wrapper de `@/lib/hr/lerContratoPdf` (a chamada a Edge `hr-ler-contrato`); o que chega da rede passa aqui pela validacao do
 * formulario (`camposDoPdfSeguros`), por isso o ecra so recebe valores que os selects aceitam. Nada se grava.
 *
 * Duas leituras seguidas: so a ULTIMA conta. Uma resposta mais antiga que chegue depois devolve `null` (quem chama ignora-a),
 * e o «a ler» so se apaga quando acaba a ultima.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { lerContratoPdf, type CodigoErroLeituraPdf } from "@/lib/hr/lerContratoPdf";
import {
  avisosDoPdfSeguros,
  camposDoPdfSeguros,
  type CamposContratoLidos,
} from "@/components/rh-exemplo/contrato/preencherDoPdf";

export type { CodigoErroLeituraPdf } from "@/lib/hr/lerContratoPdf";

export type LeituraContratoPdf =
  | { ok: true; campos: CamposContratoLidos; avisos: string[] }
  | { ok: false; codigo: CodigoErroLeituraPdf };

export function useLerContratoPdf() {
  const [aLer, setALer] = useState(false);
  const [erro, setErro] = useState<CodigoErroLeituraPdf | null>(null);
  const montado = useRef(true);
  const ultimoPedido = useRef(0);
  useEffect(() => {
    montado.current = true;
    return () => {
      montado.current = false;
    };
  }, []);

  const ler = useCallback(
    async (args: { organizationId: string; pessoaId: string; ficheiro: File }): Promise<LeituraContratoPdf | null> => {
      const pedido = ++ultimoPedido.current;
      setALer(true);
      setErro(null);
      try {
        const r = await lerContratoPdf(args);
        if (pedido !== ultimoPedido.current) return null;
        if ("codigo" in r) {
          if (montado.current) setErro(r.codigo);
          return r;
        }
        return { ok: true, campos: camposDoPdfSeguros(r.campos), avisos: avisosDoPdfSeguros(r.avisos) };
      } finally {
        if (montado.current && pedido === ultimoPedido.current) setALer(false);
      }
    },
    [],
  );

  return { aLer, erro, ler };
}
