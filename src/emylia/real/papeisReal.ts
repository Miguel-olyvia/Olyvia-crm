// CRM: as vistas do Negócio («A ver como»). 17/11/2026: o «Papel no Negócio» do RH saiu: as vistas vêm SÓ das permissões do perfil
// (papeisDasPermissoes): o Financeiro (validar o pagamento / registar a fatura), Compras e armazém (aprovar a encomenda a fornecedor), o
// Gestor de obra (planear a obra), o Comercial e a Direção (aprovar a margem). O Técnico fica como estava: vem da base (neg_meus_papeis:
// o cargo técnico de obra do RH, ou o perfil «Ser técnico de obra» com a conta ligada ao RH). O Jurídico não tem permissão própria e
// deixa de aparecer. Quem tem o perfil da Olyvia com pessoas.edit (ou é admin do sistema) continua a poder escolher todas.
import type { SupabaseClient } from "@supabase/supabase-js";
import { PAPEIS, type Papel } from "../motor";
import { CODIGO_APROVAR_PO, CODIGO_BASE, CODIGO_VER_PLANO, PERMS_DIRECAO_EXTRA, PERMS_FASES, PERMS_PAPEL } from "../permissoes";
import { RESPONSAVEL_OBRA, definirViaturaObra } from "../obraOps";
import { definirResponsaveisObra } from "../campos";
import { definirSupervisoresMedidas } from "../supervisoresMedidas";

export interface MeusPapeis {
  /** As vistas da pessoa (lido da base: só o Técnico; depois de comPapeisDasPermissoes: mais as das permissões). */
  papeis: Papel[];
  /** A pessoa do RH ligada à conta (pessoas_contas). */
  pessoa: { id: string; nome: string } | null;
  /** Vê todos os papéis ("A ver como" completo): admin do sistema ou pessoas.edit pelo perfil da Olyvia. */
  todos: boolean;
}

/** 17/11: as vistas do Negócio na Olyvia, pela ordem do circuito: as de PAPEIS sem o Jurídico (sem permissão própria). */
export const VISTAS_NEGOCIO: readonly Papel[] = (Object.keys(PAPEIS) as Papel[]).filter((p) => p !== "juridico");
/** O nome de cada papel, sem a pessoa do exemplo ("Sandra · Financeiro" → "Financeiro"). */
export const ROTULO_PAPEL: Record<Papel, string> = {
  comercial: "Comercial", direcao: "Direção", financeiro: "Financeiro", armazem: "Compras e armazém", operacoes: "Gestor de obra",
  juridico: "Jurídico", tecnico: "Técnico de obra",
};
const ehPapel = (x: unknown): x is Papel => typeof x === "string" && x in PAPEIS;

/** O que a base devolve (neg_meus_papeis), limpo. 17/11: dos papéis só fica o Técnico (como estava: o cargo técnico de obra ou o perfil
 *  «Ser técnico de obra»); os outros vêm das permissões do perfil (comPapeisDasPermissoes), mesmo que a base ainda os devolva. */
export function papeisDoLido(data: unknown): MeusPapeis {
  const o = (data && typeof data === "object" ? data : {}) as { papeis?: unknown; pessoa?: { id?: unknown; nome?: unknown } | null; todos?: unknown };
  const papeis: Papel[] = Array.isArray(o.papeis) && o.papeis.filter(ehPapel).includes("tecnico") ? ["tecnico"] : [];
  const pessoa = o.pessoa && typeof o.pessoa.id === "string" ? { id: o.pessoa.id, nome: String(o.pessoa.nome ?? "").trim() } : null;
  return { papeis, pessoa, todos: o.todos === true };
}

