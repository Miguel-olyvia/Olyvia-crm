import { describe, expect, it } from "vitest";
import { nomeNaZona } from "./ganttOrcamento";
import { divisaoNoNome } from "./divisoesNegocio";
import { divisaoDaTarefa, nomeCurtoTarefa } from "./estudioObra/planoVivo";

describe("9/12: tarefas na divisão da planta (zonas do orçamento)", () => {
  it("o MO Modelo troca a divisão do modelo pela da planta", () => {
    const n = `${nomeNaZona("MO Modelo Remodelação Completa - Casa de Banho Comum", "Casa de banho suite", true)} · eletricidade`;
    expect(n).toBe("MO Modelo Remodelação Completa - Casa de banho suite · eletricidade");
    expect(divisaoNoNome(n)).toBe("Casa de banho suite");
    expect(divisaoDaTarefa(n)).toBe("Casa de banho suite");
  });
  it("um serviço sem divisão ganha a da linha e mantém o nome curto", () => {
    const n = nomeNaZona("Instalação de Base de Duche", "Casa de banho social", false);
    expect(divisaoNoNome(n)).toBe("Casa de banho social");
    expect(nomeCurtoTarefa(n)).toBe("Base de Duche");
  });
  it("um serviço com « - » no nome fica com a divisão certa", () => {
    const n = nomeNaZona("Mão de Obra - Construção de Nicho", "Casa de banho suite", false);
    expect(divisaoNoNome(n)).toBe("Casa de banho suite");
    expect(divisaoDaTarefa(n)).toBe("Casa de banho suite");
  });
  it("o MO Modelo 0, 2 e 3 fica só com a divisão (sem o texto do modelo)", () => {
    const n = "MO Modelo 0 - Casa de Banho: Remoção de poliban até 100x100 + revestimento até 20cm · canalização";
    expect(divisaoNoNome(n)).toBe("Casa de Banho");
    expect(divisaoDaTarefa(n)).toBe("Casa de Banho");
  });
  it("os nomes de antes leem-se como antes", () => {
    expect(divisaoNoNome("MO Modelo Remodelação Completa - Cozinha · canalização")).toBe("Cozinha");
    expect(divisaoNoNome("Instalação de Base de Duche")).toBeNull();
  });
});
