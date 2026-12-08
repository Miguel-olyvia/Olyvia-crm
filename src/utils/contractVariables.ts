// Contract template variable definitions and substitution logic.
//
// Adapter sobre `documentVariables/registry.ts`: campos simples (cliente_*,
// empresa_*, comercial_*) são resolvidos via registry partilhado com paridade
// frontend↔edge. Lógica específica de contrato (valor por extenso, duração,
// datas formatadas pt-PT, tabela de artigos, highlight mode) fica aqui.

import { getVariableDefinition, resolveAlias } from "./documentVariables/registry";
import type { RenderContext } from "./documentVariables/context";
import { EMPTY_CLIENT, EMPTY_COMPANY, EMPTY_COMMERCIAL } from "./documentVariables/context";
import { dataPorExtenso, duracaoEntre } from "@/lib/idiomaDocumento/datas";
import { tDoc } from "@/lib/idiomaDocumento/dicionario";
import { numberToEnglishWords } from "@/lib/idiomaDocumento/numeroPorExtenso";
import { normalizarCodigo } from "@/lib/idiomaDocumento/registo";


// Complete set of token keys that are auto-resolved — never prompt the user for these.
// Includes all CONTRACT_VARIABLES keys plus extra tokens handled by contractDocument.ts.
export const RESERVED_CONTRACT_KEYS: ReadonlySet<string> = new Set([
  "empresa_nome", "empresa_nif", "empresa_morada", "empresa_telefone", "empresa_email", "empresa_website",
  "cliente_nome", "cliente_nif", "cliente_morada", "cliente_email", "cliente_telefone", "cliente_localidade",
  "contrato_numero", "contrato_valor", "contrato_valor_extenso",
  "contrato_data_inicio", "contrato_data_fim", "contrato_duracao",
  "proposta_numero", "proposta_valor", "proposta_data", "proposta_validade",
  "proposta_data_aceite", "prazo_execucao_dias", "anexo_livre_resolucao",
  "orcamento_itens", "tabela_artigos", "tabela_signatarios",
  "comercial_nome", "comercial_email", "comercial_telefone",
  "signatario_nome", "signatario_cargo",
  "data_atual",
]);

// Scan HTML for {{key}} tokens not in RESERVED_CONTRACT_KEYS.
// Handles whitespace variants ({{ key }}), chip spans, and deduplicates automatically.
export function extractPromptTokens(html: string): string[] {
  return [
    ...new Set(
      [...html.matchAll(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g)].map(m => m[1].trim())
    ),
  ].filter(k => !RESERVED_CONTRACT_KEYS.has(k));
}