/** Lê os papéis de quem entrou. Sem a função na base (a migration por aplicar), vê todos como antes. */
export async function lerMeusPapeis(sb: SupabaseClient, org: string): Promise<MeusPapeis> {
  const { data, error } = await sb.rpc("neg_meus_papeis" as never, { p_org: org } as never);
  if (error) {
    if (error.code === "PGRST202" || error.code === "42883") return { papeis: [], pessoa: null, todos: true };
    throw new Error(error.message || "Não foi possível ler os seus papéis no Negócio.");
  }
  return papeisDoLido(data);
}

/** Os papéis do "A ver como": todas as vistas, ou só as da pessoa (pela ordem do circuito). Nunca o Jurídico. */
export const papeisPermitidos = (m: MeusPapeis): Papel[] =>
  m.todos ? [...VISTAS_NEGOCIO] : VISTAS_NEGOCIO.filter((p) => m.papeis.includes(p));

/** 9/11 (Lote 1, A): as vistas que as permissões do perfil dão: cada papel pelo trabalho que faz no Negócio. 17/11: é a ÚNICA fonte
 *  destes cinco (o Papel no Negócio do RH saiu); o Técnico não está aqui (vem da base, como antes). Os códigos são os lidos por
 *  fn_cat_pode (CODIGOS_NEGOCIOS). */
const PAPEL_PELAS_PERMISSOES: readonly [Papel, readonly string[]][] = [
  ["comercial", [CODIGO_BASE["contacto.registar"], CODIGO_BASE["visita.gerir"], CODIGO_BASE["visita.preencher"], CODIGO_BASE["orcamento.editar"], CODIGO_BASE["proposta.enviar"]]],
  ["direcao", [CODIGO_BASE["margin.approve"]]],
  ["financeiro", [CODIGO_BASE["finance.validate_payment"], CODIGO_BASE["finance.invoice"]]],
  ["armazem", [CODIGO_APROVAR_PO]],
  // 03/12: também «Ver o plano de obra» (o supervisor de obra): abre as Operações só para ler; editar o plano continua a pedir
  // negocios.obra.planear, no ecrã (ehGestorObra, podeNeg) e no servidor (obra_guardar_negocio)
  ["operacoes", [CODIGO_BASE["obra.planear"], CODIGO_VER_PLANO]],
];
/** Os papéis (pela ordem do circuito, a de PAPEIS) a que basta uma das permissões de PAPEL_PELAS_PERMISSOES. */
export function papeisDasPermissoes(codigos: ReadonlySet<string>): Papel[] {
  const dados = new Set(PAPEL_PELAS_PERMISSOES.filter(([, cs]) => cs.some((c) => codigos.has(c))).map(([p]) => p));
  return VISTAS_NEGOCIO.filter((p) => dados.has(p));
}
/** 17/11: as vistas da pessoa são as que as permissões dão, mais o Técnico se a base o deu (como antes). `codigos` null (a leitura
 *  falhou): só o Técnico. Com `todos`, o «A ver como» continua com todas (papeisPermitidos). */
export function comPapeisDasPermissoes(m: MeusPapeis, codigos: ReadonlySet<string> | null): MeusPapeis {
  const dados = new Set<Papel>(codigos ? papeisDasPermissoes(codigos) : []);
  if (m.papeis.includes("tecnico")) dados.add("tecnico");
  return { ...m, papeis: VISTAS_NEGOCIO.filter((p) => dados.has(p)) };
}

/** O papel com que a página abre: o que já estava, se é permitido; senão o primeiro da pessoa (o Técnico só se não tiver outro). */
export function papelInicial(m: MeusPapeis, atual: Papel): Papel | null {
  const P = papeisPermitidos(m);
  if (P.includes(atual)) return atual;
  return P.find((p) => p !== "tecnico") ?? P[0] ?? null;
}

/** 11/11: a ordem com que se escolhe o papel de abertura quando as permissões do perfil dão vários: o mais específico primeiro (o
 *  Financeiro, Compras e armazém e o Gestor de obra fazem um trabalho só deles; depois o Comercial, e a Direção só quando é o único papel
 *  que as permissões dão: o perfil Comercial tem negocios.margem.aprovar, que dá a Direção, e tem de abrir no Comercial). O Técnico
 *  só se não houver nenhum destes. */
