// 03/12/2026: as notas de crédito com o PDF no portal e o registo de quando o cliente as abre (notasCredito.ts, Pagamentos.tsx,
// PortalCliente.tsx). O servidor (neg_nc_registar, portal_nc_aberta, neg_guardar_negocio sem mexer nas chaves nc_*) foi testado na base
// do ramo RH (migração 20270134000000); aqui o ecrã, com as chamadas ao servidor simuladas.
import { useReducer } from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { acoes, seed, type Estado, type Negocio } from "./motor";
import { FINANCEIRO, emFalta, type Grupo } from "./campos";
import { esquecerInventario } from "./inventario/loja";
import { definirModoReal } from "./acessosPortal";
import { gruposPagamentos } from "./listaPagamentos";
import { Pagamentos } from "./Pagamentos";
import { PortalCliente, type PortalReal } from "./PortalCliente";
import { Montar } from "./v2/testeV2";
import { aberturaNc, notasCredito, temFaturaRegistada } from "./notasCredito";
import { abrirNotaCreditoPortal, registarNotaCreditoReal } from "./notasCreditoReal";
import type { Ctx } from "./pecas";

vi.mock("./notasCreditoReal", () => ({
  registarNotaCreditoReal: vi.fn(),
  abrirNotaCreditoPortal: vi.fn(async () => true),
  baixarPdfNc: vi.fn(async () => true),
  registarAberturaNc: vi.fn(async () => undefined),
}));
const registarMock = vi.mocked(registarNotaCreditoReal);
const abrirMock = vi.mocked(abrirNotaCreditoPortal);

const NC1 = { id: "doc-1", numero: "NC 2026/14", valor: 1250, motivo: "desconto", doc: "org-1/contract/ct-1/nc.pdf", ficheiro: "NC-2026-14.pdf", em: "2026-12-03T10:00:00Z", porNome: "Ana" };

beforeEach(() => { esquecerInventario(); definirModoReal("org-1", "Mudelar"); });
afterEach(() => { cleanup(); localStorage.clear(); definirModoReal(null); registarMock.mockReset(); abrirMock.mockClear(); });

const preencher = (d: { f: Record<string, string> }, gs: Grupo[]) => {
  for (let i = 0; i < 5; i++) for (const c of emFalta(gs, d.f)) d.f[c.k] = c.op ? c.op[0] : c.t === "sim_nao" ? "Não" : c.t === "numero" || c.t === "contador" ? "1" : c.t === "data" ? "2026-10-20" : "x";
};
/** 1027 (contrato assinado); com fatura: a 1.ª fatura registada pelo Financeiro. */
function preparar(comFatura: boolean, role = "financeiro") {
  const S: Estado = seed(), d = S.deals.find((x) => x.id === 1027) as Negocio;
  d.f.pagamento = "100% na adjudicação";
  preencher(d, FINANCEIRO);
  const A = acoes(S, vi.fn(), (fn) => fn());
  A.role("financeiro");
  if (comFatura) A.registarFaturaErp(d.id, "FT 2026/1027", null);
  S.role = role as Estado["role"];
  return { S, d };
}
const ecra = (S: Estado, d: Negocio) => render(<Montar S={S}>{(ctx) => <Pagamentos ctx={ctx} d={d} />}</Montar>);