export const CONTRACT_VARIABLES = [
  { key: "{{empresa_nome}}", label: "Nome da Empresa", description: "Nome da organização" },
  { key: "{{empresa_nif}}", label: "NIF da Empresa", description: "NIF da organização" },
  { key: "{{empresa_morada}}", label: "Morada da Empresa", description: "Morada da organização" },
  { key: "{{cliente_nome}}", label: "Nome do Cliente", description: "Nome do cliente/contacto" },
  { key: "{{cliente_nif}}", label: "NIF do Cliente", description: "NIF do cliente" },
  { key: "{{cliente_morada}}", label: "Morada do Cliente", description: "Morada do cliente" },
  { key: "{{cliente_email}}", label: "Email do Cliente", description: "Email do cliente" },
  { key: "{{cliente_telefone}}", label: "Telefone do Cliente", description: "Telefone do cliente" },
  { key: "{{cliente_localidade}}", label: "Localidade do Cliente", description: "Código postal e cidade do cliente" },
  { key: "{{contrato_numero}}", label: "Nº do Contrato", description: "Número do contrato (CC-2026-XXXX)" },
  { key: "{{contrato_valor}}", label: "Valor do Contrato", description: "Valor total do contrato" },
  { key: "{{contrato_valor_extenso}}", label: "Valor por Extenso", description: "Valor do contrato por extenso" },
  { key: "{{contrato_data_inicio}}", label: "Data de Início", description: "Data de início do contrato" },
  { key: "{{contrato_data_fim}}", label: "Data de Fim", description: "Data de fim do contrato" },
  { key: "{{contrato_duracao}}", label: "Duração", description: "Duração do contrato (ex: 12 meses)" },
  { key: "{{proposta_numero}}", label: "Nº da Proposta", description: "Número da proposta associada" },
  { key: "{{proposta_valor}}", label: "Valor da Proposta", description: "Valor da proposta original" },
  { key: "{{proposta_data}}", label: "Data da Proposta", description: "Data de emissão da proposta" },
  { key: "{{proposta_validade}}", label: "Validade da Proposta", description: "Validade da proposta enviada (ex: 30 dias)" },
  { key: "{{proposta_data_aceite}}", label: "Data de Aceitação da Proposta", description: "Dia em que o cliente aceitou a proposta" },
  { key: "{{prazo_execucao_dias}}", label: "Prazo de Execução (dias úteis)", description: "N.º de dias úteis da obra, o prazo do negócio" },
  { key: "{{anexo_livre_resolucao}}", label: "Anexo: Formulário de Livre Resolução", description: "Formulário de livre resolução (DL 24/2014), numa página nova" },
  { key: "{{orcamento_itens}}", label: "Itens do Orçamento", description: "Tabela com itens do orçamento (respeita configuração do layout da minuta)" },
  { key: "{{tabela_artigos}}", label: "Tabela de Artigos (alias)", description: "Alias de {{orcamento_itens}} — mesma tabela" },
  { key: "{{comercial_nome}}", label: "Nome do Comercial", description: "Nome do comercial responsável" },
  { key: "{{comercial_email}}", label: "Email do Comercial", description: "Email do comercial responsável" },
  { key: "{{comercial_telefone}}", label: "Telefone do Comercial", description: "Telefone do comercial responsável" },
  { key: "{{signatario_nome}}", label: "Nome do Signatário", description: "Nome do signatário pela empresa (configurado em Assinaturas)" },
  { key: "{{signatario_cargo}}", label: "Cargo do Signatário", description: "Cargo/role do signatário pela empresa" },
  { key: "{{data_atual}}", label: "Data Atual", description: "Data de hoje" },
];


// Convert number to Portuguese words
function numberToPortugueseWords(num: number): string {
  if (num === 0) return "zero euros";
  
  const units = ["", "um", "dois", "três", "quatro", "cinco", "seis", "sete", "oito", "nove"];
  const teens = ["dez", "onze", "doze", "treze", "catorze", "quinze", "dezasseis", "dezassete", "dezoito", "dezanove"];
  const tens = ["", "", "vinte", "trinta", "quarenta", "cinquenta", "sessenta", "setenta", "oitenta", "noventa"];
  const hundreds = ["", "cento", "duzentos", "trezentos", "quatrocentos", "quinhentos", "seiscentos", "setecentos", "oitocentos", "novecentos"];

  function convertGroup(n: number): string {
    if (n === 0) return "";
    if (n === 100) return "cem";
    
    let result = "";
    if (n >= 100) {
      result += hundreds[Math.floor(n / 100)];
      n %= 100;
      if (n > 0) result += " e ";
    }
    if (n >= 20) {
      result += tens[Math.floor(n / 10)];
      n %= 10;
      if (n > 0) result += " e ";
    }
    if (n >= 10) {
      result += teens[n - 10];
      return result;
    }
    if (n > 0) {
      result += units[n];
    }
    return result;
  }

  const euros = Math.floor(num);
  const cents = Math.round((num - euros) * 100);
  
  let result = "";
  
  if (euros >= 1000) {
    const thousands = Math.floor(euros / 1000);
    if (thousands === 1) {
      result += "mil";
    } else {
      result += convertGroup(thousands) + " mil";
    }
    const remainder = euros % 1000;
    if (remainder > 0) {
      result += (remainder < 100 ? " e " : " ") + convertGroup(remainder);
    }
  } else {
    result = convertGroup(euros);
  }
  
  result += euros === 1 ? " euro" : " euros";
  
  if (cents > 0) {
    result += " e " + convertGroup(cents) + (cents === 1 ? " cêntimo" : " cêntimos");
  }
  
  return result;
}

