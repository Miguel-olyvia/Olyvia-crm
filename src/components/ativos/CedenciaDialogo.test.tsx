// «Ceder a outra empresa» e «Terminar cedência» (P7): uma viatura é cedida a UMA empresa do mesmo grupo (a lista vem da base, já só com as do grupo), desde um dia e, se se
// quiser, até outro. Uma viatura já cedida só se termina (a base recusa mudar a empresa, o alvo ou o início). Os erros da base (ATV83 e outros) aparecem traduzidos e o diálogo fica
// aberto. As escritas são simuladas.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { LanguageProvider } from "@/contexts/LanguageContext";
import type { ViaturaLista } from "./lib/viaturas";

const m = vi.hoisted(() => ({ ceder: vi.fn(), terminar: vi.fn() }));
vi.mock("@/hooks/ativos/useViaturaMutacoes", () => ({ useViaturaMutacoes: () => ({ gravar: vi.fn(), ceder: m.ceder, terminarCedencia: m.terminar }) }));

import { CedenciaDialogo } from "./CedenciaDialogo";

const LIVRE: ViaturaLista = {
  id: "v1", matricula: "AA-11-BB", marca: "Renault", modelo: "Master", tipo: null, estado: "active", combustivel: "diesel", propriedade: "renting", kmAtuais: 1, kmLidoEm: null,
  codigo: "BMG-VIA-26-0007", codigoAntigo: null, contratoInicio: null, contratoFim: null, contratoMeses: null, kmContratados: null, manutencaoIncluida: false, seguroIncluido: false,
  seguroAte: null, seguroIsento: false, inspecaoAte: null, inspecaoIsenta: false, cartaoUltimos4: null, viaVerdeId: null, gpsImei: null, rendaMensal: null, seguroValor: null,
  cedencia: null, temRegisto: true,
};
const CEDIDA: ViaturaLista = { ...LIVRE, cedencia: { id: "c1", orgUtilizadoraId: "o2", empresa: "Mudelar", desde: "2026-10-01", ate: null, nota: "Obra do Porto" } };
const EMPRESAS = [{ id: "o2", nome: "Mudelar" }, { id: "o3", nome: "BMLar" }];

const aoFechar = vi.fn();
const aoGuardado = vi.fn();
function abrir(viatura: ViaturaLista | null = LIVRE) {
  return render(
    <LanguageProvider>
      <CedenciaDialogo viatura={viatura} empresas={EMPRESAS} hoje="2026-11-30" aoFechar={aoFechar} aoGuardado={aoGuardado} />
    </LanguageProvider>,
  );
}
const campo = (nome: RegExp) => screen.getByLabelText(nome) as HTMLInputElement;
const escolherEmpresa = (id: string) => fireEvent.change(screen.getByLabelText(/Empresa utilizadora/), { target: { value: id } });

beforeEach(() => {
  window.localStorage.setItem("language", "pt");
  m.ceder.mockReset().mockResolvedValue({ ok: true, id: "c1" });
  m.terminar.mockReset().mockResolvedValue({ ok: true });
  aoFechar.mockReset();
  aoGuardado.mockReset();
});
afterEach(cleanup);

