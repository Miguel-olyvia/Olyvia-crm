// A lógica pura das requisições de máquinas: ler a resposta da base com tolerância, o «atrasada», as horas por omissão e as mesmas regras
// de validação que a base aplica (para mostrar o erro junto do campo antes de ir à base).
import { describe, expect, it } from "vitest";
import {
  ITENS_CHECKLIST, dataHoraCurta, deInputLisboa, estaAtrasada, paraInputLisboa, regressoPrevistoPorOmissao, requisicaoAbertaDaLinha, requisicaoDaLinha,
  saidaPorOmissao, validarRegresso, validarRequisicao, type FormRegresso, type FormRequisicao,
} from "./requisicao";

const TODOS_OK = Object.fromEntries(ITENS_CHECKLIST.map((i) => [i, "ok" as const]));
const AGORA = new Date("2026-11-30T09:30:00Z"); // 30/11/2026 09:30 em Lisboa (inverno: UTC)

const formBase = (): FormRequisicao => ({
  pessoaId: "p1", destinoTipo: "obra", opsObraId: "o1", destinoTexto: "",
  saida: paraInputLisboa(AGORA), regressoPrevisto: paraInputLisboa(new Date("2026-11-30T18:00:00Z")),
  horimetro: "", checklist: { ...TODOS_OK }, acessorios: "", notas: "",
});
const formRegresso = (): FormRegresso => ({
  pessoaId: "p1", regressoEm: paraInputLisboa(new Date("2026-11-30T09:20:00Z")), horimetro: "", checklist: { ...TODOS_OK },
  acessorios: "", estado: "ok", danos: "", notas: "",
});
const aberta = { saidaEm: new Date("2026-11-30T09:00:00Z").toISOString(), horimetroSaida: null as number | null };

describe("estaAtrasada", () => {
  const prevista = new Date("2026-11-30T18:00:00Z").getTime();
  const req = { estado: "aberta" as const, regressoPrevistoEm: new Date(prevista).toISOString() };
  it("igual ao previsto não é atrasada; um minuto depois é", () => {
    expect(estaAtrasada(req, prevista)).toBe(false);
    expect(estaAtrasada(req, prevista + 60_000)).toBe(true);
  });
  it("uma requisição devolvida nunca está atrasada", () => {
    expect(estaAtrasada({ ...req, estado: "devolvida" }, prevista + 86_400_000)).toBe(false);
  });
  it("sem data legível não está atrasada", () => {
    expect(estaAtrasada({ estado: "aberta", regressoPrevistoEm: "lixo" }, prevista)).toBe(false);
  });
});

describe("requisicaoAbertaDaLinha (tolerante)", () => {
  const boa = { id: "r1", pessoa_id: "p1", pessoa_nome: "Zé", destino_texto: "BL-1 - Obra X", ops_obra_id: "o1", saida_em: "2026-11-30T09:00:00Z", regresso_previsto_em: "2026-11-30T18:00:00Z", atrasada: false };
  it("lê uma linha completa", () => {
    expect(requisicaoAbertaDaLinha(boa)).toMatchObject({ id: "r1", pessoaNome: "Zé", destino: "BL-1 - Obra X", opsObraId: "o1", atrasada: false });
  });
  it("null, chave em falta ou forma errada dão null", () => {
    expect(requisicaoAbertaDaLinha(null)).toBeNull();
    expect(requisicaoAbertaDaLinha(undefined)).toBeNull();
    expect(requisicaoAbertaDaLinha("x")).toBeNull();
    expect(requisicaoAbertaDaLinha([])).toBeNull();
    expect(requisicaoAbertaDaLinha({ ...boa, id: undefined })).toBeNull();
    expect(requisicaoAbertaDaLinha({ ...boa, regresso_previsto_em: 5 })).toBeNull();
  });
});