// Só as palavras dependem do idioma (omissão "pt", código aberto): o dinheiro e os números não mudam.
// A lógica de datas e durações vive em src/lib/idiomaDocumento (módulo neutro, partilhado com o resto).
function calculateDuration(startDate: string, endDate: string, idioma: string = "pt"): string {
  return duracaoEntre(startDate, endDate, idioma);
}

function formatDate(dateStr: string | null, idioma: string = "pt"): string {
  return dataPorExtenso(dateStr, idioma);
}

function valorPorExtenso(num: number, idioma: string): string {
  return normalizarCodigo(idioma) === "en" ? numberToEnglishWords(num) : numberToPortugueseWords(num);
}

export interface ContractVariableData {
  /**
   * Data do DOCUMENTO — a de criação do contrato, não a de hoje.
   *
   * `{{data_atual}}` resolvia sempre para `new Date()`, o instante em que
   * alguém carregava em descarregar. Num contrato assinado isso punha no
   * cabeçalho uma data posterior à própria assinatura — e, pior, uma data que
   * MUDAVA: como o documento é gerado de novo a cada descarga, duas descargas
   * do mesmo contrato assinado davam dois documentos com datas diferentes.
   *
   * Quem preenche isto passa a data de criação do contrato. Sem ela — nas
   * pré-visualizações de minutas, que não pertencem a contrato nenhum — cai-se
   * em "hoje", que aí é o que faz sentido.
   */
  data_documento?: string;
  /**
   * Data mostrada no bloco "Data:" do CABEÇALHO (contractHeader.ts).
   *
   * É a segunda porta por onde a data de hoje entrava: o cabeçalho lê
   * `sampleData.data` e, quando ninguém lho passa — o que era sempre —, cai em
   * `todayPt()`. Ficava a data de hoje, em formato ISO, no topo da primeira
   * página de contratos assinados há meses.
   */
  data?: string;
  empresa_nome?: string;
  empresa_nif?: string;
  empresa_morada?: string;
  cliente_nome?: string;
  cliente_nif?: string;
  cliente_morada?: string;
  cliente_email?: string;
  cliente_telefone?: string;
  contrato_numero?: string;
  contrato_valor?: number;
  contrato_data_inicio?: string;
  contrato_data_fim?: string;
  proposta_numero?: string;
  proposta_valor?: number;
  proposta_data?: string;
  /** 17/11: a validade da proposta enviada (ex.: «30 dias»), para a minuta não a ter escrita à mão */
  proposta_validade?: string;
  /** 8/12 (Ricardo, minuta WC): o dia em que o cliente aceitou a proposta (ISO), para «aceite em ____» do considerando a). */
  proposta_data_aceite?: string;
  /** 8/12: o prazo de execução em dias úteis (o «prazo_exec» do negócio), para a cláusula 2.2. */
  prazo_execucao_dias?: string;
  orcamento_itens?: {
    descricao: string;
    qtd: number;
    unidade: string;
    valor: number;
    preco_unitario?: number;
    kind?: "product" | "service" | "bundle" | "manual";
    components?: { descricao: string; qtd: number; unidade?: string }[];
  }[];
  signatarios?: { nome: string; email: string; papel: string; ordem: number }[];
  comercial_nome?: string;
  comercial_email?: string;
  comercial_telefone?: string;
  signatario_nome?: string;
  signatario_cargo?: string;
}


/**
 * `idioma` (omissão "pt", código aberto) muda só as PALAVRAS: meses e «de» das datas, a duração, o valor por
 * extenso, os cabeçalhos da tabela de itens e os rótulos de «em falta». O formato do dinheiro e dos números
 * é o mesmo em qualquer idioma.
 */
