// O portal só do cliente (22/12/2026, migração 20270169600000). A equipa lê e escreve com a sua conta; o cliente não tem conta: entra
// com uma ligação secreta e a base devolve, de uma vez, só o que é dele (bmg_beta_portal_ver). Para os ecrãs do portal serem os
// mesmos nos dois casos, `dbBms` fala com a base ou, com a ligação aberta, com esta leitura. As escritas do cliente passam todas por
// bmg_beta_portal_agir, que confirma na base que o edifício, o ativo ou a proposta são desse cliente. O que não estiver aqui dá erro.
import { supabase } from "@/integrations/supabase/client";
import { SO_A_VER, exigirQueSejaEu, vistaAberta } from "@/lib/verComo";

export interface Instantaneo {
  org: string; cliente_id: string; ate: string; empresa: string | null; percursos: unknown[];
  clientes: Linha[]; edificios: Linha[]; ativos: Linha[]; negocios: Linha[]; contratos: Linha[]; rotinas: Linha[]; pedidos: Linha[]; tarefas: Linha[]; avaliacoes: Linha[]; alteracoes: Linha[]; faturas: Linha[];
  /** As instruções de pagamento (migração 20270170300000: falta enquanto o SQL não correr). */
  como_pagar?: string | null;
}
export type Linha = Record<string, unknown>;
export interface Resposta { data: any; error: { code?: string; message: string } | null; count?: number | null }
type Rpc = (nome: string, args: Record<string, unknown>) => PromiseLike<Resposta>;

/** Quanto tempo se usa a mesma leitura. Depois de o cliente fazer alguma coisa lê-se logo outra vez. */
const VALIDADE_MS = 60_000;

const TABELAS: Record<string, keyof Instantaneo> = {
  bmg_beta_clientes: "clientes", bmg_beta_edificios: "edificios", bmg_beta_ativos: "ativos", bmg_beta_negocios: "negocios", bmg_beta_contratos: "contratos", bmg_beta_rotinas: "rotinas",
  bmg_beta_pedidos: "pedidos", bmg_beta_tarefas: "tarefas", bmg_beta_avaliacoes: "avaliacoes", bmg_beta_alteracoes_ativos: "alteracoes", bmg_beta_faturas: "faturas",
};

/** Os instantes comparam-se como instantes: «…Z» e «…+00:00» são o mesmo momento escrito de duas maneiras. */
const valor = (v: unknown): unknown => (typeof v === "string" && /^\d{4}-\d\d-\d\dT/.test(v) ? Date.parse(v) : v);
function comparar(a: unknown, b: unknown): number {
  const x = valor(a), y = valor(b);
  if (typeof x === "number" && typeof y === "number") return x - y;
  return String(x).localeCompare(String(y), "pt");
}
const falha = (message: string, code = "PORTAL"): Resposta => ({ data: null, error: { code, message } });

type Filtro = (l: Linha) => boolean;
class Consulta implements PromiseLike<Resposta> {
  private filtros: Filtro[] = [];
  private iguais: Record<string, unknown> = {};
  private ordens: { campo: string; sobe: boolean; nulosPrimeiro: boolean }[] = [];
  private de = 0;
  private ate = Infinity;
  private um: "um" | "talvez" | null = null;
  private escrita: { tipo: "insert" | "update" | "upsert" | "delete"; dados: Linha } | null = null;
  constructor(private portal: Portal, private tabela: string) {}

