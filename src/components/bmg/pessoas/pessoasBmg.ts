// BMG-Services (CRM → Pessoas, fase 2, 22/12): as contas puras do ecrã «Pessoas» das empresas BMG. As pessoas dos clientes vêm já
// juntas da base (bmg_ler_pessoas, migrações 20270169000000 + 20270169100000: junção por email/telefone/nome, papel, colaboradores
// fora, permissões por fonte, entidades e a linha do tempo); aqui só se adaptam ao ecrã e se derivam os avisos e o mapa de decisão.
// Regras (vault/maquetes/crm-pessoas-bmg/Main.dc.html):
//  - nada inventado: sem data real não há «último contacto» nem aviso; sem fonte, o campo não aparece;
//  - a linha do tempo é a que a leitura devolve (só eventos com data), mais as publicações da proposta lidas à parte no ecrã.
import type { CartaoLead, EtapaLead, ResultadoLead } from "@/hooks/bmg/tiposF2";
import type { PublicacaoProposta } from "@/hooks/bmg/tiposF2d";
import { ROTULO_ESTADO_EDIFICIO } from "@/hooks/bmg/tipos";
import type { EstadoAcessoPortal } from "@/hooks/bmg/tiposF5";
import { ROTULO_RESULTADO, rotuloEtapa } from "../leads/regrasLeads";

/* ------------------------------------------------------------------ papéis ------------------------------------------------------------------ */

export type Papel = "decisor" | "administrador" | "gestor" | "condomino" | "porteiro" | "contacto";

/** Pela ordem de força: uma pessoa com vários papéis fica com o primeiro desta lista (a mesma de bmg_contacto_papel_ordem). */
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
/** O papel que vem da base; um valor desconhecido fica «contacto» (não se inventa um papel mais forte). */
export const comoPapel = (x: unknown): Papel => (typeof x === "string" && x in ORDEM_PAPEL ? (x as Papel) : "contacto");

