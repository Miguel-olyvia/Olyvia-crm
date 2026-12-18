// BMG-Services (18/12): a validação nos outros ecrãs, com o rpcBmg simulado: a ficha do edifício (último registo no separador
// Manutenção e o painel com o histórico, Validar com a permissão e sem ela), a ocorrência «Em verificação» (lista e botões da ficha),
// o Portal do cliente («Em verificação»), as Equipas (resumo ✓/⏳/↺ por pessoa) e os selos/ícones.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import type { ReactNode } from "react";

const estado = vi.hoisted(() => ({ rpc: vi.fn(), toast: vi.fn(), perms: ["bmg.tarefas.validar"] as string[] }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { storage: { from: () => ({ createSignedUrls: async (l: string[]) => ({ data: l.map((p) => ({ path: p, signedUrl: `https://assinado/${p}` })), error: null }) }) } },
}));
vi.mock("@/contexts/CompanyContext", () => ({ useCompany: () => ({ activeCompany: { id: "o0", name: "BMGest" }, companies: [], isLoading: false }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ loading: false, hasPermission: (p: string) => estado.perms.includes(p) }) }));
vi.mock("@/hooks/use-toast", () => ({ toast: estado.toast, useToast: () => ({ toast: estado.toast }) }));
vi.mock("@/hooks/bmg/rpcBmg", async (orig) => ({ ...(await orig<typeof import("@/hooks/bmg/rpcBmg")>()), rpcBmg: estado.rpc }));

import { ErroBmg } from "@/hooks/bmg/rpcBmg";
import type { OcorrenciaResumo } from "@/hooks/bmg/tipos";
import type { BlocoAgendaF4 } from "@/hooks/bmg/tiposF4";
import { SeparadorManutencao } from "../edificio/SeparadorManutencao";
import { ListaOcorrencias } from "../ocorrencias/ListaOcorrencias";
import { textoEstadoPortal } from "../portal/VistaPortal";
import { validacoesPessoa } from "../equipas/regrasDistribuicao";
import { ResumoValidacao } from "../equipas/pecasServico";
import { AcoesValidacaoOcorrencia } from "./AcoesValidacaoOcorrencia";
import { IconeValidacao, SeloValidacao, emVerificacao } from "./SeloValidacao";
import { textoUltimoRegisto } from "./PainelRegisto";

let respostas: Record<string, (p: Record<string, unknown>) => unknown>;
const comProvedores = (ui: ReactNode) => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(<QueryClientProvider client={qc}><MemoryRouter><div className="bmg-mod">{ui}</div></MemoryRouter></QueryClientProvider>);
};

beforeEach(() => {
  estado.perms = ["bmg.tarefas.validar"];
  respostas = {
    bmg_ler_historico_registos: () => [
      { registo_id: "rg2", pessoa_nome: "Bruno Lopes", feita_em: "2026-12-18T10:30:00Z", dia: "2026-12-18", nota: "Cabos lubrificados.", fotos: ["area-tecnico/o2/p2/x.jpg"],
        resultado: "ok", validacao: "por_validar", validado_por_nome: null, validado_em: null, motivo_correcao: null },
      { registo_id: "rg1", pessoa_nome: "Bruno Lopes", feita_em: "2026-11-18T10:30:00Z", dia: "2026-11-18", nota: null, fotos: [],
        resultado: "ok", validacao: "validada", validado_por_nome: "Rita Gomes", validado_em: "2026-11-19T09:00:00Z", motivo_correcao: null },
    ],
    bmg_validar_tarefa: () => null,
  };
  estado.rpc.mockReset();
  estado.rpc.mockImplementation(async (nome: string, p: Record<string, unknown>) => {
    const r = respostas[nome];
    if (!r) throw new ErroBmg({ code: "PGRST202", message: `Could not find the function ${nome}` });
    return r(p);
  });
  estado.toast.mockReset();
});
afterEach(cleanup);

const eq = {
  id: "eq1", organization_id: "o2", empresa: "BM24", espaco_id: null, espaco_nome: "Casa das máquinas", nome: "Elevador A", tipo: "elevador", marca: "Otis",
  ultima_revisao: "2026-12-18", proxima_revisao: "2027-01-18", estado: "operacional", tecnico_pessoa_id: null, tecnico_nome: "Bruno Lopes", visitas_ano: 12,
  subcontratado: false, custo_visita: null, notas: null, pode_editar: false,
  ultimo_registo: { registo_id: "rg2", pessoa_nome: "Bruno Lopes", feita_em: "2026-12-18T10:30:00Z", validacao: "por_validar", fotos_n: 1 },
};
const ficha = {
  edificio: { id: "e1", nome: "República 50" }, empresas: [], espacos: [], equipamentos: [eq], inspecoes: [],
  permissoes: { editar_manutencao: false, orgs_editar_manutencao: [], ver_custos: false },
};

