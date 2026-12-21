// BMG-Services (CRM → Pessoas, fase 1, 21/12): as contas puras do ecrã «Pessoas» das empresas BMG. Junta os contactos dos clientes
// que as leituras EXISTENTES já devolvem (Leads de edifícios, fichas dos edifícios, acessos do portal do cliente) numa só pessoa,
// deriva o papel, os avisos, a linha do tempo e o mapa de decisão. Regras (vault/maquetes/crm-pessoas-bmg/Main.dc.html):
//  - só contactos de clientes: quem a leitura identifica como interno (responsável da lead, gestor do edifício, técnicos, quem
//    tratou/publicou/registou) fica de fora, mesmo que apareça também como contacto;
//  - nada inventado: sem data real não há «último contacto» nem aviso; sem fonte, o campo não aparece;
//  - junta por email (normalizado), senão telefone (só dígitos), senão nome + entidade.
import type { CartaoLead, DetalheLead, EtapaLead, ResultadoLead } from "@/hooks/bmg/tiposF2";
import type { PublicacaoProposta } from "@/hooks/bmg/tiposF2d";
import { ROTULO_ESTADO_EDIFICIO, type FichaEdificio } from "@/hooks/bmg/tipos";
import type { AcessoPortal, EstadoAcessoPortal, PedidoPortalGestao } from "@/hooks/bmg/tiposF5";
import { ROTULO_RESULTADO, rotuloEtapa } from "../leads/regrasLeads";

/* ------------------------------------------------------------------ papéis ------------------------------------------------------------------ */

export type Papel = "decisor" | "administrador" | "gestor" | "condomino" | "porteiro" | "contacto";

/** Pela ordem de força: uma pessoa com vários papéis fica com o primeiro desta lista. */
export const PAPEIS: readonly { k: Papel; plural: string; singular: string; naLigacao: string }[] = [
  { k: "decisor", plural: "Decisores", singular: "Decisor", naLigacao: "Decide" },
  { k: "administrador", plural: "Administradores", singular: "Administrador", naLigacao: "Administração" },
  { k: "gestor", plural: "Gestores de contrato", singular: "Gestor de contrato", naLigacao: "Gestão do contrato" },
  { k: "condomino", plural: "Condóminos", singular: "Condómino", naLigacao: "Condómino" },
  { k: "porteiro", plural: "Porteiros e concierge", singular: "Porteiro e concierge", naLigacao: "Portaria e concierge" },
  { k: "contacto", plural: "Outros contactos", singular: "Contacto", naLigacao: "Contacto" },
];
const ORDEM_PAPEL: Record<Papel, number> = Object.fromEntries(PAPEIS.map((p, i) => [p.k, i])) as Record<Papel, number>;
export const infoPapel = (p: Papel) => PAPEIS[ORDEM_PAPEL[p]]!;
const maisForte = (a: Papel, b: Papel): Papel => (ORDEM_PAPEL[a] <= ORDEM_PAPEL[b] ? a : b);