/** Minúsculas, sem acentos nem espaços a mais. */
export function normalizar(t: string | null | undefined): string {
  return (t ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
}
/** Só dígitos; o indicativo de Portugal (00351/351) à frente de 9 dígitos sai, para «+351 912…» e «912…» serem o mesmo. */
export function normalizarTelefone(t: string | null | undefined): string {
  const d = (t ?? "").replace(/\D/g, "");
  const m = /^(?:00)?351(\d{9})$/.exec(d);
  return m ? m[1]! : d;
}

/* ------------------------------------------------------------------ a leitura (bmg_ler_pessoas) ------------------------------------------------------------------ */

export interface LigacaoLida {
  tipo: "lead" | "edificio";
  id: string;
  nome: string | null;
  papel: string | null;
  influencia: string | null;
  nota: string | null;
  origens: string[];
  /** A ligação manual do par (para editar/desligar), se houver. */
  manual?: { id: string; papel: string | null; influencia: string | null; nota: string | null } | null;
  pode_editar?: boolean;
  // lead
  numero?: string | null;
  etapa?: EtapaLead | null;
  resultado?: ResultadoLead | null;
  proxima_acao?: string | null;
  proposta_apresentada_em?: string | null;
  alerta_d30?: boolean | null;
  decisor_cargo?: string | null;
  /** O edifício em que a lead ganha se tornou. */
  edificio_id?: string | null;
  edificio_nome?: string | null;
  /** Lead: o último contacto real com a pessoa NESTA lead (datas da lead, se é o contacto dela, e registos sobre ela). */
  ultimo_contacto?: string | null;
  /** Edifício: a cópia feita ao ganhar a lead (origem 'lead.ganha'), que também se pode desligar. */
  campo_ganha?: { id: string } | null;
  // edifício
  estado?: string | null;
  portal_desde?: string | null;
  portal_ate?: string | null;
}
export interface PortalLido {
  utilizador_id: string;
  estado: EstadoAcessoPortal;
  pode_aprovar: boolean;
  tem_conta: boolean;
  convidado_em: string | null;
  conta_ligada_em: string | null;
  ultimo_acesso_em: string | null;
  revogado_em: string | null;
  pedidos_pendentes: number;
}
export type CanalRegisto = "telefone" | "email" | "reuniao" | "visita" | "whatsapp" | "outro";
export interface RegistoLido {
  id: string;
  canal: CanalRegisto;
  em: string;
  resumo: string | null;
  proximo_passo: string | null;
  proximo_em: string | null;
  por_nome: string | null;
  oportunidade_id: string | null;
  edificio_id: string | null;
}
/** Um acontecimento da linha do tempo, já com data real (em = 'YYYY-MM-DD' ou ISO). */
export interface EventoLido { em: string; tipo: string; texto: string; tom: string }
export interface PessoaLida {
  id: string;
  /** A empresa da pessoa (as ligações só se fazem a leads e edifícios desta empresa). */
  organization_id: string;
  nome: string;
  email: string | null;
  telefone: string | null;
  entidade: string | null;
  /** Todas as entidades (ficha, portal, leads e edifícios ligados), sem repetidos. */
  entidades: string[];
  cargo: string | null;
  notas: string | null;
  origem: string | null;
  demo: boolean;
  criado_em: string;
  papel: string;
  ligacoes: LigacaoLida[];
  ultimo_contacto: string | null;
  proxima_acao: string | null;
  portal: PortalLido | null;
  registos: RegistoLido[];
  n_registos: number;
  /** Mais recente primeiro. */
  eventos: EventoLido[];
  pode_editar: boolean;
}
export interface PessoasLidas {
  pessoas: PessoaLida[];
  total: number;
  permissoes: { leads: boolean; edificios: boolean; portal: boolean; editar: boolean };
}

/* ------------------------------------------------------------------ a pessoa no ecrã ------------------------------------------------------------------ */

export type TomEvento = "portal" | "ocorrencia" | "contacto" | "marco";
export interface Evento { em: string; tipo: string; texto: string; tom: TomEvento }
export interface Aviso { curto: string; texto: string }
export type Influencia = "decide" | "filtra" | "influencia";
/** Pela ordem do mapa de decisão (maquete: Decide, Filtra, Influencia). */
export const INFLUENCIAS: readonly { k: Influencia; rotulo: string }[] = [
  { k: "decide", rotulo: "Decide" }, { k: "filtra", rotulo: "Filtra" }, { k: "influencia", rotulo: "Influencia" },
];
export const rotuloInfluencia = (i: Influencia) => INFLUENCIAS.find((x) => x.k === i)!.rotulo;
export const comoInfluencia = (x: unknown): Influencia | null => (INFLUENCIAS.some((i) => i.k === x) ? (x as Influencia) : null);

/** As origens que vêm de um campo da lead, do edifício ou do portal: só se mudam lá (desligar recusa com BMG172). */
export const ORIGENS_DE_CAMPO = ["lead.contacto", "edificio.admin", "edificio.contacto", "portal"] as const;

export interface LigacaoManual { id: string; papel: Papel; influencia: Influencia | null; nota: string | null }
export interface Ligacao {
  tipo: "lead" | "edificio";
  id: string;
  nome: string;
  estado: string;
  papel: Papel;
  /** A rota da lead ou do edifício (null: sem permissão ou sem o módulo). */
  href: string | null;
  influencia: Influencia | null;
  nota: string | null;
  origens: string[];
  /** A ligação manual do par (editar/desligar), se houver. */
  manual: LigacaoManual | null;
  /** A cópia da lead ganha (só em edifícios), que também se desliga. */
  campoGanha: { id: string } | null;
  /** Pode mudar o papel/influência/nota desta ligação (editar a lead / o edifício). */
  podeEditar: boolean;
}
export interface PortalPessoa { utilizador_id: string; estado: EstadoAcessoPortal; pode_aprovar: boolean }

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
  /** A empresa da pessoa. */
  organizationId: string | null;
  /** A entidade e as notas da ficha da pessoa (para editar). */
  entidade: string | null;
  notas: string | null;
  /** Pode editar os dados da pessoa, apagá-la e registar contactos gerais. */
  podeEditar: boolean;
  /** Os contactos registados (os 20 mais recentes) e quantos há ao todo. */
  registos: RegistoLido[];
  nRegistos: number;
}

/** O que o mapa de decisão precisa de uma lead (a leitura das pessoas dá-o nas ligações). */
export type LeadMapa = Pick<CartaoLead, "id" | "nome" | "etapa" | "resultado" | "proposta_apresentada_em"> & {
  /** O edifício em que a lead ganha se tornou. */
  edificio_id: string | null;
  /** O «Decisor (cargo)» da lead. */
  decisor_cargo: string | null;
  /** Pode mudar as ligações à lead (editar a lead). */
  podeEditar: boolean;
  /** A empresa da lead: a das pessoas ligadas a ela (uma ligação exige a mesma empresa nos dois). */
  organizationId: string | null;
};

