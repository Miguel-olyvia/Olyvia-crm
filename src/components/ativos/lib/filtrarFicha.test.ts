// P3: a pesquisa e os filtros pelos campos da ficha. A pesquisa passa a incluir o código antigo, a marca e o modelo (e o número de série, que já
// incluía); o código antigo NÃO é único, por isso dois ativos com o mesmo aparecem os dois. Filtros: marca, modelo, fornecedor e garantia a terminar.
import { describe, expect, it } from "vitest";
import { FILTRO_FICHA_VAZIO, filtrarAtivos, marcasDaLista, modelosDaLista, passaFicha, type FiltroFicha } from "./filtrarAtivos";
import { ativoDaLinha, type Ativo } from "./tipos";

const HOJE = "2026-06-15";
function ativo(id: string, extra: Record<string, unknown>): Ativo {
  const a = ativoDaLinha({ id, grupo: "estrutura", tipo: "mobiliario", nome: `Ativo ${id}`, forma_aquisicao: "comprado", data_compra: "2026-01-10", valor_compra: 100, ...extra });
  if (!a) throw new Error("ativo inválido no teste");
  return a;
}
const LISTA = [
  ativo("1", { marca: "Dell", modelo: "Latitude", codigo_antigo: "PC-0007", fornecedor_id: "f1", garantia_ate: "2026-07-01", num_serie: "SN-AAA" }),
  ativo("2", { marca: "Dell", modelo: "Vostro", codigo_antigo: "PC-0007", fornecedor_id: "f2", garantia_ate: "2028-01-01" }),
  ativo("3", { marca: "HP", modelo: "ProBook", garantia_ate: "2026-06-01" }),
  ativo("4", { nome: "Cadeira" }),
  ativo("5", { marca: "dell", estado: "desativado", desativado_em: "2026-02-01", desativado_motivo: "abatido", garantia_ate: "2026-06-20" }),
];
const ids = (l: Ativo[]): string[] => l.map((a) => a.id);
const ficha = (parcial: Partial<FiltroFicha>): FiltroFicha => ({ ...FILTRO_FICHA_VAZIO, hoje: HOJE, ...parcial });

describe("a pesquisa", () => {
  it("encontra pela marca, pelo modelo, pelo código antigo e pelo número de série", () => {
    expect(ids(filtrarAtivos(LISTA, "todos", "latitude", true))).toEqual(["1"]);
    expect(ids(filtrarAtivos(LISTA, "todos", "probook", true))).toEqual(["3"]);
    expect(ids(filtrarAtivos(LISTA, "todos", "sn-aaa", true))).toEqual(["1"]);
    expect(ids(filtrarAtivos(LISTA, "todos", "hp", true))).toContain("3");
  });

  it("o código antigo repetido devolve os dois ativos (não é único)", () => {
    expect(ids(filtrarAtivos(LISTA, "ativos", "pc-0007", true))).toEqual(["1", "2"]);
  });
});

describe("os filtros da ficha", () => {
  it("sem filtro, passa tudo", () => {
    expect(ids(filtrarAtivos(LISTA, "todos", "", true, "todos", ficha({})))).toEqual(["1", "2", "3", "4", "5"]);
    expect(passaFicha(LISTA[3], FILTRO_FICHA_VAZIO)).toBe(true);
  });

  it("marca e modelo: sem diferença de maiúsculas", () => {
    expect(ids(filtrarAtivos(LISTA, "todos", "", true, "todos", ficha({ marca: "DELL" })))).toEqual(["1", "2", "5"]);
    expect(ids(filtrarAtivos(LISTA, "todos", "", true, "todos", ficha({ marca: "Dell", modelo: "vostro" })))).toEqual(["2"]);
  });

  it("fornecedor por id", () => {
    expect(ids(filtrarAtivos(LISTA, "todos", "", true, "todos", ficha({ fornecedorId: "f2" })))).toEqual(["2"]);
  });

  it("garantia a terminar: de hoje até daqui a N dias, só ativos em vigor; já terminada ou longínqua não passa", () => {
    expect(ids(filtrarAtivos(LISTA, "todos", "", true, "todos", ficha({ garantiaDias: 30 })))).toEqual(["1"]);
    expect(ids(filtrarAtivos(LISTA, "todos", "", true, "todos", ficha({ garantiaDias: 365 })))).toEqual(["1"]);
    expect(ids(filtrarAtivos(LISTA, "todos", "", true, "todos", ficha({ garantiaDias: 900 })))).toEqual(["1", "2"]);
  });
});

describe("as opções dos filtros", () => {
  it("marcas e modelos distintos, sem repetir por maiúsculas, por ordem alfabética", () => {
    expect(marcasDaLista(LISTA)).toEqual(["Dell", "HP"]);
    expect(modelosDaLista(LISTA)).toEqual(["Latitude", "ProBook", "Vostro"]);
  });
});