export function substituteVariables(html: string, data: ContractVariableData, highlightMode: boolean = false, idioma: string = "pt"): string {
  // Alias legado: {{tabela_artigos}} deve produzir a mesma tabela que {{orcamento_itens}}.
  let result = html.split("{{tabela_artigos}}").join("{{orcamento_itens}}");

  // Rótulo de um campo em falta, no idioma do documento (chave `doc.rotulo.<chave>`).
  const rot = (chave: string) => tDoc(idioma, `doc.rotulo.${chave}`);

  const missingPlaceholder = (label: string) =>
    highlightMode
      ? `<span style="background:#fef3c7;color:#92400e;padding:2px 6px;border-radius:3px;font-weight:500;">[${tDoc(idioma, "doc.emFalta", { rotulo: label })}]</span>`
      : "____________";

  const filledWrap = (value: string) =>
    highlightMode
      ? `<span style="background:#d1fae5;color:#065f46;padding:2px 4px;border-radius:3px;font-weight:500;">${value}</span>`
      : value;

  const resolveValue = (value: string | undefined | null, fallbackLabel: string): string => {
    if (value && value !== "—") return filledWrap(value);
    return missingPlaceholder(fallbackLabel);
  };

  // Constrói RenderContext a partir do ContractVariableData para
  // resolver os campos simples via registry partilhado.
  const ctx: RenderContext = {
    client: {
      ...EMPTY_CLIENT,
      display_name: data.cliente_nome || "",
      email: data.cliente_email || "",
      phone: data.cliente_telefone || "",
      vat: data.cliente_nif || "",
      address: data.cliente_morada || "",
    },
    company: {
      ...EMPTY_COMPANY,
      name: data.empresa_nome || "",
      vat: data.empresa_nif || "",
      address: data.empresa_morada || "",
    },
    commercial: {
      ...EMPTY_COMMERCIAL,
      name: data.comercial_nome || "",
    },
    authUser: null,
  };

  // Resolve um alias pt-PT via registry (mantém o mesmo valor, mas com fonte única).
  const fromRegistry = (alias: string): string => {
    const def = getVariableDefinition(resolveAlias(alias));
    return def ? def.defaultResolver(ctx) : "";
  };

  const replacements: Record<string, string> = {
    "{{empresa_nome}}": resolveValue(fromRegistry("empresa_nome"), rot("empresaNome")),
    "{{empresa_nif}}": resolveValue(fromRegistry("empresa_nif"), rot("empresaNif")),
    "{{empresa_morada}}": resolveValue(fromRegistry("empresa_morada"), rot("empresaMorada")),
    "{{cliente_nome}}": resolveValue(fromRegistry("cliente_nome"), rot("clienteNome")),
    "{{cliente_nif}}": resolveValue(fromRegistry("cliente_nif"), rot("clienteNif")),
    "{{cliente_morada}}": resolveValue(fromRegistry("cliente_morada"), rot("clienteMorada")),
    "{{cliente_email}}": resolveValue(fromRegistry("cliente_email"), rot("clienteEmail")),
    "{{cliente_telefone}}": resolveValue(fromRegistry("cliente_telefone"), rot("clienteTelefone")),
    "{{comercial_nome}}": resolveValue(fromRegistry("comercial_nome"), rot("comercialNome")),
    "{{comercial_email}}": resolveValue(data.comercial_email, rot("comercialEmail")),
    "{{comercial_telefone}}": resolveValue(data.comercial_telefone, rot("comercialTelefone")),
    "{{contrato_numero}}": resolveValue(data.contrato_numero, rot("contratoNumero")),
    "{{contrato_valor}}": data.contrato_valor != null
      ? filledWrap((() => { const f = Math.abs(data.contrato_valor!).toFixed(2); const [i, d] = f.split('.'); return '€' + i.replace(/\B(?=(\d{3})+(?!\d))/g, '.') + ',' + d; })())
      : missingPlaceholder(rot("contratoValor")),
    "{{contrato_valor_extenso}}": data.contrato_valor != null
      ? filledWrap(valorPorExtenso(data.contrato_valor, idioma))
      : missingPlaceholder(rot("contratoValorExtenso")),
    "{{contrato_data_inicio}}": data.contrato_data_inicio
      ? filledWrap(formatDate(data.contrato_data_inicio, idioma))
      : missingPlaceholder(rot("contratoDataInicio")),
    "{{contrato_data_fim}}": data.contrato_data_fim
      ? filledWrap(formatDate(data.contrato_data_fim, idioma))
      : missingPlaceholder(rot("contratoDataFim")),
    "{{contrato_duracao}}": data.contrato_data_inicio && data.contrato_data_fim
      ? filledWrap(calculateDuration(data.contrato_data_inicio, data.contrato_data_fim, idioma))
      : missingPlaceholder(rot("contratoDuracao")),
    "{{proposta_numero}}": resolveValue(data.proposta_numero, rot("propostaNumero")),
    "{{proposta_valor}}": data.proposta_valor != null
      ? filledWrap((() => { const f = Math.abs(data.proposta_valor!).toFixed(2); const [i, d] = f.split('.'); return '€' + i.replace(/\B(?=(\d{3})+(?!\d))/g, '.') + ',' + d; })())
      : missingPlaceholder(rot("propostaValor")),
    "{{proposta_data}}": data.proposta_data
      ? filledWrap(formatDate(data.proposta_data, idioma))
      : missingPlaceholder(rot("propostaData")),
    // Variável só do RH (17/11): o dicionário neutro de idiomaDocumento ainda não tem este rótulo, fica em português.
    "{{proposta_validade}}": resolveValue(data.proposta_validade, "Validade da proposta"),
    // 8/12: a data em que o cliente aceitou a proposta e o prazo em dias úteis (minuta WC da Mudelar, considerando a) e cláusula 2.2)
    "{{proposta_data_aceite}}": data.proposta_data_aceite
      ? filledWrap(formatDate(data.proposta_data_aceite, idioma))
      : missingPlaceholder("Data de aceitação da proposta"),
    "{{prazo_execucao_dias}}": resolveValue(data.prazo_execucao_dias, "Prazo em dias úteis"),
    "{{anexo_livre_resolucao}}": anexoLivreResolucao(data),
    "{{data_atual}}": filledWrap(formatDate(data.data_documento || new Date().toISOString(), idioma)),
    "{{cliente_localidade}}": resolveValue((data as any).cliente_localidade, rot("clienteLocalidade")),
  };


  // Handle orcamento_itens separately (generates a table)
  if (data.orcamento_itens && data.orcamento_itens.length > 0) {
    const tableHtml = `<table style="width:100%;border-collapse:collapse;margin:10px 0;color:#111827;">
      <thead><tr style="background:#f3f4f6;">
        <th style="border:1px solid #d1d5db;padding:8px;text-align:left;color:#111827;">${tDoc(idioma, "doc.tabela.descricao")}</th>
        <th style="border:1px solid #d1d5db;padding:8px;text-align:center;color:#111827;">${tDoc(idioma, "doc.tabela.qtd")}</th>
        <th style="border:1px solid #d1d5db;padding:8px;text-align:center;color:#111827;">${tDoc(idioma, "doc.tabela.un")}</th>
        <th style="border:1px solid #d1d5db;padding:8px;text-align:right;color:#111827;">${tDoc(idioma, "doc.tabela.valor")}</th>
      </tr></thead>
      <tbody>${data.orcamento_itens.map(item => `<tr>
        <td style="border:1px solid #d1d5db;padding:8px;color:#111827;">${item.descricao}</td>
        <td style="border:1px solid #d1d5db;padding:8px;text-align:center;color:#111827;">${item.qtd}</td>
        <td style="border:1px solid #d1d5db;padding:8px;text-align:center;color:#111827;">${item.unidade}</td>
        <td style="border:1px solid #d1d5db;padding:8px;text-align:right;color:#111827;">€${item.valor.toFixed(2)}</td>
      </tr>`).join("")}</tbody>
    </table>`;
    replacements["{{orcamento_itens}}"] = highlightMode ? filledWrap(tableHtml) : tableHtml;
  } else {
    replacements["{{orcamento_itens}}"] = missingPlaceholder(rot("itensOrcamento"));
  }

  for (const [key, value] of Object.entries(replacements)) {
    while (result.includes(key)) {
      result = result.replace(key, value);
    }
  }

  // Generic pass for custom variables: any remaining {{key}} token whose bare
  // key has a string/number value on `data` is substituted. Unknown tokens are
  // left untouched so downstream cleaners or templates can handle them.
  result = result.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (match, key) => {
    const v = (data as any)[key];
    if (v == null || v === "") return match;
    if (typeof v === "string" || typeof v === "number") return filledWrap(String(v));
    return match;
  });


  return result;
}