describe("ficha do edifício: o último registo e o painel", () => {
  it("o equipamento diz quem fez e o estado; o painel mostra o registo, o histórico e valida", async () => {
    comProvedores(<SeparadorManutencao ficha={ficha as never} verCustos={false} />);
    const linhas = screen.getAllByTestId("bmg-ultimo-registo");
    expect(linhas.length).toBeGreaterThan(0);
    expect(linhas[0]!.textContent).toContain("Feita 18/12 por Bruno Lopes");
    expect(linhas[0]!.textContent).toContain("Por validar");
    fireEvent.click(linhas[0]!);
    const painel = await screen.findByRole("dialog");
    await waitFor(() => expect(estado.rpc).toHaveBeenCalledWith("bmg_ler_historico_registos", { p_tipo: "equipamento", p_ref: "eq1", p_limite: 20 }));
    expect(await within(painel).findByText("Cabos lubrificados.")).toBeTruthy();
    expect(within(painel).getByRole("heading", { name: "Histórico" })).toBeTruthy();
    expect(within(painel).getByText("Validada")).toBeTruthy();
    fireEvent.click(within(painel).getByRole("button", { name: "Validar" }));
    await waitFor(() => expect(estado.rpc).toHaveBeenCalledWith("bmg_validar_tarefa", { p_tipo: "revisao", p_id: "rg2" }));
    // otimista: o selo do último registo passa a «Validada» e os botões saem
    await waitFor(() => expect(within(painel).queryByRole("button", { name: "Validar" })).toBeNull());
    // o selo do último, a linha «Validada» por baixo dele e o selo do registo anterior
    expect(within(painel).getAllByText("Validada").length).toBe(3);
  });

  it("sem bmg.tarefas.validar: vê o registo, sem Validar nem Pedir correção", async () => {
    estado.perms = [];
    comProvedores(<SeparadorManutencao ficha={ficha as never} verCustos={false} />);
    fireEvent.click(screen.getAllByTestId("bmg-ultimo-registo")[0]!);
    const painel = await screen.findByRole("dialog");
    expect(await within(painel).findByText("Cabos lubrificados.")).toBeTruthy();
    expect(within(painel).queryByRole("button", { name: "Validar" })).toBeNull();
    expect(within(painel).queryByRole("button", { name: "Pedir correção" })).toBeNull();
  });

  it("sem último registo, nada; o texto curto", () => {
    expect(textoUltimoRegisto({ feita_em: "2026-12-18T10:30:00Z", pessoa_nome: "Ana Sá" })).toBe("Feita 18/12 por Ana Sá");
    expect(textoUltimoRegisto({ feita_em: null, pessoa_nome: null })).toBe("Feita");
    comProvedores(<SeparadorManutencao ficha={{ ...ficha, equipamentos: [{ ...eq, ultimo_registo: null }] } as never} verCustos={false} />);
    expect(screen.queryByTestId("bmg-ultimo-registo")).toBeNull();
  });
});

const oc = (o: Partial<OcorrenciaResumo>): OcorrenciaResumo => ({
  id: "oc1", numero: "OC-7", edificio_id: "e1", edificio_nome: "República 50", organization_id: "o2", empresa: "BM24", espaco_id: null, espaco_nome: null,
  equipamento_id: null, equipamento_nome: null, titulo: "Luz da garagem", descricao: null, tipo: "pedido", prioridade: "media", estado: "resolvida",
  origem: "equipa", responsavel_pessoa_id: "p2", responsavel_nome: "Bruno Lopes", criada_em: "2026-12-17T10:00:00Z", resolvida_em: "2026-12-18T10:00:00Z",
  sla_horas: null, sla_limite: null, fora_contrato: false, orcamento_extra: null, estimativa: null, material_n: 0, pode_editar: true, pode_executar: true,
  pode_aprovar: false, reportado_por_nome: null, reportado_por_fracao: null, reportado_por_contacto: null, detetada_em: null, categoria: null,
  afeta_residentes: false, risco_seguranca: false, edificio_parado: false, acesso: null, acesso_notas: null, fotos_n: 0, validacao: "por_validar", ...o,
});