  select() { return this; }
  insert(dados: Linha) { this.escrita = { tipo: "insert", dados }; return this; }
  update(dados: Linha) { this.escrita = { tipo: "update", dados }; return this; }
  upsert(dados: Linha) { this.escrita = { tipo: "upsert", dados }; return this; }
  delete() { this.escrita = { tipo: "delete", dados: {} }; return this; }
  eq(c: string, v: unknown) { this.iguais[c] = v; return this.junta((l) => l[c] === v); }
  neq(c: string, v: unknown) { return this.junta((l) => l[c] != null && l[c] !== v); }
  in(c: string, vs: readonly unknown[]) { const s = new Set(vs); return this.junta((l) => s.has(l[c])); }
  is(c: string, v: unknown) { if (v === null) this.iguais[c] = null; return this.junta((l) => (v === null ? l[c] == null : l[c] === v)); }
  not(c: string, op: string, v: unknown) {
    if (op !== "is" || v !== null) throw new Error(`O portal não sabe ler «not ${op}».`);
    return this.junta((l) => l[c] != null);
  }
  gte(c: string, v: unknown) { return this.junta((l) => l[c] != null && comparar(l[c], v) >= 0); }
  gt(c: string, v: unknown) { return this.junta((l) => l[c] != null && comparar(l[c], v) > 0); }
  lte(c: string, v: unknown) { return this.junta((l) => l[c] != null && comparar(l[c], v) <= 0); }
  lt(c: string, v: unknown) { return this.junta((l) => l[c] != null && comparar(l[c], v) < 0); }
  /** «a.gte.1,b.is.null,estado.in.(x,y)»: basta uma das condições. */
  or(texto: string) {
    const partes = (texto.match(/[^,(]+(?:\([^)]*\))?/g) ?? []).map((p) => {
      const m = /^([a-z_]+)\.(eq|neq|gte|gt|lte|lt|is|in)\.(.*)$/s.exec(p.trim());
      if (!m) throw new Error(`O portal não sabe ler «${p}».`);
      const [, c, op, bruto] = m as unknown as [string, string, string, string], v = bruto.replace(/^"(.*)"$/s, "$1");
      const so = new Consulta(this.portal, this.tabela);
      if (op === "in") so.in(c, v.replace(/^\(|\)$/g, "").split(",").map((x) => x.replace(/^"|"$/g, "")));
      else if (op === "is") so.is(c, v === "null" ? null : v === "true");
      else (so as unknown as Record<string, (a: string, b: string) => unknown>)[op]!(c, v);
      return (l: Linha) => so.filtros.every((f) => f(l));
    });
    return this.junta((l) => partes.some((f) => f(l)));
  }
  order(campo: string, o: { ascending?: boolean; nullsFirst?: boolean } = {}) {
    const sobe = o.ascending ?? true;
    this.ordens.push({ campo, sobe, nulosPrimeiro: o.nullsFirst ?? !sobe });
    return this;
  }
  limit(n: number) { this.ate = Math.min(this.ate, this.de + n - 1); return this; }
  range(de: number, ate: number) { this.de = de; this.ate = ate; return this; }
  single() { this.um = "um"; return this; }
  maybeSingle() { this.um = "talvez"; return this; }
  private junta(f: Filtro) { this.filtros.push(f); return this; }

  then<A = Resposta, B = never>(ok?: ((r: Resposta) => A | PromiseLike<A>) | null, nok?: ((e: unknown) => B | PromiseLike<B>) | null): PromiseLike<A | B> {
    return (this.escrita ? this.gravar() : this.ler()).then(ok, nok);
  }

