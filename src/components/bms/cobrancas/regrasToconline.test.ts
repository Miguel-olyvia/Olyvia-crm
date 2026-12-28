import { describe, expect, it } from "vitest";
import { estadoDoDocumento, estaLigado, faltaNasSeries, numeroFechado, passoDaLigacao, podeAnular, podeEmitir, porConfirmar, validarLigacao, type DocumentoToc, type EstadoToc, type SerieToc } from "./regrasToconline";

const HOJE = "2026-12-28";
const E: EstadoToc = { pode: true, pode_ligar: true, estado: "ligado", api_url: null, serie_ft: null, serie_nc: null, isencao: null, ligado_em: "2026-12-28T10:00:00Z", ultimo_erro: null, ultimo_erro_em: null, ultima_leitura: null };
const D: DocumentoToc = { fatura_id: "f", origem: "olyvia", estado: "emitido", erp_id: "7", numero: "FT 1", total: 123, em_falta: 123, creditada: false, atcud: null, data: null, erro: null, aviso: null, pedido_em: null, lido_em: null };

describe("a ligação diz o passo que falta", () => {
  it("sem SQL, por ligar, com erro e ligada", () => {
    expect(passoDaLigacao(null, HOJE).texto).toContain("BMG 28");
    expect(passoDaLigacao({ ...E, estado: "por_ligar", ligado_em: null }, HOJE)).toMatchObject({ acao: "Ligar o TOConline", tom: "aviso" });
    expect(passoDaLigacao({ ...E, estado: "por_ligar", ligado_em: null, pode_ligar: false }, HOJE).acao).toBeNull();
    expect(passoDaLigacao({ ...E, ultimo_erro: "A licença acabou.", ultimo_erro_em: "2026-12-27T10:00:00Z" }, HOJE)).toMatchObject({ tom: "alerta", texto: "A licença acabou. Foi a 27 dez, às 10:00." });
    expect(passoDaLigacao({ ...E, ultima_leitura: "2026-12-28T15:20:00Z" }, HOJE)).toMatchObject({ tom: "ok", titulo: "TOConline ligado" });
  });
  it("uma primeira ligação que falhou não conta como ligada", () => {
    const x: EstadoToc = { ...E, estado: "erro", ligado_em: null, ultimo_erro: "Segredo errado." };
    expect(estaLigado(x)).toBe(false); expect(passoDaLigacao(x, HOJE)).toMatchObject({ acao: "Ligar o TOConline", tom: "alerta" });
    expect(estaLigado({ ...E, estado: "erro" })).toBe(true); expect(estaLigado(null)).toBe(false);
  });
});

describe("a fatura de cada cobrança", () => {
  it("o que ficou por saber, o que falhou e os avisos pedem uma pessoa", () => {
    for (const x of [{ estado: "a_emitir" }, { estado: "erro", erro: "x" }, { estado: "anulado" }, { estado: "nao_encontrado" }, { aviso: "Confirma." }] as Partial<DocumentoToc>[]) expect(estadoDoDocumento({ ...D, ...x }, HOJE)?.ver).toBe(true);
    expect(estadoDoDocumento(D, HOJE)?.ver).toBe(false); expect(estadoDoDocumento(undefined, HOJE)).toBeNull();
  });
  it("só se emite uma vez, ligado e com permissão", () => {
    const c = { estado: "preparada" as const, documento: null };
    expect(podeEmitir(c, undefined, E)).toBe(true);
    expect(podeEmitir(c, { ...D, estado: "erro" }, E)).toBe(true);
    expect(podeEmitir(c, { ...D, estado: "a_emitir" }, E)).toBe(false);
    expect(podeEmitir({ ...c, documento: "FT 1" }, undefined, E)).toBe(false);
    expect(podeEmitir({ ...c, estado: "anulada" }, undefined, E)).toBe(false);
    expect(podeEmitir(c, undefined, { ...E, pode: false })).toBe(false);
  });
  it("com fatura emitida só se anula depois da nota de crédito", () => {
    expect(podeAnular(undefined)).toBe(true); expect(podeAnular(D)).toBe(false); expect(podeAnular({ ...D, em_falta: 0 })).toBe(false); expect(podeAnular({ ...D, em_falta: 0, creditada: true })).toBe(true); expect(podeAnular({ ...D, origem: "mao" })).toBe(true);
    expect(numeroFechado(D)).toBe(true); expect(numeroFechado({ ...D, origem: "mao" })).toBe(false);
    expect(porConfirmar(D)).toBe(false); expect(porConfirmar({ ...D, erp_id: null })).toBe(true); expect(porConfirmar({ ...D, erp_id: null, origem: "mao" })).toBe(false);
  });
});

it("as séries: diz o que o contabilista tem de fazer", () => {
  const s: SerieToc = { id: "1", tipo: "FT", prefixo: "2026", at: "active", atcud: "X", omissao: true, ativa: true };
  expect(faltaNasSeries([s])).toBeNull(); expect(faltaNasSeries([])).toMatch(/crie/); expect(faltaNasSeries([{ ...s, at: "" }])).toMatch(/comunique/); expect(faltaNasSeries([{ ...s, tipo: "NC" }])).toMatch(/crie/);
});

it("os quatro valores: só endereços do TOConline, e o que já está guardado pode ficar em branco", () => {
  const f = { client_id: "a", secret: "b", oauth_url: "https://app1.toconline.pt/oauth", api_url: "https://api1.toconline.pt", serie_ft: "", serie_nc: "", isencao: "" };
  expect(validarLigacao(f, false)).toBeNull();
  expect(validarLigacao({ ...f, api_url: "https://toconline.pt.exemplo.com" }, false)).toMatch(/API/);
  expect(validarLigacao({ ...f, secret: " " }, false)).toMatch(/segredo/); expect(validarLigacao({ ...f, secret: "", oauth_url: "" }, true)).toBeNull();
  expect(validarLigacao({ ...f, isencao: "7" }, true)).toMatch(/M07/);
});
