// BMLar Beta (16/12/2026): os ecrãs da estrutura da especificação «Grupo BMG 4 empresas» (/bmg/*), carregados à parte (lazyPagina em
// App.tsx). A guarda do módulo (GuardaModuloBmg: bmg_crm, bmg_tecnicos, bmg_overview, bmg_edificios_trabalho) fica na rota; aqui só o ecrã.
// 18/12: a operação (secções 8 a 11): Pedidos, Tarefas com «Atribuir técnico», Agenda, Pulse do técnico e Overview.
import { FichaCliente, ListaClientes } from "@/components/bms/Clientes";
import { FichaEdificio } from "@/components/bms/FichaEdificio";
import { Pipeline } from "@/components/bms/Pipeline";
import { PaginaCobrancas } from "@/components/bms/cobrancas/PaginaCobrancas";
import { PaginaFornecedores } from "@/components/bms/fornecedores/PaginaFornecedores";
import { PaginaGestao } from "@/components/bms/gestao/PaginaGestao";
import { PaginaHoje } from "@/components/bms/hoje/PaginaHoje";
import { ClientesDaEmpresa } from "@/components/bms/clientes/ClientesDaEmpresa";
import { Tecnicos } from "@/components/bms/Tecnicos";
import { PaginaPedidos } from "@/components/bms/pedidos";
import { PaginaTarefas } from "@/components/bms/tarefas/PaginaTarefas";
import { PaginaAgenda } from "@/components/bms/agenda/PaginaAgenda";
import { PaginaOverview, PaginaPulse } from "@/components/bms/pulse";
import { PaginaCatalogo } from "@/components/bms/catalogo/PaginaCatalogo";
import { PaginaProdutos } from "@/components/bms/produtos/PaginaProdutos";
import { PaginaPremios } from "@/components/bms/premios/PaginaPremios";
import { PaginaColdCalls } from "@/components/bms/coldcalls/PaginaColdCalls";
import { PaginaPonto } from "@/components/bms/ponto/PaginaPonto";
import { PaginaPortalCliente } from "@/components/bms/portal";
import { useParams } from "react-router-dom";

export type EcraBms =
  | "hoje" | "pipeline" | "cobrancas" | "clientes" | "cliente" | "edificio" | "edificios" | "tecnicos" | "fornecedores"
  | "pedidos" | "tarefas" | "agenda" | "ponto" | "pulse" | "overview" | "portal" | "gestao" | "produtos" | "catalogo" | "premios" | "coldcalls";

/** 18/12: o portal do cliente em pré-visualização (secção 13): a equipa da BMG Services abre-o «como o cliente» a partir da ficha. */
function PortalDoCliente() {
  const { clienteId } = useParams<{ clienteId: string }>();
  return clienteId ? <PaginaPortalCliente clienteId={clienteId} /> : null;
}

export default function Bms({ ecra }: { ecra: EcraBms }) {
  return (
    <div className="bms-pagina w-full min-w-0">
      {ecra === "hoje" ? <PaginaHoje />
        : ecra === "pipeline" ? <Pipeline />
        : ecra === "cobrancas" ? <PaginaCobrancas />
        : ecra === "clientes" ? <ListaClientes />
        : ecra === "cliente" ? <FichaCliente />
        : ecra === "edificio" ? <FichaEdificio />
        : ecra === "edificios" ? <ClientesDaEmpresa />
        : ecra === "fornecedores" ? <PaginaFornecedores />
        : ecra === "pedidos" ? <PaginaPedidos />
        : ecra === "tarefas" ? <PaginaTarefas />
        : ecra === "agenda" ? <PaginaAgenda />
        : ecra === "ponto" ? <PaginaPonto />
        : ecra === "premios" ? <PaginaPremios />
        : ecra === "coldcalls" ? <PaginaColdCalls />
        : ecra === "pulse" ? <PaginaPulse />
        : ecra === "overview" ? <PaginaOverview />
        : ecra === "gestao" ? <PaginaGestao />
        : ecra === "produtos" ? <PaginaProdutos />
        : ecra === "catalogo" ? <PaginaCatalogo />
        : ecra === "portal" ? <PortalDoCliente />
        : <Tecnicos />}
    </div>
  );
}
