import { PRECOS_BASE, orcamentoNovo, type Orcamento } from "./contas";

/** Um orçamento de limpeza com uma área, com custo e margem, para os testes dos ecrãs. */
export const ORCAMENTO_DE_TESTE: Orcamento = orcamentoNovo({
  titulo: "Colégio", servicos: ["limpeza"], valor: null, hoje: "2026-12-23", precos: { ...PRECOS_BASE, taxas: { limpeza: 10 } },
  levantado: { edificio: "Sede", areas: [{ id: "a", nome: "Cozinha", piso: "RC", m2: 50, ativo: null }], equipamentos: [], postos: [] },
});