export const PREFERENCIA_PAPEL_INICIAL: readonly Papel[] = ["financeiro", "armazem", "operacoes", "comercial", "direcao"];
export function papelMaisEspecifico(L: readonly Papel[]): Papel | null {
  return PREFERENCIA_PAPEL_INICIAL.find((p) => L.includes(p)) ?? L.find((p) => p !== "tecnico") ?? L[0] ?? null;
}

/** 11/11: o papel com que a página ABRE e os papéis da pessoa. `rh` é o que neg_meus_papeis devolveu (a pessoa, `todos` e o Técnico);
 *  `codigos` as permissões negocios.* do perfil (null: não se leram ou a leitura falhou); `escolhido` o papel que a pessoa escolheu à mão
 *  no «A ver como» enquanto está na página (null: ainda nenhum).
 *  - escolhido e permitido: fica esse;
 *  - o papel mais específico que as permissões dão (17/11: sempre, já não há Papel no Negócio no RH);
 *  - sem nenhum: papelInicial (o Técnico; com `todos`, o que já estava; sem nada, nenhum).
 *  Não muda o que se pode escolher: quem vê todos continua a poder escolher qualquer vista (menos o Jurídico). */
export function papelDeAbertura(rh: MeusPapeis, codigos: ReadonlySet<string> | null, atual: Papel, escolhido: Papel | null = null): { meus: MeusPapeis; papel: Papel | null } {
  const meus = comPapeisDasPermissoes(rh, codigos);
  const P = papeisPermitidos(meus);
  if (escolhido && P.includes(escolhido)) return { meus, papel: escolhido };
  if (codigos) {
    const p = papelMaisEspecifico(papeisDasPermissoes(codigos).filter((x) => P.includes(x)));
    if (p) return { meus, papel: p };
  }
  return { meus, papel: papelInicial(meus, atual) };
}

/** O nome de quem faz cada papel: o da pessoa do RH nos papéis dela ("Inês · Financeiro"); nos outros, só o papel. Muda o PAPEIS. */
export function aplicarNomesPapeis(m: MeusPapeis): void {
  const nome = m.pessoa?.nome.split(/\s+/)[0] ?? "";
  for (const p of Object.keys(PAPEIS) as Papel[]) {
    const meu = !!nome && m.papeis.includes(p);
    const iniciais = (meu ? nome : ROTULO_PAPEL[p]).slice(0, 2).toUpperCase();
    PAPEIS[p] = { n: meu ? `${nome} · ${ROTULO_PAPEL[p]}` : ROTULO_PAPEL[p], av: iniciais, nome: meu ? nome : ROTULO_PAPEL[p] };
  }
}

const ORIGINAIS: Record<Papel, (typeof PAPEIS)[Papel]> = Object.fromEntries((Object.keys(PAPEIS) as Papel[]).map((p) => [p, { ...PAPEIS[p] }])) as Record<Papel, (typeof PAPEIS)[Papel]>;
/** 30/10: os papéis que quem entrou pode escolher no "A ver como" (null: todos, como na V1). Os ecrãs que oferecem "mudar para o
 *  Financeiro" só o oferecem a quem o pode ser. 17/11: na Olyvia nunca é null (quem vê todos tem VISTAS_NEGOCIO, sem o Jurídico). */
let escolhiveis: Papel[] | null = null;
export const definirPapeisEscolhiveis = (L: Papel[] | null): void => { escolhiveis = L; };
export const podeVerComo = (p: Papel): boolean => !escolhiveis || escolhiveis.includes(p);
/** "Só o Financeiro" na Olyvia; "Só o Financeiro ou a Direção" na V1. */
export const quemFatura = (): string => (PERMS_PAPEL.direcao.includes("*") ? "Só o Financeiro ou a Direção" : "Só o Financeiro");

