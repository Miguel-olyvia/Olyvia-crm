// 14/12 (Rúben): o gestor da obra (o «Responsável de obra»): escolhido no Estúdio da obra, com a pessoa do RH e o telefone; «é você» e
// «As minhas obras» pela pessoa da conta, ou pelo nome quando a obra só tem o nome.
import { describe, expect, it } from "vitest";
import { obraDeExemplo } from "./exemploObra";
import { acoes } from "../motor";
import { gestorDaObra, souGestorDe } from "../gestorObra";
import { gestoresDaObra } from "./agentesServidor";

function obra() {
  const r = obraDeExemplo();
  const avisos: string[] = [];
  const A = acoes(r.S, (a) => avisos.push(a.msg), (fn) => fn());
  return { ...r, A, avisos };
}

describe("o gestor da obra", () => {
  it("quem planeia escolhe-o (nome, pessoa e telefone) e tira-o; sem negocios.obra.planear não", () => {
    const { d, A } = obra();
    A.role("tecnico");
    A.gestorObra(d.id, { id: "p-adriana", nome: "Adriana Miguel", tel: "912 000 111" });
    expect(d.f.responsavel_id).toBeFalsy();
    A.role("operacoes");
    A.gestorObra(d.id, { id: "p-adriana", nome: "Adriana Miguel", tel: "912 000 111" });
    expect(gestorDaObra(d)).toEqual({ id: "p-adriana", nome: "Adriana Miguel", tel: "912 000 111" });
    expect(d.hist[0].t).toMatch(/Adriana Miguel é o gestor da obra/);
    // os avisos dos agentes no servidor encontram-no pelo nome, como antes
    expect(gestoresDaObra(d)).toContain("Adriana Miguel");
    A.gestorObra(d.id, null);
    expect(gestorDaObra(d)).toBeNull();
    expect(d.f.responsavel_id).toBeFalsy();
  });

  it("o «Responsável de obra» escrito à mão esquece a pessoa e o telefone do gestor de antes", () => {
    const { d, A } = obra();
    A.role("operacoes");
    A.gestorObra(d.id, { id: "p-mario", nome: "Mário Lima", tel: "913 000 222" });
    A.campo(d.id, "responsavel", "Marco Rodrigues");
    expect(gestorDaObra(d)).toEqual({ id: null, nome: "Marco Rodrigues", tel: null });
  });

  it("é a obra de quem entrou: pela pessoa; sem ela na obra, pelo nome (sem acentos nem maiúsculas)", () => {
    const comId = { f: { responsavel: "Mário Lima", responsavel_id: "p-mario" } };
    expect(souGestorDe(comId, { id: "p-mario", nome: "Outro nome" })).toBe(true);
    expect(souGestorDe(comId, { id: "p-adriana", nome: "Mário Lima" })).toBe(false);
    expect(souGestorDe(comId, { id: null, nome: "Mário Lima" })).toBe(false);
    const soNome = { f: { responsavel: "Mário Lima" } };
    expect(souGestorDe(soNome, { id: "p-x", nome: "mario  lima" })).toBe(true);
    expect(souGestorDe(soNome, { id: "p-x", nome: "Mário" })).toBe(false);
    expect(souGestorDe({ f: {} }, { id: "p-x", nome: "Mário Lima" })).toBe(false);
    expect(souGestorDe(soNome, null)).toBe(false);
  });
});
