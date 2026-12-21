// BMLar Beta (21/12/2026): os menus do catálogo (divisão, função, negócio) e as salas prontas para todos os negócios.
import { describe, expect, it } from "vitest";
import { MODELOS, modeloPorId, pegadaDoObjeto, type PisoC, type SalaC } from "../regrasConstrucao";
import { FUNCOES, NEGOCIOS, doNegocio, funcaoDoModelo, modelosDoMenu, separadoresDoMenu } from "../catalogoMenus";
import { SALAS_PRONTAS, mobilarSala } from "../regrasSalasProntas";

const sala = (id: string, x: number, z: number, larg: number, prof: number, extra: Partial<SalaC> = {}): SalaC => ({ id, nome: "Sala 1", x, z, larg, prof, chao: "mosaico", ativoId: null, ...extra });
const piso = (salas: SalaC[], extra: Partial<PisoC> = {}): PisoC => ({ nivel: 0, salas, paredes: [], aberturas: [], objetos: [], ligacoes: [], ...extra });

describe("os menus do catálogo", () => {
  it("todos os modelos que as salas prontas usam existem", () => {
    for (const s of SALAS_PRONTAS) for (const i of s.itens) expect(modeloPorId(i.modelo), `${s.id}: ${i.modelo}`).toBeDefined();
  });
  it("cada negócio tem modelos, e os novos estão no seu", () => {
    for (const n of NEGOCIOS) expect(MODELOS.some((m) => !m.oculto && doNegocio(m, n.id)), n.id).toBe(true);
    expect(doNegocio(modeloPorId("fogao_industrial")!, "restaurante")).toBe(true);
    expect(doNegocio(modeloPorId("montra_imoveis")!, "imobiliaria")).toBe(true);
    expect(doNegocio(modeloPorId("montra_imoveis")!, "loja")).toBe(false);
    expect(doNegocio(modeloPorId("marquesa")!, "clinica")).toBe(true);
    expect(doNegocio(modeloPorId("passadeira_corrida")!, "ginasio")).toBe(true);
  });
  it("a função de cada modelo bate certo com o que ele é", () => {
    expect(funcaoDoModelo(modeloPorId("cadeira")!)).toBe("assentos");
    expect(funcaoDoModelo(modeloPorId("secretaria")!)).toBe("mesas");
    expect(funcaoDoModelo(modeloPorId("estante")!)).toBe("arrumacao");
    expect(funcaoDoModelo(modeloPorId("sanita")!)).toBe("canalizacao");
    expect(funcaoDoModelo(modeloPorId("frigorifico")!)).toBe("eletrodomesticos");
    expect(funcaoDoModelo(modeloPorId("planta")!)).toBe("plantas");
    expect(funcaoDoModelo(modeloPorId("marquesa")!)).toBe("camas");
    // poucos ficam em «Outros»
    const outros = MODELOS.filter((m) => !m.oculto && funcaoDoModelo(m) === "outros");
    expect(outros.length).toBeLessThan(MODELOS.length * 0.15);
  });
  it("os separadores só mostram o que tem modelos; a pesquisa funciona em todos os menus", () => {
    expect(separadoresDoMenu("divisao").map((s) => s.id)).toContain("restauracao");
    expect(separadoresDoMenu("funcao").length).toBeLessThanOrEqual(FUNCOES.length);
    expect(separadoresDoMenu("negocio").map((s) => s.id)).toEqual(NEGOCIOS.map((n) => n.id));
    expect(modelosDoMenu("fogao", "negocio", "restaurante").map((m) => m.id)).toContain("fogao_industrial");
    expect(modelosDoMenu("fogao", "negocio", "ginasio")).toHaveLength(0);
    expect(modelosDoMenu("", "funcao", "assentos").every((m) => funcaoDoModelo(m) === "assentos")).toBe(true);
  });
});

