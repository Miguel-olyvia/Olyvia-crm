// campanha-eventos: regras puras (sem base). Ver index.ts.

export const ESCOPO = 'campaign.events';
export const ESCOPO_GRUPO = 'campaign.events_group';
export const MAX_EVENTOS = 100;
export const MAX_TEXTO = 2000;
/** Prefixo do assunto das chamadas na cronologia; com o ref serve de chave para não duplicar. */
export const PREFIXO_CHAMADA = 'Plataforma de emails · ';

export type Tipo = 'pedido' | 'clique' | 'resposta' | 'chamada';
export const TIPOS: readonly Tipo[] = ['pedido', 'clique', 'resposta', 'chamada'];

/** Resultados da chamada na plataforma (calls.outcome) e o que valem na Olyvia. */
export const RESULTADOS: Record<string, { texto: string; result: 'answered' | 'no_answer'; sentiment: 'positive' | 'neutral' | 'negative' | null }> = {
  marcou: { texto: 'Marcou visita ou diagnóstico', result: 'answered', sentiment: 'positive' },
  adiou: { texto: 'Adiou, voltar a ligar', result: 'answered', sentiment: 'neutral' },
  avancou_outro: { texto: 'Avançou com outro', result: 'answered', sentiment: 'negative' },
  desconfia: { texto: 'Desconfia, propor obra ou cliente', result: 'answered', sentiment: 'neutral' },
  sem_resposta: { texto: 'Não atendeu', result: 'no_answer', sentiment: null },
  nao_interessa: { texto: 'Não tem interesse', result: 'answered', sentiment: 'negative' },
};

export const RESPOSTAS: Record<string, string> = {
  quero: 'Quero avançar',
  mais_tarde: 'Mais para a frente',
};

export interface ChaveLida {
  id: string;
  organization_id: string | null;
  is_active: boolean | null;
  expires_at: string | null;
  scopes: string[] | null;
  usage_count?: number | null;
}

/** null = a chave serve. */
export function problemaDaChave(chave: ChaveLida | null, agora: Date): { status: number; error: string } | null {
  if (!chave || !chave.is_active) return { status: 401, error: 'Chave inválida ou desligada.' };
  if (chave.expires_at && new Date(chave.expires_at).getTime() <= agora.getTime()) return { status: 401, error: 'Chave inválida ou desligada.' };
  const ambitos = chave.scopes ?? [];
  if (!ambitos.includes(ESCOPO) && !ambitos.includes(ESCOPO_GRUPO)) return { status: 403, error: `A chave não tem o âmbito ${ESCOPO}.` };
  if (!chave.organization_id) return { status: 403, error: 'A chave não está ligada a nenhuma organização.' };
  return null;
}

export const pareceId = (v: unknown): v is string =>
  typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

export function emailValido(v: unknown): string | null {
  const s = typeof v === 'string' ? v.trim().toLowerCase() : '';
  return s.length <= 254 && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s) ? s : null;
}

/** Os 9 dígitos de um telemóvel ou fixo português (sem +351 nem espaços). null se não der. */
export function telefoneCurto(v: unknown): string | null {
  if (typeof v !== 'string' && typeof v !== 'number') return null;
  let d = String(v).replace(/\D/g, '');
  if (d.startsWith('00351')) d = d.slice(5);
  else if (d.startsWith('351') && d.length === 12) d = d.slice(3);
  return /^[239]\d{8}$/.test(d) ? d : null;
}

const texto = (v: unknown, max: number): string | null => {
  if (typeof v !== 'string' && typeof v !== 'number') return null;
  const s = String(v).replace(/\r\n?/g, '\n').replace(/[ \t]+/g, ' ').trim();
  return s ? s.slice(0, max) : null;
};

