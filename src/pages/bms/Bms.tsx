// BMLar Beta (16/12/2026): os ecrãs da estrutura da especificação «Grupo BMG 4 empresas» (/bmg/*), carregados à parte (lazyPagina em
// App.tsx). A guarda do módulo (GuardaModuloBmg: bmg_crm, bmg_tecnicos, bmg_edificios_trabalho) fica na rota; aqui só o ecrã.
import { FichaCliente, ListaClientes } from "@/components/bms/Clientes";
import { FichaEdificio } from "@/components/bms/FichaEdificio";
import { Pipeline } from "@/components/bms/Pipeline";
import { EdificiosOndeTrabalham, Tecnicos } from "@/components/bms/Tecnicos";

export type EcraBms = "pipeline" | "clientes" | "cliente" | "edificio" | "edificios" | "tecnicos";

export default function Bms({ ecra }: { ecra: EcraBms }) {
  return (
    <div className="bms-pagina w-full min-w-0">
      {ecra === "pipeline" ? <Pipeline />
        : ecra === "clientes" ? <ListaClientes />
        : ecra === "cliente" ? <FichaCliente />
        : ecra === "edificio" ? <FichaEdificio />
        : ecra === "edificios" ? <EdificiosOndeTrabalham />
        : <Tecnicos />}
    </div>
  );
}
