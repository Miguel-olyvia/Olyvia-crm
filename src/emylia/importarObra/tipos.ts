// 9/12 (Rúben: «permitas importar um contrato e a planta e fotos e ele gera todo o plano de obra»). Os tipos da importação de uma obra já
// vendida: o que a função importar-obra leu dos documentos (ObraLida), cada linha ligada ao Catálogo (LinhaImportada) e o que o motor recebe
// para criar o negócio (ObraImportada: aceite, com o contrato assinado e o plano da obra gerado).
import type { LinhaId, TaxaIva } from "../motor";
import type { Produto } from "../v2/catalogoModelo";

/** O que o Gemini leu (supabase/functions/importar-obra). Os números podem vir null quando não estão escritos. */
export interface LinhaLida {
  sku: string | null; descricao: string; un: string | null; qt: number; preco_un: number; iva: number; total: number | null;
  bundle: string | null; divisao: string | null; detalhe: string | null; inclui?: string[] | null;
}
export interface DivisaoLida {
  nome: string; tipo: string; area_m2: number | null; pe_direito_m: number | null; pavimento_m2: number | null; revestimento_m2: number | null;
  escolhas: string | null; notas: string | null;
}
export interface ObraLida {
  cliente: { nome: string | null; telefone: string | null; email: string | null; rua: string | null; codigo_postal: string | null; localidade: string | null };
  referencias?: { proposta?: string | null; contrato?: string | null; processo?: string | null; data_proposta?: string | null; data_contrato?: string | null; comercial?: string | null } | null;
  divisoes: DivisaoLida[];
  linhas: LinhaLida[];
  totais: { subtotal_sem_iva?: number | null; desconto_pct?: number | null; desconto_valor?: number | null; total_sem_iva?: number | null; iva?: number | null; total_com_iva?: number | null };
  pagamento: { pct: number; quando: string }[];
  prazo_dias_uteis?: number | null;
  resumo: string;
  avisos: string[];
}
export interface FotoLida { i: number; divisao: string | null; descricao: string; tipo: "local" | "planta" | "documento" | "produto" | "outra" }

/** Uma linha da proposta já ligada ao Catálogo: um serviço (dá tarefas no plano), um produto (vai à encomenda) ou uma linha livre. */
export type AlvoLinha =
  | { tipo: "servico"; sid: string; n: string }
  | { tipo: "produto"; produto: Produto }
  | { tipo: "livre" };
export interface LinhaImportada {
  /** O índice da linha lida (para o ecrã). */
  i: number;
  sku: string | null;
  d: string;
  q: number; un: string; pu: number; iva: TaxaIva;
  divisao: string | null;
  alvo: AlvoLinha;
  /** Porque ficou livre (sem SKU, SKU que o Catálogo não tem…). */
  porque?: string;
  /** O IVA não veio escrito ou não é 0, 6 ou 23: ficou o mais perto (ou 23%) e tem de se conferir. */
  avisoIva?: string;
}

/** O que o motor recebe (acoes.importarObra). */
export interface ObraImportada {
  nome: string; tel: string; email: string;
  morada: string; cp: string; localidade: string;
  linha: LinhaId;
  /** As referências (proposta, contrato, processo), para o histórico e as notas. */
  refs: string[];
  /** As divisões (zonas do orçamento), pela ordem. */
  zonas: string[];
  divisoes: DivisaoLida[];
  linhas: LinhaImportada[];
  /** O desconto global, em percentagem (até 4 casas). */
  desconto: number;
  /** As parcelas do pagamento, em texto («50% Adjudicação · 25% Início da Obra · 25% Fim da Obra»). */
  pagamento: string;
  /** 9/12: sem o contrato assinado nos ficheiros: o negócio fica como venda direta aceite (sem contrato) e segue para a obra. */
  semContrato?: boolean;
  /** 9/12 (teste do MD 1586): a pessoa que já existe na organização com o mesmo email ou telefone; o negócio fica dela (sem isto a base
   *  recusa criar outra pessoa: «Já existe uma pessoa com este email ou telefone»). */
  pessoaId?: string;
  /** 9/12: o negócio (uma lead em aberto, sem proposta aceite) que recebe a obra, em vez de se criar um novo. */
  negocioId?: number;
  /** O dia de início previsto da obra («aaaa-mm-dd»). */
  inicio?: string;
  resumo: string;
}

/** 9/12: uma lead (negócio em aberto, sem proposta aceite) que pode receber a obra importada. */
export interface LeadParaObra {
  id: number; nome: string; tel: string; email: string;
  morada: string; cp: string; localidade: string;
  /** O nome da fase («Por contactar», «Visita»…) e o serviço, para a reconhecer na lista. */
  fase: string; servico: string;
}
