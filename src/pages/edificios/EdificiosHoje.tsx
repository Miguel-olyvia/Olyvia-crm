// BMG-Services (18/12): a «Área do técnico» (/edificios/hoje), carregada à parte (lazyPagina em App.tsx) para o telemóvel do técnico
// não descarregar os ecrãs de gestão. A guarda do módulo (bmg_edificios) e a permissão bmg.tecnico.area ficam na rota.
import { AreaTecnico } from "@/components/bmg/tecnico/AreaTecnico";

export default function EdificiosHoje() {
  return (
    <div className="bmg-entra">
      <AreaTecnico />
    </div>
  );
}
