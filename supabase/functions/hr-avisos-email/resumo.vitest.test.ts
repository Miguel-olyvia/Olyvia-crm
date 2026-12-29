import { describe, expect, it, vi } from "vitest";
import { emailDosAvisos, enviarAvisos, prazoPorExtenso, type AvisoDoEmail, type LoteDoEmail } from "./resumo";

const aviso = (id: string, mais: Partial<AvisoDoEmail> = {}): AvisoDoEmail => ({
  id, tipo: "contrato", titulo: `Aviso ${id}`, mensagem: "O que fazer.", data_limite: "2027-01-20", link: "/rh-exemplo/avisos", prioridade: "medium", lembrete: false, ...mais,
});
const lote = (email: string, avisos: AvisoDoEmail[], smtp: string | null = "mae"): LoteDoEmail => ({ email, empresas: [{ id: "filha", nome: "BM24", smtp, avisos }] });

describe("email dos avisos do RH", () => {
  it("diz o prazo em palavras", () => {
    expect(prazoPorExtenso("2027-01-20", "2027-01-05")).toEqual({ texto: "Até 20 de janeiro", urgente: false });
    expect(prazoPorExtenso("2027-01-06", "2027-01-05").texto).toBe("É amanhã");
    expect(prazoPorExtenso("2027-01-01", "2027-01-05")).toEqual({ texto: "Passou a 1 de janeiro", urgente: true });
    expect(prazoPorExtenso(null, "2027-01-05").texto).toBe("Sem prazo");
  });
  it("escapa o que vem da base e não leva pormenores de saúde", () => {
    const { html, assunto } = emailDosAvisos(lote("a@b.pt", [aviso("1", { titulo: "<b>Ana</b>" }), aviso("2", { tipo: "medicina", mensagem: "Esteve 40 dias de baixa" })]), "2027-01-05", "https://x.pt");
    expect(html).toContain("&lt;b&gt;Ana&lt;/b&gt;");
    expect(html).not.toContain("40 dias de baixa");
    expect(html).toContain('href="https://x.pt/rh-exemplo/avisos"');
    expect(assunto).toBe("RH: 2 avisos novos");
  });
  it("a resposta a um pedido vai para a própria pessoa, sem prazo nem botão do RH", () => {
    const um = { ...lote("a@b.pt", [aviso("1", { tipo: "decisao", titulo: "O seu pedido de férias foi aprovado", mensagem: "Dia 04/01/2027.", data_limite: null, link: null })]), pessoal: true };
    const { assunto, html, texto } = emailDosAvisos(um, "2027-01-02", "https://x.pt");
    expect(assunto).toBe("O seu pedido de férias foi aprovado");
    expect(html).toContain("Dia 04/01/2027.");
    expect(html).not.toMatch(/Sem prazo|Ver na Olyvia|trata do RH/);
    expect(texto).toBe("BM24\n- O seu pedido de férias foi aprovado. Dia 04/01/2027.");
  });
  it("sem o endereço da aplicação, ou com um caminho estranho, não há ligações", () => {
    expect(emailDosAvisos(lote("a@b.pt", [aviso("1")]), "2027-01-05", null).html).not.toContain("href=");
    expect(emailDosAvisos(lote("a@b.pt", [aviso("1", { link: "//mau.pt" })]), "2027-01-05", "https://x.pt").html).not.toContain("mau.pt");
  });
  it("usa o email da empresa-mãe quando a filha não tem, e marca o que seguiu", async () => {
    const enviar = vi.fn(async () => undefined), marcar = vi.fn(async () => undefined), smtp = vi.fn(async (org: string) => (org === "mae" ? "caixa" : null));
    const r = await enviarAvisos({ lote: async () => [lote("a@b.pt", [aviso("1")]), lote("c@d.pt", [aviso("1"), aviso("2")])], smtp, enviar, marcar }, "2027-01-05", null);
    expect(r).toEqual({ emails: 2, falhas: 0, avisos: 2, erros: [] });
    expect(smtp).toHaveBeenCalledTimes(2);
    expect(marcar.mock.calls).toEqual([[["1"], null], [["2"], null]]);
  });
  it("um email que falha fica escrito; se mais ninguém o recebeu, não conta como enviado", async () => {
    const marcar = vi.fn(async () => undefined);
    const enviar = async (_: string, para: string) => { if (para === "mau@b.pt") throw new Error("Remetente recusado"); };
    const r = await enviarAvisos({ lote: async () => [lote("mau@b.pt", [aviso("1"), aviso("2")]), lote("bom@b.pt", [aviso("1")])], smtp: async () => "caixa", enviar, marcar }, "2027-01-05", null);
    expect(r).toMatchObject({ emails: 1, falhas: 1, avisos: 1, erros: ["Remetente recusado"] });
    expect(marcar.mock.calls).toEqual([[["1"], null], [["1", "2"], "Remetente recusado"]]);
  });
  it("sem email de envio em nenhuma empresa, diz porquê", async () => {
    const marcar = vi.fn(async () => undefined);
    const r = await enviarAvisos({ lote: async () => [lote("a@b.pt", [aviso("1")], null)], smtp: async () => null, enviar: async () => undefined, marcar }, "2027-01-05", null);
    expect(r.falhas).toBe(1);
    expect(marcar.mock.calls[0]).toEqual([["1"], "Nenhuma destas empresas tem o email de envio configurado."]);
  });
  it("uma caixa avariada não impede a da empresa-mãe, e uma marcação que falha não pára a volta", async () => {
    const enviar = vi.fn(async (smtp: string) => { if (smtp === "filha") throw new Error("Palavra-passe recusada"); });
    const r = await enviarAvisos({ lote: async () => [lote("a@b.pt", [aviso("1")]), lote("c@d.pt", [aviso("2")])], smtp: async (org) => org, enviar, marcar: async () => { throw new Error("gravar o envio: 500"); } }, "2027-01-05", null);
    expect(r).toEqual({ emails: 2, falhas: 0, avisos: 2, erros: ["gravar o envio: 500"] });
  });
});