describe("requisicaoDaLinha", () => {
  it("lê uma devolvida com checklist, horímetros e nomes", () => {
    const r = requisicaoDaLinha({
      id: "r1", ativo_id: "a1", ativo_nome: "Lavadora", ativo_codigo: "SRV-1", armazem_id: "w1", armazem_nome: "Porto", pessoa_id: "p1", pessoa_nome: "Zé",
      ops_obra_id: null, destino_texto: "Cliente", saida_em: "2026-11-30T09:00:00Z", regresso_previsto_em: "2026-11-30T18:00:00Z", atrasada: false,
      horimetro_saida: "10.5", checklist_saida: { ...TODOS_OK, limpa: "nc" }, estado: "devolvida", regresso_em: "2026-11-30T17:40:00Z", horimetro_regresso: 12,
      checklist_regresso: TODOS_OK, estado_regresso: "com_danos", danos_descricao: "Risco", autorizada_por_nome: "Ana",
    });
    expect(r).toMatchObject({ id: "r1", horimetroSaida: 10.5, horimetroRegresso: 12, estado: "devolvida", estadoRegresso: "com_danos", autorizadaPorNome: "Ana", armazemNome: "Porto" });
    expect(r?.checklistSaida?.limpa).toBe("nc");
  });
  it("sem id, sem datas ou com estado desconhecido dá null; checklist de forma errada vira null", () => {
    expect(requisicaoDaLinha({})).toBeNull();
    expect(requisicaoDaLinha({ id: "x", saida_em: "2026-11-30T09:00:00Z", regresso_previsto_em: "2026-11-30T18:00:00Z", estado: "perdida" })).toBeNull();
    const r = requisicaoDaLinha({ id: "x", saida_em: "2026-11-30T09:00:00Z", regresso_previsto_em: "2026-11-30T18:00:00Z", estado: "aberta", checklist_saida: { limpa: "talvez" } });
    expect(r?.checklistSaida).toBeNull();
  });
});

describe("horas por omissão", () => {
  it("às 9h o regresso previsto é hoje às 18:00", () => {
    expect(regressoPrevistoPorOmissao(new Date("2026-11-30T09:00:00Z"))).toEqual(new Date("2026-11-30T18:00:00Z"));
  });
  it("às 18:00 e às 19h é amanhã às 18:00", () => {
    expect(regressoPrevistoPorOmissao(new Date("2026-11-30T18:00:00Z"))).toEqual(new Date("2026-12-01T18:00:00Z"));
    expect(regressoPrevistoPorOmissao(new Date("2026-11-30T19:00:00Z"))).toEqual(new Date("2026-12-01T18:00:00Z"));
  });
  it("no verão as 18:00 são as de Lisboa (17:00 UTC), e passadas as 18:00 de Lisboa é amanhã", () => {
    expect(regressoPrevistoPorOmissao(new Date("2026-07-15T08:00:00Z"))).toEqual(new Date("2026-07-15T17:00:00.000Z"));
    expect(regressoPrevistoPorOmissao(new Date("2026-07-15T16:59:00Z"))).toEqual(new Date("2026-07-15T17:00:00.000Z"));
    expect(regressoPrevistoPorOmissao(new Date("2026-07-15T17:00:00Z"))).toEqual(new Date("2026-07-16T17:00:00.000Z"));
    // 00:30 de Lisboa já é o dia seguinte (em UTC ainda é o dia anterior): as 18:00 são as desse dia.
    expect(regressoPrevistoPorOmissao(new Date("2026-07-15T23:30:00Z"))).toEqual(new Date("2026-07-16T17:00:00.000Z"));
  });
  it("na véspera da mudança de hora o dia seguinte às 18:00 já é de verão", () => {
    expect(regressoPrevistoPorOmissao(new Date("2027-03-27T19:00:00Z"))).toEqual(new Date("2027-03-28T17:00:00.000Z"));
  });
  it("a saída por omissão é agora ao minuto, e nunca antes do último regresso", () => {
    const comSegundos = new Date("2026-11-30T10:00:42.500Z");
    expect(saidaPorOmissao(comSegundos, null)).toEqual(new Date("2026-11-30T10:00:00.000Z"));
    const regresso = new Date("2026-11-30T10:03:00Z").toISOString();
    expect(saidaPorOmissao(new Date("2026-11-30T10:00:42Z"), regresso)).toEqual(new Date("2026-11-30T10:03:00.000Z"));
    expect(saidaPorOmissao(new Date("2026-11-30T10:05:00Z"), regresso)).toEqual(new Date("2026-11-30T10:05:00.000Z"));
  });
});

