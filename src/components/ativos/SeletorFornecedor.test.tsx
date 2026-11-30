// P3: o seletor de fornecedor da ficha. A lista vem de `rpc_patrimonio_opcoes` e pode estar a carregar, ter falhado ou vir vazia por falta de
// permissão (sem suppliers.view nem ativos.edit): em cada caso o ecrã diz-o, junto do campo. Um fornecedor que o ativo já tinha e a lista não traz
// (apagado no Compras, ou a lista ainda não chegou) fica escolhido, para a ligação não se perder ao gravar.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { LanguageProvider } from "@/contexts/LanguageContext";
import { SeletorFornecedor } from "./SeletorFornecedor";

const LISTA = [{ id: "f1", nome: "Ferragens Silva" }, { id: "f2", nome: "Informática Sul" }];
const aoMudar = vi.fn();

function abrir(props: Partial<Parameters<typeof SeletorFornecedor>[0]> = {}) {
  return render(
    <LanguageProvider>
      <SeletorFornecedor id="ativo-fornecedor" valor="" aoMudar={aoMudar} fornecedores={LISTA} erro={null} {...props} />
    </LanguageProvider>,
  );
}

beforeEach(() => {
  window.localStorage.setItem("language", "pt");
  aoMudar.mockReset();
});
afterEach(cleanup);

describe("SeletorFornecedor", () => {
  it("com a lista lida, oferece «Sem fornecedor» e os fornecedores, e não diz nada de estado", () => {
    abrir();
    const campo = screen.getByLabelText("Fornecedor") as HTMLSelectElement;
    expect([...campo.options].map((o) => o.textContent)).toEqual(["Sem fornecedor", "Ferragens Silva", "Informática Sul"]);
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    fireEvent.change(campo, { target: { value: "f2" } });
    expect(aoMudar).toHaveBeenCalledWith("f2");
  });

  it("a carregar: diz «A carregar fornecedores…» num estado anunciado, ligado ao campo", () => {
    abrir({ estado: "carregar" });
    const estado = screen.getByRole("status");
    expect(estado).toHaveTextContent("A carregar fornecedores…");
    expect(screen.getByLabelText("Fornecedor").getAttribute("aria-describedby") ?? "").toContain(estado.id);
  });

  it("a falha de leitura diz «Não foi possível carregar os fornecedores», e o campo continua a servir (sem fornecedor)", () => {
    abrir({ estado: "falhou" });
    expect(screen.getByRole("alert")).toHaveTextContent("Não foi possível carregar os fornecedores");
    expect(screen.getByLabelText("Fornecedor")).toBeEnabled();
  });

  it("sem permissão para ver fornecedores, a lista vem vazia e o ecrã diz porquê", () => {
    abrir({ estado: "semPermissao", fornecedores: [] });
    expect(screen.getByRole("status")).toHaveTextContent(/suppliers\.view|ver fornecedores/);
    expect([...(screen.getByLabelText("Fornecedor") as HTMLSelectElement).options].map((o) => o.textContent)).toEqual(["Sem fornecedor"]);
  });

  it("um fornecedor apagado no Compras fica na lista, marcado, e escolhido", () => {
    abrir({ valor: "f9", fornecedores: LISTA, atual: { id: "f9", nome: "Oficina Velha", apagado: true } });
    const campo = screen.getByLabelText("Fornecedor") as HTMLSelectElement;
    expect(campo.value).toBe("f9");
    expect(campo.selectedOptions[0].textContent).toBe("Oficina Velha (apagado no Compras)");
  });

  it("um fornecedor do ativo que a lista ainda não trouxe (a carregar) fica escolhido pelo nome, ou pelo identificador se o nome não veio", () => {
    abrir({ estado: "carregar", valor: "f1", fornecedores: [], atual: { id: "f1", nome: "Ferragens Silva", apagado: false } });
    expect((screen.getByLabelText("Fornecedor") as HTMLSelectElement).selectedOptions[0].textContent).toBe("Ferragens Silva");
    cleanup();
    abrir({ estado: "carregar", valor: "f1", fornecedores: [], atual: { id: "f1", nome: null, apagado: false } });
    expect((screen.getByLabelText("Fornecedor") as HTMLSelectElement).selectedOptions[0].textContent).toBe("f1");
  });

  it("um fornecedor que a lista traz não se repete mesmo que o ativo o tenha", () => {
    abrir({ valor: "f1", atual: { id: "f1", nome: "Ferragens Silva", apagado: false } });
    expect([...(screen.getByLabelText("Fornecedor") as HTMLSelectElement).options].filter((o) => o.value === "f1")).toHaveLength(1);
  });

  it("em inglês os estados também se dizem", () => {
    window.localStorage.setItem("language", "en");
    abrir({ estado: "carregar" });
    expect(screen.getByRole("status")).toHaveTextContent("Loading suppliers…");
  });
});