describe("CedenciaDialogo: ceder", () => {
  it("não mostra nada sem viatura", () => {
    abrir(null);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("abre com a matrícula, as empresas do grupo e a data de hoje por omissão", () => {
    abrir();
    expect(screen.getByRole("dialog", { name: "Ceder a outra empresa" })).toBeInTheDocument();
    expect(screen.getByText(/AA-11-BB/)).toBeInTheDocument();
    const opcoes = Array.from((screen.getByLabelText(/Empresa utilizadora/) as HTMLSelectElement).options).map((o) => o.textContent);
    expect(opcoes).toEqual(["Escolha a empresa", "Mudelar", "BMLar"]);
    expect(campo(/Desde/).value).toBe("2026-11-30");
    expect(campo(/Até/).value).toBe("");
  });

  it("sem escolher a empresa fica bloqueado no campo e nada vai à base", async () => {
    abrir();
    fireEvent.click(screen.getByRole("button", { name: "Ceder viatura" }));
    await waitFor(() => expect(screen.getByLabelText(/Empresa utilizadora/)).toHaveAttribute("aria-invalid", "true"));
    expect(m.ceder).not.toHaveBeenCalled();
  });

  it("o «até» antes do «desde» fica bloqueado no campo do fim", () => {
    abrir();
    escolherEmpresa("o2");
    fireEvent.change(campo(/Até/), { target: { value: "2026-11-01" } });
    fireEvent.click(screen.getByRole("button", { name: "Ceder viatura" }));
    expect(campo(/Até/)).toHaveAttribute("aria-invalid", "true");
    expect(m.ceder).not.toHaveBeenCalled();
  });

  it("cede a viatura (nunca um ativo) à empresa escolhida, com as datas e a nota, avisa a página e fecha", async () => {
    abrir();
    escolherEmpresa("o2");
    fireEvent.change(campo(/Até/), { target: { value: "2027-03-31" } });
    fireEvent.change(campo(/Nota/), { target: { value: "  Obra do Porto " } });
    fireEvent.click(screen.getByRole("button", { name: "Ceder viatura" }));
    await waitFor(() => expect(m.ceder).toHaveBeenCalledTimes(1));
    expect(m.ceder).toHaveBeenCalledWith({ vehicleId: "v1", ativoId: null }, { orgUtilizadoraId: "o2", desde: "2026-11-30", ate: "2027-03-31", nota: "Obra do Porto" });
    await waitFor(() => expect(aoGuardado).toHaveBeenCalledWith({ matricula: "AA-11-BB", terminada: false, empresa: "Mudelar" }));
    expect(aoFechar).toHaveBeenCalled();
  });

  it("sem fim nem nota segue null nos dois", async () => {
    abrir();
    escolherEmpresa("o3");
    fireEvent.click(screen.getByRole("button", { name: "Ceder viatura" }));
    await waitFor(() => expect(m.ceder).toHaveBeenCalledWith({ vehicleId: "v1", ativoId: null }, { orgUtilizadoraId: "o3", desde: "2026-11-30", ate: null, nota: null }));
  });

  it("um erro da base sem campo (ATV83) mostra o motivo num alerta, o botão fica ligado a ele, e o diálogo fica aberto", async () => {
    m.ceder.mockResolvedValue({ ok: false, codigo: "ATV83", campo: null, campoCedencia: null, mensagem: "A viatura já está cedida nessas datas." });
    abrir();
    escolherEmpresa("o2");
    const botao = screen.getByRole("button", { name: "Ceder viatura" });
    expect(botao).not.toHaveAttribute("aria-describedby");
    fireEvent.click(botao);
    const aviso = await screen.findByRole("alert");
    expect(aviso).toHaveTextContent("A viatura já está cedida nessas datas.");
    expect(aviso.id).not.toBe("");
    expect(screen.getByRole("button", { name: "Ceder viatura" })).toHaveAttribute("aria-describedby", aviso.id);
    expect(aoFechar).not.toHaveBeenCalled();
    expect(aoGuardado).not.toHaveBeenCalled();
  });

  it("um ATV83 de um campo (empresa, desde, até, nota) fica junto desse campo, sem alerta geral", async () => {
    const casos: Array<[string, RegExp, string]> = [
      ["empresa", /Empresa utilizadora/, "A empresa não é do mesmo grupo."],
      ["desde", /Desde/, "Já está cedida nessas datas."],
      ["ate", /Até/, "A data de fim não pode ser anterior ao início."],
      ["nota", /Nota/, "A nota é demasiado longa."],
    ];
    for (const [campoCedencia, rotulo, mensagem] of casos) {
      m.ceder.mockReset().mockResolvedValue({ ok: false, codigo: "ATV83", campo: null, campoCedencia, mensagem });
      const { unmount } = abrir();
      escolherEmpresa("o2");
      fireEvent.click(screen.getByRole("button", { name: "Ceder viatura" }));
      await waitFor(() => expect(screen.getByLabelText(rotulo)).toHaveAttribute("aria-invalid", "true"));
      expect(screen.getByLabelText(rotulo)).toHaveAccessibleDescription(mensagem);
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      expect(aoFechar).not.toHaveBeenCalled();
      unmount();
    }
  });

  it("uma cedência começa hoje ou antes: o «Desde» não deixa escolher depois de hoje e a validação diz porquê", () => {
    abrir();
    expect(campo(/Desde/)).toHaveAttribute("max", "2026-11-30");
    escolherEmpresa("o2");
    fireEvent.change(campo(/Desde/), { target: { value: "2026-12-05" } });
    fireEvent.click(screen.getByRole("button", { name: "Ceder viatura" }));
    expect(campo(/Desde/)).toHaveAttribute("aria-invalid", "true");
    expect(campo(/Desde/)).toHaveAccessibleDescription("A cedência começa hoje ou antes: não se agenda para depois de hoje.");
    expect(m.ceder).not.toHaveBeenCalled();
  });

  it("um início antes de hoje continua a seguir (uma cedência que já começou)", async () => {
    abrir();
    escolherEmpresa("o2");
    fireEvent.change(campo(/Desde/), { target: { value: "2026-11-01" } });
    fireEvent.click(screen.getByRole("button", { name: "Ceder viatura" }));
    await waitFor(() => expect(m.ceder).toHaveBeenCalledWith({ vehicleId: "v1", ativoId: null }, expect.objectContaining({ desde: "2026-11-01" })));
  });

  it("o texto de ajuda explica como trocar de empresa no mesmo dia (termina-se a anterior com a data de ontem)", () => {
    abrir();
    expect(screen.getByRole("dialog")).toHaveAccessibleDescription(/data de ontem/);
    cleanup();
    abrir(CEDIDA);
    expect(screen.getByRole("dialog")).toHaveAccessibleDescription(/data de ontem/);
  });
});

describe("CedenciaDialogo: terminar", () => {
  it("uma viatura já cedida mostra a cedência em vigor e só deixa terminá-la (não há escolha de empresa)", () => {
    abrir(CEDIDA);
    expect(screen.getByRole("dialog", { name: "Terminar cedência" })).toBeInTheDocument();
    expect(screen.getByText(/Cedida a Mudelar desde 01\/10\/2026/)).toBeInTheDocument();
    expect(screen.queryByLabelText(/Empresa utilizadora/)).not.toBeInTheDocument();
    expect(campo(/Terminar em/).value).toBe("2026-11-30");
  });

  it("termina a cedência certa na data escolhida, avisa a página e fecha", async () => {
    abrir(CEDIDA);
    fireEvent.change(campo(/Terminar em/), { target: { value: "2026-12-15" } });
    fireEvent.click(screen.getByRole("button", { name: "Terminar cedência" }));
    await waitFor(() => expect(m.terminar).toHaveBeenCalledWith("c1", "2026-12-15"));
    await waitFor(() => expect(aoGuardado).toHaveBeenCalledWith({ matricula: "AA-11-BB", terminada: true, empresa: "Mudelar" }));
    expect(aoFechar).toHaveBeenCalled();
    expect(m.ceder).not.toHaveBeenCalled();
  });

  it("terminar antes do início da cedência fica bloqueado no campo", () => {
    abrir(CEDIDA);
    fireEvent.change(campo(/Terminar em/), { target: { value: "2026-09-30" } });
    fireEvent.click(screen.getByRole("button", { name: "Terminar cedência" }));
    expect(campo(/Terminar em/)).toHaveAttribute("aria-invalid", "true");
    expect(m.terminar).not.toHaveBeenCalled();
  });

  it("um ATV83 do fim (campoCedencia «ate») fica junto do campo «Terminar em»", async () => {
    m.terminar.mockResolvedValue({ ok: false, codigo: "ATV83", campo: null, campoCedencia: "ate", mensagem: "A nova data de fim não pode ser depois da atual." });
    abrir(CEDIDA);
    fireEvent.click(screen.getByRole("button", { name: "Terminar cedência" }));
    await waitFor(() => expect(campo(/Terminar em/)).toHaveAttribute("aria-invalid", "true"));
    expect(campo(/Terminar em/)).toHaveAccessibleDescription("A nova data de fim não pode ser depois da atual.");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("um erro da base ao terminar diz o motivo e o diálogo fica aberto", async () => {
    m.terminar.mockResolvedValue({ ok: false, codigo: "ATV83", campo: null, mensagem: "A cedência já terminou." });
    abrir(CEDIDA);
    fireEvent.click(screen.getByRole("button", { name: "Terminar cedência" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("A cedência já terminou.");
    expect(aoFechar).not.toHaveBeenCalled();
  });
});
