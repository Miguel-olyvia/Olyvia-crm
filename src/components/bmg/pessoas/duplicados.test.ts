// CRM → Pessoas BMG: as contas dos «Possíveis duplicados» (cruzamento, motivos, quem fica, omissões, pedido e linhas da comparação).
import { describe, expect, it } from "vitest";
import { adaptarPessoa, type PessoaLida } from "./pessoasBmg";
import {
  cruzarPares, escolhasPorOmissao, linhasComparacao, pedidoJuntar, perguntar, quemFica, textoAviso, textoImpedimento, textosMotivos, type ParLido,
} from "./duplicados";
import { AGORA, MANUEL, TERESA, ligEdificio, ligLead, pessoa, portal } from "./fixturasPessoasBmg";

const p = (x: Partial<PessoaLida> & { id: string }) => adaptarPessoa(pessoa({ nome: "Ana Silva", ...x }), { leads: true, edificios: true }, AGORA);
const par = (a: string, b: string, x: Partial<ParLido> = {}): ParLido => ({ a, b, motivos: ["telefone"], forca: "forte", pode_juntar: true, impedimento: null, ...x });

describe("cruzarPares", () => {
  const ps = ["1", "2", "3"].map((id) => p({ id }));
  it("os fortes primeiro; fora os pares com alguém que não está na lista, consigo próprio ou repetidos", () => {
    const r = cruzarPares([par("1", "2", { forca: "provavel" }), par("1", "9"), par("3", "3"), par("3", "1"), par("2", "1")], ps);
    expect(r.map((x) => [x.a.id, x.b.id])).toEqual([["3", "1"], ["1", "2"]]);
  });
});

describe("textos", () => {
  it("motivos, aviso e impedimentos em palavras", () => {
    expect(textosMotivos(["telefone", "nome_igual", "nome_parecido", "novo" as never])).toEqual(["Mesmo telefone", "Mesmo nome", "Nome parecido"]);
    expect([textoAviso(1), textoAviso(3)]).toEqual(["1 possível duplicado", "3 possíveis duplicados"]);
    expect(textoImpedimento({ podeJuntar: true, impedimento: null })).toBeNull();
    expect(textoImpedimento({ podeJuntar: false, impedimento: "portal" })).toContain("Portal do cliente");
    expect(textoImpedimento({ podeJuntar: false, impedimento: "permissao" })).toContain("permissão");
    expect(textoImpedimento({ podeJuntar: false, impedimento: null })).toBeTruthy();
  });
});

describe("quemFica", () => {
  const cheia = p({ id: "1", ligacoes: [ligLead({ id: "l" }), ligEdificio({ id: "e" })], n_registos: 5 });
  it("o portal em vigor ganha às ligações; um revogado não conta", () => {
    expect(quemFica(cheia, p({ id: "2", portal: portal({ estado: "suspenso" }) }))).toBe("b");
    expect(quemFica(cheia, p({ id: "2", portal: portal({ estado: "revogado" }) }))).toBe("a");
  });
  it("senão, mais ligações + contactos registados; empate, a primeira", () => {
    expect(quemFica(p({ id: "2", n_registos: 6 }), cheia)).toBe("b");
    expect(quemFica(p({ id: "2", n_registos: 7 }), cheia)).toBe("a");
  });
});

describe("omissões e pedido", () => {
  const a = p({ id: "1", email: "ana@x.pt", telefone: "+351 912 345 678", notas: "Uma" });
  const b = p({ id: "2", email: "ANA@x.pt", telefone: "912345678", cargo: "CEO", notas: "Outra", entidade: "Lumen" });
  it("só se pergunta com dois valores diferentes (telefone pelos dígitos, email sem maiúsculas)", () => {
    expect((["nome", "email", "telefone", "entidade", "cargo", "notas"] as const).filter((k) => perguntar(k, a, b))).toEqual(["notas"]);
    expect(perguntar("email", a, p({ id: "3", email: "outra@x.pt" }))).toBe(true);
  });
  it("trocar quem fica recalcula, e o pedido diz sempre «fica»/«sai» em relação a quem fica", () => {
    expect(pedidoJuntar(a, b, "a", escolhasPorOmissao(a, b, "a"))).toEqual({
      fica_id: "1", sai_id: "2", campos: { nome: "fica", email: "fica", telefone: "fica", entidade: "sai", cargo: "sai", notas: "ambas" },
    });
    expect(pedidoJuntar(a, b, "b", escolhasPorOmissao(a, b, "b"))).toEqual({
      fica_id: "2", sai_id: "1", campos: { nome: "fica", email: "fica", telefone: "fica", entidade: "fica", cargo: "fica", notas: "ambas" },
    });
    expect(pedidoJuntar(a, b, "b", { ...escolhasPorOmissao(a, b, "b"), email: "a" }).campos.email).toBe("sai");
  });
  it("notas iguais ou só uma preenchida não ficam «ambas»", () => {
    expect(escolhasPorOmissao(a, p({ id: "3", notas: "Uma" }), "a").notas).toBe("a");
    expect(escolhasPorOmissao(a, p({ id: "3" }), "b").notas).toBe("a");
  });
});

describe("linhasComparacao", () => {
  const adaptar = (x: PessoaLida) => adaptarPessoa(x, { leads: true, edificios: true }, AGORA);
  it("ligações, contactos registados e portal; o portal só a quem o lê", () => {
    const ls = linhasComparacao(adaptar(TERESA), adaptar(MANUEL), true);
    expect(ls.map((l) => l.k)).toEqual(["nome", "email", "telefone", "entidade", "cargo", "notas", "ligacoes", "registos", "portal"]);
    expect(ls.find((l) => l.k === "ligacoes")).toMatchObject({ a: "1 lead: Castilho 39 · 1 edifício: Edifício Castilho 39", b: "1 edifício: Edifício Castilho 39" });
    expect(ls.find((l) => l.k === "registos")).toMatchObject({ a: "1", b: "0" });
    expect(ls.find((l) => l.k === "portal")).toMatchObject({ a: "Portal: pode aprovar", b: "Sem acesso ao portal" });
    expect(linhasComparacao(adaptar(TERESA), adaptar(MANUEL), false).some((l) => l.k === "portal")).toBe(false);
  });
});
