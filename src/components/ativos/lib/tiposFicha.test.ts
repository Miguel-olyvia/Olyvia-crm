// P3: o que as respostas da base trazem da ficha. A lista (patrimonio_json) traz os campos da ficha; rpc_ativo_ler junta o nome do fornecedor,
// as peças do kit e os prazos (patrimonio_ler_extra). Sem custos a peça não traz valor: fica null, que quer dizer «sem permissão».
import { describe, expect, it } from "vitest";
import { ativoDaLinha, ativoLidoDaResposta, opcoesPatrimonioDaResposta } from "./tipos";

const BASE = { id: "a1", grupo: "pessoa", tipo: "ferramentas", nome: "Caixa de ferramentas", forma_aquisicao: "comprado", data_compra: "2026-01-10", valor_compra: 100 };

describe("os campos da ficha na lista", () => {
  it("lê marca, modelo, fornecedor, garantia, código antigo, IT e horímetro", () => {
    const a = ativoDaLinha({
      ...BASE, tipo: "portatil", marca: "Dell", modelo: "Latitude", fornecedor_id: "f1", garantia_ate: "2028-01-10", codigo_antigo: "PC-7",
      it_nome_pc: "PC-01", it_sistema: "Windows 11", it_ram_gb: 16, it_disco_gb: 512,
    });
    expect(a).toMatchObject({ marca: "Dell", modelo: "Latitude", fornecedorId: "f1", garantiaAte: "2028-01-10", codigoAntigo: "PC-7", itNomePc: "PC-01", itSistema: "Windows 11", itRamGb: 16, itDiscoGb: 512 });
    const m = ativoDaLinha({ ...BASE, grupo: "servico", tipo: null, cat_equipamento_id: "c1", horimetro_horas: "1234.5", horimetro_em: "2026-05-01" });
    expect(m).toMatchObject({ horimetroHoras: 1234.5, horimetroEm: "2026-05-01" });
  });

  it("uma base sem a migration (chaves ausentes) dá null em tudo, nunca um valor inventado", () => {
    const a = ativoDaLinha(BASE);
    expect(a).toMatchObject({ marca: null, modelo: null, fornecedorId: null, garantiaAte: null, codigoAntigo: null, itNomePc: null, itRamGb: null, horimetroHoras: null });
  });
});

describe("rpc_ativo_ler: o fornecedor, o kit e os prazos", () => {
  const LIDO = {
    ...BASE, ligado: false, ocupacoes: [], fornecedor_id: "f1", fornecedor_nome: "Ferragens Silva", fornecedor_apagado: false,
    kit_pecas: [
      { id: "k1", descricao: "Chave inglesa", quantidade: 2, valor: 12.5, peca_ativo_id: null },
      { id: "k2", descricao: "Berbequim", quantidade: 1, peca_ativo_id: "a9", peca_nome: "Berbequim Bosch", peca_codigo: "FER-0009" },
    ],
    prazos_ultimos: { revisao: { id: "z1", tipo: "revisao", feito_em: "2026-05-01", proximo_em: "2027-05-01", periodicidade_meses: 12, horimetro: null, fornecedor_id: null, nota: null, created_at: "2026-05-01T10:00:00Z" } },
    prazos: [
      { id: "z2", tipo: "seguro", feito_em: null, proximo_em: "2026-12-31", periodicidade_meses: null, horimetro: null, fornecedor_id: null, nota: "Renovar", created_at: "2026-06-01T10:00:00Z" },
      { id: "z1", tipo: "revisao", feito_em: "2026-05-01", proximo_em: "2027-05-01", periodicidade_meses: 12, horimetro: 10.5, fornecedor_id: "f1", nota: null, created_at: "2026-05-01T10:00:00Z" },
      { id: "zx", tipo: "desconhecido", feito_em: "2026-05-01" },
    ],
  };

  it("lê o fornecedor com o nome, as peças (o valor só quando a base o devolve) e os prazos por ordem", () => {
    const a = ativoLidoDaResposta(LIDO);
    expect(a?.fornecedorNome).toBe("Ferragens Silva");
    expect(a?.fornecedorApagado).toBe(false);
    expect(a?.kitPecas).toEqual([
      { id: "k1", descricao: "Chave inglesa", quantidade: 2, valor: 12.5, pecaAtivoId: null, pecaNome: null, pecaCodigo: null },
      { id: "k2", descricao: "Berbequim", quantidade: 1, valor: null, pecaAtivoId: "a9", pecaNome: "Berbequim Bosch", pecaCodigo: "FER-0009" },
    ]);
    // Um tipo de prazo que o ecrã não conhece fica de fora.
    expect(a?.prazos?.map((p) => p.id)).toEqual(["z2", "z1"]);
    expect(a?.prazos?.[0]).toMatchObject({ tipo: "seguro", feitoEm: null, proximoEm: "2026-12-31", nota: "Renovar" });
    expect(a?.prazos?.[1]).toMatchObject({ horimetro: 10.5, fornecedorId: "f1", periodicidadeMeses: 12 });
    expect(a?.ultimosPrazos?.revisao?.proximoEm).toBe("2027-05-01");
  });

  it("sem as chaves novas (base antiga), o kit e os prazos ficam vazios, e o ativo lê-se na mesma", () => {
    const a = ativoLidoDaResposta({ ...BASE, ligado: false, ocupacoes: [] });
    expect(a).not.toBeNull();
    expect(a?.kitPecas).toEqual([]);
    expect(a?.prazos).toEqual([]);
    expect(a?.fornecedorNome).toBeNull();
  });
});

describe("pode_ver_fornecedores (sem suppliers.view nem ativos.edit, o nome e a lista vêm vazios e a base diz porquê)", () => {
  it("a leitura do ativo lê a flag; sem a chave (base antiga) não afirma que falta permissão", () => {
    expect(ativoLidoDaResposta({ ...BASE, ligado: false, ocupacoes: [], fornecedor_id: "f1", fornecedor_nome: null, pode_ver_fornecedores: false })?.podeVerFornecedores).toBe(false);
    expect(ativoLidoDaResposta({ ...BASE, ligado: false, ocupacoes: [], fornecedor_nome: "Silva", pode_ver_fornecedores: true })?.podeVerFornecedores).toBe(true);
    expect(ativoLidoDaResposta({ ...BASE, ligado: false, ocupacoes: [] })?.podeVerFornecedores).toBe(true);
  });

  it("as opções leem a flag e a lista vazia; sem a chave a flag fica verdadeira", () => {
    expect(opcoesPatrimonioDaResposta({ fornecedores: [], marcas: [], modelos: [], valor_corte_kit: 100, pode_ver_fornecedores: false })).toMatchObject({ fornecedores: [], podeVerFornecedores: false });
    expect(opcoesPatrimonioDaResposta({ fornecedores: [{ id: "f1", nome: "Silva" }], pode_ver_fornecedores: true }).podeVerFornecedores).toBe(true);
    expect(opcoesPatrimonioDaResposta({}).podeVerFornecedores).toBe(true);
  });
});