/** 8/12: o modelo de formulário de livre resolução (Anexo do DL 24/2014, parte B), numa página nova. Vai preenchido com o que já se sabe
 *  (empresa, contrato, cliente); o que o cliente escreve à mão (assinatura e data) fica em branco. Os textos vêm escapados: não há HTML de fora. */
export function anexoLivreResolucao(data: ContractVariableData): string {
  const esc = (v: unknown): string => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const linha = "______________________________________________";
  const empresaEmail = String((data as Record<string, unknown>).empresa_email ?? "").trim();
  const para = [data.empresa_nome, data.empresa_morada, empresaEmail ? `correio eletrónico: ${empresaEmail}` : ""]
    .map((v) => String(v ?? "").trim()).filter(Boolean).map(esc).join(", ");
  const contrato = data.contrato_numero ? `contrato de empreitada n.º ${esc(data.contrato_numero)}` : `contrato de empreitada ${linha}`;
  const p = (t: string) => `<p style="margin:0 0 12px;">${t}</p>`;
  return `<div class="anexo-livre-resolucao" style="page-break-before:always;break-before:page;">`
    + `<h2 style="text-align:center;margin:0 0 4px;">ANEXO II</h2>`
    + `<h3 style="text-align:center;margin:0 0 16px;">Modelo de formulário de livre resolução</h3>`
    + p("<em>(só deve preencher e devolver o presente formulário se quiser resolver o contrato)</em>")
    + p(`Para: ${para || linha}`)
    + p(`Pela presente comunico que resolvo o meu ${contrato}, relativo à prestação dos serviços nele previstos.`)
    + p(`Celebrado em: ${linha}`)
    + p(`Nome do consumidor: ${data.cliente_nome ? esc(data.cliente_nome) : linha}`)
    + p(`Endereço do consumidor: ${data.cliente_morada ? esc(data.cliente_morada) : linha}`)
    + p(`Assinatura do consumidor (só no caso de o presente formulário ser enviado em papel): ${linha}`)
    + p(`Data: ____/____/________`)
    + `</div>`;
}

