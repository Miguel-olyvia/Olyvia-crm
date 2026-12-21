import { describe, expect, it } from "vitest";
import { ativoDoPedido, ativosAEsperaDeSair, equipamentosAEspera, lerAlteracao, lerDadosJuntar, resumoDoPedido } from "./regrasAlteracoes";

const bom = { nome: "  AVAC da copa ", forma: "avac", modelo: "avac", nivel: 1, x: 2.5, z: -3, rot: 90 };
const linha = (x: Record<string, unknown>) => ({ id: "p1", edificio_id: "e1", created_at: "2026-12-18T10:00:00Z", acao: "juntar", estado: "pendente", dados: bom, ...x });

describe("lerDadosJuntar", () => {
  it("lê um pedido bom e apara o nome", () => {
    expect(lerDadosJuntar(bom)).toEqual({ nome: "AVAC da copa", forma: "avac", modelo: "avac", nivel: 1, x: 2.5, z: -3, rot: 90 });
  });
  it("recusa o que não tem o essencial", () => {
    expect(lerDadosJuntar(null)).toBeNull();
    expect(lerDadosJuntar([])).toBeNull();
    expect(lerDadosJuntar({ ...bom, nome: " " })).toBeNull();
    expect(lerDadosJuntar({ ...bom, forma: "foguetao" })).toBeNull();
    expect(lerDadosJuntar({ ...bom, forma: "espaco" })).toBeNull();
    expect(lerDadosJuntar({ ...bom, nivel: 1.5 })).toBeNull();
    expect(lerDadosJuntar({ ...bom, x: "2" })).toBeNull();
    expect(lerDadosJuntar({ ...bom, z: 9999 })).toBeNull();
    expect(lerDadosJuntar({ ...bom, x: Number.NaN })).toBeNull();
  });
  it("uma rotação estranha passa a 0 e o modelo é opcional", () => {
    expect(lerDadosJuntar({ ...bom, rot: 45, modelo: undefined })).toMatchObject({ rot: 0, modelo: null });
  });
});

describe("lerAlteracao", () => {
  it("lê juntar e apagar", () => {
    expect(lerAlteracao(linha({}))).toMatchObject({ id: "p1", acao: "juntar", estado: "pendente", juntar: { nome: "AVAC da copa" }, preVisualizacao: false });
    expect(lerAlteracao(linha({ acao: "apagar", ativo_id: "a1", dados: {} }))).toMatchObject({ acao: "apagar", ativoId: "a1", juntar: null });
  });
  it("recusa linhas sem sentido", () => {
    expect(lerAlteracao(linha({ acao: "explodir" }))).toBeNull();
    expect(lerAlteracao(linha({ estado: "talvez" }))).toBeNull();
    expect(lerAlteracao(linha({ acao: "apagar", ativo_id: null }))).toBeNull();
    expect(lerAlteracao("x")).toBeNull();
  });
  it("um juntar com dados ilegíveis fica na lista, sem equipamento", () => {
    const a = lerAlteracao(linha({ dados: { nome: "x" } }))!;
    expect(a.juntar).toBeNull();
    expect(resumoDoPedido(a)).toContain("ilegíveis");
  });
});

describe("listas", () => {
  const lista = [
    lerAlteracao(linha({}))!,
    lerAlteracao(linha({ id: "p2", estado: "aceite", decidido_em: "2026-12-18T11:00:00Z" }))!,
    lerAlteracao(linha({ id: "p3", acao: "apagar", ativo_id: "a1", dados: {} }))!,
    lerAlteracao(linha({ id: "p4", acao: "apagar", ativo_id: "a2", dados: {}, estado: "recusada", motivo_recusa: "Está no contrato" }))!,
  ];
  it("só os pendentes contam para as marcas do 3D", () => {
    expect([...ativosAEsperaDeSair(lista)]).toEqual(["a1"]);
    expect(equipamentosAEspera(lista).map((e) => e.pedidoId)).toEqual(["p1"]);
  });
  it("resumos", () => {
    expect(resumoDoPedido(lista[0]!)).toBe("Juntar AVAC da copa");
    expect(resumoDoPedido(lista[2]!, "Extintor 3")).toBe("Tirar Extintor 3");
    expect(resumoDoPedido(lista[2]!)).toBe("Tirar um equipamento");
  });
});

describe("ativoDoPedido", () => {
  it("cria um equipamento com a categoria da forma e o piso pelo nome", () => {
    expect(ativoDoPedido(lerDadosJuntar(bom)!)).toMatchObject({ nome: "AVAC da copa", tipo: "equipamento", categoria: "AVAC", piso: "Piso 1", pos_x: 2.5, pos_z: -3 });
    expect(ativoDoPedido(lerDadosJuntar({ ...bom, forma: "caixa", modelo: null, nivel: -1 })!)).toMatchObject({ categoria: null, subcategoria: null, piso: "Cave" });
    expect(ativoDoPedido(lerDadosJuntar({ ...bom, nivel: 0 })!).piso).toBe("RC");
    expect(ativoDoPedido(lerDadosJuntar({ ...bom, nivel: -2 })!).piso).toBe("Cave 2");
    // o modelo escolhido manda na categoria e fica na subcategoria (é por ela que o 3D volta a desenhar o mesmo modelo)
    expect(ativoDoPedido(lerDadosJuntar({ ...bom, forma: "avac", modelo: "chiller" })!)).toMatchObject({ categoria: "AVAC", subcategoria: "Chiller" });
    expect(ativoDoPedido(lerDadosJuntar({ ...bom, forma: "caixa", modelo: "gerador" })!)).toMatchObject({ categoria: "Eletricidade", subcategoria: "Gerador" });
    // um modelo que não é equipamento (ou que não existe) não inventa categoria
    expect(ativoDoPedido(lerDadosJuntar({ ...bom, forma: "caixa", modelo: "cadeira" })!)).toMatchObject({ categoria: null, subcategoria: null });
    expect(ativoDoPedido(lerDadosJuntar({ ...bom, forma: "caixa", modelo: "nao_existe" })!)).toMatchObject({ categoria: null, subcategoria: null });
  });
});