describe("notas de crédito: as regras (d.f)", () => {
  it("lê a lista e a abertura escritas pelo servidor; texto estragado não rebenta", () => {
    expect(notasCredito({ f: {} })).toEqual([]);
    expect(notasCredito({ f: { nc_lista: "{x" } })).toEqual([]);
    const f = { nc_lista: JSON.stringify([NC1]), "nc_aberta_doc-1": JSON.stringify({ primeira: "2026-12-04T09:12:00Z", ultima: "2026-12-05T10:00:00Z", vezes: 3 }) };
    expect(notasCredito({ f })).toEqual([NC1]);
    expect(aberturaNc({ f }, "doc-1")).toEqual({ primeira: "2026-12-04T09:12:00Z", ultima: "2026-12-05T10:00:00Z", vezes: 3 });
    expect(aberturaNc({ f }, "doc-2")).toBeNull();
  });

  it("só há fatura registada depois de o Financeiro a registar", () => {
    expect(temFaturaRegistada(preparar(false).d)).toBe(false);
    expect(temFaturaRegistada(preparar(true).d)).toBe(true);
  });

  it("cada nota é uma linha nos Pagamentos, com o valor negativo sem IVA; a antiga com o mesmo número não se repete", () => {
    const { S, d } = preparar(true);
    d.f.nc_lista = JSON.stringify([NC1]);
    d.f.nota_credito = "NC 2026/14";
    const g = gruposPagamentos(S, d).find((x) => x.tipo === "nota")!;
    expect(g.linhas).toHaveLength(1);
    expect(g.linhas[0]).toMatchObject({ chave: "nc:doc-1", titulo: "Nota de crédito NC 2026/14", valor: -1250, comIva: false, estado: "paga", acao: null });
    expect(g.linhas[0].momento).toBe("Desconto · enviada ao portal a 03/12");
  });
});

describe("notas de crédito: o botão nos Pagamentos", () => {
  it("sem a permissão de faturação não há botão", () => {
    const { S, d } = preparar(true, "comercial");
    ecra(S, d);
    expect(screen.queryByRole("button", { name: "+ Registar nota de crédito" })).toBeNull();
  });

  it("sem fatura registada o botão está desativado, com o porquê", () => {
    const { S, d } = preparar(false);
    ecra(S, d);
    expect(screen.getByRole("button", { name: "+ Registar nota de crédito" })).toBeDisabled();
    expect(screen.getByText(/A nota de crédito corrige uma fatura: fica disponível depois de registada a primeira fatura/)).toBeTruthy();
  });

  it("com fatura: o PDF é obrigatório; regista no servidor e a linha aparece «Ainda não aberta pelo cliente»", async () => {
    const { S, d } = preparar(true);
    registarMock.mockResolvedValue([{ ...NC1, motivo: "devolucao", valor: 123.45 }]);
    ecra(S, d);
    fireEvent.click(screen.getByRole("button", { name: "+ Registar nota de crédito" }));
    const form = screen.getByRole("form", { name: "Registar nota de crédito" });
    fireEvent.change(within(form).getByLabelText(/Número da nota de crédito no TOConline/), { target: { value: "NC 2026/14" } });
    fireEvent.change(within(form).getByLabelText(/Valor \(€, sem IVA\)/), { target: { value: "123,45" } });
    fireEvent.change(within(form).getByLabelText("Motivo"), { target: { value: "devolucao" } });
    fireEvent.click(within(form).getByRole("button", { name: "Registar e enviar ao cliente" }));
    expect(await within(form).findByRole("alert")).toHaveTextContent("Escolha o PDF da nota de crédito");
    expect(registarMock).not.toHaveBeenCalled();
    const pdf = new File(["%PDF-1.4"], "NC-2026-14.pdf", { type: "application/pdf" });
    fireEvent.change(within(form).getByLabelText("PDF da nota de crédito"), { target: { files: [pdf] } });
    fireEvent.click(within(form).getByRole("button", { name: "Registar e enviar ao cliente" }));
    await waitFor(() => expect(registarMock).toHaveBeenCalledWith("org-1", 1027, { numero: "NC 2026/14", valor: 123.45, motivo: "devolucao" }, pdf));
    const linha = await screen.findByTestId("pagamento-nc:doc-1");
    expect(linha.textContent).toMatch(/Nota de crédito NC 2026\/14 · −123,45 €/);
    expect(within(linha).getByText("NC-2026-14.pdf")).toBeTruthy();
    expect(within(linha).getByTestId("nc-aberta-doc-1")).toHaveTextContent("Ainda não aberta pelo cliente");
    expect(screen.queryByRole("form", { name: "Registar nota de crédito" })).toBeNull();
  });

  it("o erro do servidor fica no formulário e nada muda", async () => {
    const { S, d } = preparar(true);
    registarMock.mockRejectedValue(new Error("A nota de crédito NC 2026/14 já está registada neste negócio."));
    ecra(S, d);
    fireEvent.click(screen.getByRole("button", { name: "+ Registar nota de crédito" }));
    const form = screen.getByRole("form", { name: "Registar nota de crédito" });
    fireEvent.change(within(form).getByLabelText(/Número da nota de crédito no TOConline/), { target: { value: "NC 2026/14" } });
    fireEvent.change(within(form).getByLabelText(/Valor \(€, sem IVA\)/), { target: { value: "10" } });
    fireEvent.change(within(form).getByLabelText("PDF da nota de crédito"), { target: { files: [new File(["x"], "nc.pdf", { type: "application/pdf" })] } });
    fireEvent.click(within(form).getByRole("button", { name: "Registar e enviar ao cliente" }));
    expect(await within(form).findByRole("alert")).toHaveTextContent("já está registada neste negócio");
    expect(d.f.nc_lista).toBeUndefined();
  });

  it("aberta pelo cliente: a linha diz quando e quantas vezes", () => {
    const { S, d } = preparar(true);
    d.f.nc_lista = JSON.stringify([NC1]);
    d.f["nc_aberta_doc-1"] = JSON.stringify({ primeira: "2026-12-04T09:12:00Z", ultima: "2026-12-05T10:00:00Z", vezes: 2 });
    ecra(S, d);
    expect(screen.getByTestId("nc-aberta-doc-1")).toHaveTextContent("Aberta pelo cliente a 04/12 às 09:12 · 2 vezes");
  });
});