export interface Rotas { leads: boolean; edificios: boolean }
const hrefLead = (id: string, r: Rotas) => (r.leads ? `/edificios/leads/${id}` : null);
const hrefEdificio = (id: string, r: Rotas) => (r.edificios ? `/edificios/${id}` : null);

const DIA = 86_400_000;
export const diasDesde = (iso: string, agora: Date): number => Math.floor((agora.getTime() - new Date(iso).getTime()) / DIA);
const valida = (iso: string | null | undefined): iso is string => !!iso && !Number.isNaN(new Date(iso).getTime());
const dataPt = (iso: string) => new Date(iso).toLocaleDateString("pt-PT");

/** Dias sem contacto a partir dos quais o contacto de uma lead em curso tem aviso (o mesmo dia 30 do manual). */
export const DIAS_SEM_CONTACTO = 30;

const estadoLead = (etapa: EtapaLead | null | undefined, resultado: ResultadoLead | null | undefined, apresentada: string | null | undefined): string =>
  `Lead${resultado ? ` · ${ROTULO_RESULTADO[resultado]}` : etapa ? ` · ${rotuloEtapa(etapa)}` : ""}${!resultado && apresentada ? " · proposta apresentada" : ""}`;

/** O estado da ligação ao edifício: com acesso ao portal nesse edifício, o período do acesso; senão, o estado do edifício. */
function estadoEdificio(l: LigacaoLida): string {
  if (valida(l.portal_desde)) return `Portal do cliente · desde ${dataPt(l.portal_desde)}${valida(l.portal_ate) ? ` até ${dataPt(l.portal_ate)}` : ""}`;
  const e = l.estado;
  return `Cliente${e ? ` · ${ROTULO_ESTADO_EDIFICIO[e as keyof typeof ROTULO_ESTADO_EDIFICIO] ?? e}` : ""}`;
}

const TONS: readonly TomEvento[] = ["portal", "ocorrencia", "contacto", "marco"];
const comoTom = (x: unknown): TomEvento => (TONS.includes(x as TomEvento) ? (x as TomEvento) : "marco");

/** As entidades da leitura (sem repetidos pelo nome normalizado). */
function entidadesDe(p: PessoaLida): string[] {
  const vistas = new Set<string>();
  return (p.entidades ?? []).map((e) => (e ?? "").trim()).filter((e) => {
    const k = normalizar(e);
    if (!k || vistas.has(k)) return false;
    vistas.add(k);
    return true;
  });
}