  private async ler(): Promise<Resposta> {
    if (this.tabela === "bmg_beta_plantas") {
      const r = await this.portal.planta(this.iguais.edificio_id);
      return r.error ? r : { data: this.um ? r.data : r.data ? [r.data] : [], error: null };
    }
    // os ficheiros do levantamento ficam num espaço privado que só a equipa abre
    if (this.tabela === "bmg_beta_levantamentos") return { data: this.um ? null : [], error: null, count: 0 };
    if (this.tabela === "bmg_beta_definicoes") {
      const r = await this.portal.ler();
      if (r.error) return r;
      const d = r.data as Instantaneo;
      return "como_pagar" in d ? { data: { como_pagar: d.como_pagar ?? null }, error: null } : falha("O portal ainda não mostra como se paga.");
    }
    const nome = TABELAS[this.tabela];
    if (!nome) return falha(`O portal não mostra «${this.tabela}».`);
    const r = await this.portal.ler();
    if (r.error) return r;
    let linhas = ((r.data as Instantaneo)[nome] as Linha[]).filter((l) => this.filtros.every((f) => f(l)));
    if (this.ordens.length) linhas = [...linhas].sort((a, b) => {
      for (const o of this.ordens) {
        const x = a[o.campo], y = b[o.campo];
        if (x == null && y == null) continue;
        if (x == null || y == null) return (x == null) === o.nulosPrimeiro ? -1 : 1;
        const d = comparar(x, y);
        if (d) return o.sobe ? d : -d;
      }
      return 0;
    });
    const count = linhas.length;
    linhas = linhas.slice(this.de, this.ate + 1);
    if (!this.um) return { data: linhas, error: null, count };
    if (linhas.length > 1 || (this.um === "um" && !linhas.length)) return falha("Não se encontrou este registo.", "PGRST116");
    return { data: linhas[0] ?? null, error: null };
  }

  private gravar(): Promise<Resposta> {
    const { tipo, dados: d } = this.escrita!, i = this.iguais, p = this.portal;
    if (this.tabela === "bmg_beta_pedidos" && tipo === "insert") return p.agir("pedido", d);
    if (this.tabela === "bmg_beta_pedidos" && tipo === "update" && (d.estado === "aceite" || d.estado === "recusado"))
      return p.agir("responder", { pedido_id: i.id, aceitar: d.estado === "aceite", destino: d.destino, motivo: d.motivo_recusa, valor: i.valor_proposto ?? null });
    if (this.tabela === "bmg_beta_avaliacoes" && tipo === "upsert") return p.agir("avaliar", d);
    if (this.tabela === "bmg_beta_alteracoes_ativos" && tipo === "insert") return p.agir("alteracao", d);
    if (this.tabela === "bmg_beta_plantas" && tipo === "update") return p.agir("planta", { edificio_id: i.edificio_id, versao: i.versao, dados: d.dados });
    if (this.tabela === "bmg_beta_ativos" && tipo === "update" && "pos_x" in d) return p.agir("mover", { ativo_id: i.id, x: d.pos_x, z: d.pos_z });
    return Promise.resolve(falha("Isto só a BMG Services pode mudar."));
  }
}

/** O portal de um cliente, aberto com o código dele. */
export class Portal {
  private leitura: { em: number; dados: Promise<Resposta> } | null = null;
  constructor(readonly codigo: string, readonly rpc: Rpc, private agora: () => number = Date.now) {}

  /** Tudo o que é do cliente. Vários ecrãs a pedir ao mesmo tempo partilham a mesma leitura; uma que falhou não se guarda. */
  ler(): Promise<Resposta> {
    if (this.leitura && this.agora() - this.leitura.em < VALIDADE_MS) return this.leitura.dados;
    const nova = { em: this.agora(), dados: this.pedir() };
    this.leitura = nova;
    const larga = () => { if (this.leitura === nova) this.leitura = null; };
    void nova.dados.then((r) => { if (r.error) larga(); }, larga);
    return nova.dados;
  }
  esquecer() { this.leitura = null; }
  /** O que muda com quem abre: o cliente, ou um técnico de fora (ligacaoParceiro.ts). */
  protected async pedir(): Promise<Resposta> { return await this.rpc("bmg_beta_portal_ver", { p_codigo: this.codigo }); }
  async planta(edificio: unknown): Promise<Resposta> { return await this.rpc("bmg_beta_portal_planta", { p_codigo: this.codigo, p_edificio: edificio }); }

  async agir(acao: string, dados: Linha): Promise<Resposta> {
    try { return await this.rpc("bmg_beta_portal_agir", { p_codigo: this.codigo, p_acao: acao, p_dados: dados }); } finally { this.esquecer(); }
  }