describe("notas de crédito: o portal do cliente", () => {
  function Portal({ S, d }: { S: Estado; d: Negocio }) {
    const [, refazer] = useReducer((x: number) => x + 1, 0);
    const A = acoes(S, vi.fn(), (fn) => fn());
    const run = (fn: () => void) => { fn(); refazer(); };
    const ctx = { S, A, run, go: (fn: () => void) => () => run(fn), q: "" } as unknown as Ctx;
    return <PortalCliente ctx={ctx} d={d} fechar={() => {}} real={{ abrirProposta: vi.fn(), abrirContrato: null, conversa: null, receberObra: () => null, assinarComSms: () => null, avisarPagamento: vi.fn(async () => undefined), avisados: [] } as PortalReal} />;
  }

  it("aparece nos Documentos, a seguir às faturas; abrir baixa o PDF e regista a abertura", async () => {
    const { S, d } = preparar(true);
    d.f.nc_lista = JSON.stringify([NC1]);
    render(<Portal S={S} d={d} />);
    const lista = screen.getByRole("region", { name: "Documentos" });
    const itens = within(lista).getAllByRole("button").map((b) => b.textContent ?? "");
    const iNc = itens.indexOf("Nota de crédito NC 2026/14 · −1.250,00 €");
    expect(iNc).toBeGreaterThan(-1);
    expect(itens.slice(0, iNc).some((t) => /^Fatura/.test(t))).toBe(true);
    fireEvent.click(within(lista).getAllByRole("button")[iNc]);
    await waitFor(() => expect(abrirMock).toHaveBeenCalledWith(expect.objectContaining({ id: "doc-1", doc: NC1.doc })));
  });

  it("sem o portal real (protótipo) não há entrada", () => {
    const { S, d } = preparar(true);
    d.f.nc_lista = JSON.stringify([NC1]);
    const A = acoes(S, vi.fn(), (fn) => fn());
    const ctx = { S, A, run: (fn: () => void) => fn(), go: (fn: () => void) => () => fn(), q: "" } as unknown as Ctx;
    render(<PortalCliente ctx={ctx} d={d} fechar={() => {}} />);
    expect(screen.queryByText(/Nota de crédito NC 2026\/14/)).toBeNull();
  });
});