/** Uma pessoa da leitura → a pessoa do ecrã (ligações com rotas, avisos, linha do tempo e próximo passo). */
export function adaptarPessoa(p: PessoaLida, rotas: Rotas, agora: Date): PessoaBmg {
  const ligs = (p.ligacoes ?? []).filter((l) => (l.tipo === "lead" || l.tipo === "edificio") && !!l.id);
  const ligacoes: Ligacao[] = ligs.map((l) => ({
    tipo: l.tipo, id: l.id, nome: (l.nome ?? "").trim() || (l.tipo === "lead" ? "Lead" : "Edifício"), papel: comoPapel(l.papel),
    estado: l.tipo === "lead" ? estadoLead(l.etapa, l.resultado, l.proposta_apresentada_em) : estadoEdificio(l),
    href: l.tipo === "lead" ? hrefLead(l.id, rotas) : hrefEdificio(l.id, rotas),
    influencia: comoInfluencia(l.influencia), nota: l.nota?.trim() || null, origens: l.origens ?? [],
    manual: l.manual?.id ? { id: l.manual.id, papel: comoPapel(l.manual.papel), influencia: comoInfluencia(l.manual.influencia), nota: l.manual.nota?.trim() || null } : null,
    campoGanha: l.campo_ganha?.id ? { id: l.campo_ganha.id } : null,
    podeEditar: !!l.pode_editar,
  }));
  const leads = ligs.filter((l) => l.tipo === "lead");
  // os avisos da lead só para quem é o contacto dela (como o ecrã antigo), não para quem lá está ligado à mão ou pelo edifício
  const leadsContacto = leads.filter((l) => (l.origens ?? []).includes("lead.contacto"));
  const ultimoContacto = valida(p.ultimo_contacto) ? p.ultimo_contacto : null;

  const u = p.portal;
  const vistos = new Set<string>();
  const ordenados: Evento[] = (p.eventos ?? [])
    .filter((e) => valida(e.em) && !!e.texto)
    .map((e) => ({ em: e.em, tipo: e.tipo, texto: e.texto, tom: comoTom(e.tom) }))
    .filter((e) => { const k = `${e.em}|${e.texto}`; if (vistos.has(k)) return false; vistos.add(k); return true; })
    .sort((x, y) => new Date(y.em).getTime() - new Date(x.em).getTime());

  const avisos: Aviso[] = [];
  for (const l of leadsContacto) {
    if (!l.resultado && l.alerta_d30) avisos.push({ curto: "Dia 30", texto: `A proposta da lead «${l.nome ?? ""}» chegou ao dia 30 sem estado.` });
  }
  // «Sem contacto»: pelo último contacto NESSA lead (sem data dessa lead, não há aviso)
  for (const l of leadsContacto) {
    if (l.resultado || !valida(l.ultimo_contacto)) continue;
    const n = diasDesde(l.ultimo_contacto, agora);
    if (n > DIAS_SEM_CONTACTO) avisos.push({ curto: "Sem contacto", texto: `Sem contacto há ${n} dias (lead «${l.nome ?? ""}»).` });
  }
  const pend = u?.pedidos_pendentes ?? 0;
  if (pend > 0) avisos.push({ curto: pend === 1 ? "1 pedido" : `${pend} pedidos`, texto: `${pend === 1 ? "1 pedido" : `${pend} pedidos`} do portal por tratar.` });
  const avisosVistos = new Set<string>();

  return {
    id: p.id,
    nome: (p.nome ?? "").trim(),
    email: p.email?.trim() || null,
    telefone: p.telefone?.trim() || null,
    entidades: entidadesDe(p),
    cargo: p.cargo?.trim() || null,
    papel: comoPapel(p.papel),
    ligacoes,
    eventos: ordenados,
    ultimoContacto,
    avisos: avisos.filter((a) => (avisosVistos.has(a.texto) ? false : (avisosVistos.add(a.texto), true))),
    proximo: p.proxima_acao?.trim() || null,
    portal: u ? { utilizador_id: u.utilizador_id, estado: u.estado, pode_aprovar: !!u.pode_aprovar } : null,
    organizationId: p.organization_id ?? null,
    entidade: p.entidade?.trim() || null,
    notas: p.notas?.trim() || null,
    podeEditar: !!p.pode_editar,
    registos: p.registos ?? [],
    nRegistos: Number(p.n_registos) || (p.registos ?? []).length,
  };
}

/** As pessoas da leitura, prontas para o ecrã (pela ordem do nome, como antes). */
export const adaptarPessoas = (ps: readonly PessoaLida[], rotas: Rotas, agora: Date): PessoaBmg[] =>
  ps.map((p) => adaptarPessoa(p, rotas, agora)).filter((p) => !!p.nome).sort((a, b) => a.nome.localeCompare(b.nome, "pt"));

/** As leads que aparecem nas ligações das pessoas (uma por id), para o mapa de decisão. */
export function leadsDasPessoas(ps: readonly PessoaLida[]): LeadMapa[] {
  const m = new Map<string, LeadMapa>();
  for (const p of ps) {
    for (const l of p.ligacoes ?? []) {
      if (l.tipo !== "lead" || !l.id || !l.etapa) continue;
      const antes = m.get(l.id);
      if (antes) { if (l.pode_editar) antes.podeEditar = true; continue; }
      m.set(l.id, {
        id: l.id, nome: (l.nome ?? "").trim() || "Lead", etapa: l.etapa, resultado: l.resultado ?? null,
        proposta_apresentada_em: l.proposta_apresentada_em ?? null,
        edificio_id: l.edificio_id ?? null, decisor_cargo: l.decisor_cargo?.trim() || null, podeEditar: !!l.pode_editar,
        organizationId: p.organization_id ?? null,
      });
    }
  }
  return [...m.values()];
}

/* ------------------------------------------------------------------ filtros, contagens e textos ------------------------------------------------------------------ */

/** O texto de ajuda da pesquisa: tudo o que passaPesquisa procura (manter os dois iguais). */
export const AJUDA_PESQUISA = "Procurar nome, email, telefone, entidade, cargo, edifício ou lead";

