import { describe, expect, it } from "vitest";
import { horarioDoPosto } from "./orcamento/contas";
import { ativosDaListaRapida, oQueFalta, resumoMedidas, validarListaRapida } from "./regrasLevantamento";
import { avisoDoNegocio, seguinteDoNegocio } from "../regrasFluxo";
import { pedidoDeAjuda, validarPedidoPortal } from "../portal/regrasPortal";

const M = { areas: 3, m2: 120, equipamentos: 2, porIncluir: 2 }, NADA = { areas: 0, m2: 0, equipamentos: 0, porIncluir: 0 };

describe("o levantamento antes do orçamento", () => {
  it("diz o que falta, conforme os serviços", () => {
    expect(oQueFalta(["limpeza"], null, undefined)).toBe("edificio");
    expect(oQueFalta(["limpeza"], "b", NADA)).toBe("areas");
    expect(oQueFalta(["limpeza", "manutencao"], "b", { ...NADA, m2: 10, areas: 1 })).toBe("equipamentos");
    expect(oQueFalta(["concierge"], "b", NADA)).toBeNull();
    expect(oQueFalta([], "b", NADA)).toBe("areas");
    expect(oQueFalta(["limpeza", "manutencao"], "b", M)).toBeNull();
  });
  it("o passo seguinte passa a ser o levantamento só enquanto falta", () => {
    const n = { fase: "orcamento" as const, cliente_id: null };
    expect(seguinteDoNegocio(n, undefined, "2026-12-22", true)?.tipo).toBe("levantamento");
    expect(seguinteDoNegocio(n, undefined, "2026-12-22")?.tipo).toBe("orcamento");
    expect(seguinteDoNegocio({ fase: "lead", cliente_id: null }, undefined, "2026-12-22", true)?.tipo).toBe("ligar");
    const s = { proposta: "enviada" as const, validade: "2027-01-10", motivoRecusa: null, contrato: null, fatura: null };
    // uma proposta que já está com o cliente não volta atrás
    expect(seguinteDoNegocio({ fase: "proposta", cliente_id: "c" }, s, "2026-12-22", true)?.tipo).toBe("partilhar");
    expect(seguinteDoNegocio({ fase: "proposta", cliente_id: "c" }, { ...s, validade: "2026-12-01" }, "2026-12-22", true)?.tipo).toBe("levantamento");
  });
  it("um negócio nascido no 3D chama a atenção", () => {
    expect(avisoDoNegocio({ fase: "orcamento", origem: "edificio" }, undefined, "2026-12-22", (d) => d)?.urgente).toBe(true);
    expect(avisoDoNegocio({ fase: "orcamento" }, undefined, "2026-12-22", (d) => d)).toBeNull();
  });
  it("resume o que há", () => {
    expect(resumoMedidas(M)).toBe("3 áreas · 120 m² · 2 equipamentos");
    expect(resumoMedidas(NADA)).toBe("");
  });
});

describe("a lista rápida", () => {
  const area = { nome: "Escritório", m2: "1.250,5", uso: "Escritório" };
  it("valida", () => {
    expect(validarListaRapida([{ nome: "", m2: "", uso: "" }], [])).toMatch(/pelo menos/);
    expect(validarListaRapida([{ nome: "Copa", m2: "", uso: "" }], [])).toMatch(/Copa/);
    expect(validarListaRapida([{ nome: "", m2: "10", uso: "" }], [])).toMatch(/sem nome/);
    expect(validarListaRapida([area], [{ nome: "Extintor", quantos: "0" }])).toMatch(/Quantos/);
    expect(validarListaRapida([], [{ nome: "A", quantos: "200" }, { nome: "B", quantos: "200" }])).toMatch(/partes/);
    expect(validarListaRapida([area], [{ nome: "Extintor", quantos: "3" }])).toBeNull();
  });
  it("os postos de front desk levam o número e o horário, e o orçamento volta a lê-los", () => {
    const p = { nome: "Receção", quantos: "2", de: "08:00", ate: "20:00", dias: [1, 2, 3, 4, 5] };
    expect(validarListaRapida([], [], [p])).toBeNull();
    expect(validarListaRapida([], [], [{ ...p, dias: [] }])).toMatch(/dias/);
    expect(validarListaRapida([], [], [{ ...p, ate: "" }])).toMatch(/horário/);
    expect(validarListaRapida([], [], [{ ...p, quantos: "0" }])).toMatch(/Quantos/);
    const l = ativosDaListaRapida([area], [], [p]);
    expect(l.slice(1).map((a) => [a.nome, a.tipo, a.horario, a.pessoas_por_turno])).toEqual([["Receção 1", "posto", "08:00-20:00, dias úteis", 1], ["Receção 2", "posto", "08:00-20:00, dias úteis", 1]]);
    expect(new Set(l.map((a) => Object.keys(a).join())).size).toBe(1);
    for (const x of [p, { ...p, de: "22:30", ate: "06:30", dias: [1, 3, 6] }, { ...p, dias: [1, 2, 3, 4, 5, 6, 7] }, { ...p, dias: [7] }]) {
      const h = horarioDoPosto(ativosDaListaRapida([], [], [x])[0]!.horario);
      expect(h).toEqual({ hora: x.de, min: x.de === "22:30" ? 480 : 720, dias: x.dias });
    }
    expect(horarioDoPosto(ativosDaListaRapida([], [], [{ ...p, de: "00:00", ate: "00:00", dias: [6, 7] }])[0]!.horario)).toEqual({ hora: "00:00", min: 1440, dias: [6, 7] });
  });
  it("faz as linhas, todas com as mesmas colunas", () => {
    const l = ativosDaListaRapida([area, { nome: "", m2: "", uso: "" }], [{ nome: "Extintor", quantos: "2" }, { nome: "Elevador", quantos: "" }]);
    expect(l.map((a) => a.nome)).toEqual(["Escritório", "Extintor 1", "Extintor 2", "Elevador"]);
    expect(l[0]!.area_m2).toBe(1250.5);
    expect(new Set(l.map((a) => Object.keys(a).join())).size).toBe(1);
  });
});

it("o pedido de ajuda de um objeto do 3D já vai pronto a enviar", () => {
  const p = pedidoDeAjuda("b1", { nome: "Televisão", sala: null, piso: "Piso 1" });
  expect(validarPedidoPortal(p, ["b1"])).toBeNull();
  expect(p.descricao).toBe("Onde está: Piso 1.");
});
