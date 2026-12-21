import React from 'react';
import { Document, Page, Text, View, StyleSheet, Font, Image } from '@react-pdf/renderer';
import { resolveField, type RenderContext } from '@/utils/documentVariables';
import { round2 } from '@/utils/quotes/inlineQuoteVatCalculation';
import { getEntityDisplayName } from '@/lib/entityDisplayName';
import { getBundleComponents, isBundleLine } from '@/utils/quotes/bundleComponents';
import { computeQuoteTotals, getLineVatLabel, type AggregatedTotals } from '@/utils/quotes/computeQuoteTotals';
import { getLineDisplayUnitPrice } from '@/utils/quotes/quoteLinePricing';
import { IDIOMA_BASE, normalizarCodigo, tDoc, type ParametrosDoc } from '@/lib/idiomaDocumento';

Font.registerHyphenationCallback((word) => [word]);

/** Componentes de um bundle que ficam sempre na mesma página que o título da linha e «COMPONENTES DO BUNDLE». */
const BUNDLE_COMPONENTES_COM_TITULO = 2;

const styles = StyleSheet.create({
  page: {
    paddingTop: 30,
    paddingBottom: 145,
    paddingHorizontal: 35,
    fontFamily: 'Helvetica',
    fontSize: 9,
    backgroundColor: '#ffffff',
  },
  headerLeft: {
    flex: 1,
  },
  title: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#000000',
    marginBottom: 8,
  },
  quoteNumber: {
    fontSize: 11,
    color: '#000000',
    marginBottom: 3,
  },
  quoteDate: {
    fontSize: 9,
    color: '#000000',
    marginBottom: 5,
  },
  statusBadge: {
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 12,
    alignSelf: 'flex-start',
    marginTop: 5,
  },
  statusText: {
    fontSize: 8,
    fontWeight: 'bold',
    textTransform: 'uppercase',
  },
  logo: {
    width: 160,
    height: 80,
    objectFit: 'contain',
  },
  section: {
    marginBottom: 12,
  },
  sectionTitle: {
    fontSize: 10,
    fontWeight: 'bold',
    marginBottom: 5,
    color: '#000000',
    backgroundColor: '#f3f4f6',
    padding: 5,
  },
  row: {
    flexDirection: 'row',
    marginBottom: 2,
  },
  label: {
    width: '25%',
    fontWeight: 'bold',
    color: '#000000',
    fontSize: 9,
  },
  value: {
    width: '75%',
    color: '#000000',
    fontSize: 9,
  },
  table: {
    marginTop: 5,
    marginBottom: 5,
  },
  tableHeader: {
    flexDirection: 'row',
    backgroundColor: '#374151',
    padding: 6,
    fontWeight: 'bold',
    color: '#ffffff',
    fontSize: 8,
  },
  tableRow: {
    flexDirection: 'row',
    borderBottom: '1 solid #e5e7eb',
    padding: 5,
    backgroundColor: '#ffffff',
    fontSize: 8,
  },
  totalsSection: {
    marginTop: 12,
    marginBottom: 0,
    alignItems: 'flex-end',
  },
  totalsRow: {
    flexDirection: 'row',
    width: '50%',
    justifyContent: 'space-between',
    marginBottom: 4,
    paddingVertical: 3,
    borderBottom: '1 solid #e5e7eb',
  },
  totalLabel: {
    fontSize: 9,
    color: '#000000',
    flex: 1,
    marginRight: 10,
  },
  totalValue: {
    fontSize: 9,
    color: '#000000',
    textAlign: 'right',
    minWidth: 80,
  },
  grandTotal: {
    fontSize: 11,
    fontWeight: 'bold',
    borderTop: '2 solid #000000',
    borderBottom: 'none',
    paddingTop: 8,
  },
  fixedFooter: {
    position: 'absolute',
    bottom: 16,
    left: 0,
    right: 0,
    paddingHorizontal: 40,
    paddingTop: 8,
  },
  footerTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  footerSection: {
    flex: 1,
  },
  footerTitle: {
    fontSize: 8,
    fontWeight: 'bold',
    color: '#374151',
    marginBottom: 3,
  },
  footerText: {
    fontSize: 7,
    color: '#6b7280',
    marginBottom: 1,
  },
  footerBottomRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 6,
    paddingTop: 6,
    borderTop: '1 solid #8b5cf6',
  },
  footerBrandText: {
    fontSize: 9,
    color: '#8b5cf6',
    fontWeight: 'bold',
  },
  footerValidityText: {
    fontSize: 7,
    color: '#9ca3af',
  },
});

interface QuotePDFProps {
  quote: any;
  company: any;
  client: any;
  lines: any[];
  fees?: any[];
  user?: any;
  descontoPercent?: number;
  proposalTemplate?: any | null;
  /** Contexto canónico para resolver os 4 blocos configuráveis. Opcional para retrocompat. */
  renderContext?: RenderContext | null;
  /** Quando true (envio/download), variáveis vazias em modo "variable" lançam erro. */
  strictVariables?: boolean;
  /**
   * Quando true, o bloco de totais ("VALOR DO ORÇAMENTO") não é renderizado.
   * Usado em propostas multi-orçamento: todos os orçamentos exceto o último
   * escondem os seus totais individuais, para dar lugar a um único bloco
   * agregado no final do documento fundido.
   */
  hideTotals?: boolean;
  /**
   * Quando fornecido, o bloco de totais usa estes valores agregados (soma de
   * todos os orçamentos da proposta) em vez de calcular a partir de `lines`/
   * `fees` deste orçamento. Usado apenas no último orçamento de uma proposta
   * multi-orçamento.
   */
  totalsOverride?: AggregatedTotals;
  /**
   * Que documento está a ser gerado. Numa proposta, o PDF é a fusão dos PDFs
   * dos seus orçamentos, mas o cabeçalho tem de identificar a PROPOSTA — caso
   * contrário sai o número do orçamento (Q-...) num documento intitulado
   * "Proposta", que foi exactamente o defeito reportado.
   *
   * 'direct_sale': PDF da venda direta para o cliente. Reaproveita este
   * documento para sair igual às propostas; `validUntil` (data ISO) substitui
   * a validade em dias dos orçamentos.
   */
  documentContext?:
    | { kind: 'quote'; idioma?: string }
    | { kind: 'proposal'; number?: string | null; title?: string | null; date?: string | null; idioma?: string }
    | { kind: 'direct_sale'; number?: string | null; validUntil?: string | null; idioma?: string };
  // `idioma` (código de 2 letras, omissão pt) escolhe as palavras fixas do documento (doc.proposta.* no dicionário
  // do núcleo src/lib/idiomaDocumento). Só mudam as palavras: o dinheiro (€ + toFixed(2)), as datas numéricas e os
  // textos dos dados (linhas, nomes, notas) ficam como estão.
}