/**
 * A pesquisa: nome, email, telefone (também só pelos dígitos), cargo, entidades e edifícios/leads ligados. O próximo passo e a
 * temperatura de cada pessoa calculam-se à parte, em aContactar.ts (dependem da hora e evitam uma dependência circular).
 */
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

export interface ItemMapa {
  id: string;
  nome: string;
  texto: string;
  /** O aviso da pessoa nesta lead (sem contacto) ou o que pode no portal. */
  nota: string | null;
  /** A nota escrita na ligação (ex.: «Pediu comparação com o atual fornecedor»). */
  notaLigacao: string | null;
  influencia: Influencia | null;
  /** Pode mudar os dados desta pessoa (o lápis só aparece com isto E com a lead editável). */
  podeEditar: boolean;
}
export interface MapaDecisao {
  leadId: string;
  lead: string;
  etapa: string;
  apresentadaEm: string | null;
  href: string | null;
  /** Pode definir quem decide, filtra e influencia (editar a lead). */
  podeEditar: boolean;
  decide: ItemMapa[];
  /** O cargo do decisor quando a lead o diz mas nenhuma pessoa o tem. */
  decisorPorIdentificar: string | null;
  filtra: ItemMapa[];
  influencia: ItemMapa[];
  contactos: ItemMapa[];
}

/**
 * O mapa de decisão de uma lead: as pessoas ligadas a ela e, da mesma empresa, as do edifício em que a lead se tornou e as do portal
 * cuja entidade é a da lead. A influência escrita na ligação (Decide / Filtra / Influencia) manda; sem ela, o papel de decisor é
 * «Decide» e os outros vão em «Contactos», cada um com o papel que tem.
 */
export function mapaDecisao(c: LeadMapa, pessoas: readonly PessoaBmg[], rotas: Rotas): MapaDecisao {
  const nomeLead = normalizar(c.nome);
  const aqui = (l: Ligacao) => (l.tipo === "lead" && l.id === c.id) || (!!c.edificio_id && l.tipo === "edificio" && l.id === c.edificio_id);
  const daLead = (p: PessoaBmg) => p.ligacoes.some(aqui) || p.entidades.some((e) => normalizar(e) === nomeLead);
  const membros = pessoas.filter(daLead);
  const papelAqui = (p: PessoaBmg): Papel => p.ligacoes.filter(aqui).reduce<Papel>((a, l) => maisForte(a, l.papel), p.papel);
  // a ligação à lead primeiro; sem ela, a do edifício em que a lead se tornou
  const ligAqui = (p: PessoaBmg): Ligacao | null =>
    p.ligacoes.find((l) => l.tipo === "lead" && l.id === c.id) ?? p.ligacoes.find((l) => aqui(l)) ?? null;
  const influenciaAqui = (p: PessoaBmg): Influencia | null => {
    const l = ligAqui(p);
    if (l?.influencia) return l.influencia;
    return papelAqui(p) === "decisor" ? "decide" : null;
  };
  const item = (p: PessoaBmg): ItemMapa => {
    const semContacto = p.avisos.find((a) => a.curto === "Sem contacto" && a.texto.includes(`«${c.nome}»`));
    return {
      id: p.id, nome: p.nome, texto: textoPapel({ papel: papelAqui(p), cargo: p.cargo }),
      nota: semContacto ? semContacto.texto.replace(/ \(lead «.*»\)\.$/, ".") : p.portal?.estado === "ativo" && p.portal.pode_aprovar ? "Pode aprovar no portal." : null,
      notaLigacao: ligAqui(p)?.nota ?? null,
      influencia: ligAqui(p)?.influencia ?? null,
      podeEditar: p.podeEditar,
    };
  };
  const de = (i: Influencia | null) => membros.filter((p) => influenciaAqui(p) === i).map(item);
  const decide = de("decide");
  return {
    leadId: c.id, lead: c.nome, etapa: c.resultado ? ROTULO_RESULTADO[c.resultado] : rotuloEtapa(c.etapa),
    apresentadaEm: c.proposta_apresentada_em, href: hrefLead(c.id, rotas), podeEditar: c.podeEditar,
    decide,
    // «por identificar» só se ninguém tem o papel de decisor nesta lead (mesmo que esteja marcado como Filtra/Influencia)
    decisorPorIdentificar: !decide.length && !membros.some((p) => papelAqui(p) === "decisor") && c.decisor_cargo ? c.decisor_cargo : null,
    filtra: de("filtra"),
    influencia: de("influencia"),
    contactos: de(null),
  };
}