// Sample data for preview
export const SAMPLE_VARIABLE_DATA: ContractVariableData = {
  empresa_nome: "Mudelar",
  empresa_nif: "514234567",
  empresa_morada: "Rua da Empresa 42, 1200-100 Lisboa",
  cliente_nome: "Adelino Armindo",
  cliente_nif: "123456789",
  cliente_morada: "Rua do Brejo n4 2esq, 2615-339 Alverca",
  cliente_email: "adelino@email.com",
  cliente_telefone: "912 345 678",
  contrato_numero: "CC-2026-0003",
  contrato_valor: 392.37,
  contrato_data_inicio: "2026-03-13",
  contrato_data_fim: "2027-03-13",
  proposta_numero: "P-2026-0004",
  orcamento_itens: [
    { descricao: "Remodelação cozinha", qtd: 1, unidade: "vg", valor: 320.00 },
    { descricao: "Material acabamento", qtd: 1, unidade: "vg", valor: 72.37 },
  ],
  signatarios: [
    { nome: "Mudelar, Lda.", email: "geral@mudelar.pt", papel: "Primeira Contratante", ordem: 1 },
    { nome: "Adelino Armindo", email: "adelino@email.com", papel: "Segundo Contratante", ordem: 2 },
  ],
  comercial_nome: "Ricardo Pereira",
  comercial_email: "ricardo@mudelar.pt",
  comercial_telefone: "917 000 000",
  proposta_valor: 380.50,
  proposta_data: "2026-02-20",
  proposta_validade: "30 dias",
  proposta_data_aceite: "2026-02-27",
  prazo_execucao_dias: "15",
  signatario_nome: "Ricardo Pereira",
  signatario_cargo: "Administrador",
};

(SAMPLE_VARIABLE_DATA as any).cliente_localidade = "2615-399 Alverca do Ribatejo";