describe("datetime-local (hora de Lisboa, seja qual for o fuso da máquina)", () => {
  it("ida e volta na hora de Lisboa", () => {
    const d = new Date("2026-11-30T09:05:00Z");
    expect(paraInputLisboa(d)).toBe("2026-11-30T09:05");
    expect(deInputLisboa("2026-11-30T09:05")).toEqual(d);
  });
  it("no verão Lisboa está uma hora à frente do UTC, nos dois sentidos", () => {
    expect(paraInputLisboa(new Date("2026-07-15T17:30:00Z"))).toBe("2026-07-15T18:30");
    expect(deInputLisboa("2026-07-15T18:30")).toEqual(new Date("2026-07-15T17:30:00.000Z"));
    // Perto da meia-noite o dia de Lisboa já não é o do UTC.
    expect(paraInputLisboa(new Date("2026-07-15T23:30:00Z"))).toBe("2026-07-16T00:30");
  });
  it("uma hora que não existe (a que salta na mudança de hora) dá null", () => {
    expect(deInputLisboa("2027-03-28T01:30")).toBeNull();
    expect(deInputLisboa("2027-03-28T02:30")).toEqual(new Date("2027-03-28T01:30:00.000Z"));
  });
  it("texto inválido dá null", () => {
    expect(deInputLisboa("")).toBeNull();
    expect(deInputLisboa("amanhã")).toBeNull();
    expect(deInputLisboa("2026-13-40T99:99")).toBeNull();
  });
});

describe("validarRequisicao", () => {
  it("um formulário completo não tem erros", () => {
    expect(validarRequisicao(formBase(), AGORA, null, null)).toEqual({});
  });
  it("sem pessoa", () => {
    expect(validarRequisicao({ ...formBase(), pessoaId: "" }, AGORA, null, null).pessoa).toBeTruthy();
  });
  it("destino: nenhum, os dois, e texto longo", () => {
    expect(validarRequisicao({ ...formBase(), opsObraId: "" }, AGORA, null, null).destino).toBeTruthy();
    expect(validarRequisicao({ ...formBase(), destinoTipo: "texto", destinoTexto: "  " }, AGORA, null, null).destino).toBeTruthy();
    expect(validarRequisicao({ ...formBase(), destinoTipo: "texto", destinoTexto: "x".repeat(201) }, AGORA, null, null).destino).toBeTruthy();
    expect(validarRequisicao({ ...formBase(), destinoTipo: "texto", destinoTexto: "Cliente Silva", opsObraId: "" }, AGORA, null, null).destino).toBeUndefined();
  });
  it("regresso previsto igual à saída, mais de 366 dias, e saída no futuro", () => {
    expect(validarRequisicao({ ...formBase(), regressoPrevisto: formBase().saida }, AGORA, null, null).datas).toBeTruthy();
    expect(validarRequisicao({ ...formBase(), regressoPrevisto: paraInputLisboa(new Date("2028-01-01T09:30:00Z")) }, AGORA, null, null).datas).toBeTruthy();
    expect(validarRequisicao({ ...formBase(), saida: paraInputLisboa(new Date("2026-12-02T09:30:00Z")), regressoPrevisto: paraInputLisboa(new Date("2026-12-03T09:30:00Z")) }, AGORA, null, null).datas).toBeTruthy();
  });
  it("saída antes do último regresso da máquina", () => {
    expect(validarRequisicao(formBase(), AGORA, new Date("2026-11-30T09:45:00Z").toISOString(), null).datas).toBeTruthy();
  });
  it("horímetro negativo, abaixo do último valor conhecido, e texto ilegível; vazio é permitido", () => {
    expect(validarRequisicao({ ...formBase(), horimetro: "-1" }, AGORA, null, null).horimetro).toBeTruthy();
    expect(validarRequisicao({ ...formBase(), horimetro: "abc" }, AGORA, null, null).horimetro).toBeTruthy();
    expect(validarRequisicao({ ...formBase(), horimetro: "99" }, AGORA, null, 100).horimetro).toBeTruthy();
    expect(validarRequisicao({ ...formBase(), horimetro: "100,5" }, AGORA, null, 100).horimetro).toBeUndefined();
    expect(validarRequisicao({ ...formBase(), horimetro: "" }, AGORA, null, 100).horimetro).toBeUndefined();
  });
  it("checklist com um item por responder", () => {
    const { limpa: _l, ...resto } = TODOS_OK;
    expect(validarRequisicao({ ...formBase(), checklist: resto }, AGORA, null, null).checklist).toBeTruthy();
  });
  it("textos acima dos limites", () => {
    expect(validarRequisicao({ ...formBase(), acessorios: "x".repeat(501) }, AGORA, null, null).acessorios).toBeTruthy();
    expect(validarRequisicao({ ...formBase(), notas: "x".repeat(1001) }, AGORA, null, null).notas).toBeTruthy();
  });
});

