import { describe, expect, it } from "vitest";
import {
  contarFiltros, entradasDoDiario, filtrarEntradas, formatarTexto, incidenciasEmAberto, limparMensagem, pedidosEmAberto, porDia, primeiraFrase,
  retemPagamento, rotuloDoDia, valorPendente,
} from "./diarioDados";
import type { EntradaDiario } from "../obraOps";

const hoje = new Date(2026, 11, 14, 12, 0);
const RECLAMACAO = "Infraspeak: Incidência pós-obra: O cliente manifesta insatisfação relativamente à sanita instalada, alegando que o equipamento é demasiado pequeno. "
  + "Em consequência, o cliente retém 25% do valor final da obra, ficando pendente o montante de 1.430,81 € até à resolução. Pedido 21643793";
const obra = (diario: EntradaDiario[], infraspeak: Record<string, unknown> | null = null) => ({ obra: { diario, plano: null, infraspeak } }) as never;

const D1056 = obra([
  { q: "8 set 2026, 09:16", quem: "Infraspeak · Supervisor Mudelar", k: "marco", t: "Infraspeak: Pedido criado no Infraspeak. Pedido 20002344" },
  { q: "8 set 2026, 09:16", quem: "Infraspeak · Supervisor Mudelar", k: "marco", t: "Infraspeak: 4 documentos e fotografias carregados: Proposta, Contrato, CC-2026-0218, Pedro Sá. Pedido 20002344" },
  { q: "24 nov 2026, 12:11", quem: "Infraspeak · Mensagens", k: "nota", t: "Infraspeak: pago\nOntem\nontem, 12:02\nobra concluída, porém o cliente quer trocar a sanita\nontem, 12:03\nFaturar Final de obra. Pedido 20002344" },
  { q: "9 dez 2026", quem: "Infraspeak · Supervisor Mudelar", k: "marco", t: "Infraspeak: Pedido fechado. Pedido 20002344" },
  { q: "9 dez 2026", quem: "Infraspeak · Olyvia", k: "marco", t: "Infraspeak: Fechada no Infraspeak a 09/12/2026. O plano previa acabar a 28/09/2026: 49 dias úteis de atraso real. Pedido 20002344" },
  { q: "9 dez 2026, 10:51", quem: "Infraspeak · Supervisor Mudelar", k: "marco", t: "Infraspeak: Incidência pós-obra criada no Infraspeak. Pedido 21643793" },
  { q: "9 dez 2026, 10:57", quem: "Infraspeak · Supervisor Mudelar", k: "ocorrencia", t: RECLAMACAO },
  { q: "9 dez 2026, 10:58", quem: "Infraspeak · Supervisor Mudelar", k: "marco", t: "Infraspeak: Incidência pós-obra: 4 documentos e fotografias carregados. Pedido 21643793" },
  { q: "14 dez 2026, 16:09", quem: "Olyvia (a pedido do Rúben)", k: "marco", t: "As 15 tarefas voltaram a por fazer." },
  { q: "13 dez 2026, 17:40", quem: "Abdul", k: "horas", t: "Base de duche: registo do dia (6 h)", fotos: ["data:image/png;base64,AAA"] },
], { incidencias: [{ pedido: "21643793", tipo: "Incidência pós-obra", estado: "aberto" }], incidenciasAbertas: ["21643793"] });

