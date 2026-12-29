import { describe, expect, it } from "vitest";
import {
  ausenciasPorExtenso, COLUNAS_DO_MAPA, colunaDoValor, faltasDoMapa, linhaDoMapa, linhasDoCartao, prazoDoMapa,
  type DiaDoMapa, type PessoaDoMapa, type ValorDoMes,
} from "./mapaVariaveis";
import type { FaltaDoPeriodo } from "./descontoFalta";

const dia = (iso: string, extra: Partial<DiaDoMapa> = {}): DiaDoMapa => ({ iso, categoriaAusencia: null, planeadoMinutos: 480, realizadoMinutos: 480, ...extra });
const falta = (extra: Partial<FaltaDoPeriodo> = {}): FaltaDoPeriodo => ({
  data: "2026-12-10", minutos: 240, estado: "activa", justificacao_estado: "sem_justificacao", remunerada: false, motivo_codigo: "outro", ...extra,
});
const valor = (extra: Partial<ValorDoMes>): ValorDoMes => ({ tipo: "manual", descricao: "Valor", valor: 100, quantidade: null, coluna: null, ...extra });
const pessoa = (extra: Partial<PessoaDoMapa> = {}): PessoaDoMapa => ({
  id: "p1", nome: "Ana", dias: [], faltas: [], diasDeRefeicao: 20, diasDeRefeicaoAHora: 0, valorDeRefeicaoAHora: 0, isencaoHorario: false,
  duodecimosPct: 100, minutosExtra50: 0, minutosExtra75: 0, minutosExtra100: 0, valores: [], minutosNoturnos: 0, ...extra,
});
const coluna = (p: PessoaDoMapa, nome: (typeof COLUNAS_DO_MAPA)[number]) => linhaDoMapa(p).valores[COLUNAS_DO_MAPA.indexOf(nome)];

