// contactos-notas: regras puras (sem base). Ver index.ts.

export const ESCOPO_NOTAS = 'contacts.notes';
export const ESCOPO_NOTAS_GRUPO = 'contacts.notes_group';
export const MAX_NOTAS = 100;
export const MAX_TEXTO = 4000;
/** Prefixo do assunto: marca a nota como vinda da plataforma e serve de chave para não a duplicar. */
export const PREFIXO_ASSUNTO = 'Plataforma de emails · ';

/** Resultados da chamada na plataforma (calls.outcome) e o que valem na Olyvia. */
export const RESULTADOS: Record<string, { texto: string; result: 'answered' | 'no_answer'; sentiment: 'positive' | 'neutral' | 'negative' | null }> = {
  marcou: { texto: 'Marcou visita ou diagnóstico', result: 'answered', sentiment: 'positive' },
  adiou: { texto: 'Adiou, voltar a ligar', result: 'answered', sentiment: 'neutral' },
  avancou_outro: { texto: 'Avançou com outro', result: 'answered', sentiment: 'negative' },
  desconfia: { texto: 'Desconfia, propor obra ou cliente', result: 'answered', sentiment: 'neutral' },
  sem_resposta: { texto: 'Não atendeu', result: 'no_answer', sentiment: null },
  nao_interessa: { texto: 'Não tem interesse', result: 'answered', sentiment: 'negative' },
};

export interface ChaveLida {
  id: string;
  organization_id: string | null;
  is_active: boolean | null;
  expires_at: string | null;
  scopes: string[] | null;
  usage_count?: number | null;
}

/** null = a chave serve para escrever notas. */
export function problemaDaChave(chave: ChaveLida | null, agora: Date): { status: number; error: string } | null {
  if (!chave || !chave.is_active) return { status: 401, error: 'Chave inválida ou desligada.' };
  if (chave.expires_at && new Date(chave.expires_at).getTime() <= agora.getTime()) return { status: 401, error: 'Chave inválida ou desligada.' };
  const ambitos = chave.scopes ?? [];
  if (!ambitos.includes(ESCOPO_NOTAS) && !ambitos.includes(ESCOPO_NOTAS_GRUPO)) return { status: 403, error: `A chave não tem o âmbito ${ESCOPO_NOTAS}.` };
  if (!chave.organization_id) return { status: 403, error: 'A chave não está ligada a nenhuma organização.' };
  return null;
}

export const pareceId = (v: unknown): v is string =>
  typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

export function emailValido(v: unknown): string | null {
  const s = typeof v === 'string' ? v.trim().toLowerCase() : '';
  return s.length <= 254 && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s) ? s : null;
}

const texto = (v: unknown, max: number): string | null => {
  if (typeof v !== 'string' && typeof v !== 'number') return null;
  const s = String(v).replace(/\r\n?/g, '\n').replace(/[ \t]+/g, ' ').trim();
  return s ? s.slice(0, max) : null;
};

export interface NotaPedida {
  /** Identificador da nota na plataforma (por exemplo «call-123»). Com ele, reenviar atualiza em vez de duplicar. */
  ref: string;
  externalId: string | null;
  email: string | null;
  tipo: 'call' | 'note';
  resultado: string | null;
  texto: string | null;
  autor: string | null;
  data: string;
}

/** Lê o corpo: um objeto, uma lista, ou { notes: [...] }. */
export function lerNotas(corpo: unknown, agora: Date): { notas: { pedida?: NotaPedida; erro?: string; ref: string | null }[] } | { error: string } {
  const lista = Array.isArray(corpo) ? corpo
    : corpo && typeof corpo === 'object' && Array.isArray((corpo as { notes?: unknown }).notes) ? (corpo as { notes: unknown[] }).notes
    : corpo && typeof corpo === 'object' ? [corpo] : null;
  if (!lista) return { error: 'O corpo tem de ser JSON: uma nota, uma lista, ou { "notes": [...] }.' };
  if (!lista.length) return { error: 'Não veio nenhuma nota.' };
  if (lista.length > MAX_NOTAS) return { error: `No máximo ${MAX_NOTAS} notas por pedido.` };
  return { notas: lista.map((n) => lerNota(n, agora)) };
}

