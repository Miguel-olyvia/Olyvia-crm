// O arquivo de cada cliente (27/12/2026, migração 20270171300000): os contratos, as propostas e o resto do que está na pasta dele na Dropbox.
// Guarda-se o que cada documento diz e onde está; o ficheiro continua na Dropbox. Regras puras, com testes.
import type { Servico } from "./tipos";

export type TipoDocumento = "contrato" | "adenda" | "rescisao" | "proposta" | "orcamento" | "levantamento" | "planta" | "fotos" | "video" | "fatura" | "relatorio" | "regulamento" | "certificado" | "plano" | "email" | "outro";
export type SituacaoDocumento = "minuta" | "enviada" | "adjudicada" | "assinado";
export interface Documento {
  id: string; cliente_id: string; empresa_id: string | null; tipo: TipoDocumento; titulo: string; numero: string | null; /** AAAA-MM-DD */ data: string | null;
  valor: number | null; valor_por: "mes" | "ano" | "vez" | null; servicos: (Servico | "jardim" | "fm")[]; situacao: SituacaoDocumento | null; inicio: string | null; fim: string | null;
  descricao: string | null; /** Numa linha de fotografias, quantas são; nas outras, quantas versões do ficheiro há. */ quantidade: number; origem: "dropbox" | "manual"; caminho: string | null;
}
/** O que cada cliente tem no arquivo. `de` e `ate`: o primeiro e o último ano. */
export interface ResumoArquivo { n: number; contratos: number; propostas: number; de: number | null; ate: number | null }

export const NOME_TIPO_DOCUMENTO: Record<TipoDocumento, string> = {
  contrato: "Contrato", adenda: "Adenda", rescisao: "Fim de contrato", proposta: "Proposta", orcamento: "Orçamento", levantamento: "Levantamento", planta: "Planta", fotos: "Fotografias", video: "Vídeo",
  fatura: "Fatura", relatorio: "Relatório", regulamento: "Regulamento", certificado: "Certificado", plano: "Plano", email: "Email", outro: "Documento",
};
export const NOME_SERVICO_DOCUMENTO: Record<Documento["servicos"][number], string> = { limpeza: "Limpeza", manutencao: "Manutenção", concierge: "Front desk", jardim: "Jardins", fm: "Gestão integrada" };

export type GrupoDocumento = "tudo" | "contratos" | "propostas" | "levantamentos" | "imagens" | "outros";
export const GRUPOS_DOCUMENTO: readonly { id: GrupoDocumento; nome: string; tipos: readonly TipoDocumento[] }[] = [
  { id: "tudo", nome: "Tudo", tipos: [] },
  { id: "contratos", nome: "Contratos", tipos: ["contrato", "adenda", "rescisao"] },
  { id: "propostas", nome: "Propostas", tipos: ["proposta", "orcamento"] },
  { id: "levantamentos", nome: "Levantamentos", tipos: ["levantamento", "plano", "relatorio"] },
  { id: "imagens", nome: "Plantas e fotos", tipos: ["planta", "fotos", "video"] },
  { id: "outros", nome: "Outros", tipos: ["fatura", "regulamento", "certificado", "email", "outro"] },
];
export const doGrupo = (t: TipoDocumento, g: GrupoDocumento): boolean => g === "tudo" || !!GRUPOS_DOCUMENTO.find((x) => x.id === g)?.tipos.includes(t);

/** O documento na Dropbox: abre a pasta com o ficheiro à vista. Uma linha de fotografias aponta para a pasta. Só abre a quem lá tem acesso. */
export function enderecoDropbox(d: Pick<Documento, "caminho" | "origem" | "tipo">): string | null {
  if (!d.caminho || d.origem !== "dropbox") return null;
  const partes = d.caminho.split("/").filter((p) => p && p !== "." && p !== ".."), pasta = (p: string[]) => `https://www.dropbox.com/work/${p.map(encodeURIComponent).join("/")}`;
  if (d.caminho.endsWith("/")) return pasta(partes);
  const ficheiro = partes.pop();
  return ficheiro ? `${pasta(partes)}?preview=${encodeURIComponent(ficheiro)}` : null;
}

/** Por anos, do mais recente para o mais antigo; o que não tem data fica no fim. Dentro do ano, contratos primeiro. */
export function porAnos(l: readonly Documento[]): { ano: string; documentos: Documento[] }[] {
  const m = new Map<string, Documento[]>();
  for (const d of l) { const a = d.data?.slice(0, 4) ?? ""; m.set(a, [...(m.get(a) ?? []), d]); }
  const contrato = (d: Documento) => (doGrupo(d.tipo, "contratos") ? 0 : 1);
  return [...m].sort(([a], [b]) => (a && b ? b.localeCompare(a) : a ? -1 : 1))
    .map(([ano, documentos]) => ({ ano: ano || "Sem data", documentos: documentos.sort((a, b) => contrato(a) - contrato(b) || (b.data ?? "").localeCompare(a.data ?? "") || a.titulo.localeCompare(b.titulo, "pt", { numeric: true })) }));
}

/** «2021 a 2026», «2025». */
export const anosDe = (r: Pick<ResumoArquivo, "de" | "ate"> | undefined): string => (!r?.ate ? "" : !r.de || r.de === r.ate ? String(r.ate) : `${r.de} a ${r.ate}`);