/** Sem caixa, sem acentos e com os espaços juntos: para reconhecer um rótulo de fábrica escrito de outra maneira. */
const normalizarTitulo = (texto: string): string =>
  texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();

/** Chaves (sem o prefixo doc.proposta.) dos títulos de fábrica de cada tipo de secção. */
const TITULOS_DE_FABRICA: Record<string, string[]> = {
  header: ['titulo.proposta', 'titulo.orcamento', 'titulo.vendaDireta'],
  company_info: ['seccao.empresa'],
  client_info: ['seccao.cliente'],
  notes: ['seccao.notas'],
  quote_items: ['detalhes.orcamento', 'detalhes.proposta', 'detalhes.vendaDireta'],
  validity: ['seccao.validade'],
  value: ['valor.orcamento', 'valor.proposta', 'valor.vendaDireta'],
  terms: ['seccao.condicoes'],
  custom: ['seccao.outra'],
};

// Extract attributes from a line as a list of { label, value, priceImpact }
const getLineAttributes = (line: any): { label: string; value: string; priceImpact: number }[] => {
  const attrs = line.selected_attributes || {};
  const result: { label: string; value: string; priceImpact: number }[] = [];
  Object.values(attrs).forEach((attr: any) => {
    if (!attr || !attr.label) return;
    const rawValue = attr.value ?? attr.option_label ?? '';
    const unit = attr.unit || '';
    const value = rawValue !== '' ? (unit ? `${rawValue} ${unit}` : String(rawValue)) : '';
    if (!value) return;
    const priceImpact = parseFloat(
      String(attr.price_impact ?? attr.priceImpact ?? attr.extra_price ?? attr.price ?? 0)
    ) || 0;
    result.push({ label: attr.label, value, priceImpact });
  });
  return result;
};

const stripHtml = (value?: string | null): string => {
  if (!value) return '';
  return value
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<\/p>\s*<p[^>]*>/gi, ' ')
    .replace(/<\/p>/gi, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
};

const resolveTemplateText = (template: any, section: any, keys: string[]): string => {
  for (const key of keys) {
    const value = section?.settings?.[key] ?? template?.[key];
    const text = stripHtml(typeof value === 'string' ? value : value == null ? '' : String(value));
    if (text) return text;
  }
  return '';
};

