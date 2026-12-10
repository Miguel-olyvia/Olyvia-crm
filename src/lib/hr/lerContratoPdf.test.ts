/**
 * @vitest-environment node
 *
 * `lerContratoPdf`: a chamada a Edge `hr-ler-contrato` -- recusa antes de enviar o que nao e PDF ou passa dos 10 MB, envia o
 * PDF em base64 com a organizacao e a pessoa, e traduz os codigos de erro (o resto e «erro»). Nunca lanca.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const { invoke, capturar } = vi.hoisted(() => ({ invoke: vi.fn(), capturar: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke } } }));
vi.mock("@/lib/observability/captureFlowError", () => ({ captureFlowError: capturar }));

import { codigoDaLeitura, ficheiroEPdf, lerContratoPdf, MAX_PDF_BYTES } from "./lerContratoPdf";

const pdf = (conteudo = "%PDF-1.4 ola") => new File([conteudo], "c.pdf", { type: "application/pdf" });

beforeEach(() => {
  invoke.mockReset();
  capturar.mockReset();
});

describe("lerContratoPdf", () => {
  it("envia o PDF em base64 e devolve os campos tal como vieram", async () => {
    invoke.mockResolvedValue({ data: { campos: { tipo_contrato: "sem_termo" }, avisos: ["a"] }, error: null });
    const r = await lerContratoPdf({ organizationId: "org", pessoaId: "p1", ficheiro: pdf() });
    expect(r).toEqual({ ok: true, campos: { tipo_contrato: "sem_termo" }, avisos: ["a"] });
    expect(invoke).toHaveBeenCalledWith("hr-ler-contrato", {
      body: { organizationId: "org", pessoaId: "p1", mime: "application/pdf", b64: btoa("%PDF-1.4 ola") },
    });
  });

  it("nao envia o que nao e PDF nem o que passa dos 10 MB", async () => {
    expect(await lerContratoPdf({ organizationId: "o", pessoaId: "p", ficheiro: new File(["x"], "c.png", { type: "image/png" }) }))
      .toEqual({ ok: false, codigo: "nao_pdf" });
    const grande = pdf();
    Object.defineProperty(grande, "size", { value: MAX_PDF_BYTES + 1 });
    expect(await lerContratoPdf({ organizationId: "o", pessoaId: "p", ficheiro: grande })).toEqual({ ok: false, codigo: "grande" });
    expect(invoke).not.toHaveBeenCalled();
  });

  it("traduz o codigo do erro da Edge; so o inesperado vai ao registo", async () => {
    const resposta = (corpo: unknown) => ({ data: null, error: { context: { clone: () => ({ json: async () => corpo }) } } });
    invoke.mockResolvedValueOnce(resposta({ error: "limite" }));
    expect(await lerContratoPdf({ organizationId: "o", pessoaId: "p", ficheiro: pdf() })).toEqual({ ok: false, codigo: "limite" });
    expect(capturar).not.toHaveBeenCalled();
    invoke.mockResolvedValueOnce(resposta({ error: "nao_lido" }));
    expect(await lerContratoPdf({ organizationId: "o", pessoaId: "p", ficheiro: pdf() })).toEqual({ ok: false, codigo: "erro" });
    expect(capturar).toHaveBeenCalledTimes(1);
  });

  it("uma falha de rede nao lanca", async () => {
    invoke.mockRejectedValue(new Error("rede"));
    expect(await lerContratoPdf({ organizationId: "o", pessoaId: "p", ficheiro: pdf() })).toEqual({ ok: false, codigo: "erro" });
  });
});

describe("auxiliares", () => {
  it("codigoDaLeitura: os conhecidos passam, o resto e «erro»", () => {
    expect(codigoDaLeitura("sem_permissao")).toBe("sem_permissao");
    expect(codigoDaLeitura("pedido_invalido")).toBe("erro");
    expect(codigoDaLeitura(null)).toBe("erro");
  });
  it("ficheiroEPdf: pelo tipo, ou pela extensao sem tipo", () => {
    expect(ficheiroEPdf({ type: "application/pdf", name: "x" })).toBe(true);
    expect(ficheiroEPdf({ type: "", name: "x.PDF" })).toBe(true);
    expect(ficheiroEPdf({ type: "image/png", name: "x.pdf" })).toBe(false);
  });
});
