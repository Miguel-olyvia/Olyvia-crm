// BMG-Services (fase 1): a página do módulo Edifícios (/edificios/*), carregada à parte (lazyPagina em App.tsx). O ecrã vem da
// rota: a Carteira, as Ocorrências ou a ficha de um edifício. A guarda do módulo (bmg_edificios) e as permissões bmg.* ficam na
// rota; aqui só o ecrã. A classe `bmg-mod` liga o «tema v2» do protótipo (styles/tema-bmg.css) só dentro do módulo.
import { CarteiraEdificios } from "@/components/bmg/carteira/CarteiraEdificios";
import { FichaEdificio } from "@/components/bmg/edificio/FichaEdificio";
import { OcorrenciasPagina } from "@/components/bmg/ocorrencias/OcorrenciasPagina";

export type EcraEdificios = "carteira" | "ocorrencias" | "ficha";

export default function Edificios({ ecra }: { ecra: EcraEdificios }) {
  return (
    <div className="bmg-mod bmg-entra">
      {ecra === "ocorrencias" ? <OcorrenciasPagina /> : ecra === "ficha" ? <FichaEdificio /> : <CarteiraEdificios />}
    </div>
  );
}
