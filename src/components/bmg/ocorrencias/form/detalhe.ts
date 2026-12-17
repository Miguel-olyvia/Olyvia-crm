// BMG-Services (20270166300000): os campos de detalhe do formulário da ocorrência — quem reportou, quando foi detetada, categoria,
// impacto e acesso. Só ecrã; o servidor (bmg_oc_validar_detalhe + CHECKs) volta a verificar tudo. Os limites são os dos CHECKs:
//  - nome ≤ 120, fração ≤ 40, contacto ≤ 120 (sem os espaços das pontas), notas de acesso ≤ 500;
//  - detetada_em: não no futuro, nunca depois do registo e no máximo 1 ano antes do registo (criar: o registo é agora).
// Criar envia só o que foi preenchido (o servidor guarda null/false no resto). Editar envia só as chaves que mudaram: a RPC muda
// só as chaves presentes e ""/null limpa — e o contacto vem null a quem não o pode ver, reenviá-lo apagava-o.
import type { DadosOcorrenciaDetalhe } from "@/hooks/bmg/useOcorrencias";
import type { AcessoOcorrencia, CategoriaOcorrencia, OcorrenciaResumo } from "@/hooks/bmg/tipos";

export const MAX_REP_NOME = 120;
export const MAX_REP_FRACAO = 40;
export const MAX_REP_CONTACTO = 120;
export const MAX_ACESSO_NOTAS = 500;

export interface CamposDetalhe {
  reportado_por_nome: string;
  reportado_por_fracao: string;
  reportado_por_contacto: string;
  /** datetime-local («2026-12-17T09:30»), na hora local; "" = sem data. */
  detetada_em: string;
  categoria: CategoriaOcorrencia | "";
  afeta_residentes: boolean;
  risco_seguranca: boolean;
  edificio_parado: boolean;
  acesso: AcessoOcorrencia | "";
  acesso_notas: string;
}

const dois = (n: number) => String(n).padStart(2, "0");

/** ISO → valor do datetime-local (hora local, ao minuto). */
export function paraLocal(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getFullYear()}-${dois(d.getMonth() + 1)}-${dois(d.getDate())}T${dois(d.getHours())}:${dois(d.getMinutes())}`;
}

/** Valor do datetime-local (hora local) → ms; null se vazio ou inválido. */
export function lerLocal(local: string): number | null {
  if (!local.trim()) return null;
  const t = new Date(local).getTime();
  return Number.isNaN(t) ? null : t;
}

/** Valor do datetime-local → ISO para a RPC; null se vazio. */
export const localParaIso = (local: string): string | null => {
  const t = lerLocal(local);
  return t === null ? null : new Date(t).toISOString();
};

/** Os campos de detalhe de uma ocorrência (editar) ou vazios (criar). */
export function camposDetalhe(o?: OcorrenciaResumo | null): CamposDetalhe {
  return {
    reportado_por_nome: o?.reportado_por_nome ?? "",
    reportado_por_fracao: o?.reportado_por_fracao ?? "",
    reportado_por_contacto: o?.reportado_por_contacto ?? "",
    detetada_em: paraLocal(o?.detetada_em),
    categoria: o?.categoria ?? "",
    afeta_residentes: o?.afeta_residentes ?? false,
    risco_seguranca: o?.risco_seguranca ?? false,
    edificio_parado: o?.edificio_parado ?? false,
    acesso: o?.acesso ?? "",
    acesso_notas: o?.acesso_notas ?? "",
  };
}

const umAnoAntes = (ms: number): number => {
  const d = new Date(ms);
  d.setFullYear(d.getFullYear() - 1);
  return d.getTime();
};

/**
 * Os erros dos campos de detalhe, por campo. `registo` = o registo da ocorrência (editar: criada_em; criar: agora).
 */
export function validarDetalhe(c: CamposDetalhe, registo: number, agora: number): Partial<Record<keyof CamposDetalhe, string>> {
  const e: Partial<Record<keyof CamposDetalhe, string>> = {};
  if (c.reportado_por_nome.trim().length > MAX_REP_NOME) e.reportado_por_nome = `No máximo ${MAX_REP_NOME} caracteres.`;
  if (c.reportado_por_fracao.trim().length > MAX_REP_FRACAO) e.reportado_por_fracao = `No máximo ${MAX_REP_FRACAO} caracteres.`;
  if (c.reportado_por_contacto.trim().length > MAX_REP_CONTACTO) e.reportado_por_contacto = `No máximo ${MAX_REP_CONTACTO} caracteres.`;
  if (c.acesso_notas.length > MAX_ACESSO_NOTAS) e.acesso_notas = `No máximo ${MAX_ACESSO_NOTAS} caracteres.`;
  if (c.detetada_em.trim()) {
    const t = lerLocal(c.detetada_em);
    if (t === null) e.detetada_em = "Data e hora inválidas.";
    else if (t > agora) e.detetada_em = "Não pode ser no futuro.";
    else if (t > registo) e.detetada_em = "Não pode ser depois do registo da ocorrência.";
    else if (t < umAnoAntes(registo)) e.detetada_em = "No máximo um ano antes do registo da ocorrência.";
  }
  return e;
}

const texto = (v: string): string | null => v.trim() || null;

/** Criar: só o que foi preenchido (os booleanos só quando ligados). */
export function dadosDetalheCriar(c: CamposDetalhe): DadosOcorrenciaDetalhe {
  const d: DadosOcorrenciaDetalhe = {};
  if (texto(c.reportado_por_nome)) d.reportado_por_nome = texto(c.reportado_por_nome);
  if (texto(c.reportado_por_fracao)) d.reportado_por_fracao = texto(c.reportado_por_fracao);
  if (texto(c.reportado_por_contacto)) d.reportado_por_contacto = texto(c.reportado_por_contacto);
  const det = localParaIso(c.detetada_em);
  if (det) d.detetada_em = det;
  if (c.categoria) d.categoria = c.categoria;
  if (c.afeta_residentes) d.afeta_residentes = true;
  if (c.risco_seguranca) d.risco_seguranca = true;
  if (c.edificio_parado) d.edificio_parado = true;
  if (c.acesso) d.acesso = c.acesso;
  if (texto(c.acesso_notas)) d.acesso_notas = texto(c.acesso_notas);
  return d;
}

/** Editar: só as chaves que mudaram em relação ao que veio do servidor (null limpa). */
export function dadosDetalheEditar(inicial: CamposDetalhe, c: CamposDetalhe): DadosOcorrenciaDetalhe {
  const d: DadosOcorrenciaDetalhe = {};
  for (const k of ["reportado_por_nome", "reportado_por_fracao", "reportado_por_contacto", "acesso_notas"] as const) {
    if (texto(inicial[k]) !== texto(c[k])) d[k] = texto(c[k]);
  }
  if (inicial.detetada_em !== c.detetada_em) d.detetada_em = localParaIso(c.detetada_em);
  if (inicial.categoria !== c.categoria) d.categoria = c.categoria || null;
  if (inicial.acesso !== c.acesso) d.acesso = c.acesso || null;
  for (const k of ["afeta_residentes", "risco_seguranca", "edificio_parado"] as const) {
    if (inicial[k] !== c[k]) d[k] = c[k];
  }
  return d;
}
