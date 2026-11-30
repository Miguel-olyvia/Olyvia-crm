// «Contrato da viatura» (P7), o painel lateral dos campos que a Frota não tem: o código (só se lê), o contrato (início, fim, meses, km), a manutenção e o seguro incluídos, o cartão de
// combustível (SÓ os 4 últimos dígitos), a Via Verde, o GPS (IMEI de 15 dígitos) e o código antigo. O formulário valida como a base; ao editar só segue o que mudou; um erro da base
// fica no campo certo. A escrita é simulada.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { LanguageProvider } from "@/contexts/LanguageContext";
import type { ViaturaLista } from "./lib/viaturas";

const m = vi.hoisted(() => ({ gravar: vi.fn() }));
vi.mock("@/hooks/ativos/useViaturaMutacoes", () => ({ useViaturaMutacoes: () => ({ gravar: m.gravar, ceder: vi.fn(), terminarCedencia: vi.fn() }) }));

import { ViaturaContratoSheet } from "./ViaturaContratoSheet";

const VIATURA: ViaturaLista = {
  id: "v1", matricula: "AA-11-BB", marca: "Renault", modelo: "Master", tipo: null, estado: "active", combustivel: "diesel", propriedade: "renting", kmAtuais: 42_000, kmLidoEm: null,
  codigo: "BMG-VIA-26-0007", codigoAntigo: null, contratoInicio: "2025-01-01", contratoFim: "2028-12-31", contratoMeses: 48, kmContratados: 120_000, manutencaoIncluida: true, seguroIncluido: false,
  seguroAte: null, seguroIsento: false, inspecaoAte: null, inspecaoIsenta: false, cartaoUltimos4: "4321", viaVerdeId: "VV12345", gpsImei: null, rendaMensal: null, seguroValor: null,
  cedencia: null, temRegisto: true,
};
const SEM_REGISTO: ViaturaLista = {
  ...VIATURA, id: "v2", matricula: "CC-22-DD", codigo: null, temRegisto: false, contratoInicio: null, contratoFim: null, contratoMeses: null, kmContratados: null, manutencaoIncluida: false,
  cartaoUltimos4: null, viaVerdeId: null,
};

const aoFechar = vi.fn();
const aoGuardar = vi.fn();
function abrir(viatura: ViaturaLista | null = VIATURA, aberto = true) {
  return render(
    <LanguageProvider>
      <ViaturaContratoSheet aberto={aberto} viatura={viatura} aoFechar={aoFechar} aoGuardar={aoGuardar} />
    </LanguageProvider>,
  );
}
const campo = (nome: RegExp) => screen.getByLabelText(nome) as HTMLInputElement;
const escrever = (nome: RegExp, valor: string) => fireEvent.change(campo(nome), { target: { value: valor } });
const guardar = () => fireEvent.click(screen.getByRole("button", { name: "Guardar contrato" }));

beforeEach(() => {
  window.localStorage.setItem("language", "pt");
  m.gravar.mockReset().mockResolvedValue({ ok: true });
  aoFechar.mockReset();
  aoGuardar.mockReset();
});
afterEach(cleanup);

