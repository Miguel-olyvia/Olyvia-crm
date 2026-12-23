import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { PEDIDO_VAZIO, avisoDaEntrada, enderecoDoContacto, esperaChamada, haQuanto, leituraParada, lerChegada, paraColarNoSite, primeiroQuemEspera, problemaDoPedido } from "./regrasEntradas";

const COD = "ab12cd34ef56ab78", AGORA = Date.parse("2026-12-22T12:00:00Z"), ha = (min: number) => new Date(AGORA - min * 60_000).toISOString();

describe("os endereços da página de contacto", () => {
  it("leva o código e, para as redes, o canal; a página lê os dois", () => {
    const u = new URL(enderecoDoContacto("https://x.pt", COD, "redes"));
    expect(lerChegada(u.search, "", "x.pt")).toMatchObject({ codigo: COD, canal: "redes" });
    expect(lerChegada(new URL(enderecoDoContacto("https://x.pt", COD, "site")).search, "", "x.pt")).toMatchObject({ codigo: COD, canal: null });
  });
  it("um código que não é código fica sem código", () => {
    expect(lerChegada("?f=abc", "", "x.pt").codigo).toBeNull();
    expect(lerChegada(`?f=${COD}%27--`, "", "x.pt").codigo).toBeNull();
  });
  it("guarda a campanha e só o nome do site de onde a pessoa vem", () => {
    expect(lerChegada(`?f=${COD}&utm_source=instagram&utm_campaign=Natal`, "https://site.pt/pagina?nome=ana", "x.pt")).toMatchObject({ utm_source: "instagram", campanha: "Natal", vinda_de: "site.pt" });
    expect(lerChegada(`?f=${COD}`, "https://x.pt/outra", "x.pt").vinda_de).toBeNull();
    expect(lerChegada(`?f=${COD}`, "isto não é um endereço", "x.pt").vinda_de).toBeNull();
  });
  it("o código para colar no site é um iframe só, com o endereço lá dentro", () => {
    const h = paraColarNoSite("https://x.pt", COD);
    expect(h).toMatch(/^<iframe [^<>]*><\/iframe>$/);
    expect(h).toContain(`src="https://x.pt/bmg/contacto?f=${COD}"`);
  });
});

describe("o que falta no pedido", () => {
  const bom = { ...PEDIDO_VAZIO, nome: "Ana", telefone: "912 345 678" };
  it("chega o nome e o telefone", () => expect(problemaDoPedido(bom)).toBeNull());
  it("diz o campo que falta corrigir", () => {
    expect(problemaDoPedido({ ...bom, nome: " " })?.campo).toBe("nome");
    expect(problemaDoPedido({ ...bom, telefone: "" })?.campo).toBe("telefone");
    expect(problemaDoPedido({ ...bom, telefone: "912 345" })?.campo).toBe("telefone");
    expect(problemaDoPedido({ ...bom, email: "ana@" })?.campo).toBe("email");
    // um endereço que levava mais destinatários à boleia
    expect(problemaDoPedido({ ...bom, email: "a@b.pt?bcc=x@y.pt" })?.campo).toBe("email");
    expect(problemaDoPedido({ ...bom, email: "ana.silva+bmg@sub.exemplo.pt" })).toBeNull();
  });
});

describe("quem está à espera de uma chamada", () => {
  const n = { fase: "lead" as const, entrada_em: ha(12), entradas: 1, ultima_chamada_em: null };
  it("diz há quanto tempo", () => {
    expect([1, 12, 59, 60, 47 * 60, 48 * 60].map((m) => haQuanto(ha(m), AGORA))).toEqual(["agora mesmo", "há 12 min", "há 59 min", "há 1 h", "há 47 h", "há 2 dias"]);
    // o relógio do aparelho atrasado não dá tempos negativos
    expect(haQuanto(ha(-5), AGORA)).toBe("agora mesmo");
    expect(avisoDaEntrada(n, AGORA)).toEqual({ texto: "Pediu contacto há 12 min", tom: "azul", urgente: true });
  });
  it("deixa de esperar quando se liga, e volta a esperar se pedir outra vez", () => {
    expect(esperaChamada({ ...n, ultima_chamada_em: ha(5) })).toBe(false);
    expect(avisoDaEntrada({ ...n, entradas: 2, ultima_chamada_em: ha(600) }, AGORA)?.texto).toBe("Voltou a pedir contacto há 12 min");
  });
  it("quem já tem uma proposta e pede contacto também se vê", () => expect(avisoDaEntrada({ ...n, fase: "proposta", entradas: 2 }, AGORA)?.texto).toBe("Voltou a pedir contacto há 12 min"));
  it("avisa quando os formulários deixam de ser lidos, e só aí", () => {
    const f = { ativo: true, ligado_em: ha(600), verificado_em: ha(2) };
    expect(leituraParada(f, AGORA)).toBeNull();
    expect(leituraParada({ ...f, verificado_em: ha(180) }, AGORA)).toBe("há 3 h");
    expect(leituraParada({ ...f, ligado_em: ha(3), verificado_em: null }, AGORA)).toBeNull();
    expect(leituraParada({ ...f, ativo: false, verificado_em: ha(180) }, AGORA)).toBeNull();
  });
  it("vem primeiro, do pedido mais recente para o mais antigo, e o resto fica como estava", () => {
    const l = [{ id: "a", fase: "lead" as const }, { ...n, id: "b", entrada_em: ha(300) }, { id: "c", fase: "lead" as const }, { ...n, id: "d" }, { ...n, id: "e", ultima_chamada_em: ha(1) }];
    expect(primeiroQuemEspera(l).map((x) => x.id)).toEqual(["d", "b", "a", "c", "e"]);
  });
  it("não mexe nas leads criadas à mão nem no que já fechou", () => {
    expect(avisoDaEntrada({ fase: "lead" }, AGORA)).toBeNull();
    expect(avisoDaEntrada({ ...n, fase: "em_servico" }, AGORA)).toBeNull();
    expect(avisoDaEntrada({ ...n, fase: "perdido" }, AGORA)).toBeNull();
  });
});

describe("a página dentro de outros sites", () => {
  const cfg = JSON.parse(readFileSync(resolve(__dirname, "../../../../vercel.json"), "utf8")) as { headers: { source: string; headers: { key: string; value: string }[] }[] };
  const geral = new RegExp(`^${cfg.headers[0]!.source}$`);
  it("só a página de contacto da BMG sai da regra que proíbe molduras", () => {
    expect(geral.test("/bmg/contacto")).toBe(false);
    for (const p of ["/bmg/meu", "/bmg/proposta", "/bmg/pipeline", "/bmg/contactos", "/bmg/contacto/x", "/auth"]) expect(geral.test(p), p).toBe(true);
    const h = cfg.headers.find((x) => x.source === "/bmg/contacto")!.headers;
    expect(h.find((x) => x.key === "Content-Security-Policy")!.value).toContain("frame-ancestors https:");
    expect(h.some((x) => x.key === "X-Frame-Options")).toBe(false);
  });
});
