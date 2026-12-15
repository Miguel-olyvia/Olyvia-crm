// BMG-Services (fase 1): as regras das ocorrências do lado do ecrã (regras.ts): a porta da corretiva (estimativa → aprovação →
// execução; BMG010 no servidor), o só leitura das outras empresas, a decisão do cliente, o material e o SLA.
import { describe, expect, it } from "vitest";
import type { EstimativaResumo, OcorrenciaResumo } from "@/hooks/bmg/tipos";
import {
  SO_LEITURA, estadoSla, passoCorretiva, podeDecidirEstimativa, podeEstimar, podeNota, podeIniciar, podeMudarPara, podeRegistarMaterial, portaCorretiva,
} from "./regras";

type Oc = Pick<OcorrenciaResumo, "tipo" | "estado" | "pode_editar" | "pode_aprovar" | "estimativa" | "pode_executar">;
const est = (estado: EstimativaResumo["estado"]): EstimativaResumo => ({ id: "e1", versao: 1, valor: 120, estado, enviada_em: null, decidida_em: null });
const oc = (o: Partial<Oc> = {}): Oc => ({ tipo: "corretiva", estado: "aberta", pode_editar: true, pode_executar: true, pode_aprovar: false, estimativa: null, ...o });

describe("porta da corretiva", () => {
  it("sem estimativa não inicia nem resolve, e diz porquê", () => {
    const p = podeIniciar(oc());
    expect(p.ok).toBe(false);
    expect(p.porque).toMatch(/Falta a estimativa/);
    expect(podeMudarPara(oc(), "resolvida").ok).toBe(false);
  });

  it("com a estimativa enviada aguarda a aprovação; recusada pede nova versão", () => {
    expect(podeIniciar(oc({ estimativa: est("enviada") })).porque).toMatch(/aguarda aprovação/);
    expect(podeIniciar(oc({ estimativa: est("recusada") })).porque).toMatch(/recusou/);
    expect(podeIniciar(oc({ estimativa: est("rascunho") })).ok).toBe(false);
  });

  it("com a estimativa aprovada já inicia e resolve", () => {
    const o = oc({ estimativa: est("aprovada") });
    expect(podeIniciar(o)).toEqual({ ok: true, porque: "" });
    expect(podeMudarPara({ ...o, estado: "em_curso" }, "resolvida").ok).toBe(true);
  });

  it("preventivas e pedidos não têm porta", () => {
    expect(portaCorretiva(oc({ tipo: "preventiva" })).ok).toBe(true);
    expect(podeIniciar(oc({ tipo: "pedido" })).ok).toBe(true);
  });

  it("reabrir não pede estimativa; o mesmo estado não é mudança", () => {
    expect(podeMudarPara(oc({ estado: "resolvida" }), "aberta").ok).toBe(true);
    expect(podeMudarPara(oc({ estado: "aberta", tipo: "pedido" }), "aberta").ok).toBe(false);
  });

  it("os passos acompanham o fluxo", () => {
    expect(passoCorretiva(oc())).toBe(0);
    expect(passoCorretiva(oc({ estimativa: est("enviada") }))).toBe(1);
    expect(passoCorretiva(oc({ estimativa: est("aprovada") }))).toBe(2);
    expect(passoCorretiva(oc({ estimativa: est("aprovada"), estado: "resolvida" }))).toBe(3);
  });
});

describe("só leitura (ocorrências de outras empresas)", () => {
  const alheia = oc({ tipo: "pedido", pode_editar: false, pode_executar: false });
  it("não muda o estado, não estima e não regista material", () => {
    expect(podeIniciar(alheia)).toEqual({ ok: false, porque: SO_LEITURA });
    expect(podeEstimar({ ...alheia, tipo: "corretiva" }).porque).toBe(SO_LEITURA);
    expect(podeRegistarMaterial(alheia).porque).toBe(SO_LEITURA);
  });
});