describe("ViaturaContratoSheet", () => {
  it("fechado ou sem viatura não mostra nada", () => {
    abrir(VIATURA, false);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    cleanup();
    abrir(null);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("o título diz a matrícula; os campos vêm preenchidos com o que a base tem, e o código só se lê", () => {
    abrir();
    expect(screen.getByRole("dialog", { name: /Contrato da viatura AA-11-BB/ })).toBeInTheDocument();
    expect(campo(/Início do contrato/).value).toBe("2025-01-01");
    expect(campo(/Fim do contrato/).value).toBe("2028-12-31");
    expect(campo(/Meses de contrato/).value).toBe("48");
    expect(campo(/Km contratados/).value).toBe("120000");
    expect((screen.getByLabelText(/Manutenção incluída/) as HTMLInputElement).checked).toBe(true);
    expect(campo(/Cartão de combustível/).value).toBe("4321");
    expect(campo(/Via Verde/).value).toBe("VV12345");
    expect(screen.getByText("BMG-VIA-26-0007")).toBeInTheDocument();
    expect(screen.queryByLabelText(/^Código$/)).not.toBeInTheDocument();
  });

  it("sem registo diz que o código se atribui ao guardar", () => {
    abrir(SEM_REGISTO);
    expect(screen.getByText(/O código atribui-se ao guardar/)).toBeInTheDocument();
  });

  it("o campo do cartão aceita só 4 dígitos (teclado numérico, sem preenchimento automático) e diz porquê; não corta o que se cola (cortar guardava os 4 primeiros em vez dos 4 últimos)", () => {
    abrir();
    const c = campo(/Cartão de combustível/);
    expect(c).not.toHaveAttribute("maxlength");
    expect(c).toHaveAttribute("inputmode", "numeric");
    expect(c).toHaveAttribute("autocomplete", "off");
    expect(screen.getByText(/Só os 4 últimos dígitos: o número completo nunca se guarda/)).toBeInTheDocument();
  });

  it("colar o número completo do cartão não passa: fica bloqueado no campo, com a razão, e nada vai à base", async () => {
    abrir();
    escrever(/Cartão de combustível/, "1234567890123456");
    guardar();
    const c = campo(/Cartão de combustível/);
    await waitFor(() => expect(c).toHaveAttribute("aria-invalid", "true"));
    expect(screen.getByText("Só os últimos 4 dígitos do cartão (nunca o número completo).")).toBeInTheDocument();
    expect(m.gravar).not.toHaveBeenCalled();
  });

  it("um IMEI com menos de 15 dígitos e uma Via Verde curta ficam bloqueados nos campos", () => {
    abrir();
    escrever(/GPS/, "12345");
    escrever(/Via Verde/, "ab");
    guardar();
    expect(campo(/GPS/)).toHaveAttribute("aria-invalid", "true");
    expect(campo(/Via Verde/)).toHaveAttribute("aria-invalid", "true");
    expect(m.gravar).not.toHaveBeenCalled();
  });

  it("o fim do contrato antes do início fica bloqueado no campo do fim", () => {
    abrir();
    escrever(/Fim do contrato/, "2024-12-31");
    guardar();
    expect(campo(/Fim do contrato/)).toHaveAttribute("aria-invalid", "true");
    expect(m.gravar).not.toHaveBeenCalled();
  });

  it("ao editar só segue o que mudou: mudar os km grava só km_contratados, avisa a página e fecha", async () => {
    abrir();
    escrever(/Km contratados/, "150 000");
    guardar();
    await waitFor(() => expect(m.gravar).toHaveBeenCalledTimes(1));
    expect(m.gravar).toHaveBeenCalledWith("v1", { km_contratados: 150000 });
    await waitFor(() => expect(aoGuardar).toHaveBeenCalledWith({ matricula: "AA-11-BB" }));
    expect(aoFechar).toHaveBeenCalled();
  });

  it("apagar o cartão grava null (o campo apagado sai da base)", async () => {
    abrir();
    escrever(/Cartão de combustível/, "");
    guardar();
    await waitFor(() => expect(m.gravar).toHaveBeenCalledWith("v1", { cartao_combustivel_ultimos4: null }));
  });

  it("sem nenhuma alteração não chama a base e fecha", async () => {
    abrir();
    guardar();
    await waitFor(() => expect(aoFechar).toHaveBeenCalled());
    expect(m.gravar).not.toHaveBeenCalled();
    expect(aoGuardar).not.toHaveBeenCalled();
  });

  it("sem registo: ao guardar vão só os campos preenchidos", async () => {
    abrir(SEM_REGISTO);
    escrever(/Km contratados/, "90000");
    fireEvent.click(screen.getByLabelText(/Manutenção incluída/));
    guardar();
    await waitFor(() => expect(m.gravar).toHaveBeenCalledWith("v2", { km_contratados: 90000, manutencao_incluida: true }));
  });

  it("um erro da base com campo (ATV82) fica nesse campo, com o motivo, e o painel continua aberto", async () => {
    m.gravar.mockResolvedValue({ ok: false, codigo: "ATV82", campo: "gpsImei", mensagem: "o IMEI tem 15 dígitos." });
    abrir();
    escrever(/GPS/, "123456789012345");
    guardar();
    await waitFor(() => expect(campo(/GPS/)).toHaveAttribute("aria-invalid", "true"));
    expect(within(screen.getByRole("dialog")).getByText("o IMEI tem 15 dígitos.")).toBeInTheDocument();
    expect(aoFechar).not.toHaveBeenCalled();
  });

  it("um erro sem campo (a viatura já não existe, uma recusa) mostra-se num aviso role=alert e o painel fica aberto", async () => {
    m.gravar.mockResolvedValue({ ok: false, codigo: "ATV81", campo: null, mensagem: "A viatura já não existe." });
    abrir();
    escrever(/Km contratados/, "100000");
    guardar();
    const aviso = await screen.findByRole("alert");
    expect(aviso).toHaveTextContent("A viatura já não existe.");
    expect(aoFechar).not.toHaveBeenCalled();
  });

  it("um duplo clique em Guardar não envia duas vezes", async () => {
    let resolver: (v: { ok: boolean }) => void = () => {};
    m.gravar.mockReturnValue(new Promise((r) => { resolver = r; }));
    abrir();
    escrever(/Km contratados/, "100000");
    guardar();
    guardar();
    expect(m.gravar).toHaveBeenCalledTimes(1);
    resolver({ ok: true });
    await waitFor(() => expect(aoFechar).toHaveBeenCalled());
  });
});
