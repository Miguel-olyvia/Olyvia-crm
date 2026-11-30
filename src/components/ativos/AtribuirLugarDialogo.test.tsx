// «Atribuir lugar» (P4): um lugar de uma licença a uma pessoa (por utilizador) ou a um dispositivo (por dispositivo). Chama só rpc_licenca_lugar_atribuir
// (simulada); quem já tem lugar não se oferece; os erros da base aparecem traduzidos.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { LanguageProvider } from "@/contexts/LanguageContext";
import { hojeLocal } from "@/lib/hr/custoBase";

const m = vi.hoisted(() => ({ atribuir: vi.fn(), opcoes: vi.fn() }));
vi.mock("@/hooks/ativos/useLicencaMutacoes", () => ({
  useLicencaMutacoes: () => ({ atribuirLugar: m.atribuir, fecharLugar: vi.fn(), gravar: vi.fn(), cancelar: vi.fn(), gravarRefaturacao: vi.fn() }),
}));
vi.mock("@/hooks/ativos/useLicencas", () => ({ useLicencasOpcoes: (ligado: boolean) => m.opcoes(ligado) }));

import { AtribuirLugarDialogo, type LicencaAAtribuir } from "./AtribuirLugarDialogo";

const OPCOES = {
  pessoas: [{ id: "p1", nome: "Ana Silva" }, { id: "p2", nome: "Rui Costa" }],
  dispositivos: [{ id: "a1", codigo: "PES-001", nome: "Portátil Dell" }, { id: "a2", codigo: "PES-002", nome: "Telemóvel" }],
  responsaveis: [], empresasGrupo: [],
};
const PESSOAS: LicencaAAtribuir = { id: "l1", produto: "Microsoft 365", modelo: "por_utilizador", idsComLugar: ["p1"] };
const DISPOSITIVOS: LicencaAAtribuir = { id: "l2", produto: "Antivírus", modelo: "por_dispositivo", idsComLugar: [] };

const aoFechar = vi.fn();
const aoFeito = vi.fn();
function abrir(licenca: LicencaAAtribuir | null) {
  return render(
    <LanguageProvider>
      <AtribuirLugarDialogo licenca={licenca} aoFechar={aoFechar} aoFeito={aoFeito} />
    </LanguageProvider>,
  );
}

beforeEach(() => {
  window.localStorage.setItem("language", "pt");
  m.atribuir.mockReset().mockResolvedValue({ ok: true, id: "g1" });
  m.opcoes.mockReset().mockReturnValue({ opcoes: OPCOES, aCarregar: false, falhou: false });
  aoFechar.mockReset();
  aoFeito.mockReset();
});
afterEach(cleanup);