describe("mapa das variáveis do mês", () => {
  it("tem as 16 colunas do modelo e uma célula por coluna", () => {
    expect(COLUNAS_DO_MAPA).toHaveLength(16);
    expect(linhaDoMapa(pessoa()).valores).toHaveLength(16);
  });

  it("separa as faltas justificadas das injustificadas, em horas", () => {
    const p = pessoa({ faltas: [falta(), falta({ data: "2026-12-11", minutos: 90, justificacao_estado: "justificada" })] });
    expect(coluna(p, "Faltas Injustificadas (Horas)")).toBe(4);
    expect(coluna(p, "Faltas Justificadas (Horas)")).toBe(1.5);
  });

  it("não conta faltas anuladas, atrasos dentro da tolerância nem mais do que as horas do dia", () => {
    expect(faltasDoMapa({ dias: [], faltas: [falta({ estado: "anulada" }), falta({ motivo_codigo: "atraso", minutos: 5 })] }).injustificadas).toBe(0);
    const r = faltasDoMapa({ dias: [], faltas: [falta({ minutos: 300 }), falta({ minutos: 300 })], limiteFaltaPorDia: { "2026-12-10": 480 } });
    expect(r.injustificadas).toBe(480);
  });

  it("uma baixa vai para as observações e não para as faltas", () => {
    const dias = ["2026-12-03", "2026-12-04"].map((d) => dia(d, { categoriaAusencia: "doenca", ausenciaRemunerada: false, realizadoMinutos: 0 }));
    const p = pessoa({ dias, faltas: dias.map((d) => falta({ data: d.iso, minutos: 480, ausenciaNaoPaga: true })) });
    expect(coluna(p, "Faltas Injustificadas (Horas)")).toBe(0);
    expect(coluna(p, "Faltas Justificadas (Horas)")).toBe(0);
    expect(coluna(p, "Observações")).toContain("Baixa médica de 03/12/2026 a 04/12/2026");
  });

  it("um fim de semana não parte a baixa, um dia de trabalho parte", () => {
    const baixa = (iso: string) => dia(iso, { categoriaAusencia: "doenca", realizadoMinutos: 0 });
    const folga = (iso: string) => dia(iso, { planeadoMinutos: 0, realizadoMinutos: 0 });
    expect(ausenciasPorExtenso([baixa("2026-12-04"), folga("2026-12-05"), folga("2026-12-06"), baixa("2026-12-07")])).toEqual(["Baixa médica de 04/12/2026 a 07/12/2026"]);
    expect(ausenciasPorExtenso([baixa("2026-12-01"), dia("2026-12-02"), baixa("2026-12-03")])).toHaveLength(2);
  });

  it("uma ausência justificada e paga conta nas justificadas e diz-se que é paga", () => {
    const p = pessoa({ dias: [dia("2026-12-02", { categoriaAusencia: "falta_justificada", ausenciaRemunerada: true, realizadoMinutos: 0 })] });
    expect(coluna(p, "Faltas Justificadas (Horas)")).toBe(8);
    expect(coluna(p, "Observações")).toContain("8 h de falta justificada são pagas");
  });

  it("prémios, comissões e gratificações cada um na sua coluna; o resto nas observações", () => {
    const p = pessoa({
      valores: [
        valor({ descricao: "Prémio de assiduidade", valor: 50 }), valor({ descricao: "Comissões de dezembro", valor: 120.5 }),
        valor({ descricao: "Extra de fim de ano", valor: 200, coluna: "gratificacoes" }), valor({ descricao: "Acerto de novembro", valor: -30 }),
        valor({ tipo: "ajudas", valor: 131.78, quantidade: 2 }), valor({ tipo: "km", valor: 40, quantidade: 100 }),
      ],
    });
    expect(coluna(p, "Prémios/Bónus (€)")).toBe(50);
    expect(coluna(p, "Comissões (€)")).toBe(120.5);
    expect(coluna(p, "Gratificações de Balanço (€)")).toBe(200);
    expect(coluna(p, "Ajudas de Custo (N.º Dias)")).toBe(2);
    expect(coluna(p, "Ajudas de Custo (€)")).toBe(131.78);
    expect(coluna(p, "Quilómetros (N.º Km)")).toBe(100);
    expect(coluna(p, "Observações")).toContain("Acerto de novembro: -30 €");
  });

  it("a coluna do código manda sobre as palavras", () => {
    expect(colunaDoValor(valor({ descricao: "Prémio", coluna: "comissoes" }))).toBe("comissoes");
    expect(colunaDoValor(valor({ descricao: "Bónus" }))).toBe("premios");
    expect(colunaDoValor(valor({ descricao: "Subsídio" }))).toBeNull();
  });

  it("horas extra em horas, pelas três percentagens, e avisa quando a regra é outra", () => {
    const p = pessoa({ minutosExtra50: 60, minutosExtra75: 45, minutosExtra100: 120, percentagens: { base: 50, seguintes: 75, feriado: 100 } });
    expect([coluna(p, "Horas Extra a 50%"), coluna(p, "Horas Extra a 75%"), coluna(p, "Horas Extra a 100%")]).toEqual([1, 0.75, 2]);
    expect(coluna(p, "Observações")).toBe("");
    expect(coluna({ ...p, percentagens: { base: 25, seguintes: 75, feriado: 100 } }, "Observações")).toContain("primeira hora a 25 %");
  });

  it("o prazo é o dia 5 do mês seguinte, também em dezembro", () => {
    expect(prazoDoMapa(2026, 12)).toBe("2027-01-05");
    expect(prazoDoMapa(2027, 1)).toBe("2027-02-05");
  });

  it("o cartão refeição só leva quem recebe em cartão e tem valor", () => {
    expect(linhasDoCartao([
      { id: "a", nome: "Rui", emCartao: true, dias: 20, valor: 209.2 }, { id: "b", nome: "Ana", emCartao: true, dias: 0, valor: 0 },
      { id: "c", nome: "Eva", emCartao: false, dias: 20, valor: 123 },
    ])).toEqual([{ pessoaId: "a", nome: "Rui", dias: 20, valor: 209.2 }]);
  });
});