function lerNota(n: unknown, agora: Date): { pedida?: NotaPedida; erro?: string; ref: string | null } {
  if (!n || typeof n !== 'object') return { ref: null, erro: 'A nota tem de ser um objeto.' };
  const o = n as Record<string, unknown>;
  const ref = texto(o.id ?? o.ref, 80);
  if (!ref) return { ref: null, erro: 'Falta o id da nota na plataforma (campo «id»).' };
  const externalId = o.external_id == null || o.external_id === '' ? null : String(o.external_id).trim();
  if (externalId && !pareceId(externalId)) return { ref, erro: 'O external_id não é um id da Olyvia.' };
  const email = o.email == null || o.email === '' ? null : emailValido(o.email);
  if (o.email && !email) return { ref, erro: 'O email não é válido.' };
  if (!externalId && !email) return { ref, erro: 'Falta saber de quem é a nota: external_id ou email.' };
  const resultado = o.outcome == null || o.outcome === '' ? null : String(o.outcome).trim();
  if (resultado && !RESULTADOS[resultado]) return { ref, erro: `Resultado desconhecido: ${resultado}.` };
  const corpo = texto(o.notes ?? o.text, MAX_TEXTO);
  if (!resultado && !corpo) return { ref, erro: 'A nota não tem texto nem resultado.' };
  const tipoPedido = o.type == null ? null : String(o.type);
  if (tipoPedido && tipoPedido !== 'call' && tipoPedido !== 'note') return { ref, erro: 'O type só pode ser «call» ou «note».' };
  const tipo = (tipoPedido ?? (resultado ? 'call' : 'note')) as 'call' | 'note';
  let data = agora.toISOString();
  if (o.at != null && o.at !== '') {
    const t = Date.parse(String(o.at));
    if (Number.isNaN(t)) return { ref, erro: 'A data «at» não é válida.' };
    // Datas no futuro ficam com a hora de agora: a cronologia não mostra o que ainda não aconteceu.
    data = new Date(Math.min(t, agora.getTime())).toISOString();
  }
  return { ref, pedida: { ref, externalId, email, tipo, resultado, texto: corpo, autor: texto(o.author, 80), data } };
}

/** O texto que aparece na cronologia da Olyvia. */
export function textoDaNota(n: NotaPedida): string {
  const partes: string[] = [];
  if (n.resultado) partes.push(`${RESULTADOS[n.resultado].texto}.`);
  if (n.texto) partes.push(n.texto);
  partes.push(n.autor ? `(Registado por ${n.autor} na plataforma de emails.)` : '(Registado na plataforma de emails.)');
  return partes.join(' ');
}

/** As colunas de entity_interactions que a nota escreve (sem entity_id e organização). */
export function camposDaNota(n: NotaPedida) {
  const r = n.resultado ? RESULTADOS[n.resultado] : null;
  return {
    interaction_type: n.tipo,
    result: n.tipo === 'call' && r ? r.result : null,
    sentiment: n.tipo === 'call' && r ? r.sentiment : null,
    subject: `${PREFIXO_ASSUNTO}${n.ref}`,
    notes: textoDaNota(n),
    interaction_at: n.data,
  };
}

export interface Registo {
  entity_id: string | null;
  organization_id: string;
  root_organization_id: string | null;
  created_at: string | null;
  cliente: boolean;
}

/**
 * Em que ficha fica a nota: cliente antes de lead; entre iguais, o mais recente.
 * Só conta o que é das organizações que a chave alcança.
 */
export function fichaDaPessoa(registos: readonly Registo[], orgs: readonly string[]): Registo | null {
  const meus = registos.filter((r) => r.entity_id && orgs.includes(r.organization_id));
  if (!meus.length) return null;
  return [...meus].sort((a, b) => Number(b.cliente) - Number(a.cliente) || String(b.created_at ?? '').localeCompare(String(a.created_at ?? '')))[0];
}

/** Empresas abaixo de uma raiz (inclui a raiz), pela tabela anew_hierarchy. */
export function organizacoesDoGrupo(raiz: string, hierarquia: readonly { parent_org_id: string | null; child_org_id: string | null }[]): string[] {
  const out = new Set([raiz]);
  for (let mudou = true; mudou;) {
    mudou = false;
    for (const h of hierarquia) {
      if (h.parent_org_id && h.child_org_id && out.has(h.parent_org_id) && !out.has(h.child_org_id)) { out.add(h.child_org_id); mudou = true; }
    }
  }
  return [...out];
}
