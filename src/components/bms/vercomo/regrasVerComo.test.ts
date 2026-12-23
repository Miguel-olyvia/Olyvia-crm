import { afterEach, describe, expect, it } from "vitest";
import { deixarDeVerComo, exigirQueSejaEu, verComo, vistaAberta } from "@/lib/verComo";
import { lerGrupoVer, porEmpresa, procurar } from "./regrasVerComo";

const ana = { id: "u1", nome: "Ana Exemplo", papel: "Comercial", empresaId: "o1", permissoes: ["pessoas.view", "*"], administrador: false, escopo: null };
afterEach(deixarDeVerComo);

describe("ver como outra pessoa", () => {
  it("fica com as permissões dela, e um «*» nunca abre tudo", () => {
    verComo(ana);
    expect(vistaAberta()?.permissoes).toEqual(["pessoas.view"]);
    expect(vistaAberta()?.conjunto.has("*")).toBe(false);
  });
  it("enquanto dura não se grava nada; ao sair, volta-se a gravar", () => {
    expect(exigirQueSejaEu).not.toThrow();
    verComo(ana);
    expect(exigirQueSejaEu).toThrow("só a ver como Ana Exemplo");
    deixarDeVerComo();
    expect(exigirQueSejaEu).not.toThrow();
  });
  it("procura sem ligar a acentos nem à ordem das palavras", () => {
    const l = [{ n: "Inês Conceição", e: "BMClean" }, { n: "Rui Costa", e: "BM24" }];
    expect(procurar(l, "bmclean ines", (x) => [x.n, x.e])).toEqual([l[0]]);
    expect(procurar(l, "  ", (x) => [x.n])).toHaveLength(2);
  });
  it("um separador desconhecido abre a equipa", () => expect([lerGrupoVer(null), lerGrupoVer("x"), lerGrupoVer("clientes")]).toEqual(["equipa", "equipa", "clientes"]));
});

describe("a equipa por empresa", () => {
  it("quem trabalha em duas empresas aparece nas duas, com os papéis juntos, e a BMG Services vem primeiro", () => {
    const p = (empresa_id: string, papel: string) => ({ empresa_id, empresa: empresa_id, papel, codigo: null }), c = (id: string, papeis: ReturnType<typeof p>[]) => ({ id, nome: id, email: null, sou_eu: false, papeis });
    const g = porEmpresa([c("ana", [p("clean", "Gestora"), p("mae", "Comercial"), p("mae", "Financeira")]), c("rui", [p("clean", "Técnico")])], "mae");
    expect(g.map((x) => [x.id, x.pessoas.map((y) => `${y.conta.id}: ${y.papeis}`)])).toEqual([["mae", ["ana: Comercial, Financeira"]], ["clean", ["ana: Gestora", "rui: Técnico"]]]);
  });
});