describe("AtribuirLugarDialogo", () => {
  it("não mostra nada sem licença, e só lê as opções com o diálogo aberto", () => {
    abrir(null);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(m.opcoes).toHaveBeenLastCalledWith(false);
  });

  it("por utilizador: pede a pessoa (sem quem já tem lugar) e a data, hoje por omissão", () => {
    abrir(PESSOAS);
    expect(screen.getByRole("dialog", { name: "Atribuir lugar" })).toBeInTheDocument();
    const nomes = [...(screen.getByLabelText("Pessoa") as HTMLSelectElement).options].map((o) => o.textContent);
    expect(nomes).toContain("Rui Costa");
    expect(nomes).not.toContain("Ana Silva");
    expect(screen.queryByLabelText("Dispositivo")).not.toBeInTheDocument();
    expect((screen.getByLabelText("Desde") as HTMLInputElement).value).toBe(hojeLocal());
  });

  it("por dispositivo: pede o dispositivo, com o código e o nome", () => {
    abrir(DISPOSITIVOS);
    const nomes = [...(screen.getByLabelText("Dispositivo") as HTMLSelectElement).options].map((o) => o.textContent);
    expect(nomes).toContain("PES-001 · Portátil Dell");
    expect(screen.queryByLabelText("Pessoa")).not.toBeInTheDocument();
  });

  it("sem escolher não chama a base e põe o erro no campo", async () => {
    abrir(PESSOAS);
    fireEvent.click(screen.getByRole("button", { name: "Atribuir" }));
    expect(await screen.findByText("Escolha a pessoa que fica com o lugar.")).toBeInTheDocument();
    expect(screen.getByLabelText("Pessoa")).toHaveAttribute("aria-invalid", "true");
    expect(m.atribuir).not.toHaveBeenCalled();
  });

  it("por utilizador envia a pessoa e nenhum dispositivo; por dispositivo o contrário", async () => {
    const a = abrir(PESSOAS);
    fireEvent.change(screen.getByLabelText("Pessoa"), { target: { value: "p2" } });
    fireEvent.click(screen.getByRole("button", { name: "Atribuir" }));
    await waitFor(() => expect(m.atribuir).toHaveBeenCalledWith("l1", { pessoaId: "p2", ativoId: null, desde: hojeLocal() }));
    await waitFor(() => expect(aoFeito).toHaveBeenCalledWith({ produto: "Microsoft 365" }));
    expect(aoFechar).toHaveBeenCalled();
    a.unmount();
    abrir(DISPOSITIVOS);
    fireEvent.change(screen.getByLabelText("Dispositivo"), { target: { value: "a2" } });
    fireEvent.click(screen.getByRole("button", { name: "Atribuir" }));
    await waitFor(() => expect(m.atribuir).toHaveBeenLastCalledWith("l2", { pessoaId: null, ativoId: "a2", desde: hojeLocal() }));
  });

  it("a data futura não se aceita no ecrã", async () => {
    abrir(PESSOAS);
    fireEvent.change(screen.getByLabelText("Pessoa"), { target: { value: "p2" } });
    fireEvent.change(screen.getByLabelText("Desde"), { target: { value: "2999-01-01" } });
    fireEvent.click(screen.getByRole("button", { name: "Atribuir" }));
    expect(await screen.findByText("Indique uma data válida, que não seja futura.")).toBeInTheDocument();
    expect(m.atribuir).not.toHaveBeenCalled();
  });

  it("sem lugares livres (ATV68) a base responde e o ecrã di-lo; o diálogo fica aberto", async () => {
    m.atribuir.mockResolvedValue({ ok: false, codigo: "ATV68", mensagem: "Não há lugares livres nesta licença." });
    abrir(PESSOAS);
    fireEvent.change(screen.getByLabelText("Pessoa"), { target: { value: "p2" } });
    fireEvent.click(screen.getByRole("button", { name: "Atribuir" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Não há lugares livres nesta licença.");
    expect(aoFechar).not.toHaveBeenCalled();
  });

  it("se a lista de pessoas não pôde ser lida, o diálogo di-lo em vez de ficar vazio sem explicação", () => {
    m.opcoes.mockReturnValue({ opcoes: null, aCarregar: false, falhou: true });
    abrir(PESSOAS);
    expect(screen.getByText(/Não foi possível ler a lista/)).toBeInTheDocument();
  });

  it("a lista da escolha liga ao campo (aria-describedby) o que diz: a carregar, ou que não foi possível ler", () => {
    m.opcoes.mockReturnValue({ opcoes: null, aCarregar: true, falhou: false });
    const a = abrir(PESSOAS);
    const carregar = screen.getByText("A carregar…");
    expect(screen.getByLabelText("Pessoa").getAttribute("aria-describedby") ?? "").toContain(carregar.id);
    expect(screen.getByLabelText("Pessoa")).toHaveAttribute("aria-busy", "true");
    a.unmount();
    m.opcoes.mockReturnValue({ opcoes: null, aCarregar: false, falhou: true });
    abrir(PESSOAS);
    const falhou = screen.getByText(/Não foi possível ler a lista/);
    expect(screen.getByLabelText("Pessoa").getAttribute("aria-describedby") ?? "").toContain(falhou.id);
  });

  it("por dispositivo, sem dispositivos na lista (sem ativos.view a base devolve-a vazia) diz porquê, ligado ao campo", () => {
    m.opcoes.mockReturnValue({ opcoes: { ...OPCOES, dispositivos: [] }, aCarregar: false, falhou: false });
    abrir(DISPOSITIVOS);
    const razao = screen.getByText(/Não há dispositivos para escolher.*permissão de ver ativos/);
    expect(screen.getByLabelText("Dispositivo").getAttribute("aria-describedby") ?? "").toContain(razao.id);
  });

  it("com dispositivos na lista, ou enquanto carrega, não aparece a explicação da lista vazia", () => {
    abrir(DISPOSITIVOS);
    expect(screen.queryByText(/Não há dispositivos para escolher/)).not.toBeInTheDocument();
  });
});