export interface Evento {
  /** Identificador do evento na plataforma (ex.: «pedido-2», «clique-243»). Reenviar o mesmo ref não duplica. */
  ref: string;
  tipo: Tipo;
  marca: string | null;
  marcaNome: string | null;
  campanha: string;
  externalId: string | null;
  email: string | null;
  telefone: string | null;
  nome: string | null;
  presente: string | null;
  preferencia: string | null;
  mensagem: string | null;
  emailCodigo: string | null;
  emailTitulo: string | null;
  resposta: string | null;
  resultado: string | null;
  notas: string | null;
  autor: string | null;
  /** A plataforma já sabe que a pessoa tem proposta em curso: só avisa o responsável. */
  emCurso: boolean;
  /** alert: false — grava o sinal sem alertar (ex.: cliques antigos de quem já foi chamado). */
  semAlerta: boolean;
  data: string;
}

/** Lê o corpo: um evento, uma lista, ou { events: [...] }. */
export function lerEventos(corpo: unknown, agora: Date): { eventos: { evento?: Evento; erro?: string; ref: string | null }[] } | { error: string } {
  const lista = Array.isArray(corpo) ? corpo
    : corpo && typeof corpo === 'object' && Array.isArray((corpo as { events?: unknown }).events) ? (corpo as { events: unknown[] }).events
    : corpo && typeof corpo === 'object' ? [corpo] : null;
  if (!lista) return { error: 'O corpo tem de ser JSON: um evento, uma lista, ou { "events": [...] }.' };
  if (!lista.length) return { error: 'Não veio nenhum evento.' };
  if (lista.length > MAX_EVENTOS) return { error: `No máximo ${MAX_EVENTOS} eventos por pedido.` };
  return { eventos: lista.map((e) => lerEvento(e, agora)) };
}

function lerEvento(e: unknown, agora: Date): { evento?: Evento; erro?: string; ref: string | null } {
  if (!e || typeof e !== 'object') return { ref: null, erro: 'O evento tem de ser um objeto.' };
  const o = e as Record<string, unknown>;
  const ref = texto(o.ref ?? o.id, 80);
  if (!ref) return { ref: null, erro: 'Falta o ref do evento.' };
  const tipo = String(o.kind ?? o.type ?? '').trim() as Tipo;
  if (!TIPOS.includes(tipo)) return { ref, erro: `Tipo desconhecido: ${tipo || '(vazio)'}.` };
  const externalId = o.external_id == null || o.external_id === '' ? null : String(o.external_id).trim();
  if (externalId && !pareceId(externalId)) return { ref, erro: 'O external_id não é um id da Olyvia.' };
  const email = o.email == null || o.email === '' ? null : emailValido(o.email);
  const telefone = texto(o.phone, 40);
  if (!externalId && !email && !telefoneCurto(telefone)) return { ref, erro: 'Falta saber quem é: external_id, email ou telefone.' };
  const resposta = o.answer == null || o.answer === '' ? null : String(o.answer).trim();
  if (tipo === 'resposta' && (!resposta || !RESPOSTAS[resposta])) return { ref, erro: `Resposta desconhecida: ${resposta ?? '(vazia)'}.` };
  const resultado = o.outcome == null || o.outcome === '' ? null : String(o.outcome).trim();
  if (resultado && !RESULTADOS[resultado]) return { ref, erro: `Resultado desconhecido: ${resultado}.` };
  const notas = texto(o.notes, MAX_TEXTO);
  if (tipo === 'chamada' && !resultado && !notas) return { ref, erro: 'A chamada não tem resultado nem notas.' };
  let data = agora.toISOString();
  if (o.at != null && o.at !== '') {
    const t = Date.parse(String(o.at));
    if (Number.isNaN(t)) return { ref, erro: 'A data «at» não é válida.' };
    // Datas no futuro ficam com a hora de agora.
    data = new Date(Math.min(t, agora.getTime())).toISOString();
  }
  return {
    ref,
    evento: {
      ref, tipo,
      marca: texto(o.brand, 40)?.toLowerCase() ?? null,
      marcaNome: texto(o.brand_name, 80),
      campanha: texto(o.campaign, 80) ?? 'Boas Festas',
      externalId, email, telefone,
      nome: texto(o.name, 120),
      presente: texto(o.gift, 160),
      preferencia: texto(o.preferred_time, 60),
      mensagem: texto(o.message, MAX_TEXTO),
      emailCodigo: texto(o.email_code, 20),
      emailTitulo: texto(o.email_title, 160),
      resposta: tipo === 'resposta' ? resposta : null,
      resultado, notas,
      autor: texto(o.author, 80),
      emCurso: o.in_progress === true,
      semAlerta: o.alert === false,
      data,
    },
  };
}

