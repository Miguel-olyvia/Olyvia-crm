// BMLar Beta (16/12/2026): os ecrãs da estrutura da especificação «Grupo BMG 4 empresas» (/bmg/*), carregados à parte (lazyPagina em
// App.tsx). A guarda do módulo (GuardaModuloBmg: bmg_crm, bmg_tecnicos, bmg_overview, bmg_edificios_trabalho) fica na rota; aqui só o ecrã.
// 18/12: a operação (secções 8 a 11): Pedidos, Tarefas com «Atribuir técnico», Agenda, Pulse do técnico e Overview.
import { FichaCliente, ListaClientes } from "@/components/bms/Clientes";
import { FichaEdificio } from "@/components/bms/FichaEdificio";
import { Pipeline } from "@/components/bms/Pipeline";
import { EdificiosOndeTrabalham, Tecnicos } from "@/components/bms/Tecnicos";
import { PaginaPedidos } from "@/components/bms/pedidos";
import { PaginaTarefas } from "@/components/bms/tarefas/PaginaTarefas";
import { PaginaAgenda } from "@/components/bms/agenda/PaginaAgenda";
import { PaginaOverview, PaginaPulse } from "@/components/bms/pulse";

export type EcraBms =
  | "pipeline" | "clientes" | "cliente" | "edificio" | "edificios" | "tecnicos"
  | "pedidos" | "tarefas" | "agenda" | "pulse" | "overview";

export default function Bms({ ecra }: { ecra: EcraBms }) {
  return (
    <div className="bms-pagina w-full min-w-0">
      {ecra === "pipeline" ? <Pipeline />
        : ecra === "clientes" ? <ListaClientes />
        : ecra === "cliente" ? <FichaCliente />
        : ecra === "edificio" ? <FichaEdificio />
        : ecra === "edificios" ? <EdificiosOndeTrabalham />
        : ecra === "pedidos" ? <PaginaPedidos />
        : ecra === "tarefas" ? <PaginaTarefas />
        : ecra === "agenda" ? <PaginaAgenda />
        : ecra === "pulse" ? <PaginaPulse />
        : ecra === "overview" ? <PaginaOverview />
        : <Tecnicos />}
    </div>
  );
}
