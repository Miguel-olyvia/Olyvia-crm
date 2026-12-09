// 9/12: as linhas lidas da proposta ligadas ao Catálogo, pelo SKU (a referência da Mudelar: MOIBDXXL é a «Instalação de Base de Duche»,
// DBBD0026 a base de duche STONE PLUS). Um serviço dá tarefas no plano da obra; um produto vai à encomenda de cliente; o que o Catálogo não
// tem fica como linha livre (entra no orçamento com o preço do contrato, sem tarefa). O mesmo artigo em várias divisões fica numa linha só,
// repartida pelas divisões (as zonas do orçamento), que é o que o plano usa para fazer uma tarefa por divisão.
import type { LinhaId, TaxaIva } from "../motor";
import type { Produto } from "../v2/catalogoModelo";
import type { DivisaoLida, LinhaImportada, ObraImportada, ObraLida } from "./tipos";

export interface ServicoCat { id: string; n: string; un: string; sku?: string }

const limpo = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
const skuLimpo = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, "").toUpperCase();
const r2 = (x: number) => Math.round(x * 100) / 100;
const r4 = (x: number) => Math.round(x * 10000) / 10000;

/** 0, 6 ou 23 (o mais perto). */
export function taxaDe(iva: number | null | undefined): TaxaIva {
  if (iva == null || (typeof iva === "string" && !iva)) return 23;
  const n = Number(iva);
  if (!Number.isFinite(n)) return 23;
  return n < 3 ? 0 : n < 14.5 ? 6 : 23;
}

/** Os nomes das divisões, sem repetidos (pela ordem lida). Sem nenhuma, uma «Obra». */
export function nomesDivisoes(obra: Pick<ObraLida, "divisoes">): string[] {
  const out: string[] = [];
  for (const d of obra.divisoes ?? []) {
    const n = (d.nome ?? "").trim().replace(/\s+/g, " ");
    if (n && !out.some((x) => limpo(x) === limpo(n))) out.push(n.charAt(0).toUpperCase() + n.slice(1));
  }
  return out;
}

/** A divisão de uma linha: a lida, se for uma das divisões (sem ligar a acentos e maiúsculas); senão a que a contém; senão a primeira. */
export function divisaoDaLinha(lida: string | null | undefined, divs: readonly string[]): string | null {
  if (!divs.length) return null;
  const l = limpo(lida ?? "");
  if (!l) return divs[0];
  return divs.find((d) => limpo(d) === l) ?? divs.find((d) => limpo(d).includes(l) || l.includes(limpo(d))) ?? divs[0];
}

/** O IVA lido que não é exatamente 0, 6 ou 23 (ou não veio): o aviso a mostrar; null quando está certo. */
export function duvidaIva(iva: unknown): string | null {
  if (iva == null || iva === "") return "IVA não lido: ficou 23%";
  const n = Number(iva);
  if (!Number.isFinite(n)) return "IVA não lido: ficou 23%";
  return [0, 6, 23].includes(n) ? null : `IVA lido ${n}%: ficou ${taxaDe(n)}%`;
}

/** As linhas lidas que não entram (sem quantidade, ou preço negativo ou ilegível), com a razão: o ecrã mostra-as. */
export function linhasIgnoradas(obra: Pick<ObraLida, "linhas">): string[] {
  return (obra.linhas ?? []).flatMap((l) => {
    const q = Number(l.qt), pu = Number(l.preco_un);
    const nome = (l.descricao ?? "").trim() || l.sku || "linha sem nome";
    if (!(q > 0)) return [`${nome} (sem quantidade)`];
    if (!Number.isFinite(pu)) return [`${nome} (preço ilegível)`];
    if (pu < 0) return [`${nome} (valor negativo de ${pu} €: os descontos por linha não entram; confira o total)`];
    return [];
  });
}