// ───────────── Quem é a pessoa ─────────────

export interface Ficha {
  /** id da linha em anew_leads ou anew_clients */
  id: string;
  entity_id: string;
  organization_id: string;
  root_organization_id: string | null;
  assigned_to: string | null;
  created_at: string | null;
  cliente: boolean;
}

/**
 * Em que ficha fica o sinal: lead antes de cliente (o destaque é para a equipa comercial);
 * entre iguais, a mais recente. Só conta o que é das organizações que a chave alcança.
 */
export function fichaDaPessoa(fichas: readonly Ficha[], orgs: readonly string[]): Ficha | null {
  const minhas = fichas.filter((f) => orgs.includes(f.organization_id));
  if (!minhas.length) return null;
  return [...minhas].sort((a, b) => Number(a.cliente) - Number(b.cliente) || String(b.created_at ?? '').localeCompare(String(a.created_at ?? '')))[0];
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

/** A empresa da marca da plataforma (para avisar quando a pessoa não está na Olyvia). */
export const EMPRESA_DA_MARCA: Record<string, string> = { mudelar: 'mudelar', bmg: 'bmgest' };

export function empresaDaMarca(marca: string | null, organizacoes: readonly { id: string; name: string | null }[]): string | null {
  const alvo = marca ? EMPRESA_DA_MARCA[marca] : null;
  if (!alvo) return null;
  const limpa = (s: string | null) => String(s ?? '').normalize('NFD').toLowerCase().replace(/[^a-z0-9]/g, '');
  // a empresa, não as delegações («BMGest - Delegação Norte», «Mudelar - Lisboa (Sede)»)
  const delegacao = (s: string | null) => /delega|sede|\s-\s/i.test(String(s ?? ''));
  return organizacoes.find((o) => limpa(o.name) === alvo)?.id
    ?? organizacoes.find((o) => limpa(o.name).startsWith(alvo) && !delegacao(o.name))?.id
    ?? null;
}

// ───────────── O que se escreve ─────────────

const DATA_PT = new Intl.DateTimeFormat('pt-PT', { timeZone: 'Europe/Lisbon', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
export const dataPt = (iso: string) => DATA_PT.format(new Date(iso)).replace(',', ' às');

/** A linha de campanha_sinais (sem organização e pessoa). */
export function camposDoSinal(e: Evento) {
  return {
    ref: e.ref,
    kind: e.tipo,
    campaign: e.campanha,
    brand: e.marca,
    email_code: e.emailCodigo,
    email_title: e.emailTitulo,
    gift: e.presente,
    preferred_time: e.preferencia,
    message: e.mensagem,
    answer: e.resposta,
    outcome: e.resultado,
    notes: e.notas,
    author: e.autor,
    contact_name: e.nome,
    contact_email: e.email,
    contact_phone: e.telefone,
    occurred_at: e.data,
  };
}

/** Texto da nota da chamada na cronologia. */
export function textoDaChamada(e: Evento): string {
  const partes: string[] = [];
  if (e.resultado) partes.push(`${RESULTADOS[e.resultado].texto}.`);
  if (e.notas) partes.push(e.notas);
  partes.push(e.autor ? `(Registado por ${e.autor} na plataforma de emails, campanha ${e.campanha}.)` : `(Registado na plataforma de emails, campanha ${e.campanha}.)`);
  return partes.join(' ');
}

/** As colunas de entity_interactions de uma chamada (sem entity_id e organização). Só notas, sem resultado: fica como nota. */
export function camposDaChamada(e: Evento) {
  const r = e.resultado ? RESULTADOS[e.resultado] : null;
  return {
    interaction_type: r ? 'call' : 'note',
    result: r ? r.result : null,
    sentiment: r ? r.sentiment : null,
    subject: `${PREFIXO_CHAMADA}${e.ref}`,
    notes: textoDaChamada(e),
    interaction_at: e.data,
  };
}

export type Prioridade = 'low' | 'medium' | 'high' | 'urgent';

/** Se o evento gera alerta, e com que texto. Chamadas não geram (já é alguém a tratar). */
export function alertaDoEvento(e: Evento, nome: string): { type: string; title: string; message: string; priority: Prioridade } | null {
  if (e.semAlerta) return null;
  const quando = dataPt(e.data);
  const doEmail = e.emailCodigo ? ` (email ${e.emailCodigo})` : '';
  if (e.tipo === 'pedido') {
    const extra = [e.presente ? `presente «${e.presente}»` : null, e.preferencia ? `prefere ${e.preferencia.toLowerCase()}` : null].filter(Boolean).join(', ');
    return {
      type: 'campanha_pedido',
      title: `🎁 ${nome} pediu um presente na campanha ${e.campanha}`,
      message: `${extra ? `${extra[0].toUpperCase()}${extra.slice(1)}. ` : ''}Pedido a ${quando}. Ligar hoje.`,
      priority: 'high',
    };
  }
  if (e.tipo === 'clique') {
    return {
      type: 'campanha_clique',
      title: `🔥 ${nome} carregou no botão dos presentes`,
      message: `Campanha ${e.campanha}${doEmail}, a ${quando}. Ainda não fez o pedido: vale a pena ligar.`,
      priority: 'medium',
    };
  }
  if (e.tipo === 'resposta') {
    const quer = e.resposta === 'quero';
    return {
      type: 'campanha_resposta',
      title: quer ? `🔥 ${nome} respondeu «Quero avançar»` : `${nome} respondeu «Mais para a frente»`,
      message: `Campanha ${e.campanha}${doEmail}, a ${quando}.${quer ? ' Ligar hoje.' : ''}`,
      priority: quer ? 'high' : 'low',
    };
  }
  return null;
}

/** Aviso para quando a pessoa ainda não está na Olyvia (só pedidos e respostas): leva os dados para ligar. */
export function avisoSemFicha(e: Evento): { type: string; title: string; message: string } | null {
  if (e.semAlerta || (e.tipo !== 'pedido' && e.tipo !== 'resposta')) return null;
  const nome = e.nome || e.email || e.telefone || 'Alguém';
  const contacto = [e.telefone, e.email].filter(Boolean).join(' · ');
  const extra = [e.presente ? `presente «${e.presente}»` : null, e.preferencia ? `prefere ${e.preferencia.toLowerCase()}` : null,
    e.resposta ? `respondeu «${RESPOSTAS[e.resposta]}»` : null].filter(Boolean).join(', ');
  return {
    type: 'campanha_sem_ficha',
    title: `🎁 ${nome} ${e.tipo === 'pedido' ? 'pediu um presente' : 'respondeu'} na campanha ${e.campanha} e não está na Olyvia`,
    message: [contacto, extra, `a ${dataPt(e.data)}`].filter(Boolean).join(' · '),
  };
}

/**
 * Um clique de quem já pediu o presente (ou já clicou antes) não gera novo alerta:
 * a pessoa já está sinalizada. Pedidos e respostas avisam sempre.
 */
export function cliqueRepetido(e: Evento, sinaisDaPessoa: readonly { ref: string; kind: string }[]): boolean {
  if (e.tipo !== 'clique') return false;
  return sinaisDaPessoa.some((s) => s.ref !== e.ref && (s.kind === 'pedido' || s.kind === 'clique'));
}

/** Quem recebe o alerta: o responsável da ficha e os contactos da campanha (sem repetir). Com proposta em curso, só o responsável. */
export function destinatarios(responsavel: string | null, daCampanha: readonly string[], emCurso: boolean): string[] {
  const out: string[] = [];
  if (responsavel) out.push(responsavel);
  if (!emCurso || !responsavel) for (const u of daCampanha) if (!out.includes(u)) out.push(u);
  return out;
}

/** Nome para mostrar a partir de anew_entities. */
export function nomeDaPessoa(p: { display_name?: string | null; first_name?: string | null; last_name?: string | null } | null | undefined, reserva: string | null): string {
  const junto = [p?.first_name, p?.last_name].map((s) => String(s ?? '').trim()).filter((s) => s && s !== '-').join(' ');
  return String(p?.display_name ?? '').trim() || junto || reserva || 'Contacto';
}