/** Minúsculas, sem acentos nem espaços a mais. */
export function normalizar(t: string | null | undefined): string {
  return (t ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
}
export const normalizarEmail = (e: string | null | undefined): string => (e ?? "").trim().toLowerCase();
/** Só dígitos; o indicativo de Portugal (00351/351) à frente de 9 dígitos sai, para «+351 912…» e «912…» serem o mesmo. */
export function normalizarTelefone(t: string | null | undefined): string {
  const d = (t ?? "").replace(/\D/g, "");
  const m = /^(?:00)?351(\d{9})$/.exec(d);
  return m ? m[1]! : d;
}

/**
 * O papel a partir do texto da função/cargo. Na lead, o «Decisor (cargo)» da ficha: se a função do contacto é esse cargo, ou se a
 * lead só diz o cargo do decisor e nada da função do contacto, o contacto é o decisor.
 */
export function derivarPapel(funcao: string | null | undefined, decisorCargo?: string | null): Papel {
  const f = normalizar(funcao);
  const dc = normalizar(decisorCargo);
  if (dc && (!f || f === dc)) return "decisor";
  if (!f) return "contacto";
  if (/\b(ceo|coo|cfo|board|conselho de administracao|presidente|diretor[a]? geral|director[a]? geral|socio[a]?[ -]gerente|decisor[a]?)\b/.test(f)) return "decisor";
  if (/administra|\bcondominio|gestao de condominio/.test(f)) return "administrador";
  if (/facility|gestor[a]? (de|do) contrato|gestao (de|do) contrato/.test(f)) return "gestor";
  if (/\bcondomin[oa]s?\b|fracao|morador|residente|inquilin/.test(f)) return "condomino";
  if (/porteir|portaria|concierge|rececionist|recepcionist/.test(f)) return "porteiro";
  return "contacto";
}

/* ------------------------------------------------------------------ registos (um por fonte) ------------------------------------------------------------------ */

export type TomEvento = "portal" | "ocorrencia" | "contacto" | "marco";
export interface Evento { em: string; tipo: string; texto: string; tom: TomEvento }
export interface Aviso { curto: string; texto: string }
export interface Ligacao {
  tipo: "lead" | "edificio";
  id: string;
  nome: string;
  estado: string;
  papel: Papel;
  /** A rota da lead ou do edifício (null: sem permissão ou sem o módulo). */
  href: string | null;
}
export interface PortalPessoa { estado: EstadoAcessoPortal; pode_aprovar: boolean }

export type Fonte = "lead" | "edificio" | "portal";
export interface Registo {
  chave: string;
  fonte: Fonte;
  nome: string;
  email: string | null;
  telefone: string | null;
  entidade: string | null;
  cargo: string | null;
  papel: Papel;
  ligacoes: Ligacao[];
  eventos: Evento[];
  /** A data (ISO) do último contacto real (R1, visita, R2, follow-up feito, pedido do portal), se houver. */
  ultimoContacto: string | null;
  avisos: Aviso[];
  proximo: string | null;
  portal: PortalPessoa | null;
  /** Os edifícios a que o registo está ligado (a lead ganha, o edifício, os edifícios do portal): servem para juntar por nome. */
  edificios: string[];
}

export interface Rotas { leads: boolean; edificios: boolean }
const hrefLead = (id: string, r: Rotas) => (r.leads ? `/edificios/leads/${id}` : null);
const hrefEdificio = (id: string, r: Rotas) => (r.edificios ? `/edificios/${id}` : null);

const DIA = 86_400_000;
export const diasDesde = (iso: string, agora: Date): number => Math.floor((agora.getTime() - new Date(iso).getTime()) / DIA);
const valida = (iso: string | null | undefined): iso is string => !!iso && !Number.isNaN(new Date(iso).getTime());
const passada = (iso: string | null | undefined, agora: Date): iso is string => valida(iso) && new Date(iso).getTime() <= agora.getTime();
const maisRecente = (datas: readonly (string | null | undefined)[]): string | null =>
  datas.filter(valida).reduce<string | null>((m, d) => (!m || new Date(d) > new Date(m) ? d : m), null);

/** Dias sem contacto a partir dos quais o contacto de uma lead em curso tem aviso (o mesmo dia 30 do manual). */
export const DIAS_SEM_CONTACTO = 30;

const estadoLead = (etapa: EtapaLead, resultado: ResultadoLead | null, apresentada: string | null): string =>
  `Lead · ${resultado ? ROTULO_RESULTADO[resultado] : rotuloEtapa(etapa)}${!resultado && apresentada ? " · proposta apresentada" : ""}`;

/** O contacto de uma lead (o cartão do funil e, se já chegou, a ficha com telefone, email, função e histórico). */
export function registoDeLead(c: CartaoLead, d: DetalheLead | null, rotas: Rotas, agora: Date): Registo | null {
  const l = d?.lead;
  const nome = (l?.contacto_nome ?? c.contacto_nome ?? "").trim();
  if (!nome) return null;
  const funcao = l?.contacto_funcao ?? null;
  const decisor = l?.decisor_cargo ?? c.decisor_cargo;
  const papel = derivarPapel(funcao, decisor);
  const resultado = l?.resultado ?? c.resultado;
  const apresentada = d?.proposta?.apresentada_em ?? c.proposta_apresentada_em;
  const eventos: Evento[] = [];
  if (l && valida(l.created_at)) eventos.push({ em: l.created_at, tipo: "Entrada", texto: `Lead «${c.nome}» criada${l.origem ? ` (${l.origem})` : ""}`, tom: "marco" });
  for (const h of d?.historico ?? []) {
    if (h.tipo === "etapa" && h.etapa_para && valida(h.em)) eventos.push({ em: h.em, tipo: "Etapa", texto: `Lead «${c.nome}» em «${rotuloEtapa(h.etapa_para)}»`, tom: "marco" });
  }
  if (!d && valida(c.etapa_desde)) eventos.push({ em: c.etapa_desde, tipo: "Etapa", texto: `Lead «${c.nome}» em «${rotuloEtapa(c.etapa)}»`, tom: "marco" });
  if (passada(l?.r1_em, agora)) eventos.push({ em: l!.r1_em!, tipo: "Reunião", texto: "R1", tom: "contacto" });
  if (passada(l?.visita_em, agora)) eventos.push({ em: l!.visita_em!, tipo: "Visita", texto: "Visita de levantamento", tom: "contacto" });
  if (valida(apresentada)) {
    const pacote = d?.proposta?.pacote;
    eventos.push({ em: apresentada, tipo: "Proposta", texto: `Proposta${pacote ? ` ${pacote}` : ""} apresentada na R2`, tom: "contacto" });
  }
  const followups = (d?.proposta?.followups ?? []).filter((f) => passada(f.feito_em, agora));
  for (const f of followups) eventos.push({ em: f.feito_em!, tipo: "Follow-up", texto: `Follow-up D+${f.dia}${f.canal ? ` (${f.canal})` : ""}`, tom: "contacto" });
  const fechada = d?.fecho.fechada_em ?? c.fechada_em;
  if (resultado && valida(fechada)) eventos.push({ em: fechada, tipo: "Fecho", texto: `Lead ${ROTULO_RESULTADO[resultado].toLowerCase()}`, tom: "marco" });
  for (const k of d?.fecho.contratos ?? []) {
    if (valida(k.inicio)) eventos.push({ em: k.inicio, tipo: "Contrato", texto: `Contrato ${k.numero} · ${k.servico_nome}${k.empresa ? ` (${k.empresa})` : ""}`, tom: "marco" });
  }
  const ultimoContacto = maisRecente([
    passada(l?.r1_em, agora) ? l!.r1_em : null, passada(l?.visita_em, agora) ? l!.visita_em : null,
    passada(apresentada, agora) ? apresentada : null, ...followups.map((f) => f.feito_em),
  ]);
  const avisos: Aviso[] = [];
  if (!resultado && c.alerta_d30) avisos.push({ curto: "Dia 30", texto: `A proposta da lead «${c.nome}» chegou ao dia 30 sem estado.` });
  if (!resultado && ultimoContacto) {
    const n = diasDesde(ultimoContacto, agora);
    if (n > DIAS_SEM_CONTACTO) avisos.push({ curto: "Sem contacto", texto: `Sem contacto há ${n} dias (lead «${c.nome}»).` });
  }
  return {
    chave: `lead:${c.id}`, fonte: "lead", nome, email: l?.email?.trim() || null, telefone: l?.telefone?.trim() || null, entidade: c.nome,
    cargo: funcao || (papel === "decisor" ? decisor : null) || null, papel,
    ligacoes: [{ tipo: "lead", id: c.id, nome: c.nome, estado: estadoLead(l?.etapa ?? c.etapa, resultado, apresentada), papel, href: hrefLead(c.id, rotas) }],
    eventos, ultimoContacto, avisos, proximo: !resultado ? (l?.proxima_acao ?? c.proxima_acao) || null : null, portal: null,
    edificios: (d?.fecho.edificio_id ?? c.edificio_id) ? [(d?.fecho.edificio_id ?? c.edificio_id)!] : [],
  };
}

/** O administrador e o contacto da ficha do edifício (o telefone é do contacto; sem contacto, do administrador). */
export function registosDeEdificio(f: FichaEdificio, rotas: Rotas): Registo[] {
  const e = f.edificio;
  const estado = `Cliente${e.estado ? ` · ${ROTULO_ESTADO_EDIFICIO[e.estado] ?? e.estado}` : ""}`;
  const base = (papel: Papel, nome: string, telefone: string | null, sufixo: string): Registo => ({
    chave: `edificio:${e.id}:${sufixo}`, fonte: "edificio", nome, email: null, telefone, entidade: e.nome, cargo: null, papel,
    ligacoes: [{ tipo: "edificio", id: e.id, nome: e.nome, estado, papel, href: hrefEdificio(e.id, rotas) }],
    eventos: [], ultimoContacto: null, avisos: [], proximo: null, portal: null, edificios: [e.id],
  });
  const out: Registo[] = [];
  const admin = (e.admin_nome ?? "").trim();
  const contacto = (e.contacto_nome ?? "").trim();
  const tel = e.telefone?.trim() || null;
  if (contacto) out.push(base("contacto", contacto, tel, "contacto"));
  if (admin && normalizar(admin) !== normalizar(contacto)) out.push(base("administrador", admin, contacto ? null : tel, "admin"));
  if (admin && normalizar(admin) === normalizar(contacto)) out[0]!.papel = out[0]!.ligacoes[0]!.papel = "administrador";
  return out;
}

/** Um acesso ao portal do cliente, com os pedidos que essa pessoa fez nos edifícios dela. */
export function registoDePortal(u: AcessoPortal, pedidos: readonly PedidoPortalGestao[], rotas: Rotas): Registo | null {
  const nome = (u.nome ?? "").trim();
  if (!nome) return null;
  const papel = derivarPapel(u.cargo);
  const eds = new Set(u.edificios.map((x) => x.edificio_id));
  const meus = pedidos.filter((p) => eds.has(p.edificio_id) && normalizar(p.autor_nome) === normalizar(nome));
  const eventos: Evento[] = [];
  if (valida(u.convidado_em)) eventos.push({ em: u.convidado_em, tipo: "Portal", texto: "Convidado para o portal do cliente", tom: "portal" });
  if (valida(u.conta_ligada_em)) eventos.push({ em: u.conta_ligada_em, tipo: "Portal", texto: "Ativou o acesso ao portal", tom: "portal" });
  if (valida(u.ultimo_acesso_em)) eventos.push({ em: u.ultimo_acesso_em, tipo: "Portal", texto: "Último acesso ao portal", tom: "portal" });
  if (valida(u.revogado_em)) eventos.push({ em: u.revogado_em, tipo: "Portal", texto: `Acesso revogado${u.revogado_motivo ? `: ${u.revogado_motivo}` : ""}`, tom: "portal" });
  for (const p of meus) {
    if (valida(p.criado_em)) eventos.push({ em: p.criado_em, tipo: p.tipo === "avaria" ? "Avaria" : "Pedido", texto: `${p.titulo} (${p.edificio_nome})`, tom: "ocorrencia" });
  }
  const avisos: Aviso[] = [];
  if (u.pedidos_pendentes > 0) {
    const n = u.pedidos_pendentes;
    avisos.push({ curto: n === 1 ? "1 pedido" : `${n} pedidos`, texto: `${n === 1 ? "1 pedido" : `${n} pedidos`} do portal por tratar.` });
  }
  return {
    chave: `portal:${u.id}`, fonte: "portal", nome, email: u.email?.trim() || null, telefone: u.telefone?.trim() || null, entidade: u.entidade, cargo: u.cargo, papel,
    ligacoes: u.edificios.map((x) => ({
      tipo: "edificio" as const, id: x.edificio_id, nome: x.nome, papel, href: hrefEdificio(x.edificio_id, rotas),
      estado: `Portal do cliente · desde ${new Date(x.desde).toLocaleDateString("pt-PT")}${x.ate ? ` até ${new Date(x.ate).toLocaleDateString("pt-PT")}` : ""}`,
    })),
    eventos, ultimoContacto: maisRecente(meus.map((p) => p.criado_em)), avisos, proximo: null, portal: { estado: u.estado, pode_aprovar: u.pode_aprovar },
    edificios: [...eds],
  };
}

/* ------------------------------------------------------------------ internos ------------------------------------------------------------------ */

/** Os nomes que as leituras dão como pessoas internas (colaboradores e utilizadores da Olyvia): nunca aparecem como contactos. */
export function nomesInternos(o: {
  cartoes?: readonly CartaoLead[]; detalhes?: readonly (DetalheLead | null)[]; edificios?: readonly FichaEdificio[];
  pedidos?: readonly PedidoPortalGestao[]; publicacoes?: readonly (PublicacaoProposta | null)[];
}): Set<string> {
  const s = new Set<string>();
  const add = (n: string | null | undefined) => { const x = normalizar(n); if (x) s.add(x); };
  for (const c of o.cartoes ?? []) add(c.responsavel_nome);
  for (const d of o.detalhes ?? []) {
    if (!d) continue;
    add(d.lead.responsavel_nome);
    for (const h of d.historico ?? []) add(h.por_nome);
  }
  for (const f of o.edificios ?? []) {
    add(f.edificio.gestor_nome);
    for (const q of f.equipamentos ?? []) add(q.tecnico_nome);
    for (const q of f.ocorrencias ?? []) add(q.responsavel_nome);
  }
  for (const p of o.pedidos ?? []) add(p.tratado_por_nome);
  for (const p of o.publicacoes ?? []) add(p?.publicada_por_nome);
  return s;
}

/* ------------------------------------------------------------------ juntar ------------------------------------------------------------------ */

export interface PessoaBmg {
  id: string;
  nome: string;
  email: string | null;
  telefone: string | null;
  entidades: string[];
  cargo: string | null;
  papel: Papel;
  ligacoes: Ligacao[];
  /** Mais recente primeiro. */
  eventos: Evento[];
  ultimoContacto: string | null;
  avisos: Aviso[];
  proximo: string | null;
  portal: PortalPessoa | null;
  fontes: Fonte[];
  chaves: string[];
}

/** As chaves fortes: email (normalizado) e telefone (só dígitos). */
function chavesFortes(r: Registo): string[] {
  const k: string[] = [];
  const e = normalizarEmail(r.email);
  const t = normalizarTelefone(r.telefone);
  if (e) k.push(`e:${e}`);
  if (t.length >= 6) k.push(`t:${t}`);
  return k;
}
/** As chaves por nome: nome + entidade e nome + cada edifício ligado (a mesma pessoa no edifício e na lead que o originou). */
const chavesNome = (r: Registo): string[] => {
  const n = normalizar(r.nome);
  return [`n:${n}|${normalizar(r.entidade)}`, ...r.edificios.map((id) => `n:${n}|edificio:${id}`)];
};

const PRIORIDADE_FONTE: Record<Fonte, number> = { portal: 0, lead: 1, edificio: 2 };

/**
 * Junta os registos numa pessoa: o mesmo email ou o mesmo telefone juntam sempre; um registo SEM email nem telefone junta-se pelo
 * nome a quem tenha a mesma entidade ou o mesmo edifício (dois registos com emails diferentes nunca se juntam só pelo nome).
 * Os internos ficam de fora.
 */
export function juntarPessoas(registos: readonly Registo[], internos: ReadonlySet<string> = new Set()): PessoaBmg[] {
  const rs = registos.filter((r) => !internos.has(normalizar(r.nome)));
  const pai = rs.map((_, i) => i);
  const raiz = (i: number): number => { while (pai[i] !== i) { pai[i] = pai[pai[i]!]!; i = pai[i]!; } return i; };
  const unir = (a: number, b: number) => { pai[raiz(a)] = raiz(b); };
  const dono = new Map<string, number>();
  rs.forEach((r, i) => {
    for (const k of chavesFortes(r)) {
      const j = dono.get(k);
      if (j === undefined) dono.set(k, i); else unir(i, j);
    }
  });
  const ancora = new Map<string, number>();
  rs.forEach((r, i) => { if (chavesFortes(r).length) for (const k of chavesNome(r)) if (!ancora.has(k)) ancora.set(k, i); });
  rs.forEach((r, i) => {
    if (chavesFortes(r).length) return;
    for (const k of chavesNome(r)) {
      const j = ancora.get(k);
      if (j === undefined) ancora.set(k, i); else unir(i, j);
    }
  });
  const grupos = new Map<number, Registo[]>();
  rs.forEach((r, i) => { const g = raiz(i); grupos.set(g, [...(grupos.get(g) ?? []), r]); });

  return [...grupos.values()].map((g) => {
    const ord = [...g].sort((a, b) => PRIORIDADE_FONTE[a.fonte] - PRIORIDADE_FONTE[b.fonte] || ORDEM_PAPEL[a.papel] - ORDEM_PAPEL[b.papel]);
    const papel = g.reduce<Papel>((p, r) => maisForte(p, r.papel), "contacto");
    const doPapel = ord.find((r) => r.papel === papel && r.cargo) ?? ord.find((r) => r.cargo);
    const ligacoes = new Map<string, Ligacao>();
    for (const r of ord) {
      for (const l of r.ligacoes) {
        const k = `${l.tipo}:${l.id}`;
        const antes = ligacoes.get(k);
        ligacoes.set(k, antes ? { ...antes, papel: maisForte(antes.papel, l.papel), href: antes.href ?? l.href } : l);
      }
    }
    const vistos = new Set<string>();
    const eventos = g.flatMap((r) => r.eventos).filter((e) => { const k = `${e.em}|${e.texto}`; if (vistos.has(k)) return false; vistos.add(k); return true; })
      .sort((a, b) => new Date(b.em).getTime() - new Date(a.em).getTime());
    const avisosVistos = new Set<string>();
    const avisos = g.flatMap((r) => r.avisos).filter((a) => (avisosVistos.has(a.texto) ? false : (avisosVistos.add(a.texto), true)));
    const chaves = g.map((r) => r.chave).sort();
    return {
      id: chaves[0]!,
      nome: ord[0]!.nome,
      email: ord.find((r) => r.email)?.email ?? null,
      telefone: ord.find((r) => r.telefone)?.telefone ?? null,
      entidades: [...new Set(ord.map((r) => r.entidade?.trim()).filter((x): x is string => !!x))],
      cargo: doPapel?.cargo ?? null,
      papel,
      ligacoes: [...ligacoes.values()],
      eventos,
      ultimoContacto: maisRecente(g.map((r) => r.ultimoContacto)),
      avisos,
      proximo: ord.find((r) => r.proximo)?.proximo ?? null,
      portal: ord.find((r) => r.portal)?.portal ?? null,
      fontes: [...new Set(ord.map((r) => r.fonte))],
      chaves,
    };
  }).sort((a, b) => a.nome.localeCompare(b.nome, "pt"));
}

/* ------------------------------------------------------------------ filtros, contagens e textos ------------------------------------------------------------------ */

/** A pesquisa: nome, edifícios/leads, entidade, telefone (também só pelos dígitos) e email. */
export function passaPesquisa(p: PessoaBmg, texto: string): boolean {
  const q = normalizar(texto);
  if (!q) return true;
  const alvo = normalizar([p.nome, p.email, p.telefone, p.cargo, ...p.entidades, ...p.ligacoes.map((l) => l.nome)].filter(Boolean).join(" "));
  if (alvo.includes(q)) return true;
  // Só números (com espaços, «+», parênteses ou hífenes): compara os dígitos, para «912 345» encontrar «912345678».
  const dq = q.replace(/\D/g, "");
  if (dq.length < 3 || !/^[\d\s+().-]+$/.test(q)) return false;
  const tel = (p.telefone ?? "").replace(/\D/g, "");
  return tel.includes(dq) || normalizarTelefone(p.telefone).includes(normalizarTelefone(dq));
}

export const filtrarPessoas = (ps: readonly PessoaBmg[], papel: Papel | null, texto: string): PessoaBmg[] =>
  ps.filter((p) => (!papel || p.papel === papel) && passaPesquisa(p, texto));

export interface ContagemPapel { k: Papel; nome: string; total: number; aTratar: number }
/** Os cartões por papel (o de «Outros contactos» só aparece se houver algum). */
export function contarPapeis(ps: readonly PessoaBmg[]): ContagemPapel[] {
  return PAPEIS.map((x) => {
    const daqui = ps.filter((p) => p.papel === x.k);
    return { k: x.k, nome: x.plural, total: daqui.length, aTratar: daqui.filter((p) => p.avisos.length > 0).length };
  }).filter((c) => c.k !== "contacto" || c.total > 0);
}

/** «hoje», «há 1 dia», «há 12 dias». */
export function textoHa(iso: string, agora: Date): string {
  const n = diasDesde(iso, agora);
  return n <= 0 ? "hoje" : n === 1 ? "há 1 dia" : `há ${n} dias`;
}

/** O texto do acesso ao portal (null: sem leitura do portal, nada a dizer). */
export function textoPortal(p: PessoaBmg, portalLido: boolean): { texto: string; ativo: boolean } | null {
  if (p.portal) {
    const e = p.portal.estado;
    if (e === "ativo") return { texto: p.portal.pode_aprovar ? "Portal: pode aprovar" : "Portal: só consulta", ativo: true };
    if (e === "convidado") return { texto: "Portal: convidado, por ativar", ativo: false };
    if (e === "suspenso") return { texto: "Portal: acesso suspenso", ativo: false };
    return { texto: "Portal: acesso revogado", ativo: false };
  }
  return portalLido ? { texto: "Sem acesso ao portal", ativo: false } : null;
}

/** O papel e o cargo para o cabeçalho da ficha e a lista (ex.: «Decisor · CEO»). */
export function textoPapel(p: Pick<PessoaBmg, "papel" | "cargo">): string {
  const s = infoPapel(p.papel).singular;
  return p.cargo && normalizar(p.cargo) !== normalizar(s) ? `${s} · ${p.cargo}` : s;
}

/** Os eventos de uma publicação da proposta no portal (só datas reais). */
export function eventosPublicacao(pb: PublicacaoProposta, lead: string): Evento[] {
  const ev: Evento[] = [];
  if (valida(pb.publicada_em)) ev.push({ em: pb.publicada_em, tipo: "Portal", texto: `Proposta da lead «${lead}» publicada no portal`, tom: "portal" });
  if (valida(pb.ultima_vista_em) && pb.vistas > 0) {
    ev.push({ em: pb.ultima_vista_em, tipo: "Portal", texto: `Proposta vista no portal${pb.vistas > 1 ? ` (${pb.vistas} vezes)` : ""}`, tom: "portal" });
  }
  if (valida(pb.decidida_em) && (pb.estado === "aceite" || pb.estado === "recusada")) {
    const por = pb.decidida_por_nome ? ` por ${pb.decidida_por_nome}` : "";
    ev.push(pb.estado === "aceite"
      ? { em: pb.decidida_em, tipo: "Portal", texto: `Proposta${pb.pacote_aceite ? ` ${pb.pacote_aceite}` : ""} aceite${por}${pb.prova === "OTP_SMS_VERIFIED" ? " (prova por SMS)" : ""}`, tom: "portal" }
      : { em: pb.decidida_em, tipo: "Portal", texto: `Proposta recusada${por}${pb.motivo_recusa ? `: ${pb.motivo_recusa}` : ""}`, tom: "portal" });
  }
  return ev;
}

/* ------------------------------------------------------------------ mapa de decisão ------------------------------------------------------------------ */

export interface ItemMapa { id: string; nome: string; texto: string; nota: string | null }
export interface MapaDecisao {
  leadId: string;
  lead: string;
  etapa: string;
  apresentadaEm: string | null;
  href: string | null;
  decide: ItemMapa[];
  /** O cargo do decisor quando a lead o diz mas nenhuma pessoa o tem. */
  decisorPorIdentificar: string | null;
  contactos: ItemMapa[];
}

/**
 * O mapa de decisão de uma lead: as pessoas ligadas a ela e, da mesma empresa, as do edifício em que a lead se tornou e as do portal
 * cuja entidade é a da lead. «Decide» = papel de decisor; os outros vão em «Contactos», cada um com o papel que tem.
 */
export function mapaDecisao(c: CartaoLead, pessoas: readonly PessoaBmg[], rotas: Rotas): MapaDecisao {
  const nomeLead = normalizar(c.nome);
  const daLead = (p: PessoaBmg) =>
    p.ligacoes.some((l) => (l.tipo === "lead" && l.id === c.id) || (!!c.edificio_id && l.tipo === "edificio" && l.id === c.edificio_id))
    || p.entidades.some((e) => normalizar(e) === nomeLead);
  const membros = pessoas.filter(daLead);
  const papelAqui = (p: PessoaBmg): Papel =>
    p.ligacoes.filter((l) => (l.tipo === "lead" && l.id === c.id) || l.id === c.edificio_id).reduce<Papel>((a, l) => maisForte(a, l.papel), p.papel);
  const item = (p: PessoaBmg): ItemMapa => {
    const semContacto = p.avisos.find((a) => a.curto === "Sem contacto" && a.texto.includes(`«${c.nome}»`));
    return {
      id: p.id, nome: p.nome, texto: textoPapel({ papel: papelAqui(p), cargo: p.cargo }),
      nota: semContacto ? semContacto.texto.replace(/ \(lead «.*»\)\.$/, ".") : p.portal?.estado === "ativo" && p.portal.pode_aprovar ? "Pode aprovar no portal." : null,
    };
  };
  const decide = membros.filter((p) => papelAqui(p) === "decisor").map(item);
  return {
    leadId: c.id, lead: c.nome, etapa: c.resultado ? ROTULO_RESULTADO[c.resultado] : rotuloEtapa(c.etapa),
    apresentadaEm: c.proposta_apresentada_em, href: hrefLead(c.id, rotas),
    decide,
    decisorPorIdentificar: !decide.length && c.decisor_cargo ? c.decisor_cargo : null,
    contactos: membros.filter((p) => papelAqui(p) !== "decisor").map(item),
  };
}
