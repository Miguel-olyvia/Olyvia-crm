/** A janela «Enviar contrato»: condições → contrato preenchido → envio, e a escolha simples onde a base ainda não tem as condições. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { tabelaFundida } from "@/translations/tabelaFundida";

const t = (k: string, p?: Record<string, string | number>) =>
  Object.entries(p ?? {}).reduce((s, [n, v]) => s.replace(`{${n}}`, String(v)), (tabelaFundida.pt as Record<string, string>)[k] ?? k);
vi.mock("@/hooks/useTranslation", () => ({ useTranslation: () => ({ language: "pt", t }) }));
const rpc = vi.fn();
vi.mock("@/lib/hr/hrDb", () => ({ hrRpc: (...a: unknown[]) => rpc(...a) }));
vi.mock("@/lib/observability/captureFlowError", () => ({ captureFlowError: vi.fn() }));
vi.mock("@/hooks/useModelosDocumentosRH", () => ({ useModelosDocumentosRH: () => ({ modelos: [{ id: "m0", nome: "Contrato de trabalho", tipo: "contrato", activo: true }], isLoading: false, error: null }) }));
const enviarContrato = vi.fn();
vi.mock("@/hooks/hr/useDecisoesAdmissao", () => ({ useDecisoesAdmissao: () => ({ enviarContrato, aExecutar: false }) }));

vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ hasPermission: () => true }) }));

import { EnviarContratoDialog } from "@/components/hr/admissao/EnviarContratoDialog";
import { RevisaoDecisoes } from "@/components/hr/admissao/RevisaoDecisoes";

const EMPRESA = { designacao: "E", sede: "S", nipc: "500000000", representante: "R", representante_qualidade: "Gerente", seguradora: "Seg", apolice: "A", local_assinatura: "Lisboa", motivo_termo: "Motivo" };
const DADOS = {
  pessoa_id: "p1", pode_guardar: true, pode_empresa: true, empresa_nome: "E", por_assinar: true, empresa: EMPRESA,
  cargos: [{ id: "c1", nome: "Técnica", funcoes: "Limpar", salario: 920, periodicidade: "mensal" }],
  modelos: [{ id: "mt", nome: "A termo", contrato_tipo: "termo_certo" }, { id: "ms", nome: "Sem termo", contrato_tipo: "sem_termo" }],
  dados: { cargo_id: "c1", funcoes: null, tipo_contrato: "termo_certo", data_inicio: "2027-01-04", meses: 6, motivo_termo: null, experimental_dias: 30, horas_semanais: 40, dias: null, local: "Sede", duodecimos_pct: 0, subsidio_modo: null },
};
let respostas: Record<string, { data: unknown; error: unknown }>;
beforeEach(() => {
  vi.clearAllMocks();
  respostas = {
    rpc_hr_contrato_dados: { data: DADOS, error: null }, rpc_hr_contrato_guardar: { data: DADOS, error: null },
    rpc_hr_contrato_ver: { data: { html: '<h2>CONTRATO</h2><p>Texto</p><img src=x onerror="alert(1)">', falta: [] }, error: null },
  };
  rpc.mockImplementation((fn: string) => Promise.resolve(respostas[fn]));
  enviarContrato.mockResolvedValue({ ok: true, temTelemovel: true, avisoEnviado: true });
});
const montar = () => render(<MemoryRouter><EnviarContratoDialog aberto conviteId="cv" nome="Ana" aoFechar={vi.fn()} /></MemoryRouter>);
const botao = (nome: string) => screen.getByRole("button", { name: nome });

describe("EnviarContratoDialog", () => {
  it("guarda as condições, mostra o contrato limpo e envia o modelo do tipo escolhido", async () => {
    montar();
    expect(await screen.findByText(/O novo substitui-o no portal/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Tipo de contrato"), { target: { value: "sem_termo" } });
    fireEvent.click(botao("Ver o contrato"));
    expect(await screen.findByText("CONTRATO")).toBeTruthy();
    expect(document.querySelector("article")?.innerHTML).not.toContain("onerror");
    expect(rpc).toHaveBeenCalledWith("rpc_hr_contrato_guardar", { p_convite_id: "cv", p_dados: expect.objectContaining({ tipo_contrato: "sem_termo", meses: null }) });
    expect(rpc).toHaveBeenCalledWith("rpc_hr_contrato_ver", { p_convite_id: "cv", p_modelo_id: "ms" });
    expect(enviarContrato).not.toHaveBeenCalled();
    fireEvent.click(botao("Enviar contrato"));
    await waitFor(() => expect(enviarContrato).toHaveBeenCalledWith("cv", "ms", 14));
  });

  it("com alguma coisa em falta diz o quê e não deixa enviar", async () => {
    respostas.rpc_hr_contrato_ver = { data: { html: "<p>x</p>", falta: ["morada", "campo:outro"] }, error: null };
    montar();
    fireEvent.click(await screen.findByRole("button", { name: "Ver o contrato" }));
    expect((await screen.findByTestId("contrato-falta")).textContent).toMatch(/Morada completa.*O campo «outro» do modelo/);
    expect(screen.getByRole("link", { name: "Abrir a ficha" }).getAttribute("href")).toBe("/rh-exemplo/pessoas/p1");
    expect((botao("Enviar contrato") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(botao("Voltar"));
    expect(screen.getByLabelText("Local de trabalho")).toBeTruthy();
  });

  it("não guarda com um campo por preencher", async () => {
    montar();
    fireEvent.change(await screen.findByLabelText("Local de trabalho"), { target: { value: "" } });
    fireEvent.click(botao("Ver o contrato"));
    expect(screen.getByText("Indique o local.")).toBeTruthy();
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it("sem os dados da empresa, pede-os primeiro", async () => {
    respostas.rpc_hr_contrato_dados = { data: { ...DADOS, empresa: null }, error: null };
    montar();
    expect(await screen.findByLabelText("Designação legal")).toBeTruthy();
    fireEvent.click(botao("Guardar e continuar"));
    expect(screen.getByText("O NIPC tem 9 algarismos.")).toBeTruthy();
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it("onde a base não tem as condições, fica a escolha simples do modelo", async () => {
    respostas.rpc_hr_contrato_dados = { data: null, error: { code: "PGRST202", message: "x" } };
    montar();
    fireEvent.click(await screen.findByRole("button", { name: "Enviar contrato" }));
    await waitFor(() => expect(enviarContrato).toHaveBeenCalledWith("cv", "m0", 14));
  });

  it("uma falha a ler mostra o erro e deixa tentar de novo, sem cair na escolha simples", async () => {
    respostas.rpc_hr_contrato_dados = { data: null, error: { code: "XX000", message: "x" } };
    montar();
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Enviar contrato" })).toBeNull();
  });

  it("um contrato já assinado com um erro pode ser substituído por outro", async () => {
    render(<MemoryRouter><RevisaoDecisoes conviteId="cv" estado="assinaturas_concluidas" nome="Ana" /></MemoryRouter>);
    expect(screen.getByText(/O contrato está assinado/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Reenviar/ })).toBeNull();
    fireEvent.click(botao("Enviar contrato novo"));
    expect(await screen.findByLabelText("Local de trabalho")).toBeTruthy();
  });
});
