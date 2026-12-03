// 03/12/2026: o rascunho no TOConline (a API anterior, JSON:API), o teste sem valor fiscal da erp-toconline. Cria-se o cabeçalho, as
// linhas (cada uma aponta ao documento pelo atributo document_id e à taxa pelo tax_id), lê-se o total que o TOConline calculou e apaga-se
// (DELETE só funciona com o documento em rascunho; finalizado dá 403 JA002). Sem imports para correr no Deno e nos testes.
import type { LinhaDoc, PedidoDoc } from "./toconline.ts";

export function corpoRascunho(p: PedidoDoc): Record<string, unknown> {
  const cp = (p.cliente.cp ?? "").trim();
  return {
    data: {
      type: "commercial_sales_documents",
      attributes: {
        document_type: p.tipo,
        date: p.data,
        ...(p.vencimento ? { due_date: p.vencimento } : {}),
        ...(p.serie ? { document_series_prefix: p.serie } : {}),
        customer_tax_registration_number: p.cliente.nif,
        customer_business_name: p.cliente.nome,
        ...(p.cliente.morada ? { customer_address_detail: p.cliente.morada } : {}),
        ...(/^\d{4}-\d{3}$/.test(cp) ? { customer_postcode: cp } : {}),
        customer_country: "PT",
        vat_included_prices: false,
        external_reference: `${p.referencia} TESTE`.slice(0, 60),
        notes: "Rascunho de teste da Olyvia: apaga-se logo a seguir.",
        ...(p.isencaoId && p.linhas.some((l) => l.taxa === 0) ? { tax_exemption_reason_id: p.isencaoId } : {}),
      },
    },
  };
}

export function linhaRascunho(documentoId: string, l: LinhaDoc, taxId: string): Record<string, unknown> {
  return {
    data: {
      type: "commercial_sales_document_lines",
      attributes: {
        document_id: documentoId, item_type: "Service", description: l.descricao.slice(0, 250), quantity: 1,
        unit_price: Math.round(l.base * 100) / 100, tax_id: taxId,
      },
    },
  };
}