describe("técnico: executa, não edita (bmg.ocorrencias.executar)", () => {
  const tecnico = oc({ tipo: "pedido", pode_editar: false, pode_executar: true });
  it("inicia, conclui e regista material, mas não estima", () => {
    expect(podeIniciar(tecnico).ok).toBe(true);
    expect(podeMudarPara({ ...tecnico, estado: "em_curso" }, "resolvida").ok).toBe(true);
    expect(podeRegistarMaterial(tecnico).ok).toBe(true);
    expect(podeEstimar({ ...tecnico, tipo: "corretiva" }).porque).toMatch(/responsável/);
  });
  it("a porta da corretiva vale também para o técnico", () => {
    expect(podeIniciar({ ...tecnico, tipo: "corretiva" }).ok).toBe(false);
  });
  it("não reabre nem recua o estado (só o responsável, BMG002 no servidor)", () => {
    expect(podeMudarPara({ ...tecnico, estado: "resolvida" }, "aberta").ok).toBe(false);
    expect(podeMudarPara({ ...tecnico, estado: "em_curso" }, "aberta").porque).toMatch(/Só o responsável/);
    expect(podeMudarPara(oc({ tipo: "pedido", estado: "resolvida" }), "em_curso").ok).toBe(true);
  });
  it("acrescenta notas; quem não executa não", () => {
    expect(podeNota(tecnico).ok).toBe(true);
    expect(podeNota(oc({ pode_editar: false, pode_executar: false })).porque).toBe(SO_LEITURA);
  });
});

describe("estimativa e material", () => {
  it("estimar: só corretivas por resolver e ainda não aprovadas", () => {
    expect(podeEstimar(oc()).ok).toBe(true);
    expect(podeEstimar(oc({ tipo: "pedido" })).ok).toBe(false);
    expect(podeEstimar(oc({ estado: "resolvida" })).ok).toBe(false);
    expect(podeEstimar(oc({ estimativa: est("aprovada") })).ok).toBe(false);
  });

  it("decidir: só a estimativa enviada e com pode_aprovar", () => {
    expect(podeDecidirEstimativa(oc({ estimativa: est("enviada"), pode_aprovar: true })).ok).toBe(true);
    expect(podeDecidirEstimativa(oc({ estimativa: est("enviada"), pode_aprovar: false })).porque).toMatch(/Sem permissão/);
    expect(podeDecidirEstimativa(oc({ estimativa: est("rascunho"), pode_aprovar: true })).ok).toBe(false);
  });

  it("material: não numa ocorrência resolvida", () => {
    expect(podeRegistarMaterial(oc()).ok).toBe(true);
    expect(podeRegistarMaterial(oc({ estado: "resolvida" })).porque).toMatch(/reabra-a/);
  });
});

describe("SLA", () => {
  const criada = "2026-12-15T08:00:00Z";
  const base = { estado: "aberta" as const, sla_horas: 10, sla_limite: "2026-12-15T18:00:00Z", criada_em: criada, resolvida_em: null };
  const t = (iso: string) => new Date(iso).getTime();
  it("dentro do prazo, em risco e ultrapassado", () => {
    expect(estadoSla(base, t("2026-12-15T09:00:00Z"))).toMatchObject({ tom: "info", texto: "Faltam 9 h" });
    expect(estadoSla(base, t("2026-12-15T16:30:00Z")).tom).toBe("medio");
    const fora = estadoSla(base, t("2026-12-15T19:30:00Z"));
    expect(fora.tom).toBe("mau");
    expect(fora.texto).toBe("SLA ultrapassado há 1 h 30 min");
  });
  it("resolvida: dentro ou fora do SLA; sem SLA", () => {
    expect(estadoSla({ ...base, estado: "resolvida", resolvida_em: "2026-12-15T12:00:00Z" }).texto).toBe("Dentro do SLA");
    expect(estadoSla({ ...base, estado: "resolvida", resolvida_em: "2026-12-16T12:00:00Z" }).texto).toBe("Resolvida fora do SLA");
    expect(estadoSla({ ...base, sla_horas: null, sla_limite: null })).toEqual({ tom: "sem", texto: "Sem SLA", gasto: null });
  });
});
