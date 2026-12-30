// Os passos de uma rotina, para quem gere. Valem para as rotinas iguais feitas por várias pessoas («1 de 2» e «2 de 2»).
import { useRef, useState } from "react";
import { ListChecks } from "lucide-react";
import { useGravarPassos, usePassosDasRotinas } from "@/hooks/bms/usePassosBms";
import { useRotinasDoEdificio } from "@/hooks/bms/useServicoEdificioBms";
import type { Rotina } from "@/lib/bms/tiposOperacao";
import { JanelaForm } from "../contratos/JanelaForm";
import { hoje } from "../contratos/regrasContratos";
import { rotinasIguais, semNumero } from "../edificio/regrasServicoEdificio";
import { useGravarJanela } from "../fornecedores/pecasFornecedor";
import { BotaoSecundario } from "../pecas";
import { EditorPassos } from "./EditorPassos";
import { erroPassos, lerPassos, novoPasso, type Passo } from "./regrasPassos";

export function JanelaPassos({ rotinas, passos, fechar, voltar }: { /** A primeira é a que se está a ver. */ rotinas: readonly Rotina[]; passos: readonly Passo[]; fechar: () => void; voltar?: () => void }) {
  const [l, setL] = useState<Passo[]>(() => (passos.length ? [...passos] : [novoPasso([])])), aCaminho = useRef(0), gravarPassos = useGravarPassos(), { erro, aGravar, gravar } = useGravarJanela(fechar), r = rotinas[0]!;
  return (
    <JanelaForm larga etiqueta={semNumero(r.nome)} titulo="Os passos" descricao={`O técnico vê isto na tarefa e marca cada um.${rotinas.length > 1 ? ` Vale para as ${rotinas.length} pessoas.` : ""} O que já começou não muda.`} erro={erro} aGravar={aGravar} fechar={fechar} voltar={voltar}
      aoSubmeter={() => gravar(aCaminho.current ? "Espere que a foto acabe de carregar." : erroPassos(l), () => gravarPassos.mutateAsync({ rotinas: rotinas.map((x) => x.id), passos: lerPassos(l), base: r.passos_id ?? null }))}>
      <EditorPassos passos={l} mudar={setL} edificioId={r.edificio_id} aoOcupar={(d) => { aCaminho.current += d; }} />
    </JanelaForm>
  );
}

/** O botão dentro da janela da rotina. Não aparece numa base sem o SQL dos passos. */
export function BotaoPassos({ rotina }: { rotina: Rotina }) {
  const todas = useRotinasDoEdificio(rotina.edificio_id), [aberta, setAberta] = useState(false), atual = todas.data?.find((x) => x.id === rotina.id) ?? rotina, p = usePassosDasRotinas([atual]);
  if (!p.ligado) return null;
  const passos = p.de(atual);
  return (
    <>
      <BotaoSecundario type="button" className="w-full" disabled={p.aLer || !!p.erro || todas.isLoading} onClick={() => setAberta(true)}><ListChecks className="h-5 w-5" aria-hidden="true" />{p.erro ? "Não foi possível ler os passos" : passos.length ? `Passos (${passos.length})` : "Escrever os passos"}</BotaoSecundario>
      {aberta ? <JanelaPassos rotinas={rotinasIguais(todas.data ?? [], atual, hoje())} passos={passos} fechar={() => setAberta(false)} voltar={() => setAberta(false)} /> : null}
    </>
  );
}