/** Os SKUs que não são serviços do Catálogo: são os produtos a procurar no servidor. */
export function skusDeProdutos(obra: Pick<ObraLida, "linhas">, servicos: readonly ServicoCat[]): string[] {
  const deServico = new Set(servicos.map((s) => skuLimpo(s.sku)).filter(Boolean));
  return [...new Set((obra.linhas ?? []).map((l) => skuLimpo(l.sku)).filter((s) => s && !deServico.has(s)))];
}

/** Liga cada linha lida ao Catálogo: o serviço pelo SKU (ou pelo nome igual), o produto pelo SKU (já procurado no servidor), senão livre. */
export function ligarLinhas(obra: Pick<ObraLida, "linhas" | "divisoes">, servicos: readonly ServicoCat[], produtos: ReadonlyMap<string, Produto>,
  /** Os SKUs que não se conseguiram procurar (falha de rede ou da base): a linha fica livre, mas sem dizer que o Catálogo não os tem. */
  semConsulta: ReadonlySet<string> = new Set()): LinhaImportada[] {
  const porSku = new Map(servicos.filter((s) => s.sku).map((s) => [skuLimpo(s.sku), s] as const));
  const porNome = new Map(servicos.map((s) => [limpo(s.n), s] as const));
  const divs = nomesDivisoes(obra);
  return (obra.linhas ?? []).flatMap((l, i): LinhaImportada[] => {
    const q = Number(l.qt), pu = Number(l.preco_un);
    if (!(q > 0) || !Number.isFinite(pu) || pu < 0) return [];
    const sku = skuLimpo(l.sku) || null;
    const dIva = duvidaIva(l.iva);
    const base = { i, sku, d: (l.descricao ?? "").trim() || sku || "Linha", q, un: (l.un ?? "un").trim() || "un", pu, iva: taxaDe(l.iva), divisao: divisaoDaLinha(l.divisao, divs),
      ...(dIva ? { avisoIva: dIva } : {}) };
    // pelo nome só quando não há SKU (um SKU que o Catálogo não tem não se troca por um serviço de nome igual)
    const s = sku ? porSku.get(sku) : porNome.get(limpo(l.descricao ?? ""));
    if (s) return [{ ...base, alvo: { tipo: "servico", sid: s.id, n: s.n } }];
    const p = sku ? produtos.get(sku) : undefined;
    if (p) return [{ ...base, alvo: { tipo: "produto", produto: p } }];
    return [{ ...base, alvo: { tipo: "livre" }, porque: !sku ? "Sem referência" : semConsulta.has(sku) ? `Não consegui procurar o ${sku} no Catálogo` : `O Catálogo não tem o ${sku}` }];
  });
}

/** O mesmo artigo (serviço, produto ou descrição livre) junta-se numa linha; as divisões ficam como zonas com a quantidade de cada uma. */
export interface LinhaJunta {
  alvo: LinhaImportada["alvo"]; d: string; sku: string | null; un: string; iva: TaxaIva;
  q: number; pu: number; total: number;
  zonas: { z: string; q: number }[];
}
export function juntarLinhas(L: readonly LinhaImportada[]): LinhaJunta[] {
  const out = new Map<string, LinhaJunta>();
  for (const l of L) {
    // o IVA também separa: a mesma coisa com taxas diferentes fica em duas linhas (o IVA de cada uma é o do contrato)
    const k = (l.alvo.tipo === "servico" ? "s:" + l.alvo.sid : l.alvo.tipo === "produto" ? "p:" + l.alvo.produto.id : "l:" + limpo(l.d)) + "|" + l.iva;
    const t = l.q * l.pu;
    const j = out.get(k);
    if (!j) { out.set(k, { alvo: l.alvo, d: l.d, sku: l.sku, un: l.un, iva: l.iva, q: l.q, pu: l.pu, total: t, zonas: l.divisao ? [{ z: l.divisao, q: l.q }] : [] }); continue; }
    j.q = r4(j.q + l.q); j.total += t; j.pu = r4(j.total / j.q);
    if (l.divisao) { const z = j.zonas.find((x) => x.z === l.divisao); if (z) z.q = r4(z.q + l.q); else j.zonas.push({ z: l.divisao, q: l.q }); }
  }
  return [...out.values()].map((j) => ({ ...j, total: r2(j.total) }));
}