describe("salas prontas", () => {
  it("mobila um escritório: secretárias com cadeira, tudo dentro da sala, nome e chão novos", () => {
    const p = piso([sala("a", 0, 0, 6, 5)]);
    const r = mobilarSala(p, "a", "escritorio")!;
    expect(r.postos).toBeGreaterThanOrEqual(5);
    const s = r.p.salas[0]!;
    expect(s.nome).toBe("Escritório");
    expect(s.chao).toBe("madeira");
    for (const o of r.p.objetos) {
      const f = pegadaDoObjeto(o);
      expect(o.x - f.larg / 2).toBeGreaterThanOrEqual(-0.011);
      expect(o.x + f.larg / 2).toBeLessThanOrEqual(6.011);
      expect(o.z - f.prof / 2).toBeGreaterThanOrEqual(-0.011);
      expect(o.z + f.prof / 2).toBeLessThanOrEqual(5.011);
    }
    const secretarias = r.p.objetos.filter((o) => o.modelo === "secretaria").length;
    const cadeiras = r.p.objetos.filter((o) => o.modelo === "cadeira").length;
    expect(secretarias).toBeGreaterThanOrEqual(2);
    expect(cadeiras).toBe(secretarias);
  });
  it("não tira o nome que a sala já tinha, e tira os objetos antigos de dentro (os de fora ficam)", () => {
    const p = piso([sala("a", 0, 0, 5, 5, { nome: "Direção" })], { objetos: [{ id: "o1", modelo: "planta", x: 2, z: 2, rot: 0 }, { id: "o2", modelo: "planta", x: 9, z: 9, rot: 0 }] });
    const r = mobilarSala(p, "a", "copa")!;
    expect(r.p.salas[0]!.nome).toBe("Direção");
    expect(r.p.objetos.some((o) => o.id === "o1")).toBe(false);
    expect(r.p.objetos.some((o) => o.id === "o2")).toBe(true);
  });
  it("deixa a porta livre", () => {
    const p = piso([sala("a", 0, 0, 4, 4)], { aberturas: [{ id: "d", tipo: "porta", x: 2, z: 0 }] });
    const r = mobilarSala(p, "a", "cozinha")!;
    for (const o of r.p.objetos) {
      const f = pegadaDoObjeto(o);
      const dx = Math.max(o.x - f.larg / 2 - 2, 0, 2 - (o.x + f.larg / 2)), dz = Math.max(o.z - f.prof / 2, 0);
      expect(Math.hypot(dx, dz), o.modelo).toBeGreaterThanOrEqual(0.74);
    }
  });
  it("uma casa de banho fica com azulejo nas quatro paredes; uma sala de restaurante com mesas e cadeiras", () => {
    const wc = mobilarSala(piso([sala("a", 0, 0, 3, 3)]), "a", "wc")!;
    expect(wc.p.salas[0]!.dentro).toEqual(["azulejo", "azulejo", "azulejo", "azulejo"]);
    const rest = mobilarSala(piso([sala("a", 0, 0, 8, 6)]), "a", "sala_refeicoes")!;
    expect(rest.p.objetos.filter((o) => o.modelo === "mesa_bistro").length).toBeGreaterThanOrEqual(4);
    expect(rest.p.objetos.filter((o) => o.modelo === "cadeira_bistro").length).toBeGreaterThanOrEqual(4);
  });
  it("todas as salas prontas mobilam uma sala de 6 × 5 sem rebentar", () => {
    for (const s of SALAS_PRONTAS) {
      const r = mobilarSala(piso([sala("a", 0, 0, 6, 5)]), "a", s.id)!;
      expect(r.postos, s.id).toBeGreaterThanOrEqual(3);
    }
  });
  it("sala ou tipo que não existe: null", () => {
    expect(mobilarSala(piso([sala("a", 0, 0, 4, 4)]), "x", "escritorio")).toBeNull();
    expect(mobilarSala(piso([sala("a", 0, 0, 4, 4)]), "a", "nada")).toBeNull();
  });
});