describe("o diário da obra (14/12)", () => {
  it("texto: datas por extenso e euros à portuguesa", () => {
    expect(formatarTexto("Fechada a 09/12/2026 e revista a 10-12-2026")).toBe("Fechada a 9 de dezembro de 2026 e revista a 10 de dezembro de 2026");
    expect(formatarTexto("pendente 1.430,81 € e 383.76€")).toBe("pendente 1430,81 € e 383,76 €");
    expect(formatarTexto("valor 12500 euros")).toMatch(/^valor 12\s500,00 €$/);
  });
  it("o essencial de uma reclamação: valor pendente e retenção", () => {
    expect(valorPendente(RECLAMACAO)).toBeCloseTo(1430.81);
    expect(retemPagamento(RECLAMACAO)).toBe(true);
    expect(retemPagamento("O técnico reteve a porta")).toBe(false);
    expect(retemPagamento("Informa que não pretende proceder ao pagamento dos 25% finais.")).toBe(true);
    expect(primeiraFrase("Uma frase curta e clara. A segunda.")).toBe("Uma frase curta e clara.");
  });
  it("as mensagens do Infraspeak sem o ruído do ecrã de lá", () => {
    expect(limparMensagem("Inicio de obra faturado\nA\nAdministrativo")).toBe("Inicio de obra faturado");
    expect(limparMensagem("pago\nOntem\nontem, 12:02\nobra concluída")).toBe("pago\nobra concluída");
  });
  it("cada linha com tipo, título curto, origem e pedido à parte (sem «Infraspeak:»)", () => {
    const L = entradasDoDiario(D1056, hoje);
    expect(L.some((e) => /Infraspeak:|Pedido \d/.test(e.titulo + e.texto))).toBe(false);
    const criada = L.find((e) => e.titulo === "Incidência pós-obra aberta")!;
    expect(criada).toMatchObject({ tipo: "incidencia", origem: "Infraspeak", pedido: "21643793", quem: "Supervisor Mudelar", hora: "10:51" });
    const recl = L.find((e) => e.texto.startsWith("O cliente manifesta"))!;
    expect(recl).toMatchObject({ tipo: "incidencia", titulo: "Incidência pós-obra", contexto: "Incidência pós-obra" });
    expect(recl.essencial).toEqual({ porResolver: true, valorPendente: 1430.81, retem: true });
    expect(L.find((e) => e.titulo === "Pedido fechado")?.tipo).toBe("fecho");
    const fechada = L.find((e) => e.titulo.startsWith("Fechada no Infraspeak"))!;
    expect(fechada.titulo).toBe("Fechada no Infraspeak a 9 de dezembro de 2026.");
    expect(fechada.texto).toBe("O plano previa acabar a 28 de setembro de 2026: 49 dias úteis de atraso real");
    const anexos = L.find((e) => e.pedido === "20002344" && e.anexos)!;
    expect(anexos).toMatchObject({ tipo: "anexos", titulo: "4 documentos e fotografias", anexos: { n: 4, nomes: ["Proposta", "Contrato", "CC-2026-0218", "Pedro Sá"] } });
    expect(L.find((e) => e.quem === "Abdul")).toMatchObject({ tipo: "tecnico", origem: "Técnico" });
    expect(L.find((e) => e.quem.startsWith("Olyvia"))).toMatchObject({ tipo: "olyvia", origem: "Olyvia" });
  });
  it("por dia, o mais recente primeiro, e por hora dentro do dia", () => {
    const G = porDia(entradasDoDiario(D1056, hoje));
    expect(G.map((g) => g.dia)).toEqual(["2026-12-14", "2026-12-13", "2026-12-09", "2026-11-24", "2026-09-08"]);
    const h = G[2].L.map((e) => e.hora).filter(Boolean);
    expect(h).toEqual(["10:58", "10:57", "10:51"]);
    expect(rotuloDoDia("2026-12-09", hoje)).toBe("Quarta, 9 de dezembro");
    expect(rotuloDoDia("2026-12-14", hoje)).toBe("Hoje · Segunda, 14 de dezembro");
    expect(rotuloDoDia("2025-12-09", hoje)).toBe("Terça, 9 de dezembro de 2025");
  });
  it("as incidências em aberto ficam à parte com o essencial", () => {
    expect([...pedidosEmAberto(D1056)]).toEqual(["21643793"]);
    const L = entradasDoDiario(D1056, hoje);
    const [x] = incidenciasEmAberto(D1056, L);
    expect(x).toMatchObject({ pedido: "21643793", tipo: "Incidência pós-obra", valorPendente: 1430.81, retem: true, registos: 3 });
    expect(x.problema).toMatch(/^O cliente manifesta insatisfação/);
  });
  it("uma incidência fechada não fica em cima", () => {
    const D = obra([], { incidencias: [{ pedido: "1", estado: "fechado" }], incidenciasAbertas: [] });
    expect(pedidosEmAberto(D).size).toBe(0);
  });
  it("filtros e pesquisa (sem acentos)", () => {
    const L = entradasDoDiario(D1056, hoje);
    const n = contarFiltros(L);
    expect(n.tudo).toBe(L.length);
    expect(n.incidencias).toBe(3);
    expect(n.fotografias).toBe(3);
    expect(filtrarEntradas(L, "infraspeak", "").every((e) => e.origem === "Infraspeak")).toBe(true);
    expect(filtrarEntradas(L, "tudo", "insatisfacao")).toHaveLength(1);
    expect(filtrarEntradas(L, "tudo", "21643793")).toHaveLength(3);
  });
});