/** Os totais das linhas (sem IVA, com o desconto e com IVA), para comparar com os da proposta. */
export function totaisDasLinhas(L: readonly { q: number; pu: number; iva: TaxaIva }[], descontoPct: number) {
  const f = 1 - (descontoPct || 0) / 100;
  let sub = 0, iva = 0;
  for (const l of L) { const v = l.q * l.pu; sub += v; iva += v * f * (l.iva / 100); }
  return { subtotal: r2(sub), semIva: r2(sub * f), iva: r2(iva), total: r2(sub * f + iva) };
}

/** O desconto em percentagem: o escrito, ou o valor sobre o subtotal (4 casas, como a base guarda). */
export function descontoDe(obra: Pick<ObraLida, "totais">, subtotal: number): number {
  const t = obra.totais ?? {};
  if (t.desconto_valor && subtotal > 0) return r4((Math.abs(t.desconto_valor) / subtotal) * 100);
  return r4(Math.max(0, Number(t.desconto_pct) || 0));
}

/** A linha do negócio pelas divisões: só casas de banho é WC, só cozinha é Cozinha; o resto, remodelação geral. */
export function linhaDaObra(divs: readonly Pick<DivisaoLida, "tipo">[]): LinhaId {
  const t = new Set(divs.map((d) => limpo(d.tipo ?? "")));
  if (t.size === 1 && t.has("casa de banho")) return "wc";
  if (t.size === 1 && t.has("cozinha")) return "coz";
  return "geral";
}

/** 9/12 (Rúben: «permitir logo sem contrato, só com os dados que temos»): sem linhas com preço, o orçamento faz-se pelas medidas de cada
 *  divisão (como numa visita) com os preços do Catálogo. A linha do motor de cada divisão (casa de banho → wc, cozinha → coz; as outras não
 *  têm pacote) e as medidas: as lidas (pavimento, revestimento; a área e o pé direito dão as paredes) ou, sem elas, as de uma divisão típica.
 *  `estimadas`: as que não vieram dos documentos (o ecrã diz). */
export interface MedDivisao { lid: Exclude<LinhaId, "geral"> | null; med: { pav: number; par: number; pts: number; pcs: number }; estimadas: string[]; pavimento?: boolean }
/** 9/12 (obras só de pavimento, como o SPC da MD1487): a divisão «Pavimento» estima a remoção e o assentamento do pavimento do Catálogo,
 *  pelos m² (sem medida típica: os m² têm de vir). */
export const SERVICOS_PAVIMENTO: readonly (readonly [string, "pav"])[] = [["demol", "pav"], ["pav", "pav"]];
const pos = (x: unknown) => (Number(x) > 0 ? Number(x) : null);
export function medDaDivisao(dv: Pick<DivisaoLida, "tipo" | "area_m2" | "pe_direito_m" | "pavimento_m2" | "revestimento_m2">): MedDivisao {
  const t = limpo(dv.tipo ?? "");
  const lid = t === "casa de banho" ? "wc" : t === "cozinha" ? "coz" : null;
  if (t === "pavimento") return { lid: null, pavimento: true, med: { pav: r2(pos(dv.pavimento_m2) ?? pos(dv.area_m2) ?? 0), par: 0, pts: 0, pcs: 0 }, estimadas: [] };
  if (!lid) return { lid: null, med: { pav: 0, par: 0, pts: 0, pcs: 0 }, estimadas: [] };
  const estimadas: string[] = [];
  const area = pos(dv.area_m2), pe = pos(dv.pe_direito_m);
  let pav = pos(dv.pavimento_m2) ?? area;
  if (pav == null) { pav = lid === "wc" ? 4 : 9; estimadas.push("pavimento"); }
  // as paredes: o revestimento lido; senão o perímetro de um quadrado com a área, vezes o pé direito (na cozinha, só o pano entre bancadas)
  let par = pos(dv.revestimento_m2);
  if (par == null) {
    par = lid === "wc" ? (area && pe ? r2(4 * Math.sqrt(area) * pe) : 18) : 6;
    estimadas.push("paredes");
  }
  estimadas.push(lid === "wc" ? "pontos de água e louças" : "pontos de água e módulos");
  return { lid, med: { pav: r2(pav), par: r2(par), pts: lid === "wc" ? 3 : 2, pcs: lid === "wc" ? 3 : 8 }, estimadas };
}

