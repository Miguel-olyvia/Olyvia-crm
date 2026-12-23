import { describe, expect, it } from "vitest";
import { FASES, type FaseNegocio, type Negocio } from "@/lib/bms/tipos";
import { PASSOS_VENDA, arranqueDoCliente, avisoDoNegocio, clienteComONome, clienteEspera, diaDeLembrar, faseAoMudarPara, haDias, ordenarPorUrgencia, passoDaFase, porPiso, seguinteDoNegocio, type SituacaoResumo } from "./regrasFluxo";

describe("os seis passos do Pipeline", () => {
  it("cobrem todas as fases da base, cada uma uma só vez", () => {
    expect(PASSOS_VENDA.flatMap((p) => p.fases)).toEqual(FASES.map((f) => f.id));
    expect(passoDaFase("perdido")).toBeNull();
  });
  it("mudar para o passo onde já está não muda a fase exata", () => {
    expect(faseAoMudarPara("ligar", "qualificacao")).toBe("qualificacao");
    expect(faseAoMudarPara("contrato", "levantamento")).toBe("levantamento");
    expect(faseAoMudarPara("orcamento", "lead")).toBe("orcamento");
    expect(faseAoMudarPara("ligar", "perdido")).toBe("lead");
  });
});

const HOJE = "2026-12-22";
const sit = (x: Partial<SituacaoResumo>): SituacaoResumo => ({ proposta: "enviada", validade: "2027-01-20", motivoRecusa: null, contrato: null, fatura: null, ...x });

describe("o passo seguinte de um negócio", () => {
  const s = (fase: FaseNegocio, x?: SituacaoResumo, cliente_id: string | null = "c1") => seguinteDoNegocio({ fase, cliente_id, proximo_contacto: null }, x, HOJE)?.tipo;
  it("vai da chamada ao serviço, uma coisa de cada vez", () => {
    expect(s("lead")).toBe("ligar");
    expect(s("orcamento")).toBe("orcamento");
    expect(s("proposta", sit({}))).toBe("partilhar");
    expect(s("contrato", sit({ proposta: "aceite", contrato: "por_assinar" }))).toBe("partilhar");
    expect(s("contrato", sit({ proposta: "aceite", contrato: "assinado", fatura: { estado: "preparada", vencimento: "2026-12-30", avisadoEm: null } }))).toBe("pagamento");
    expect(s("orcamento", sit({ proposta: "ajuste", pedidoAjuste: "Preço" }))).toBe("orcamento");
    expect(s("contrato", sit({ proposta: "aceite", contrato: "assinado" }))).toBe("assinar");
    expect(s("em_servico")).toBe("acompanhar");
    expect(s("perdido")).toBeUndefined();
  });
  it("os negócios antigos, sem proposta na app, também têm caminho", () => {
    expect(s("proposta")).toBe("orcamento");
    expect(s("contrato")).toBe("orcamento");
    expect(s("levantamento", undefined, null)).toBe("orcamento");
  });
  it("uma proposta fora de prazo renova-se", () => {
    expect(s("proposta", sit({ validade: "2026-12-21" }))).toBe("orcamento");
    expect(s("proposta", sit({ validade: HOJE }))).toBe("partilhar");
  });
});

describe("o aviso no cartão e a ordem", () => {
  const a = (n: Partial<Negocio>, x?: SituacaoResumo) => avisoDoNegocio({ fase: "lead", ...n }, x, HOJE, (d) => d);
  it("diz o que se passa agora", () => {
    expect(a({})).toMatchObject({ texto: "Nova", urgente: true });
    expect(a({ chamadas: 1, proximo_contacto: HOJE })).toMatchObject({ texto: "Ligar hoje", urgente: true });
    expect(a({ chamadas: 1, proximo_contacto: "2026-12-28" })).toMatchObject({ urgente: false });
    expect(a({ fase: "orcamento" }, sit({ proposta: "recusada", motivoRecusa: "Caro" }))?.texto).toBe("Não aceitou: Caro");
    expect(a({ fase: "contrato" }, sit({ proposta: "aceite", contrato: "assinado", fatura: { estado: "preparada", vencimento: "2026-12-30", avisadoEm: "2026-12-22" } }))).toMatchObject({ tom: "ok", urgente: true });
    expect(a({ fase: "orcamento" }, sit({ proposta: "ajuste", pedidoAjuste: "Preço: menos" }))).toMatchObject({ texto: "Pediu um ajuste: Preço: menos", urgente: true });
    expect(a({ fase: "contrato" }, sit({ proposta: "aceite", contrato: "assinado" }))).toMatchObject({ texto: "O cliente assinou. Falta a nossa assinatura", urgente: true });
    expect(a({ fase: "em_servico" })).toBeNull();
    expect(clienteEspera({ fase: "orcamento" }, sit({ proposta: "ajuste" }))).toBe(true);
    expect(clienteEspera({ fase: "contrato" }, sit({ proposta: "aceite", contrato: "assinado" }))).toBe(true);
    expect(clienteEspera({ fase: "proposta" }, sit({ proposta: "enviada" }))).toBe(false);
    expect(clienteEspera({ fase: "lead" }, undefined)).toBe(false);
  });
  it("põe o urgente em cima e a data mais antiga primeiro", () => {
    const l = [{ id: 1, proximo_contacto: "2026-12-30" }, { id: 2, proximo_contacto: HOJE }, { id: 3, proximo_contacto: "2026-12-20" }];
    expect(ordenarPorUrgencia(l, (n) => n.proximo_contacto <= HOJE).map((x) => x.id)).toEqual([3, 2, 1]);
  });
});

