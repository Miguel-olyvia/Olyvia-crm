// BMG-Services (F2e, 16/12): o separador Diagnóstico no modelo estruturado (bmg_diag_*). Gravação automática campo a campo
// (só a chave alterada, por bmg_diag_editar), «Adicionar» a partir de uma sugestão (bmg_diag_adicionar com p_sugestao), o 5.º
// «vai para a proposta» recusado pelo servidor (BMG113) com o toast e o botão a voltar atrás, a cobertura por pacote, a
// pré-visualização do diapositivo 04, as respostas antigas só de leitura e, sem permissão, nada se edita.
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { PainelDiagnostico } from "./PainelDiagnostico";
import { GravacaoProvider } from "./autoGravar";
import { ErroBmg } from "@/hooks/bmg/rpcBmg";
import type { DetalheLead } from "@/hooks/bmg/tiposF2";
import type { DiagLido, ProblemaDiag } from "@/hooks/bmg/tiposDiag";

type Fn = Mock<(...a: unknown[]) => unknown>;
const rpc = vi.hoisted(() => ({ fn: null as unknown as Fn, toast: null as unknown as Fn }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/hooks/bmg/rpcBmg", async (original) => ({ ...(await original<typeof import("@/hooks/bmg/rpcBmg")>()), rpcBmg: (...a: unknown[]) => rpc.fn(...a) }));
vi.mock("@/hooks/use-toast", () => ({ toast: (...a: unknown[]) => rpc.toast(...a), useToast: () => ({ toasts: [] }) }));
vi.mock("@/contexts/CompanyContext", () => ({ useCompany: () => ({ activeCompany: { id: "o1", name: "BMGest" } }) }));

const P = (x: Partial<ProblemaDiag> & Pick<ProblemaDiag, "id" | "titulo">): ProblemaDiag => ({
  ordem: 1, area: "manutencao", gravidade: "alta", espaco_texto: null, espaco_linha_id: null, espaco_rotulo: null, prova_citacao: null, prova_foto_linha_id: null,
  prova_foto: null, servico: "S2", solucao: "Contrato de manutenção preventiva", resultado: "Avarias resolvidas em menos de 4 h", na_proposta: true, origem: "manual",
  origem_codigo: null, completo: true, falta: [], ...x,
});

function diag(x: Partial<DiagLido> = {}): DiagLido {
  const problemas = x.problemas ?? [
    P({ id: "p1", titulo: "Elevador parado sem resposta" }),
    P({ id: "p2", ordem: 2, titulo: "Átrio sujo ao fim do dia", area: "limpeza", gravidade: "media", servico: "S4", solucao: null, resultado: null, completo: false, falta: ["solução", "resultado"], na_proposta: false }),
  ];
  return {
    lead_id: "l1",
    problemas,
    estado: { n: problemas.length, completos: 1, na_proposta: 1, max_proposta: 4, pct: 50, ok: true, em_falta: ["«Átrio sujo ao fim do dia»: falta solução e resultado"] },
    sugestoes: [{ id: "s1", codigo: "p_portaria", titulo: "Portaria sem registo de visitas", area: "portaria", gravidade: "media", servico: "S4", solucao: "Concierge com registo", resultado: "100 % das visitas registadas", motivos: ["Nicho: Banca"] }],
    cobertura: {
      fonte: "metodo", escolhido: "Better",
      pacotes: [
        { nivel: "Good", nome: "Good", servicos: ["S1", "S3"], escolhido: false, sem_problema: [{ codigo: "S1", nome: "Facility Management" }, { codigo: "S3", nome: "Limpeza" }], fora_do_pacote: [{ id: "p1", titulo: "Elevador parado sem resposta", servico: "S2" }, { id: "p2", titulo: "Átrio sujo ao fim do dia", servico: "S4" }], coberto: false },
        { nivel: "Better", nome: "Better", servicos: ["S1", "S3", "S2"], escolhido: true, sem_problema: [{ codigo: "S1", nome: "Facility Management" }, { codigo: "S3", nome: "Limpeza" }], fora_do_pacote: [{ id: "p2", titulo: "Átrio sujo ao fim do dia", servico: "S4" }], coberto: false },
        { nivel: "Best", nome: "Best", servicos: ["S1", "S3", "S2", "S4"], escolhido: false, sem_problema: [{ codigo: "S1", nome: "Facility Management" }, { codigo: "S3", nome: "Limpeza" }], fora_do_pacote: [], coberto: false },
      ],
      sem_servico: [], avisos: [],
    },
    legado: null,
    biblioteca: { id: "b1", versao: 1, validado_em: "2026-12-16" },
    espacos: [{ id: "z1", rotulo: "Átrio" }],
    fotos: [],
    permissoes: { pode_editar: true, fechada: false },
    ...x,
  };
}

function detalhe(): DetalheLead {
  return {
    lead: {
      id: "l1", numero: "LD-2026-0003", organization_id: "o1", nome: "Torre Alfa", contacto_nome: "Ana", contacto_funcao: null, telefone: null, email: null,
      origem: "Site", direcao: "inbound", decisor_cargo: null, nicho: "Banca", modelo: "corporate", localizacao: "Av. da Liberdade 1", zona: null,
      lat: null, lng: null, pisos: 5, caves: 1, fracoes_por_piso: 2, estilo: "moderno", nivel: "Standard", servicos: ["S3", "S2"],
      etapa: "diagnostico", etapa_idx: 5, etapa_desde: "2026-12-01", coluna: "diagnostico", classificacao: "sql", motivo_classificacao: null,
      resultado: null, responsavel_pessoa_id: null, responsavel_nome: null, proxima_acao: null, r1_em: null, visita_em: "2026-12-10",
      notas: null, demo: true, created_at: "2026-12-01", updated_at: "2026-12-02",
    },
    qualificacao: { icp: [], sql: [], icp_estado: "ok", sql_estado: "ok", pode_agendar_visita: true },
    levantamento: {
      oper: { utilizadores: null, dias: null, wc: null, cestos: null, contentores: null, garagem_m2: null, alcatifa_m2: null, distancia_km: null },
      fm_reporting: null, conc: { postos: null, horas_dia: null, dias_semana: null, seguranca_noturna: null }, trans: { nivel: null, janelas: null, fronteira: null },
      zonas: [], fm_tarefas: [], sistemas: [], fotos: [], completude: { itens: [], pct: 100, em_falta: [] },
    },
    diagnostico: { problemas: "Elevador parado sem resposta", solucao: null, resultado: null, ok: true },
    orcamento: { margens: { Good: 38, Better: 38, Best: 38 }, pacote_escolhido: "Better", pacotes_ajuste: null, congelado: false, congelado_em: null, calculo: { disponivel: false, motivo: "sem_visita" } },
    proposta: null,
    fecho: { resultado: null, fechada_em: null, motivo: null, fase: null, concorrente: null, edificio_id: null, edificio_nome: null, arranque_em: null, avaliacao_em: null, contratos: [] },
    reativacoes: [],
    bloqueios_avancar: [],
    proxima_etapa: "orcamento",
    historico: [],
    permissoes: { pode_editar: true, pode_autorizar: false, ve_custos: false, orcamento_bloqueado: false },
  } as DetalheLead;
}

let dados: DiagLido;
const desenhar = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter>
      <GravacaoProvider>
        <div className="bmg-mod"><PainelDiagnostico d={detalhe()} irPara={vi.fn()} /></div>
      </GravacaoProvider>
    </MemoryRouter>
  </QueryClientProvider>,
);
const chamadas = (nome: string) => rpc.fn.mock.calls.filter((c) => c[0] === nome);

beforeEach(() => {
  dados = diag();
  rpc.toast = vi.fn<(...a: unknown[]) => unknown>();
  rpc.fn = vi.fn<(...a: unknown[]) => unknown>().mockImplementation(async (nome: unknown) => {
    if (nome === "bmg_diag_ler") return dados;
    if (nome === "bmg_diag_adicionar") return { problema: P({ id: "p3", titulo: "Portaria sem registo de visitas", servico: "S4" }), estado: dados.estado };
    return { problema: dados.problemas[0], estado: dados.estado };
  });
});
afterEach(cleanup);

describe("Diagnóstico estruturado da lead", () => {
  it("cabeçalho explica o fluxo e mostra o progresso; um cartão por problema", async () => {
    desenhar();
    await screen.findByTestId("bmg-diag");
    expect(screen.getByText("O que o cliente sente hoje", { selector: "b" })).toBeTruthy();
    expect(screen.getByTestId("bmg-diag-progresso").textContent).toMatch(/2 problemas · 2 ligados a serviços · 1 na proposta/);
    const lista = screen.getByRole("list", { name: "Problemas do diagnóstico" });
    expect(within(lista).getAllByRole("listitem").filter((li) => li.hasAttribute("data-problema"))).toHaveLength(2);
    expect(screen.getByTestId("bmg-diag").textContent).not.toMatch(/€|margem/i);
  });

  it("gravação automática: ao sair do campo grava só essa chave por bmg_diag_editar", async () => {
    desenhar();
    await screen.findByTestId("bmg-diag");
    const sol = screen.getAllByLabelText("Solução")[1] as HTMLTextAreaElement;
    fireEvent.change(sol, { target: { value: "Limpeza de manutenção às 18 h" } });
    fireEvent.blur(sol);
    await waitFor(() => expect(chamadas("bmg_diag_editar")).toHaveLength(1));
    expect(chamadas("bmg_diag_editar")[0]![1]).toEqual({ p_problema: "p2", p_dados: { solucao: "Limpeza de manutenção às 18 h" } });
    expect(rpc.toast).not.toHaveBeenCalled();
  });

  it("serviço em chips com um clique grava logo", async () => {
    desenhar();
    await screen.findByTestId("bmg-diag");
    const grupos = screen.getAllByRole("group", { name: "Serviço que resolve" });
    fireEvent.click(within(grupos[1]!).getByRole("button", { name: /S3 Limpeza/ }));
    await waitFor(() => expect(chamadas("bmg_diag_editar")).toHaveLength(1));
    expect(chamadas("bmg_diag_editar")[0]![1]).toEqual({ p_problema: "p2", p_dados: { servico: "S3" } });
  });

  it("«Adicionar» uma sugestão cria o problema num clique (bmg_diag_adicionar com p_sugestao)", async () => {
    desenhar();
    const sug = await screen.findByTestId("bmg-diag-sugestoes");
    expect(within(sug).getByText("Portaria sem registo de visitas")).toBeTruthy();
    expect(within(sug).getByText(/Nicho: Banca/)).toBeTruthy();
    fireEvent.click(within(sug).getByRole("button", { name: "Adicionar «Portaria sem registo de visitas»" }));
    await waitFor(() => expect(chamadas("bmg_diag_adicionar")).toHaveLength(1));
    expect(chamadas("bmg_diag_adicionar")[0]![1]).toEqual({ p_id: "l1", p_dados: {}, p_sugestao: "s1" });
  });

  it("problema manual: escreve o título e «Acrescentar»", async () => {
    desenhar();
    await screen.findByTestId("bmg-diag");
    fireEvent.change(screen.getByLabelText("Novo problema"), { target: { value: "Garagem sem iluminação" } });
    fireEvent.click(screen.getByRole("button", { name: "Acrescentar" }));
    await waitFor(() => expect(chamadas("bmg_diag_adicionar")).toHaveLength(1));
    expect(chamadas("bmg_diag_adicionar")[0]![1]).toEqual({ p_id: "l1", p_dados: { titulo: "Garagem sem iluminação" }, p_sugestao: null });
  });

  it("o 5.º «vai para a proposta» é recusado pelo servidor: toast com a mensagem e o botão volta atrás", async () => {
    rpc.fn.mockImplementation(async (nome: unknown) => {
      if (nome === "bmg_diag_ler") return dados;
      if (nome === "bmg_diag_marcar_proposta") throw new ErroBmg({ code: "23514", message: "BMG113: No máximo 4 problemas vão para a proposta: retire um antes de marcar outro." });
      return null;
    });
    desenhar();
    await screen.findByTestId("bmg-diag");
    const b = screen.getByRole("button", { name: /Vai para a proposta/ });
    expect(b.getAttribute("aria-pressed")).toBe("false");
    await act(async () => { fireEvent.click(b); });
    await waitFor(() => expect(rpc.toast).toHaveBeenCalled());
    expect(chamadas("bmg_diag_marcar_proposta")[0]![1]).toEqual({ p_problema: "p2", p_na_proposta: true });
    expect(rpc.toast.mock.calls[0]![0]).toMatchObject({ variant: "destructive", description: "No máximo 4 problemas vão para a proposta: retire um antes de marcar outro." });
    await waitFor(() => expect(screen.getByRole("button", { name: /Vai para a proposta/ }).getAttribute("aria-pressed")).toBe("false"));
  });

  it("cobertura: abre no pacote escolhido, serviços sem dor e problemas fora do pacote; troca de pacote", async () => {
    desenhar();
    const cob = await screen.findByTestId("bmg-diag-cobertura");
    expect(within(cob).getByRole("tab", { name: /Better/ }).getAttribute("aria-selected")).toBe("true");
    expect(cob.querySelector('[data-servico="S2"]')?.getAttribute("data-tom")).toBe("ok");
    expect(cob.querySelector('[data-servico="S3"]')?.getAttribute("data-tom")).toBe("aviso");
    expect(cob.querySelector('[data-servico="S4"]')?.getAttribute("data-tom")).toBe("fora");
    expect(within(cob).getByText(/Serviços sem dor identificada/).textContent).toMatch(/S1, S3/);
    expect(within(cob).getByText(/«Átrio sujo ao fim do dia» \(S4\): só no Best/)).toBeTruthy();
    fireEvent.click(within(cob).getByRole("tab", { name: /Good/ }));
    expect(within(cob).getByText(/«Elevador parado sem resposta» \(S2\): só no Better e Best/)).toBeTruthy();
  });

  it("pré-visualização do diapositivo 04 com os problemas marcados, pela ordem", async () => {
    desenhar();
    const pv = await screen.findByTestId("bmg-diag-previa");
    expect(within(pv).getAllByText("Elevador parado sem resposta").length).toBeGreaterThan(0);
    expect(within(pv).queryByText("Átrio sujo ao fim do dia", { selector: ".c-p" })).toBeNull();
  });

  it("legado: as respostas antigas aparecem num bloco recolhido, só de leitura", async () => {
    dados = diag({ legado: { problemas: "Elevadores avariam muito", solucao: "BM24", resultado: "Menos avarias" } });
    desenhar();
    const l = await screen.findByTestId("bmg-diag-legado");
    expect(l.tagName).toBe("DETAILS");
    expect(l.hasAttribute("open")).toBe(false);
    expect(within(l).getByText("Respostas antigas (só leitura)")).toBeTruthy();
    expect(within(l).getByText("Elevadores avariam muito")).toBeTruthy();
    expect(within(l).queryByRole("textbox")).toBeNull();
  });

  it("sem legado não há bloco de respostas antigas", async () => {
    desenhar();
    await screen.findByTestId("bmg-diag");
    expect(screen.queryByTestId("bmg-diag-legado")).toBeNull();
  });

  it("sem permissão de editar: sem campos, sem «Adicionar», sem apagar nem ordenar", async () => {
    dados = diag({ permissoes: { pode_editar: false, fechada: false } });
    desenhar();
    await screen.findByTestId("bmg-diag");
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("button", { name: /Adicionar/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Apagar/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Subir/ })).toBeNull();
    expect(screen.queryByLabelText("Novo problema")).toBeNull();
  });

  it("apagar pede confirmação e só então chama bmg_diag_apagar", async () => {
    desenhar();
    await screen.findByTestId("bmg-diag");
    fireEvent.click(screen.getByRole("button", { name: "Apagar «Átrio sujo ao fim do dia»" }));
    expect(chamadas("bmg_diag_apagar")).toHaveLength(0);
    fireEvent.click(await screen.findByRole("button", { name: "Apagar problema" }));
    await waitFor(() => expect(chamadas("bmg_diag_apagar")).toHaveLength(1));
    expect(chamadas("bmg_diag_apagar")[0]![1]).toEqual({ p_problema: "p2" });
  });

  it("setas mudam a ordem e mandam todos os problemas (bmg_diag_ordenar)", async () => {
    desenhar();
    await screen.findByTestId("bmg-diag");
    fireEvent.click(screen.getByRole("button", { name: "Subir «Átrio sujo ao fim do dia»" }));
    await waitFor(() => expect(chamadas("bmg_diag_ordenar")).toHaveLength(1));
    expect(chamadas("bmg_diag_ordenar")[0]![1]).toEqual({ p_id: "l1", p_ids: ["p2", "p1"] });
  });
});
