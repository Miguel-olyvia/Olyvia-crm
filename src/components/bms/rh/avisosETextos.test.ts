import { describe, expect, it } from "vitest";
import { agrupar, contarTipos, prazoEmPalavras, proximaConsulta, type AvisoRh } from "./regrasAvisos";
import { ligacaoEmail, textoAcidente, textoConsulta, textoSaidaPessoa } from "./textosProntos";
import { declaracaoDeEstrangeiro, htmlDoDocumento, mapaDeFerias, termoDeEntrega } from "./documentosRh";

const a = (id: string, data_limite: string | null, x: Partial<AvisoRh> = {}): AvisoRh => ({ id, pessoa_id: null, tipo: "contrato", data_limite, titulo: id, mensagem: "", link: null, prioridade: "medium", estado: "aberto", nota: null, tratado_em: null, email_em: null, email_erro: null, ...x });
const P = { nome: "Ana Exemplo", empresa: "BM24", cargo: "Técnica", local: null };

describe("avisos do RH", () => {
  it("agrupa por urgência e põe o mais importante primeiro no mesmo dia", () => {
    const g = agrupar([a("d", null), a("c", "2027-03-01"), a("b", "2027-01-05"), a("b1", "2027-01-05", { prioridade: "high" }), a("a", "2026-12-28")], "2026-12-29");
    expect(g.map((x) => [x.id, x.avisos.map((y) => y.id)])).toEqual([["atrasado", ["a"]], ["semana", ["b1", "b"]], ["depois", ["c"]], ["sem_prazo", ["d"]]]);
  });
  it("diz o prazo em palavras, com o ano quando muda", () => {
    expect(prazoEmPalavras("2026-12-29", "2026-12-29")).toBe("É hoje");
    expect(prazoEmPalavras("2027-01-05", "2026-12-29")).toBe("Até 5 de janeiro de 2027, faltam 7 dias");
    expect(prazoEmPalavras("2026-12-20", "2026-12-29")).toBe("Era até 20 de dezembro");
  });
  it("conta por tipo, pela ordem fixa", () => expect(contarTipos([a("1", null, { tipo: "medicina" }), a("2", null), a("3", null)]).map((t) => [t.id, t.n])).toEqual([["contrato", 2], ["medicina", 1]]));
  it("a próxima consulta é a 2 anos, ou a 1 a partir dos 50", () => {
    expect(proximaConsulta("2026-05-10", "1990-01-01")).toBe("2028-05-10");
    expect(proximaConsulta("2026-05-10", "1976-05-10")).toBe("2027-05-10");
    expect(proximaConsulta("2026-05-10", "1976-05-11")).toBe("2028-05-10");
    expect(proximaConsulta("2028-02-29", null)).toBe("2030-02-28");
  });
});

describe("textos e documentos", () => {
  it("o email abre com o destinatário, o assunto e o texto certos", () => {
    const l = ligacaoEmail(textoConsulta(P, "periodica", "2027-02-01"), "consultas@exemplo.pt");
    expect(l.startsWith("mailto:consultas@exemplo.pt?subject=")).toBe(true);
    expect(decodeURIComponent(l)).toContain("Tipo de exame: Periódica\r\nData limite: 1 de fevereiro de 2027");
    expect(ligacaoEmail(textoConsulta(P, "periodica", null), "a@b.pt?bcc=x@y.pt")).not.toContain("?bcc=");
  });
  it("só diz o que se sabe", () => {
    const t = textoAcidente(P, { data: "2026-12-28", hora: "09:30:00", local: null, descricao: "Caiu.", parte_corpo: null, assistencia: null, testemunhas: null }).corpo;
    expect(t).toContain("Hora: 09:30");
    expect(t).not.toMatch(/Local:|null|undefined|Testemunhas/);
  });
  it("o email da saída fala das férias e do que falta devolver", () => {
    const t = textoSaidaPessoa(P, { iniciativa: "pessoa", ultimoDia: "2027-01-31", feriasDesde: "2027-01-25", ferias: 5, devolver: ["T-shirt"] }).corpo;
    expect(t).toContain("Tem 5 dias de férias por gozar. Ficam marcados a partir de 25 de janeiro de 2027.");
    expect(t).toContain("- T-shirt");
  });
  it("nada do que se escreve vira HTML", () => {
    const h = htmlDoDocumento(termoDeEntrega({ ...P, nome: "<img src=x onerror=alert(1)>" }, ["<script>x</script>"], "2026-12-29"));
    expect(h).not.toMatch(/<img|<script/);
    expect(htmlDoDocumento(declaracaoDeEstrangeiro(P, "2026-12-29"))).toContain("Parentesco");
    expect(mapaDeFerias("BM24", 2027, [{ nome: "Ana", periodos: [{ de: "2027-08-02", ate: "2027-08-13" }] }, { nome: "Rui", periodos: [] }]).corpo).toMatch(/2 de agosto a 13 de agosto.*Por marcar/);
  });
});
