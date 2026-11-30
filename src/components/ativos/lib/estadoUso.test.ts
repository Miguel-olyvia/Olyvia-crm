// O estado de uso do documento dos Ativos (P2): sete estados derivados de estado, motivo de desativação, situação e requisição aberta.
// Sem a situação da base (base antiga) não há estado de uso: nunca se inventa um valor por omissão.
import { describe, expect, it } from "vitest";
import { ESTADOS_USO, estadoDeUso } from "./estadoUso";
import { doUso, filtrarAtivos, passaUso } from "./filtrarAtivos";
import { MODALIDADES_ALUGADO, MODALIDADES_COMPRADO, ativoDaLinha, ativoLidoDaResposta, ativosLidosDaResposta, modalidadesDaForma, type Ativo } from "./tipos";

const REQ = {
  id: "r1", pessoaId: null, pessoaNome: null, destinoTexto: "Obra", opsObraId: null, saidaEm: "2026-11-30T09:00:00Z", regressoPrevistoEm: "2026-11-30T18:00:00Z", atrasada: false,
} as unknown as NonNullable<Ativo["requisicaoAberta"]>;

const base = (extra: Partial<Ativo> = {}): Pick<Ativo, "estado" | "desativadoMotivo" | "situacao" | "requisicaoAberta"> => ({
  estado: "ativo", desativadoMotivo: null, situacao: "em_uso", requisicaoAberta: null, ...extra,
});

describe("estadoDeUso: os sete estados", () => {
  it("tem exatamente os sete do documento", () => {
    expect([...ESTADOS_USO]).toEqual(["emUso", "emArmazem", "emReparacao", "aDevolver", "emprestado", "perdido", "abatido"]);
  });

  it("as quatro situações da base dão os quatro primeiros estados", () => {
    expect(estadoDeUso(base({ situacao: "em_uso" }))).toBe("emUso");
    expect(estadoDeUso(base({ situacao: "em_armazem" }))).toBe("emArmazem");
    expect(estadoDeUso(base({ situacao: "em_reparacao" }))).toBe("emReparacao");
    expect(estadoDeUso(base({ situacao: "a_devolver" }))).toBe("aDevolver");
  });

  it("emprestado vem da requisição aberta da máquina, por cima da situação", () => {
    expect(estadoDeUso(base({ situacao: "em_armazem", requisicaoAberta: REQ }))).toBe("emprestado");
  });

  it("desativado por perda é «perdido»; abatido, vendido ou outro motivo é «abatido»", () => {
    expect(estadoDeUso(base({ estado: "desativado", desativadoMotivo: "perdido" }))).toBe("perdido");
    expect(estadoDeUso(base({ estado: "desativado", desativadoMotivo: "abatido" }))).toBe("abatido");
    expect(estadoDeUso(base({ estado: "desativado", desativadoMotivo: "vendido" }))).toBe("abatido");
    expect(estadoDeUso(base({ estado: "desativado", desativadoMotivo: "outro" }))).toBe("abatido");
  });

  it("desativado vale mais do que uma requisição aberta (a base não deixa, mas o ecrã não mente)", () => {
    expect(estadoDeUso(base({ estado: "desativado", desativadoMotivo: "perdido", requisicaoAberta: REQ }))).toBe("perdido");
  });

  it("sem situação da base (base antiga) não há estado de uso, nem para desativados nem para requisitados", () => {
    expect(estadoDeUso(base({ situacao: null }))).toBeNull();
    expect(estadoDeUso(base({ situacao: undefined }))).toBeNull();
    expect(estadoDeUso(base({ situacao: null, estado: "desativado", desativadoMotivo: "perdido" }))).toBeNull();
    expect(estadoDeUso(base({ situacao: null, requisicaoAberta: REQ }))).toBeNull();
  });
});

