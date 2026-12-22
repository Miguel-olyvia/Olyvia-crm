import { describe, expect, it } from "vitest";
import { FASES, type FaseNegocio } from "@/lib/bms/tipos";
import { PASSOS_VENDA, arranqueDoCliente, clienteComONome, faseAoMudarPara, passoDaFase, porPiso, seguinteDoNegocio } from "./regrasFluxo";

describe("os quatro passos do Pipeline", () => {
  it("cobrem todas as fases da base, cada uma uma só vez", () => {
    expect(PASSOS_VENDA.flatMap((p) => p.fases)).toEqual(FASES.map((f) => f.id));
    expect(passoDaFase("perdido")).toBeNull();
  });
  it("mudar para o passo onde já está não muda a fase exata", () => {
    expect(faseAoMudarPara("conhecer", "qualificacao")).toBe("qualificacao");
    expect(faseAoMudarPara("arranque", "levantamento")).toBe("levantamento");
    expect(faseAoMudarPara("proposta", "lead")).toBe("orcamento");
    expect(faseAoMudarPara("conhecer", "perdido")).toBe("lead");
  });
});

describe("o passo seguinte de um negócio", () => {
  const s = (fase: FaseNegocio, cliente_id: string | null = null) => seguinteDoNegocio({ fase, cliente_id });
  it("vai da conversa à proposta e da proposta ao cliente", () => {
    expect(s("lead")).toMatchObject({ tipo: "fase", fase: "orcamento" });
    expect(s("qualificacao")).toMatchObject({ tipo: "fase", fase: "orcamento" });
    expect(s("orcamento")).toMatchObject({ tipo: "valor", fase: "proposta" });
    expect(s("proposta")).toMatchObject({ tipo: "cliente" });
  });
  it("depois de aceite leva ao cliente; se o cliente falta, cria-o", () => {
    expect(s("contrato", "c1")).toMatchObject({ tipo: "abrir", clienteId: "c1" });
    expect(s("levantamento")).toMatchObject({ tipo: "cliente" });
    expect(s("em_servico", "c1")).toMatchObject({ tipo: "abrir" });
    expect(s("perdido")).toBeNull();
  });
});

describe("o cliente que já existe", () => {
  const lista = [{ nome: "Clínica do Parque" }, { nome: "Hotel" }];
  it("encontra pelo nome sem acentos, maiúsculas nem espaços a mais", () => {
    expect(clienteComONome("  clinica do  PARQUE", lista)?.nome).toBe("Clínica do Parque");
    expect(clienteComONome("Clínica", lista)).toBeNull();
    expect(clienteComONome("  ", lista)).toBeNull();
  });
});

describe("o arranque de um cliente", () => {
  const base = { edificios: 0, semAtivos: 0, contratosAtivos: 0, porArrancar: true };
  it("pede uma coisa de cada vez: edifício, ativos, avença, em serviço", () => {
    expect(arranqueDoCliente(base).seguinte).toBe("edificio");
    expect(arranqueDoCliente({ ...base, edificios: 2, semAtivos: 1 }).seguinte).toBe("ativos");
    expect(arranqueDoCliente({ ...base, edificios: 2 }).seguinte).toBe("contrato");
    expect(arranqueDoCliente({ ...base, edificios: 2, contratosAtivos: 1 }).seguinte).toBe("servico");
  });
  it("com tudo feito já não pede nada", () => {
    expect(arranqueDoCliente({ edificios: 1, semAtivos: 0, contratosAtivos: 1, porArrancar: false }).seguinte).toBeNull();
  });
  it("sem edifícios, o passo dos ativos não conta como feito", () => {
    expect(arranqueDoCliente(base).passos.find((p) => p.id === "ativos")?.feito).toBe(false);
  });
});

describe("os ativos por piso", () => {
  it("vão da cave para cima e os que não têm piso ficam no fim", () => {
    const g = porPiso([{ piso: "10" }, { piso: null }, { piso: "rc" }, { piso: "2" }, { piso: "-1" }, { piso: "Cobertura" }, { piso: "RC " }]);
    expect(g.map((x) => x.nome)).toEqual(["Piso -1", "Rés do chão", "Piso 2", "Piso 10", "Cobertura", "Sem piso"]);
    expect(g[1]!.ativos).toHaveLength(2);
  });
});