  /** O levantamento que o possível cliente faz sozinho: ver o que falta mostrar, juntar imóveis, imagens e a lista, e entregar. */
  async levantamento(acao: string, dados: Linha = {}): Promise<Resposta> {
    try { return await this.rpc("bmg_beta_portal_levantamento", { p_codigo: this.codigo, p_acao: acao, p_dados: dados }); } finally { if (acao !== "ver") this.esquecer(); }
  }

  from(tabela: string) { return new Consulta(this, tabela); }

  async chamar(nome: string, a: Record<string, unknown> = {}): Promise<Resposta> {
    if (nome === "bmg_beta_percursos") { const r = await this.ler(); return r.error ? r : { data: (r.data as Instantaneo).percursos, error: null }; }
    if (nome === "bmg_beta_percurso_agir") return this.agir("percurso", { acao: a.p_acao, proposta: a.p_proposta, nome: a.p_nome, motivo: a.p_motivo });
    if (nome === "bmg_beta_objeto_registar") return this.agir("registar", { edificio_id: a.p_edificio, objeto: a.p_objeto, nome: a.p_nome, categoria: a.p_categoria, subcategoria: a.p_subcategoria });
    if (nome === "bmg_beta_fatura_avisar") { try { return await this.rpc(nome, { p_fatura: a.p_fatura, p_codigo: this.codigo }); } finally { this.esquecer(); } }
    // as medidas são contas da equipa; a pergunta vazia só serve para saber se a base já as tem
    if (nome === "bmg_beta_edificio_medidas") return { data: [], error: null };
    return falha(`O portal não faz «${nome}».`);
  }
}

// ---------------------------------------------------------------------------------------------------------------- qual está ligado
// Só a página da ligação (/bmg/meu) o liga, e desliga-o ao sair. As tabelas bmg_beta_* não estão nos tipos gerados da base.
let aberto: { portal: Portal; org: string } | null = null;
export const ligarPortal = (portal: Portal, org: string): void => { aberto = { portal, org }; };
export const desligarPortal = (portal: Portal): void => { if (aberto?.portal === portal) aberto = null; };
/** O portal aberto pela ligação do cliente, ou null quando é a equipa. */
export const portalAberto = (): Portal | null => aberto?.portal ?? null;
/** A empresa do portal aberto, ou null quando é a equipa a usar a aplicação. */
export const orgDoPortal = (): string | null => aberto?.org ?? null;

const base = supabase as any;
/** O que se pode chamar enquanto se vê como outra pessoa: só leituras. Uma função nova que não esteja aqui conta como gravação. */
export const LEITURAS: ReadonlySet<string> = new Set(["arquivo_procurar", "arquivo_resumo", "clientes_nomes", "edificio_medidas", "percursos", "pessoal", "sem_quem_va", "ponto_equipa", "ponto_meu", "tecnicos", "ver_como", "ver_como_lista", "parceiro_ver_como"].map((n) => `bmg_beta_${n}`));
const ESCRITAS = new Set<PropertyKey>(["insert", "update", "upsert", "delete"]);
/** A mesma tabela, sem deixar gravar. */
const soLer = (q: any): any => new Proxy(q, { get: (o, p) => (ESCRITAS.has(p) ? () => exigirQueSejaEu() : typeof o[p] === "function" ? o[p].bind(o) : o[p]) });
const recusa = (): Resposta | null => { try { exigirQueSejaEu(); return null; } catch (e) { return { data: null, error: { code: SO_A_VER, message: (e as Error).message } }; } };
export const dbBms: any = {
  from: (t: string) => (aberto ? aberto.portal.from(t) : vistaAberta() ? soLer(base.from(t)) : base.from(t)),
  rpc: (n: string, a?: Record<string, unknown>) => {
    if (aberto) return aberto.portal.chamar(n, a);
    const r = LEITURAS.has(n) ? null : recusa();
    return r ? Promise.resolve(r) : base.rpc(n, a);
  },
};
/** A base sem passar pelo portal: é com ela que a página da ligação se abre. */
export const abrirPortal = (codigo: string): Portal => new Portal(codigo, (n, a) => base.rpc(n, a));