/** 30/10 (20270101380000): o responsável de obra é o Gestor de obra do RH (neg_gestores_obra), e não o "Filipe Rocha" do exemplo; sem
 *  nenhum no RH, "o Gestor de obra" e sem telefone. null: volta ao do exemplo. */
const RESPONSAVEL_V1 = { ...RESPONSAVEL_OBRA };
export function definirResponsavelObra(g: { nome: string; telefone: string | null } | null | undefined): void {
  if (g === null) { Object.assign(RESPONSAVEL_OBRA, RESPONSAVEL_V1); return; }
  Object.assign(RESPONSAVEL_OBRA, { n: g?.nome?.trim() || "o Gestor de obra", papel: "Gestor de obra", tel: g?.telefone?.trim() ?? "" });
}
/** 23/11 (M7): `id` = a pessoa do RH (para «Quem vai medir»); sem ele a pessoa não entra nessa lista. */
export interface GestorObra { nome: string; telefone: string | null; id?: string }
/** Os Gestores de obra do RH (neg_gestores_obra). Sem a função ou com erro, nenhum. */
export async function lerGestoresObra(sb: SupabaseClient, org: string): Promise<GestorObra[]> {
  const { data, error } = await sb.rpc("neg_gestores_obra" as never, { p_org: org } as never);
  if (error || !Array.isArray(data)) return [];
  return (data as { id?: string; nome?: string; telefone?: string | null }[]).filter((g) => !!g.nome?.trim())
    .map((g) => ({ nome: g.nome!.trim(), telefone: g.telefone ?? null, ...(g.id ? { id: g.id } : {}) }));
}
/** O primeiro (o do Hoje do técnico, da obra e do auto). */
export const lerGestorObra = async (sb: SupabaseClient, org: string): Promise<GestorObra | undefined> => (await lerGestoresObra(sb, org))[0];
/** 30/10: o responsável de obra (o do Hoje do técnico) e a lista de "Preparar a obra" vêm dos Gestores de obra do RH. */
export function aplicarGestoresObra(L: readonly GestorObra[]): void {
  definirResponsavelObra(L[0]);
  definirResponsaveisObra(L.map((g) => g.nome));
  // 23/11 (M7): quem mede/retifica é o supervisor de obra: os mesmos (perfil com negocios.obra.planear) entram em «Quem vai medir»
  definirSupervisoresMedidas(L.flatMap((g) => (g.id ? [{ id: g.id, n: g.nome }] : [])));
}

const DIRECAO_V1 = PERMS_PAPEL.direcao;
/** Na Olyvia, a fatura e o pagamento são só do Financeiro (a base também o exige: neg_papeis_permissoes); na V1 a Direção tinha tudo.
 *  A Direção fica com o resto (aprovar a margem, anular, a equipa) e (3/11, 20270105200000) as seis das fases (contacto, visita, decisão
 *  do cliente, imprevistos, encerrar a obra, perder), como em neg_papeis_permissoes. */
export function aplicarPermissoesReais(): void {
  // 4/11: e o orçamento, o envio da proposta, o contrato, planear a obra e os materiais (neg_papeis_permissoes da Direção)
  PERMS_PAPEL.direcao = ["contracts.cancel", "equipa.edit", "margin.approve", ...PERMS_FASES, ...PERMS_DIRECAO_EXTRA];
  // a Frota ainda não está ligada às obras na Olyvia: sem a carrinha do exemplo
  definirViaturaObra(null);
}
/** Volta aos nomes e às permissões do protótipo (ao sair da página). */
export function reporNomesPapeis(): void {
  for (const p of Object.keys(ORIGINAIS) as Papel[]) PAPEIS[p] = { ...ORIGINAIS[p] };
  PERMS_PAPEL.direcao = DIRECAO_V1;
  escolhiveis = null;
  definirResponsavelObra(null);
  definirResponsaveisObra(null);
  definirSupervisoresMedidas(null);
  definirViaturaObra(undefined);
}