describe("validarRegresso", () => {
  it("um regresso completo não tem erros", () => {
    expect(validarRegresso(formRegresso(), aberta, AGORA)).toEqual({});
  });
  it("regresso antes da saída, ou no futuro", () => {
    expect(validarRegresso({ ...formRegresso(), regressoEm: paraInputLisboa(new Date("2026-11-30T08:00:00Z")) }, aberta, AGORA).regressoEm).toBeTruthy();
    expect(validarRegresso({ ...formRegresso(), regressoEm: paraInputLisboa(new Date("2026-11-30T12:00:00Z")) }, aberta, AGORA).regressoEm).toBeTruthy();
  });
  it("horímetro em falta quando houve na saída, e menor do que o da saída", () => {
    const comSaida = { ...aberta, horimetroSaida: 50 };
    expect(validarRegresso(formRegresso(), comSaida, AGORA).horimetro).toBeTruthy();
    expect(validarRegresso({ ...formRegresso(), horimetro: "49" }, comSaida, AGORA).horimetro).toBeTruthy();
    expect(validarRegresso({ ...formRegresso(), horimetro: "50" }, comSaida, AGORA).horimetro).toBeUndefined();
    expect(validarRegresso(formRegresso(), aberta, AGORA).horimetro).toBeUndefined();
  });
  it("com danos ou avariada sem descrição; ok limpa a descrição", () => {
    expect(validarRegresso({ ...formRegresso(), estado: "com_danos", danos: "ab" }, aberta, AGORA).danos).toBeTruthy();
    expect(validarRegresso({ ...formRegresso(), estado: "avariada", danos: "Motor parou" }, aberta, AGORA).danos).toBeUndefined();
    expect(validarRegresso({ ...formRegresso(), estado: "ok", danos: "" }, aberta, AGORA).danos).toBeUndefined();
  });
  it("sem quem devolve, checklist por responder, textos longos", () => {
    expect(validarRegresso({ ...formRegresso(), pessoaId: "" }, aberta, AGORA).pessoa).toBeTruthy();
    expect(validarRegresso({ ...formRegresso(), checklist: {} }, aberta, AGORA).checklist).toBeTruthy();
    expect(validarRegresso({ ...formRegresso(), notas: "x".repeat(1001) }, aberta, AGORA).notas).toBeTruthy();
  });
});

describe("dataHoraCurta (hora de Lisboa)", () => {
  it("inverno: igual ao UTC", () => {
    expect(dataHoraCurta("2026-11-30T09:05:00Z")).toBe("30/11 09:05");
  });
  it("verão: uma hora à frente, e o dia pode mudar", () => {
    expect(dataHoraCurta("2026-07-15T17:00:00Z")).toBe("15/07 18:00");
    expect(dataHoraCurta("2026-07-15T23:30:00Z")).toBe("16/07 00:30");
  });
  it("uma data que não se lê dá «—»", () => {
    expect(dataHoraCurta("")).toBe("—");
    expect(dataHoraCurta("lixo")).toBe("—");
  });
});

describe("a validação usa a hora de Lisboa", () => {
  it("no verão, uma saída às 09:30 de Lisboa quando são 09:30 de Lisboa não tem erros", () => {
    const agora = new Date("2026-07-15T08:30:00Z"); // 09:30 em Lisboa
    const f = { ...formBase(), saida: "2026-07-15T09:30", regressoPrevisto: "2026-07-15T18:00" };
    expect(validarRequisicao(f, agora, null, null)).toEqual({});
  });
  it("no verão, uma saída às 10:45 de Lisboa quando são 09:30 de Lisboa está no futuro", () => {
    const agora = new Date("2026-07-15T08:30:00Z");
    const f = { ...formBase(), saida: "2026-07-15T10:45", regressoPrevisto: "2026-07-15T18:00" };
    expect(validarRequisicao(f, agora, null, null).datas).toBeTruthy();
  });
  it("o regresso às 09:20 de Lisboa não é antes de uma saída às 09:00 de Lisboa (verão)", () => {
    const agora = new Date("2026-07-15T08:30:00Z");
    const saida = { saidaEm: "2026-07-15T08:00:00Z", horimetroSaida: null };
    expect(validarRegresso({ ...formRegresso(), regressoEm: "2026-07-15T09:20" }, saida, agora)).toEqual({});
    expect(validarRegresso({ ...formRegresso(), regressoEm: "2026-07-15T08:40" }, saida, agora).regressoEm).toBeTruthy();
  });
});