describe("ocorrência «Em verificação»", () => {
  it("só a resolvida por validar está em verificação", () => {
    expect(emVerificacao(oc({}))).toBe(true);
    expect(emVerificacao(oc({ validacao: "validada" }))).toBe(false);
    expect(emVerificacao(oc({ estado: "em_curso" }))).toBe(false);
    expect(emVerificacao(oc({ validacao: undefined }))).toBe(false);
  });

  it("na lista: o selo ao lado do estado", () => {
    comProvedores(<ListaOcorrencias itens={[oc({}), oc({ id: "oc2", titulo: "Porta", validacao: "validada" })]} aoAbrir={() => {}} />);
    const linhas = screen.getAllByTestId("bmg-linha-ocorrencia");
    expect(within(linhas[0]!).getByText("Em verificação")).toBeTruthy();
    expect(within(linhas[1]!).queryByText("Em verificação")).toBeNull();
  });

  it("na ficha: Validar e Pedir correção só com a permissão; Validar chama a RPC com o tipo ocorrência", async () => {
    comProvedores(<AcoesValidacaoOcorrencia o={oc({})} />);
    fireEvent.click(screen.getByRole("button", { name: "Validar" }));
    await waitFor(() => expect(estado.rpc).toHaveBeenCalledWith("bmg_validar_tarefa", { p_tipo: "ocorrencia", p_id: "oc1" }));
    expect(screen.queryByRole("button", { name: "Validar" })).toBeNull();
    cleanup();
    comProvedores(<AcoesValidacaoOcorrencia o={oc({})} />);
    fireEvent.click(screen.getByRole("button", { name: "Pedir correção" }));
    const dlg = await screen.findByRole("dialog");
    fireEvent.change(within(dlg).getByRole("textbox"), { target: { value: "A luz continua a piscar." } });
    fireEvent.click(within(dlg).getByRole("button", { name: "Pedir correção" }));
    await waitFor(() => expect(estado.rpc).toHaveBeenCalledWith("bmg_pedir_correcao", { p_tipo: "ocorrencia", p_id: "oc1", p_motivo: "A luz continua a piscar." }));
    cleanup();
    estado.perms = [];
    comProvedores(<AcoesValidacaoOcorrencia o={oc({})} />);
    expect(screen.queryByRole("button", { name: "Validar" })).toBeNull();
    cleanup();
    estado.perms = ["bmg.tarefas.validar"];
    comProvedores(<AcoesValidacaoOcorrencia o={oc({ validacao: "validada" })} />);
    expect(screen.queryByRole("button", { name: "Validar" })).toBeNull();
  });
});

describe("portal, equipas e selos", () => {
  it("Portal do cliente: «em_verificacao» lê-se «Em verificação»; os outros estados ficam com o texto do servidor", () => {
    expect(textoEstadoPortal({ estado: "em_verificacao", estado_cliente: "Resolvida" })).toBe("Em verificação");
    expect(textoEstadoPortal({ estado: "em_curso", estado_cliente: "Em tratamento" })).toBe("Em tratamento");
  });

  it("Equipas: conta os blocos feitos da pessoa por estado de validação («corrigir» = a corrigir)", () => {
    const b = (pessoa: string, validacao: BlocoAgendaF4["validacao"]) => ({ pessoa_id: pessoa, validacao });
    const v = validacoesPessoa([b("p1", "validada"), b("p1", "por_validar"), b("p1", "por_validar"), b("p1", "corrigir"), b("p2", "validada"), b("p1", null)], "p1");
    expect(v).toEqual({ por_validar: 2, validada: 1, correcao: 1 });
    render(<ResumoValidacao v={v} />);
    expect(screen.getByTestId("bmg-resumo-validacao").getAttribute("aria-label")).toBe("Tarefas feitas esta semana: 1 validada, 2 por validar, 1 a corrigir");
    cleanup();
    const { container } = render(<ResumoValidacao v={{ por_validar: 0, validada: 0, correcao: 0 }} />);
    expect(container.innerHTML).toBe("");
  });

  it("selos e ícones dizem o estado por palavras", () => {
    render(<><SeloValidacao v="corrigir" /><IconeValidacao v="por_validar" /><IconeValidacao v="validada" /><SeloValidacao v={null} /></>);
    expect(screen.getByText("A corrigir")).toBeTruthy();
    expect(screen.getByRole("img", { name: "Por validar" })).toBeTruthy();
    expect(screen.getByRole("img", { name: "Validada" })).toBeTruthy();
  });
});