export const QuotePDFDocument = ({ quote, company, client, lines, fees = [], user, descontoPercent = 0, proposalTemplate = null, renderContext = null, strictVariables = false, hideTotals = false, totalsOverride, documentContext = { kind: 'quote' } }: QuotePDFProps) => {
  // Palavras fixas do documento no idioma pedido (português por omissão; um código sem dicionário usa o português).
  const idioma = normalizarCodigo(documentContext?.idioma) ?? IDIOMA_BASE;
  const emPortugues = idioma === IDIOMA_BASE;
  const tp = (chave: string, params?: ParametrosDoc): string => tDoc(idioma, `doc.proposta.${chave}`, params);
  // O editor de modelos grava por omissão os títulos em português («CLIENTE», «PROPOSTA»…). Fora do português, um
  // título igual a um destes (sem caixa nem acentos) traduz-se; o que a organização escreveu de facto fica como vem.
  const traduzSeDeFabrica = (valor: string, tipo: string): string => {
    if (emPortugues || !valor) return valor;
    const alvo = normalizarTitulo(valor);
    const chave = (TITULOS_DE_FABRICA[tipo] ?? []).find((c) => normalizarTitulo(tDoc(IDIOMA_BASE, `doc.proposta.${c}`)) === alvo);
    return chave ? tp(chave) : valor;
  };
  /**
   * Helper para os 3 blocos configuráveis (client_info, company_info, footer).
   * Backward-compat: se não houver renderContext ou se fieldModes[key] estiver
   * ausente/em "default", devolve `currentValue` (o binding hardcoded atual).
   */
  const fieldValue = (section: any, fieldKey: string, defaultRegistryKey: string, currentValue: string): string => {
    const mode = section?.settings?.fieldModes?.[fieldKey];
    if (!renderContext || !mode || mode === 'default') return currentValue;
    try {
      return resolveField(section.settings, fieldKey, renderContext, defaultRegistryKey, { strict: strictVariables });
    } catch (err) {
      // Em strict mode propaga; preview deixa cair para o valor atual.
      if (strictVariables) throw err;
      return currentValue;
    }
  };
  // Get company brand color or default to black
  const brandColor = proposalTemplate?.primary_color || company?.brand_color || '#000000';
  const accentColor = proposalTemplate?.accent_color || proposalTemplate?.secondary_color || brandColor;
  const textColor = proposalTemplate?.text_color || '#000000';
  const surfaceColor = proposalTemplate?.surface_color || proposalTemplate?.background_color || '#f3f4f6';
  const borderColor = proposalTemplate?.border_color || '#e5e7eb';
  const quoteHeaderBg = proposalTemplate?.quote_header_bg || proposalTemplate?.secondary_color || '#374151';
  const quoteHeaderText = proposalTemplate?.quote_header_text || '#ffffff';
  const quoteRowAltBg = proposalTemplate?.quote_row_alt_bg || '#f9fafb';
  const contentBlockBg = proposalTemplate?.content_block_bg || proposalTemplate?.background_color || '#ffffff';
  const secondaryTextColor = proposalTemplate?.text_secondary_color || '#374151';
  // Numa proposta, o valor por omissao nunca deve ser a palavra "Orcamento". O
  // documento ja sabia distinguir os dois para acertar o NUMERO (ver headerNumber
  // mais abaixo); faltava saber para o titulo e para os rotulos das seccoes.
  // Calculado aqui em cima, e nao junto ao numero, porque o titulo precisa dele.
  const ehProposta = documentContext?.kind === 'proposal';
  // Venda direta: os modelos da empresa trazem titulos e rotulos de orcamento
  // ou de proposta ("PROPOSTA", "DETALHES DO ORÇAMENTO"). Aqui mandam sempre os
  // rotulos da venda direta -- o resto do modelo (cores, logotipo, rodape,
  // termos) aplica-se tal e qual.
  const ehVendaDireta = documentContext?.kind === 'direct_sale';
  const tipoDeDocumento = ehVendaDireta ? 'vendaDireta' : ehProposta ? 'proposta' : 'orcamento';
  const rotuloDocumento = tp(`titulo.${tipoDeDocumento}`);
  const rotuloDetalhes = tp(`detalhes.${tipoDeDocumento}`);
  const rotuloValor = tp(`valor.${tipoDeDocumento}`);

  const headerTitle = traduzSeDeFabrica(proposalTemplate?.sections?.find?.((section: any) => section?.type === 'header')?.settings?.customTitle, 'header') || rotuloDocumento;
  const showCompanyInfo = proposalTemplate?.show_company_info !== false;
  const showClientInfo = proposalTemplate?.show_client_info !== false;
  const showValidity = proposalTemplate?.show_validity !== false;
  const showTerms = proposalTemplate?.show_terms !== false;
  const headerText = stripHtml(proposalTemplate?.header_text);
  const footerText = stripHtml(proposalTemplate?.footer_text);
  const termsText = stripHtml(proposalTemplate?.terms_conditions);
  const templateDescriptionText = stripHtml(proposalTemplate?.description || proposalTemplate?.header_text || '');
  const logoSource = proposalTemplate?.logo_url || company?.logo_url;

  const columnStyles = {
    sku: { width: '14%', fontSize: 8 },
    description: { width: '46%', fontSize: 8 },
    unit: { width: '7%', fontSize: 8, textAlign: 'center' as const },
    quantity: { width: '8%', fontSize: 8, textAlign: 'right' as const },
    unitPrice: { width: '12%', fontSize: 8, textAlign: 'right' as const },
    iva: { width: '5%', fontSize: 8, textAlign: 'center' as const },
    total: { width: '13%', fontSize: 8, fontWeight: 'bold' as const, textAlign: 'right' as const },
  };
  
  // Dynamic header style with brand color
  const headerStyle = {
    flexDirection: 'row' as const,
    justifyContent: 'space-between' as const,
    alignItems: 'flex-start' as const,
    marginBottom: 15,
    paddingBottom: 12,
    borderBottom: `2 solid ${brandColor}`,
  };

  // Dynamic footer bottom row style with brand color
  const footerBottomRowStyle = {
    flexDirection: 'row' as const,
    justifyContent: 'center' as const,
    alignItems: 'center' as const,
    marginTop: 6,
    paddingTop: 6,
    borderTop: `1 solid ${brandColor}`,
  };

  const footerBrandTextStyle = {
    fontSize: 9,
    color: brandColor,
    fontWeight: 'bold' as const,
  };

  // Dynamic footer style with brand color
  const fixedFooterStyle = {
    position: 'absolute' as const,
    bottom: 16,
    left: 0,
    right: 0,
    paddingHorizontal: 40,
    paddingTop: 8,
    borderTop: `2 solid ${brandColor}`,
  };
  
  // Calculate totals for this quote's own lines/fees. When `totalsOverride`
  // is provided (multi-quote proposal, last quote only), the render below
  // uses the aggregated values instead — `ownTotals` is still computed so
  // behavior stays byte-for-byte identical to today whenever no override is
  // passed in.
  const ownTotals = computeQuoteTotals(lines, fees, descontoPercent);
  const subtotalBruto = totalsOverride ? totalsOverride.subtotalBruto : ownTotals.subtotalBruto;
  const discountValue = totalsOverride ? totalsOverride.discountValue : ownTotals.discountValue;
  // Percentagem a mostrar entre parêntesis: a do orçamento único, ou — no
  // agregado — só quando é a mesma em todos os orçamentos com desconto.
  const discountPercentLabel = totalsOverride
    ? totalsOverride.discountPercent
    : (descontoPercent > 0 ? descontoPercent : null);
  const showDiscountRow = totalsOverride ? discountValue > 0 : descontoPercent > 0;
  const vatBreakdown = totalsOverride ? totalsOverride.vatBreakdown : ownTotals.vatBreakdown;
  const roundedFeeVatBreakdown = totalsOverride ? totalsOverride.feeVatBreakdown : ownTotals.roundedFeeVatBreakdown;
  const totalIva = totalsOverride ? totalsOverride.totalIva : ownTotals.totalIva;
  const subtotalWithFees = totalsOverride ? totalsOverride.subtotalWithFees : ownTotals.subtotalWithFees;
  const total = totalsOverride ? totalsOverride.total : ownTotals.total;
  // Flat list of fee rows to render: this quote's own fees, or — when an
  // aggregate is supplied — every fee from every quote in the proposal,
  // each kept as its own separate named row (never merged/summed).
  const feeRows: { name: string; value: number }[] = totalsOverride
    ? totalsOverride.fees
    : fees.map((fee) => ({ name: fee.service_fee_types?.name || tp('total.taxaOmissao'), value: parseFloat(String(fee.calculated_value || 0)) }));


  // Preço unitário pela fonte única: o preço de venda definido manda mesmo
  // quando a linha tem custo, e o valor vem fechado ao cêntimo.
  // Numa linha gravada: preço de venda gravado, senão soma dos componentes do
  // bundle, senão total ÷ quantidade — o total da linha é sempre unit × qtd.
  const calculateUnitPrice = (line: any) => getLineDisplayUnitPrice(line);

  // Format client address
  const primaryAddress = client?.client_addresses?.find((addr: any) => addr.is_primary) 
    || client?.client_addresses?.[0];
  const clientAddress = primaryAddress 
    ? [primaryAddress.street, primaryAddress.number, primaryAddress.postal_code, primaryAddress.city]
        .filter(Boolean).join(", ")
    : '';
  const clientName = getEntityDisplayName(client, quote?.client_name || '');

  // Format company address
  const companyAddress = company?.company_addresses?.find((addr: any) => addr.is_primary) 
    || company?.company_addresses?.[0];
  const companyFullAddress = companyAddress 
    ? [companyAddress.street, companyAddress.number, companyAddress.postal_code, companyAddress.city]
        .filter(Boolean).join(", ")
    : company?.address || '';

  // Get status badge styling
  const getStatusStyle = (status: string) => {
    const statusConfig: Record<string, { bg: string; color: string; text: string }> = {
      rascunho: { bg: '#fef3c7', color: '#92400e', text: tp('estado.rascunho') },
      enviado: { bg: '#dbeafe', color: '#1e40af', text: tp('estado.enviado') },
      aceite: { bg: '#d1fae5', color: '#065f46', text: tp('estado.aceite') },
      perdido: { bg: '#fee2e2', color: '#991b1b', text: tp('estado.perdido') },
    };
    return statusConfig[status] || { bg: '#f3f4f6', color: '#374151', text: status };
  };

  const statusStyle = getStatusStyle(quote.estado);

  const configuredSections = Array.isArray(proposalTemplate?.sections) && proposalTemplate.sections.length > 0
    ? proposalTemplate.sections
    : [
        { id: 'header', type: 'header', label: 'Cabeçalho', visible: true, settings: { customTitle: rotuloDocumento } },
        { id: 'client_info', type: 'client_info', label: 'Cliente', visible: true, settings: { sectionLabel: tp('seccao.cliente') } },
        { id: 'notes', type: 'notes', label: 'Notas', visible: true, settings: { sectionLabel: tp('seccao.notas') } },
        { id: 'quote_items', type: 'quote_items', label: 'Detalhes do Orçamento', visible: true, settings: { sectionLabel: rotuloDetalhes } },
        { id: 'terms', type: 'terms', label: 'Condições Gerais', visible: true, settings: { sectionLabel: tp('seccao.condicoes') } },
        { id: 'footer', type: 'footer', label: 'Rodapé', visible: true, settings: {} },
      ];

  const visibleSections = configuredSections.filter((section: any) => section?.visible !== false);
  const headerSection = visibleSections.find((section: any) => section.type === 'header');
  const footerSection = visibleSections.find((section: any) => section.type === 'footer');
  const bodySections = visibleSections.filter((section: any) => !['header', 'footer'].includes(section.type));
  const hasValueSection = bodySections.some((section: any) => section.type === 'value');
  const sectionLabel = (section: any, fallback: string) => traduzSeDeFabrica(section?.settings?.sectionLabel || section?.label, section?.type) || fallback;

  // Numa proposta o cabeçalho identifica a proposta (P-...), não o orçamento
  // que está a ser renderizado por baixo. O número da proposta só entra quando
  // existe mesmo; sem ele, cair para o do orçamento é preferível a deixar o
  // documento sem qualquer identificação.
  const isProposalDocument = ehProposta;
  const headerNumber =
    (isProposalDocument || ehVendaDireta ? (documentContext as { number?: string | null }).number : null)
    || quote.quote_number
    || 'N/A';

  // Numa proposta a data e a da proposta: os orcamentos la dentro podem ter
  // sido criados dias antes e o documento tem de mostrar uma so data.
  const dataCabecalho =
    (isProposalDocument ? (documentContext as { date?: string | null }).date : null)
    || quote.created_at;

  const renderHeader = (section: any) => (
    <View fixed style={headerStyle}>
      <View style={styles.headerLeft}>
        <Text style={[styles.title, { color: textColor }]}>{ehVendaDireta ? rotuloDocumento : (traduzSeDeFabrica(section?.settings?.customTitle, 'header') || headerTitle)}</Text>
        <Text style={styles.quoteNumber}>{headerNumber}</Text>
        <Text style={styles.quoteDate}>{tp('data')} {new Date(dataCabecalho).toLocaleDateString('pt-PT')}</Text>
      </View>
      {logoSource && section?.settings?.showLogo !== false && <Image src={logoSource} style={styles.logo} />}
    </View>
  );

  const renderHeaderText = (section: any) => {
    const content = resolveTemplateText(proposalTemplate, section, ['content', 'text', 'description', 'header_text']) || headerText;
    return content ? (
    <View style={[styles.section, { padding: 8, backgroundColor: contentBlockBg, borderWidth: 1, borderColor, borderLeftWidth: 2, borderLeftColor: accentColor }]}> 
      {section?.settings?.showTitle !== false && sectionLabel(section, '') && (
        <Text style={[styles.sectionTitle, { backgroundColor: surfaceColor, color: textColor }]}>{sectionLabel(section, '')}</Text>
      )}
      <Text style={{ fontSize: 9, color: textColor, lineHeight: 1.4 }}>{content}</Text>
    </View>
  ) : null;
  };

  const renderCompanyInfo = (section: any) => showCompanyInfo ? (() => {
    const name    = fieldValue(section, 'companyName',    'company.name',    company?.name    || '');
    const vat     = fieldValue(section, 'companyVat',     'company.vat',     company?.vat     || '');
    const email   = fieldValue(section, 'companyEmail',   'company.email',   company?.email   || '');
    const phone   = fieldValue(section, 'companyPhone',   'company.phone',   company?.phone   || '');
    const address = fieldValue(section, 'companyAddress', 'company.address', companyFullAddress || '');
    return (
      <View style={styles.section}>
        <Text style={[styles.sectionTitle, { backgroundColor: surfaceColor, color: textColor }]}>{sectionLabel(section, tp('seccao.empresa'))}</Text>
        <View style={styles.row}><Text style={styles.label}>{tp('nome')}</Text><Text style={styles.value}>{name}</Text></View>
        {vat     && <View style={styles.row}><Text style={styles.label}>{tp('nif')}</Text><Text style={styles.value}>{vat}</Text></View>}
        {email   && <View style={styles.row}><Text style={styles.label}>{tp('email')}</Text><Text style={styles.value}>{email}</Text></View>}
        {phone   && <View style={styles.row}><Text style={styles.label}>{tp('telefone')}</Text><Text style={styles.value}>{phone}</Text></View>}
        {address && <View style={styles.row}><Text style={styles.label}>{tp('morada')}</Text><Text style={styles.value}>{address}</Text></View>}
      </View>
    );
  })() : null;

  const renderClientInfo = (section: any) => showClientInfo ? (() => {
    const name    = fieldValue(section, 'clientName',    'client.name',    clientName);
    const vat     = fieldValue(section, 'clientVat',     'client.vat',     client?.vat   || '');
    const email   = fieldValue(section, 'clientEmail',   'client.email',   client?.email || '');
    const phone   = fieldValue(section, 'clientPhone',   'client.phone',   client?.phone || '');
    const address = fieldValue(section, 'clientAddress', 'client.address', clientAddress);
    return (
      <View style={styles.section}>
        <Text style={[styles.sectionTitle, { backgroundColor: surfaceColor, color: textColor }]}>{sectionLabel(section, tp('seccao.cliente'))}</Text>
        <View style={styles.row}><Text style={styles.label}>{tp('nome')}</Text><Text style={styles.value}>{name}</Text></View>
        {vat     && <View style={styles.row}><Text style={styles.label}>{tp('nif')}</Text><Text style={styles.value}>{vat}</Text></View>}
        {email   && <View style={styles.row}><Text style={styles.label}>{tp('email')}</Text><Text style={styles.value}>{email}</Text></View>}
        {phone   && <View style={styles.row}><Text style={styles.label}>{tp('telefone')}</Text><Text style={styles.value}>{phone}</Text></View>}
        {/* Morada fiscal = principal da entidade; morada de entrega = a
            escolhida no orçamento (obra_endereco, gravado com site_address_id). */}
        {address && <View style={styles.row}><Text style={styles.label}>{tp('moradaFiscal')}</Text><Text style={styles.value}>{address}</Text></View>}
        {quote.obra_endereco && <View style={styles.row}><Text style={styles.label}>{tp('moradaEntrega')}</Text><Text style={styles.value}>{quote.obra_endereco}</Text></View>}
      </View>
    );
  })() : null;

  const renderNotes = (section: any) => {
    const templateContent = resolveTemplateText(proposalTemplate, section, ['content', 'text', 'notes', 'description']);
    const notes = templateContent || quote.obra_notas || quote.client_notes;
    return notes ? (
      <View style={styles.section}>
        <Text style={[styles.sectionTitle, { backgroundColor: surfaceColor, color: textColor }]}>{sectionLabel(section, tp('seccao.notas'))}</Text>
        <View style={{ padding: 8, backgroundColor: contentBlockBg, borderWidth: 1, borderColor, borderRadius: 4 }}>
          <Text style={{ fontSize: 9, color: secondaryTextColor, lineHeight: 1.4 }}>{notes}</Text>
        </View>
      </View>
    ) : null;
  };

  const renderQuoteItems = (section: any) => {
    const tableHeader = (
      <View style={styles.section}>
        <Text style={[styles.sectionTitle, { backgroundColor: surfaceColor, color: textColor }]}>{ehVendaDireta ? rotuloDetalhes : sectionLabel(section, rotuloDetalhes)}</Text>
        <View style={styles.table}>
          <View style={[styles.tableHeader, { backgroundColor: quoteHeaderBg, color: quoteHeaderText }]}>
            <Text style={columnStyles.sku}>{tp('sku')}</Text>
            <Text style={columnStyles.description}>{tp('tabela.descricao')}</Text>
            <Text style={columnStyles.unit}>{tp('tabela.unid')}</Text>
            <Text style={columnStyles.quantity}>{tp('tabela.qtd')}</Text>
            <Text style={columnStyles.unitPrice}>{tp('tabela.precoUnit')}</Text>
            <Text style={columnStyles.iva}>{tp('tabela.iva')}</Text>
            <Text style={columnStyles.total}>{tp('tabela.total')}</Text>
          </View>
        </View>
      </View>
    );

    // Sem View de embrulho (e sem a da secção, ver o corpo da página): os blocos da tabela são filhos diretos da
    // página. Dentro de um embrulho aninhado, um 1.º bloco que não cabia no resto da página fazia o @react-pdf
    // deixar o embrulho inteiro nessa página, encolhido, e as linhas sobrepunham-se.
    return (
    <>
      {lines.length === 0 && tableHeader}

      {/* Linhas em Fragment, e não dentro de Views de embrulho: assim cada bloco (wrap={false}) é irmão dos
          outros. Quando o 1.º bloco de um embrulho não cabia no resto da página, o @react-pdf deixava o embrulho
          inteiro nessa página e encolhia-o à altura disponível, e as linhas sobrepunham-se.
          O cabeçalho da tabela (e a barra da secção) vão no mesmo bloco indivisível que o início da 1.ª linha:
          nunca ficam sozinhos no fim de uma página. */}
      <>
        {(() => {
          const sections = new Map<string, any[]>();
          lines.forEach((line) => {
            const sectionName = line.section_name || tp('seccao.geral');
            if (!sections.has(sectionName)) sections.set(sectionName, []);
            sections.get(sectionName)!.push(line);
          });
          const sectionEntries = Array.from(sections.entries());
          const hasMultipleSections = sectionEntries.length > 1;

          return sectionEntries.map(([sectionName, sectionLines], sectionIdx) => (
            <React.Fragment key={sectionName}>
              {sectionLines.map((line: any, lineIdx: number) => {
                const prefix = lineIdx === 0 ? (
                  <>
                    {sectionIdx === 0 && tableHeader}
                    {hasMultipleSections && (
                      <View style={{ backgroundColor: '#f3f4f6', paddingVertical: 4, paddingHorizontal: 8, marginTop: 4 }}>
                        <Text style={{ fontSize: 9, fontWeight: 'bold' as const, color: '#374151' }}>{sectionName}</Text>
                      </View>
                    )}
                  </>
                ) : null;
                const unitPrice = calculateUnitPrice(line);
                const quantity = parseFloat(String(line.qt || 0));
                const lineTotal = parseFloat(String(line.total_sem_iva || 0));
                const lineAttrs = getLineAttributes(line);
                const bundleComponents = getBundleComponents(line);
                const showBundleBadge = isBundleLine(line) || bundleComponents.length > 0;
                const unidade = line.unidade || 'UN';
                const lineIvaOverride = (line as any)?.selected_attributes?.iva_override;
                const hasLineIvaOverride = typeof lineIvaOverride === "number" && !Number.isNaN(lineIvaOverride);
                const ivaBruto = getLineVatLabel(line);
                const ivaDisplay = ivaBruto === 'Mista' ? tp('iva.mista') : ivaBruto;

                // Um bundle com muitos componentes pode partir-se entre páginas, mas só entre componentes: o título
                // da linha, a descrição e «COMPONENTES DO BUNDLE» ficam com os primeiros componentes (nunca um título
                // órfão no fim da página) e cada componente seguinte é um bloco indivisível.
                const splitBundle = bundleComponents.length > BUNDLE_COMPONENTES_COM_TITULO;
                // Quando o bundle se parte, o espaço entre um componente e o seguinte passa da margem de baixo de um
                // para o espaço de cima do pedaço seguinte (mesma distância): assim um pedaço que começa no topo de
                // uma página não tem o texto encostado ao limite do fundo.
                const renderComponent = (component: (typeof bundleComponents)[number], idx: number) => {
                  const effectiveQty = component.quantity * (quantity || 1);
                  const componentTotal = round2(component.unit_price) * effectiveQty;
                  const marginBottom = splitBundle && idx >= BUNDLE_COMPONENTES_COM_TITULO - 1 ? 0 : 4;
                  return (
                    <View key={`${component.name}-${idx}`} style={{ marginBottom, paddingBottom: 4, borderBottom: idx === bundleComponents.length - 1 ? 'none' : '1 solid #e5e7eb' }}>
                      <View style={{ flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 1 }}>
                        <Text style={{ fontSize: 8, color: '#111827', fontWeight: 'bold' as const, flex: 1, marginRight: 8 }}>• {component.name}</Text>
                        <Text style={{ fontSize: 8, color: '#111827', fontWeight: 'bold' as const, minWidth: 70, textAlign: 'right' }}>€{componentTotal.toFixed(2)}</Text>
                      </View>
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                        <Text style={{ fontSize: 7, color: '#6b7280', flex: 1 }}>{component.sku ? `${tp('sku')}: ${component.sku} · ` : ''}{tp('qtdDoisPontos')} {effectiveQty.toFixed(2)} · {tp('precoUnitDoisPontos')} €{component.unit_price.toFixed(2)}</Text>
                        <Text style={{ fontSize: 7, color: '#374151', minWidth: 52, textAlign: 'right' }}>{tp('ivaTaxa', { taxa: (hasLineIvaOverride ? Number(lineIvaOverride) : component.vat_rate).toFixed(0) })}</Text>
                      </View>
                      {component.attributes.length > 0 && (
                        <View style={{ marginTop: 3, paddingLeft: 8, borderLeftWidth: 1, borderLeftColor: '#cbd5e1' }}>
                          {component.attributes.map((a, aIdx) => <Text key={aIdx} style={{ fontSize: 7, color: '#374151', marginBottom: 1 }}><Text style={{ color: '#6b7280' }}>– {a.label}: </Text><Text style={{ fontWeight: 'bold' as const, color: '#111827' }}>{a.value}</Text></Text>)}
                        </View>
                      )}
                    </View>
                  );
                };
                // Caixa dos componentes (fundo claro e barra à esquerda). Quando o bundle se parte entre páginas,
                // cada pedaço leva a sua parte da caixa: o primeiro o espaço de cima, o último o de baixo e o traço.
                const componentsBox = (children: React.ReactNode, first: boolean, last: boolean) => (
                  <View style={{ paddingLeft: 18, paddingRight: 8, paddingTop: first ? 6 : 4, paddingBottom: last ? (splitBundle ? 10 : 6) : 0, borderBottom: last ? '1 solid #e5e7eb' : 'none', backgroundColor: '#f8fafc', borderLeftWidth: 2, borderLeftColor: brandColor }}>
                    {children}
                  </View>
                );
                const attrsBlock = lineAttrs.length > 0 ? (
                  <View style={{ paddingLeft: 18, paddingRight: 8, paddingVertical: 5, borderBottom: '1 solid #e5e7eb', backgroundColor: '#f9fafb', borderLeftWidth: 2, borderLeftColor: brandColor }}>
                    <Text style={{ fontSize: 7, color: '#6b7280', marginBottom: 2, fontWeight: 'bold' as const, textTransform: 'uppercase' as const }}>{tp('caracteristicas')}</Text>
                    {lineAttrs.map((a, idx) => <View key={idx} style={{ flexDirection: 'row', marginBottom: 1, alignItems: 'center' }}><Text style={{ fontSize: 8, color: '#374151', flex: 1 }}><Text style={{ color: '#6b7280' }}>• {a.label}: </Text><Text style={{ fontWeight: 'bold' as const, color: '#111827' }}>{a.value}</Text></Text></View>)}
                  </View>
                ) : null;
                const componentsTitle = (
                  <Text style={{ fontSize: 7, color: '#6b7280', marginBottom: 4, fontWeight: 'bold' as const, textTransform: 'uppercase' as const }}>{tp('bundle.componentes')}</Text>
                );
                const componentsInHead = splitBundle ? bundleComponents.slice(0, BUNDLE_COMPONENTES_COM_TITULO) : bundleComponents;

                const head = (
                  <View key={line.id} wrap={false}>
                    {prefix}
                    <View style={[styles.tableRow, { borderBottomColor: borderColor, backgroundColor: quoteRowAltBg }]}>
                      <Text style={columnStyles.sku}>{line.products?.sku || line.services?.sku || line.ordem?.toString() || '-'}</Text>
                      <View style={columnStyles.description}>
                        <Text>{showBundleBadge && <Text style={{ fontSize: 7, color: brandColor, fontWeight: 'bold' as const }}>[BUNDLE] </Text>}{line.descricao_snapshot || ''}</Text>
                      </View>
                      <Text style={columnStyles.unit}>{unidade}</Text>
                      <Text style={columnStyles.quantity}>{quantity.toFixed(2)}</Text>
                      <Text style={columnStyles.unitPrice}>€{unitPrice.toFixed(2)}</Text>
                      <Text style={columnStyles.iva}>{ivaDisplay}</Text>
                      <Text style={columnStyles.total}>€{lineTotal.toFixed(2)}</Text>
                    </View>
                    {line.item_description ? (
                      <View style={{ backgroundColor: '#f8fafc', paddingVertical: 6, paddingHorizontal: 10, borderBottom: '1 solid #e5e7eb', borderLeftWidth: 2, borderLeftColor: brandColor }}>
                        <Text style={{ fontSize: 8, color: '#1f2937', lineHeight: 1.5 }}>{line.item_description}</Text>
                      </View>
                    ) : null}
                    {showBundleBadge && bundleComponents.length === 0 && (
                      <View style={{ paddingLeft: 18, paddingRight: 8, paddingVertical: 4, borderBottom: '1 solid #e5e7eb', backgroundColor: '#fef3c7' }}>
                        <Text style={{ fontSize: 7, color: '#92400e', fontStyle: 'italic' as const }}>{tp('bundle.semDetalhe')}</Text>
                      </View>
                    )}
                    {componentsInHead.length > 0 && componentsBox(<>{componentsTitle}{componentsInHead.map(renderComponent)}</>, true, !splitBundle)}
                    {!splitBundle && attrsBlock}
                  </View>
                );
                if (!splitBundle) return head;

                const rest = bundleComponents.slice(BUNDLE_COMPONENTES_COM_TITULO);
                return (
                  <React.Fragment key={line.id}>
                    {head}
                    {rest.map((component, k) => {
                      const idx = BUNDLE_COMPONENTES_COM_TITULO + k;
                      const isLast = k === rest.length - 1;
                      return (
                        <View key={`${line.id}-c${idx}`} wrap={false}>
                          {componentsBox(renderComponent(component, idx), false, isLast)}
                          {isLast && attrsBlock}
                        </View>
                      );
                    })}
                  </React.Fragment>
                );
              })}
            </React.Fragment>
          ));
        })()}
      </>
      {!hideTotals && !hasValueSection && renderTotals()}
    </>
    );
  };

  const renderTerms = (section: any) => (quote.conditions || (showTerms && termsText)) ? (
    <View style={styles.section} wrap={false}>
      <Text style={[styles.sectionTitle, { backgroundColor: surfaceColor, color: textColor }]}>{sectionLabel(section, tp('seccao.condicoes'))}</Text>
      <View style={{ padding: 8, backgroundColor: contentBlockBg, borderWidth: 1, borderColor, borderRadius: 4 }}>
        <Text style={{ fontSize: 9, color: secondaryTextColor, lineHeight: 1.4 }}>{quote.conditions || termsText}</Text>
      </View>
    </View>
  ) : null;

  // Venda direta: validade por data (direct_sales.valid_until), nao em dias.
  // Sem data gravada nao ha nada de verdadeiro a dizer, e o bloco nao sai.
  const vendaDiretaValidaAte = (() => {
    if (!ehVendaDireta) return null;
    const raw = (documentContext as { validUntil?: string | null }).validUntil;
    if (!raw) return null;
    // valid_until e uma coluna date ("yyyy-MM-dd"): ler as partes evita que o
    // fuso horario mude o dia ao passar por new Date().
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw);
    return m ? `${m[3]}/${m[2]}/${m[1]}` : null;
  })();

  const renderValidity = (section: any) => ehVendaDireta ? (showValidity && vendaDiretaValidaAte ? (
    <View style={styles.section}>
      <Text style={[styles.sectionTitle, { backgroundColor: surfaceColor, color: textColor }]}>{sectionLabel(section, tp('seccao.validade'))}</Text>
      <View style={{ padding: 8, backgroundColor: contentBlockBg, borderWidth: 1, borderColor, borderRadius: 4 }}>
        <Text style={{ fontSize: 9, color: secondaryTextColor }}>{tp('validade.vendaDireta', { data: vendaDiretaValidaAte })}</Text>
      </View>
    </View>
  ) : null) : showValidity ? (
    <View style={styles.section}>
      <Text style={[styles.sectionTitle, { backgroundColor: surfaceColor, color: textColor }]}>{sectionLabel(section, tp('seccao.validade'))}</Text>
      <View style={{ padding: 8, backgroundColor: contentBlockBg, borderWidth: 1, borderColor, borderRadius: 4 }}>
        <Text style={{ fontSize: 9, color: secondaryTextColor }}>{tp('validade.orcamento', { dias: quote.validade_dias || 30 })}</Text>
      </View>
    </View>
  ) : null;

  const renderTotals = () => {
    if (hideTotals) return null;
    return (
    <View style={styles.totalsSection} wrap={false} minPresenceAhead={95}>
      <View style={styles.totalsRow}><Text style={styles.totalLabel}>{tp('total.subtotalProdutos')}</Text><Text style={styles.totalValue}>€{subtotalBruto.toFixed(2)}</Text></View>
      {showDiscountRow && <View style={styles.totalsRow}><Text style={[styles.totalLabel, { color: '#dc2626' }]}>{tp('total.desconto')}{discountPercentLabel !== null ? ` (${discountPercentLabel}%)` : ''}:</Text><Text style={[styles.totalValue, { color: '#dc2626' }]}>-€{discountValue.toFixed(2)}</Text></View>}
      {feeRows.length > 0 && (() => {
        if (totalsOverride) {
          return (<View style={{ marginTop: 5, marginBottom: 3, width: '50%', alignSelf: 'flex-end' }}><Text style={{ fontSize: 9, fontWeight: 'bold' as const, color: '#374151', textAlign: 'left' }}>{tp('total.taxas')}</Text></View>);
        }
        const feeRates = Array.from(new Set(fees.map(f => {
          const base = parseFloat(String(f.calculated_value || 0));
          const storedVat = parseFloat(String(f.vat_amount || 0));
          const rateField = parseFloat(String(f.vat_rate ?? 0));
          return rateField > 0 ? rateField : (base > 0 && storedVat > 0 ? Math.round((storedVat / base) * 100) : 0);
        }).filter(r => r > 0)));
        const rateLabel = feeRates.length === 1 ? `${feeRates[0].toFixed(0)}%` : '';
        return (<View style={{ marginTop: 5, marginBottom: 3, width: '50%', alignSelf: 'flex-end' }}><Text style={{ fontSize: 9, fontWeight: 'bold' as const, color: '#374151', textAlign: 'left' }}>{rateLabel ? tp('total.taxasIva', { taxa: rateLabel }) : tp('total.taxas')}</Text></View>);
      })()}
      {feeRows.length > 0 && <>{feeRows.map((fee, index) => (
        <React.Fragment key={index}>
          <View style={styles.totalsRow}><Text style={styles.totalLabel}>{fee.name}:</Text><Text style={styles.totalValue}>€{fee.value.toFixed(2)}</Text></View>
        </React.Fragment>
      ))}</>}
      <View style={[styles.totalsRow, { marginTop: 8, borderTopWidth: 1, borderTopColor: '#e5e7eb', paddingTop: 5 }]}><Text style={[styles.totalLabel, { fontWeight: 'bold' as const }]}>{tp('total.subtotalSemIva')}</Text><Text style={[styles.totalValue, { fontWeight: 'bold' as const }]}>€{subtotalWithFees.toFixed(2)}</Text></View>
      {vatBreakdown.map((v) => <View key={v.rate} style={styles.totalsRow}><Text style={styles.totalLabel}>{tp('total.iva', { taxa: v.rate.toFixed(0) })}</Text><Text style={styles.totalValue}>€{v.vat.toFixed(2)}</Text></View>)}
      {roundedFeeVatBreakdown.map((f, i) => <View key={`fee-vat-${i}`} style={styles.totalsRow}><Text style={styles.totalLabel}>{tp('total.ivaTaxa', { taxa: f.rate.toFixed(0), nome: f.name })}</Text><Text style={styles.totalValue}>€{f.vat.toFixed(2)}</Text></View>)}
      <View style={styles.totalsRow}><Text style={[styles.totalLabel, { fontWeight: 'bold' as const }]}>{tp('total.ivaTotal')}</Text><Text style={[styles.totalValue, { fontWeight: 'bold' as const }]}>€{totalIva.toFixed(2)}</Text></View>
      <View style={[styles.totalsRow, styles.grandTotal]}><Text style={[styles.totalLabel, { fontWeight: 'bold' as const }]}>{tp('total.geral')}</Text><Text style={[styles.totalValue, { fontWeight: 'bold' as const }]}>€{total.toFixed(2)}</Text></View>
    </View>
    );
  };

  const renderValue = (section: any) => {
    if (hideTotals) return null;
    return (
    <View style={styles.section} wrap={false} minPresenceAhead={115}>
      <Text style={[styles.sectionTitle, { backgroundColor: surfaceColor, color: textColor }]}>{ehVendaDireta ? rotuloValor : sectionLabel(section, rotuloValor)}</Text>
      {renderTotals()}
    </View>
    );
  };

  const renderCustom = (section: any) => {
    const content = stripHtml(section?.settings?.content || section?.settings?.text || '');
    return content ? <View style={styles.section}><Text style={[styles.sectionTitle, { backgroundColor: surfaceColor, color: textColor }]}>{sectionLabel(section, tp('seccao.outra'))}</Text><Text style={{ fontSize: 9, color: '#374151', lineHeight: 1.4 }}>{content}</Text></View> : null;
  };

  const renderSection = (section: any) => {
    switch (section.type) {
      case 'company_info': return renderCompanyInfo(section);
      case 'client_info': return renderClientInfo(section);
      case 'description': return renderHeaderText(section);
      case 'notes': return renderNotes(section);
      case 'quote_items': return renderQuoteItems(section);
      case 'terms': return renderTerms(section);
      case 'validity': return renderValidity(section);
      case 'value': return renderValue(section);
      case 'thank_you': return proposalTemplate?.thank_you_message ? <View style={styles.section}><Text style={{ fontSize: 10, color: textColor, textAlign: 'center' }}>{stripHtml(proposalTemplate.thank_you_message)}</Text></View> : null;
      case 'custom': return renderCustom(section);
      default: return null;
    }
  };

  return (
    <Document>
      <Page size="A4" style={styles.page}>
        {headerSection && renderHeader(headerSection)}
        {!bodySections.some((section: any) => section.type === 'description') && headerText && renderHeaderText({ label: '', settings: { content: headerText, showTitle: false } })}
        {(() => {
          const rendered = bodySections
            .map((section: any) => ({ section, node: renderSection(section) }))
            .filter((e: any) => e.node);
          const last = rendered.length - 1;
          return rendered.map((e: any, idx: number) => e.section.type === 'quote_items' ? (
            <React.Fragment key={e.section.id || e.section.type}>{e.node}</React.Fragment>
          ) : (
            <View
              key={e.section.id || e.section.type}
              style={idx === last ? { marginBottom: 0 } : undefined}
            >
              {e.node}
            </View>
          ));
        })()}
        {footerSection && (
          <View fixed style={fixedFooterStyle}>
            <View style={styles.footerTopRow}>
              {(() => {
                const footerCompanyName    = fieldValue(footerSection, 'footerCompanyName',    'company.name',    company?.name    || '');
                const footerCompanyVat     = fieldValue(footerSection, 'footerCompanyVat',     'company.vat',     company?.vat     || '');
                const footerCompanyAddress = fieldValue(footerSection, 'footerCompanyAddress', 'company.address', companyFullAddress || '');
                const footerCompanyPhone   = fieldValue(footerSection, 'footerCompanyPhone',   'company.phone',   company?.phone   || '');
                const footerCompanyEmail   = fieldValue(footerSection, 'footerCompanyEmail',   'company.email',   company?.email   || '');
                return showCompanyInfo && (
                  <View style={styles.footerSection}>
                    <Text style={styles.footerTitle}>{tp('seccao.empresa')}</Text>
                    <Text style={styles.footerText}>{footerCompanyName}</Text>
                    {footerCompanyVat     && <Text style={styles.footerText}>{tp('nif')} {footerCompanyVat}</Text>}
                    {footerCompanyAddress && <Text style={styles.footerText}>{footerCompanyAddress}</Text>}
                    {footerCompanyPhone   && <Text style={styles.footerText}>{tp('tel')} {footerCompanyPhone}</Text>}
                    {footerCompanyEmail   && <Text style={styles.footerText}>{tp('email')} {footerCompanyEmail}</Text>}
                  </View>
                );
              })()}
              {user && (() => {
                const fallbackName = user.name || `${user.first_name || ''} ${user.last_name || ''}`.trim();
                const cName  = fieldValue(footerSection, 'footerContactName',  'commercial.name',  fallbackName);
                const cEmail = fieldValue(footerSection, 'footerContactEmail', 'commercial.email', user.email || '');
                const cPhone = fieldValue(footerSection, 'footerContactPhone', 'commercial.phone', user.phone || '');
                return (
                  <View style={styles.footerSection}>
                    <Text style={styles.footerTitle}>{tp('rodape.contacto')}</Text>
                    <Text style={styles.footerText}>{cName}</Text>
                    {cEmail && <Text style={styles.footerText}>{tp('email')} {cEmail}</Text>}
                    {cPhone && <Text style={styles.footerText}>{tp('tel')} {cPhone}</Text>}
                  </View>
                );
              })()}
            </View>
            {footerText && <Text style={[styles.footerText, { textAlign: 'center', marginTop: 2 }]}>{footerText}</Text>}
            <View style={footerBottomRowStyle}><Text style={footerBrandTextStyle}>{company?.name || (ehVendaDireta ? tp('rodape.vendaDireta') : tp('rodape.orcamento'))}</Text></View>
          </View>
        )}
      </Page>
    </Document>
  );
};
