// BMLar Beta: liga o modo «Construir» (Construtor.tsx) à base: parte da planta gravada (ou da automática, na primeira vez) e guarda
// em bmg_beta_plantas, com a posição dos ativos que mudaram de sítio. Carrega-se só quando a pessoa carrega em «Construir».
import { useMemo, useRef } from "react";
import { useGravarPlanta, type PlantaGravada } from "@/hooks/bms/usePlantaBms";
import { Construtor } from "./Construtor";
import { construcaoDaPlanta } from "./regrasConstrucao";
import { gerarPlanta, type AtivoPlanta } from "./regrasPlanta";

export interface ConstruirEdificioProps {
  edificioId: string;
  nomeEdificio: string;
  ativos: readonly AtivoPlanta[];
  /** A planta lida da base (o botão «Construir» só aparece depois de lida). */
  gravada: PlantaGravada;
  aoSair: () => void;
}

export default function ConstruirEdificio({ edificioId, nomeEdificio, ativos, gravada, aoSair }: ConstruirEdificioProps) {
  const gravar = useGravarPlanta();
  // a planta de partida e a versão fixam-se ao abrir: as releituras da base não mexem no que a pessoa está a construir
  const inicial = useRef(gravada?.construcao ?? null).current;
  const versao = useRef<number | null>(gravada?.versao ?? null);
  const partida = useMemo(() => inicial ?? construcaoDaPlanta(gerarPlanta(ativos), ativos), [inicial, ativos]);
  const partidaFixa = useRef(partida).current;
  const aviso = gravada?.semTabela
    ? "Nesta base ainda não se pode guardar a planta (falta correr o SQL do Construir). Pode experimentar à vontade."
    : gravada?.ilegivel ? "A planta gravada não se conseguiu ler. Ao guardar, fica esta no lugar dela."
    : gravada?.incompleta ? "Parte da planta gravada não se conseguiu ler. Ao guardar, fica só o que está à vista." : null;
  return (
    <Construtor
      nomeEdificio={nomeEdificio}
      ativos={ativos}
      inicial={partidaFixa}
      aviso={aviso}
      aGravar={gravar.isPending}
      semGuardar={!!gravada?.semTabela}
      aoGuardar={async (construcao, movidos) => {
        try {
          const r = await gravar.mutateAsync({ edificioId, construcao, versao: versao.current, movidos });
          versao.current = r.versao;
          return r.porMover.length === 0;
        } catch (e) {
          console.warn("[planta] a planta não ficou guardada:", e);
          return false; // o aviso com o porquê já apareceu (useEscreverBms)
        }
      }}
      aoSair={aoSair}
    />
  );
}