describe("ler situacao e modalidade da base sem forçar valores", () => {
  const linha = {
    id: "a1", grupo: "estrutura", tipo: "mobiliario", nome: "Mesa", forma_aquisicao: "comprado", data_compra: "2026-01-05", estado: "ativo",
  };

  it("lê uma situação e uma modalidade conhecidas", () => {
    const a = ativoDaLinha({ ...linha, situacao: "em_reparacao", modalidade: "oferta" });
    expect(a?.situacao).toBe("em_reparacao");
    expect(a?.modalidade).toBe("oferta");
  });

  it("uma chave ausente ou desconhecida fica null (não vira «em_uso» nem «compra»)", () => {
    const sem = ativoDaLinha(linha);
    expect(sem?.situacao).toBeNull();
    expect(sem?.modalidade).toBeNull();
    const estranha = ativoDaLinha({ ...linha, situacao: "perdido", modalidade: "doacao" });
    expect(estranha?.situacao).toBeNull();
    expect(estranha?.modalidade).toBeNull();
  });

  it("a leitura de um só ativo e a lista trazem o mesmo", () => {
    expect(ativoLidoDaResposta({ ...linha, situacao: "a_devolver", modalidade: "permuta" })?.situacao).toBe("a_devolver");
    const lidos = ativosLidosDaResposta({ servico: [], estrutura: [{ ...linha, situacao: "em_uso", modalidade: "compra" }], pessoa: { ativos: [] } });
    expect(lidos.estrutura[0].modalidade).toBe("compra");
  });

  it("as modalidades dependem da forma: compra, permuta e oferta no comprado; renting, leasing e comodato no alugado", () => {
    expect([...MODALIDADES_COMPRADO]).toEqual(["compra", "permuta", "oferta"]);
    expect([...MODALIDADES_ALUGADO]).toEqual(["renting", "leasing", "comodato"]);
    expect(modalidadesDaForma("comprado")).toBe(MODALIDADES_COMPRADO);
    expect(modalidadesDaForma("alugado")).toBe(MODALIDADES_ALUGADO);
  });
});

describe("filtrar por estado de uso", () => {
  const mk = (id: string, extra: Partial<Ativo>): Ativo =>
    ({ id, nome: `Ativo ${id}`, codigo: null, numSerie: null, localizacao: null, catEquipamento: null, atribuicao: null, estado: "ativo", desativadoMotivo: null, situacao: "em_uso", requisicaoAberta: null, ...extra }) as unknown as Ativo;
  const lista = [
    mk("1", { situacao: "em_uso" }),
    mk("2", { situacao: "em_armazem" }),
    mk("3", { situacao: "em_armazem", requisicaoAberta: REQ }),
    mk("4", { estado: "desativado", desativadoMotivo: "perdido" }),
    mk("5", { situacao: null }),
  ];

  it("«todos» deixa passar tudo, incluindo o que não tem situação", () => {
    expect(lista.every((a) => passaUso(a, "todos"))).toBe(true);
  });

  it("um estado só deixa passar esse (e o que não tem situação nunca passa num estado)", () => {
    expect(doUso(lista, "emArmazem").map((a) => a.id)).toEqual(["2"]);
    expect(doUso(lista, "emprestado").map((a) => a.id)).toEqual(["3"]);
    expect(doUso(lista, "perdido").map((a) => a.id)).toEqual(["4"]);
    expect(doUso(lista, "emUso").map((a) => a.id)).toEqual(["1"]);
  });

  it("combina com a pesquisa e o filtro de estado de antes (que não muda sem o quinto argumento)", () => {
    expect(filtrarAtivos(lista, "todos", "", true).map((a) => a.id)).toEqual(["1", "2", "3", "4", "5"]);
    expect(filtrarAtivos(lista, "todos", "", true, "emArmazem").map((a) => a.id)).toEqual(["2"]);
    expect(filtrarAtivos(lista, "ativos", "", true, "perdido")).toEqual([]);
  });
});