describe("o cliente que já existe", () => {
  const lista = [{ nome: "Clínica do Parque" }, { nome: "Hotel" }];
  it("encontra pelo nome sem acentos, maiúsculas nem espaços a mais", () => {
    expect(clienteComONome("  clinica do  PARQUE", lista)?.nome).toBe("Clínica do Parque");
    expect(clienteComONome("Clínica", lista)).toBeNull();
    expect(clienteComONome("  ", lista)).toBeNull();
  });
});

describe("o arranque de um cliente", () => {
  const base = { edificios: 0, semAtivos: 0, contratosAtivos: 0, porArrancar: true };
  it("pede uma coisa de cada vez: edifício, ativos, avença, em serviço", () => {
    expect(arranqueDoCliente(base).seguinte).toBe("edificio");
    expect(arranqueDoCliente({ ...base, edificios: 2, semAtivos: 1 }).seguinte).toBe("ativos");
    expect(arranqueDoCliente({ ...base, edificios: 2 }).seguinte).toBe("contrato");
    expect(arranqueDoCliente({ ...base, edificios: 2, contratosAtivos: 1 }).seguinte).toBe("servico");
  });
  it("com tudo feito já não pede nada", () => {
    expect(arranqueDoCliente({ edificios: 1, semAtivos: 0, contratosAtivos: 1, porArrancar: false }).seguinte).toBeNull();
  });
  it("sem edifícios, o passo dos ativos não conta como feito", () => {
    expect(arranqueDoCliente(base).passos.find((p) => p.id === "ativos")?.feito).toBe(false);
  });
});

describe("os ativos por piso", () => {
  it("vão da cave para cima e os que não têm piso ficam no fim", () => {
    const g = porPiso([{ piso: "10" }, { piso: null }, { piso: "rc" }, { piso: "2" }, { piso: "-1" }, { piso: "Cobertura" }, { piso: "RC " }]);
    expect(g.map((x) => x.nome)).toEqual(["Piso -1", "Rés do chão", "Piso 2", "Piso 10", "Cobertura", "Sem piso"]);
    expect(g[1]!.ativos).toHaveLength(2);
  });
});

describe("lembrar o cliente que não responde", () => {
  // enviada quarta-feira, 16 de dezembro: três dias úteis depois é segunda, 21
  const n = (x: { fase?: FaseNegocio; proximo_contacto?: string | null } = {}) => ({ fase: "proposta" as FaseNegocio, cliente_id: "c1", proximo_contacto: null, ...x });
  const parada = sit({ desde: "2026-12-16T10:00:00Z" });
  it("três dias úteis depois do envio", () => {
    expect(diaDeLembrar(n(), parada)).toBe("2026-12-21");
    expect(seguinteDoNegocio(n(), parada, "2026-12-20")?.tipo).toBe("partilhar");
    expect(seguinteDoNegocio(n(), parada, HOJE)).toEqual({ tipo: "lembrar", rotulo: "Lembrar" });
    expect(avisoDoNegocio(n(), parada, HOJE, (d) => d)).toMatchObject({ texto: "Sem resposta há 6 dias", urgente: true });
  });
  it("depois de lembrar, cala-se até ao dia marcado; um dia antigo não adianta o primeiro", () => {
    expect(seguinteDoNegocio(n({ proximo_contacto: "2026-12-28" }), parada, HOJE)?.tipo).toBe("partilhar");
    expect(diaDeLembrar(n({ proximo_contacto: "2026-12-10" }), parada)).toBe("2026-12-21");
  });
  it("aceite e por assinar, conta desde o dia em que aceitou", () => {
    const s = sit({ proposta: "aceite", contrato: "por_assinar", desde: "2026-12-16T10:00:00Z" });
    expect(seguinteDoNegocio(n({ fase: "contrato" }), s, HOJE)?.tipo).toBe("lembrar");
    expect(avisoDoNegocio(n({ fase: "contrato" }), s, HOJE, (d) => d)).toMatchObject({ texto: "Aceitou há 6 dias. Falta assinar", urgente: true });
  });
  it("não se lembra o que passou do prazo, o que já teve resposta, nem quem não tem a ligação", () => {
    expect(seguinteDoNegocio(n(), sit({ ...parada, validade: "2026-12-20" }), HOJE)?.tipo).toBe("orcamento");
    expect(diaDeLembrar(n(), sit({ ...parada, proposta: "ajuste" }))).toBeNull();
    const sem = sit({ ...parada, comLigacao: false });
    expect(seguinteDoNegocio(n(), sem, HOJE)?.tipo).toBe("partilhar");
    expect(avisoDoNegocio(n(), sem, HOJE, (d) => d)).toMatchObject({ texto: "O cliente ainda não tem a ligação", urgente: true });
  });
  it("diz há quantos dias", () => expect(["2026-12-22T09:00:00Z", "2026-12-21T23:30:00Z", "2026-12-19T09:00:00Z"].map((d) => haDias(d, HOJE))).toEqual(["desde hoje", "há 1 dia", "há 3 dias"]));
});