/** A divisão dá base ao orçamento estimado: uma casa de banho, uma cozinha, ou um pavimento com os m². */
export const daBaseAoOrcamento = (e: MedDivisao) => !!e.lid || (!!e.pavimento && e.med.pav > 0);

/** O tipo lido («casa de banho», «cozinha»…) como uma das divisões da ficha do local (campos.ts, DIVISOES); null nas outras. */
export function tipoDaDivisao(tipo: string | null | undefined): string | null {
  const t = limpo(tipo ?? "");
  return t === "casa de banho" ? "Casa de banho" : t === "cozinha" ? "Cozinha" : t === "sala" ? "Sala" : t === "quarto" ? "Quarto" : null;
}

/** As parcelas do contrato numa das condições de pagamento da app (campos.ts, «pagamento»); «Por fases» quando não é nenhuma. */
export function opcaoPagamento(texto: string): string {
  const pc = [...texto.matchAll(/(\d+(?:[.,]\d+)?)\s*%/g)].map((m) => Math.round(Number(m[1].replace(",", "."))));
  const k = pc.join("/");
  return k === "100" ? "100% na adjudicação" : k === "50/50" ? "50% + 50% no fim" : k === "50/25/25" ? "50% + 25% no arranque + 25% no fim" : k === "30/40/30" ? "30% + 40% + 30%" : "Por fases";
}

/** «50% Adjudicação · 25% Início da Obra · 25% Fim da Obra». */
export const textoPagamento = (P: ObraLida["pagamento"]) => (P ?? []).filter((p) => p.pct > 0).map((p) => `${Math.round(p.pct * 100) / 100}% ${p.quando.trim()}`).join(" · ");

/** «Rua da Colónia 514, 3.º Dto» + «4410-191» + «São Félix da Marinha»; o código postal no formato 0000-000. */
export function cpDe(s: string | null | undefined): string {
  const m = /(\d{4})\s*-?\s*(\d{3})/.exec(s ?? "");
  return m ? `${m[1]}-${m[2]}` : "";
}

/** O que o motor recebe, já com as linhas revistas no ecrã. */
export function obraParaMotor(obra: ObraLida, linhas: LinhaImportada[], extra: { inicio?: string; semContrato?: boolean } = {}): ObraImportada {
  const divs = nomesDivisoes(obra);
  const sub = linhas.reduce((a, l) => a + l.q * l.pu, 0);
  const c = obra.cliente ?? ({} as ObraLida["cliente"]);
  const refs = [obra.referencias?.processo, obra.referencias?.proposta, obra.referencias?.contrato].filter((x): x is string => !!x && !!x.trim());
  return {
    nome: (c.nome ?? "").trim(), tel: (c.telefone ?? "").replace(/\s+/g, ""), email: (c.email ?? "").trim().toLowerCase(),
    morada: (c.rua ?? "").trim(), cp: cpDe(c.codigo_postal), localidade: (c.localidade ?? "").trim(),
    linha: linhaDaObra(obra.divisoes ?? []), refs, zonas: divs,
    divisoes: (obra.divisoes ?? []).map((d) => ({ ...d, nome: divs.find((x) => limpo(x) === limpo(d.nome)) ?? d.nome })),
    linhas, desconto: descontoDe(obra, sub), pagamento: textoPagamento(obra.pagamento), ...(extra.inicio ? { inicio: extra.inicio } : {}),
    ...(extra.semContrato ? { semContrato: true } : {}),
    resumo: (obra.resumo ?? "").trim(),
  };
}
