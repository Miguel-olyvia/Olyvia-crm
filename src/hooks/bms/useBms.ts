// BMLar Beta (16/12/2026): leituras e escritas das tabelas bmg_beta_* (migrações 20270166100000 e 20270166200000). A RLS decide quem lê e quem escreve:
// a BMG Services (gestao_fm, módulo bmg_crm) lê e escreve; as subempresas leem só os edifícios e os ativos de que são responsáveis.
// As tabelas ainda não estão nos tipos gerados da base: o cliente vai por `as any`, com os tipos de lib/bms/tipos.ts à saída.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { dbBms as db, orgDoPortal } from "@/lib/bms/ligacaoPortal";
import { SO_A_VER, exigirQueSejaEu } from "@/lib/verComo";
import { useCompany } from "@/contexts/CompanyContext";
import { useOrgContextoEstado } from "@/hooks/useOrgContexto";
import { toast } from "@/hooks/use-toast";
import type { Ativo, Cliente, Edificio, Negocio } from "@/lib/bms/tipos";

const CHAVE = "bms";

/** A empresa ativa; no portal do cliente (sem conta), a BMG Services da ligação. */
export const useOrgAtivaBms = (): string | null => { const daEquipa = useCompany().activeCompany?.id ?? null; return orgDoPortal() ?? daEquipa; };

/**
 * O que a empresa ativa vê. A RLS deixa ler tudo o que a pessoa pode ver em QUALQUER das suas empresas (um super admin é membro
 * das cinco); o ecrã mostra só o da empresa ativa: a mãe (gestao_fm) os seus clientes, edifícios e ativos; uma subempresa só os
 * ativos de que é responsável e os edifícios onde os tem.
 */
export function useEscopoBms(): { org: string | null; ehMae: boolean; pronto: boolean } {
  const org = useOrgAtivaBms(), noPortal = orgDoPortal() !== null;
  const { contexto, carregado } = useOrgContextoEstado(noPortal ? null : org);
  // o cliente vê o que a mãe vê dele: a base já só devolveu isso
  if (noPortal) return { org, ehMae: true, pronto: true };
  // Sem tipo de negócio (o contexto falhou ou ainda não chegou) não se decide o âmbito: tratar a mãe como subempresa mostraria
  // listas vazias e esconderia os botões sem aviso. As empresas Beta têm sempre tipo de negócio.
  return { org, ehMae: contexto.tipoNegocio === "gestao_fm", pronto: !!org && carregado && contexto.tipoNegocio !== null };
}

/** A tabela ainda não existe na base (a migração da operação, 20270168000000, por correr): lê-se como vazia. Outro erro qualquer sobe. */
const tabelaEmFalta = (e: unknown): boolean => ["42P01", "PGRST205"].includes((e as { code?: string } | null)?.code ?? "");

/**
 * Os ids dos edifícios onde a subempresa trabalha (secção 4.3): onde é responsável por pelo menos um ativo, ou onde tem
 * tarefas ou rotinas entregues (uma tarefa pode não ter ativo).
 */
async function edificiosDaSubempresa(org: string): Promise<string[]> {
  // As tarefas das rotinas ficam todas no edifício da rotina: basta ler as rotinas (poucas) e as tarefas SEM rotina (dos pedidos e
  // das avarias). Ler todas as tarefas bateria no limite de linhas com as rotinas diárias.
  const daTabela = async (tabela: string): Promise<{ edificio_id: string }[]> => {
    let q = db.from(tabela).select("edificio_id").eq("empresa_responsavel_id", org).is("deleted_at", null);
    if (tabela === "bmg_beta_tarefas") q = q.is("rotina_id", null);
    const { data, error } = await q.limit(5000);
    if (error) {
      if (tabela !== "bmg_beta_ativos" && tabelaEmFalta(error)) return [];
      throw error;
    }
    return (data ?? []) as { edificio_id: string }[];
  };
  const [ativos, tarefas, rotinas] = await Promise.all([daTabela("bmg_beta_ativos"), daTabela("bmg_beta_tarefas"), daTabela("bmg_beta_rotinas")]);
  return [...new Set([...ativos, ...tarefas, ...rotinas].map((l) => l.edificio_id))];
}

/** Mensagem curta para o utilizador a partir de um erro do PostgREST. */
export function mensagemErro(e: unknown): string {
  const m = (e as { message?: string; code?: string } | null) ?? null;
  if (m?.message && /^BMS\d{3}: /.test(m.message)) { const t = m.message.replace(/^BMS\d{3}: /, ""); return t.charAt(0).toUpperCase() + t.slice(1); }
  if (m?.code === SO_A_VER && m.message) return m.message;
  if (m?.code === "42501" || /row-level security/i.test(m?.message ?? "")) return "Sem permissão para fazer isto nesta empresa.";
  if (m?.code === "23505") return "Já existe um registo igual.";
  if (m?.code === "23514" || m?.code === "22P02") return "Há um campo com um valor que não é aceite.";
  if (["42P01", "42703", "42883", "PGRST202", "PGRST204", "PGRST205"].includes(m?.code ?? "")) return "Esta parte ainda não está ligada à base: falta correr o SQL que a acompanha.";
  if (/failed to fetch|networkerror|load failed/i.test(m?.message ?? "")) return "Parece que não há ligação à internet. É preciso tentar outra vez.";
  return m?.message ? `Erro: ${m.message}` : "Erro desconhecido.";
}

async function ler<T>(consulta: PromiseLike<{ data: T | null; error: unknown }>): Promise<T> {
  const { data, error } = await consulta;
  if (error) throw error;
  return data as T;
}

/** Aos grupos de 100, para os pedidos por id. */
const blocos = <T,>(l: readonly T[]): T[][] => Array.from({ length: Math.ceil(l.length / 100) }, (_, i) => l.slice(i * 100, i * 100 + 100));

/** Página a página: a base dá 1000 linhas de cada vez. */
async function todas<T>(pagina: (de: number, ate: number) => PromiseLike<{ data: T[] | null; error: unknown }>): Promise<T[]> {
  const l: T[] = [];
  for (let i = 0; ; i += 1000) {
    const p = await ler<T[]>(pagina(i, i + 999));
    l.push(...p);
    if (p.length < 1000) return l;
  }
}

// ---------- leituras ----------

export function useClientes() {
  const org = useOrgAtivaBms();
  return useQuery({
    queryKey: [CHAVE, org, "clientes"],
    enabled: !!org,
    queryFn: () =>
      todas<Cliente>((de, ate) => db.from("bmg_beta_clientes").select("*").eq("organization_id", org).is("deleted_at", null).order("nome").order("id").range(de, ate)),
  });
}

export function useCliente(id: string | undefined) {
  const org = useOrgAtivaBms();
  return useQuery({
    queryKey: [CHAVE, org, "cliente", id],
    enabled: !!org && !!id,
    queryFn: () =>
      ler<Cliente | null>(db.from("bmg_beta_clientes").select("*").eq("id", id).eq("organization_id", org).is("deleted_at", null).maybeSingle()),
  });
}

/** Os edifícios de um cliente; sem cliente, todos os que a empresa ativa pode ver. */
export function useEdificios(clienteId?: string) {
  const { org, ehMae, pronto } = useEscopoBms();
  return useQuery({
    queryKey: [CHAVE, org, ehMae, "edificios", clienteId ?? "todos"],
    enabled: pronto,
    queryFn: async () => {
      let q = db.from("bmg_beta_edificios").select("*").is("deleted_at", null).order("nome");
      if (ehMae) q = q.eq("organization_id", org);
      else {
        const ids = await edificiosDaSubempresa(org!);
        if (ids.length === 0) return [] as Edificio[];
        // aos poucos: centenas de ids não cabem no endereço de um pedido
        const partes = await Promise.all(blocos(ids).map((b) => { const p = db.from("bmg_beta_edificios").select("*").is("deleted_at", null).in("id", b); return ler<Edificio[]>(clienteId ? p.eq("cliente_id", clienteId) : p); }));
        return partes.flat().sort((a, b) => a.nome.localeCompare(b.nome, "pt"));
      }
      if (clienteId) q = q.eq("cliente_id", clienteId);
      return todas<Edificio>((de, ate) => q.order("id").range(de, ate));
    },
  });
}

export function useEdificio(id: string | undefined) {
  const { org, ehMae, pronto } = useEscopoBms();
  return useQuery({
    queryKey: [CHAVE, org, ehMae, "edificio", id],
    enabled: pronto && !!id,
    queryFn: async () => {
      if (!ehMae && !(await edificiosDaSubempresa(org!)).includes(id!)) return null;
      let q = db.from("bmg_beta_edificios").select("*").eq("id", id).is("deleted_at", null);
      if (ehMae) q = q.eq("organization_id", org);
      return ler<Edificio | null>(q.maybeSingle());
    },
  });
}

/** Contagem de ativos por edifício (para as listas). */
export function useContagemAtivos(edificioIds: string[]) {
  const { org, ehMae, pronto } = useEscopoBms();
  return useQuery({
    queryKey: [CHAVE, org, ehMae, "contagem-ativos", [...edificioIds].sort().join(",")],
    enabled: pronto && edificioIds.length > 0,
    queryFn: async () => {
      // página a página (a base dá 1000 linhas de cada vez), e aos poucos: centenas de ids não cabem no endereço de um pedido
      const linhas = (await Promise.all(blocos(edificioIds).map((b) => todas<{ edificio_id: string; estado: string }>((de, ate) =>
        db.from("bmg_beta_ativos").select("edificio_id, estado").in("edificio_id", b).is("deleted_at", null)
          .eq(ehMae ? "organization_id" : "empresa_responsavel_id", org).order("id").range(de, ate))))).flat();
      const mapa = new Map<string, { total: number; comProblema: number }>();
      for (const l of linhas) {
        const c = mapa.get(l.edificio_id) ?? { total: 0, comProblema: 0 };
        c.total += 1;
        if (l.estado !== "ok") c.comProblema += 1;
        mapa.set(l.edificio_id, c);
      }
      return mapa;
    },
  });
}

export function useAtivos(edificioId: string | undefined) {
  const { org, ehMae, pronto } = useEscopoBms();
  return useQuery({
    queryKey: [CHAVE, org, ehMae, "ativos", edificioId],
    enabled: pronto && !!edificioId,
    queryFn: () =>
      ler<Ativo[]>(
        db.from("bmg_beta_ativos").select("*").eq("edificio_id", edificioId).is("deleted_at", null)
          .eq(ehMae ? "organization_id" : "empresa_responsavel_id", org)
          .order("piso", { nullsFirst: true }).order("codigo"),
      ),
  });
}

export function useNegocios(clienteId?: string, opcoes: { refazerMs?: number } = {}) {
  const org = useOrgAtivaBms();
  return useQuery({
    queryKey: [CHAVE, org, "negocios", clienteId ?? "todos"],
    enabled: !!org,
    refetchInterval: opcoes.refazerMs ?? false,
    queryFn: () => {
      return todas<Negocio>((de, ate) => {
        const q = db.from("bmg_beta_negocios").select("*").eq("organization_id", org).is("deleted_at", null);
        return (clienteId ? q.eq("cliente_id", clienteId) : q).order("updated_at", { ascending: false }).order("id").range(de, ate);
      });
    },
  });
}

export interface EmpresaGrupo {
  id: string;
  nome: string;
  tipoNegocio: string | null;
}

/** As subempresas da empresa ativa (as filhas na hierarquia), com o tipo de negócio. Numa subempresa: só ela própria. */
export function useSubempresas() {
  const { activeCompany, companies } = useCompany();
  const org = activeCompany?.id ?? null;
  const filhas = companies.filter((c) => c.parent_id === org);
  const ids = filhas.length > 0 ? filhas.map((c) => c.id) : org ? [org] : [];
  return useQuery({
    queryKey: [CHAVE, org, "subempresas", ids.join(",")],
    enabled: !!org,
    queryFn: async (): Promise<EmpresaGrupo[]> => {
      const perfis = await ler<{ organization_id: string; tipo_negocio: string | null }[]>(
        db.from("org_perfil").select("organization_id, tipo_negocio").in("organization_id", ids),
      );
      const tipo = new Map(perfis.map((p) => [p.organization_id, p.tipo_negocio]));
      const nomes = new Map(companies.map((c) => [c.id, c.name]));
      // A BMInvest («holding») está dentro da BMG Services mas não presta serviços: não se escolhe para rotinas, equipamentos nem técnicos.
      return ids.filter((id) => id === org || tipo.get(id) !== "holding").map((id) => ({ id, nome: nomes.get(id) ?? "Empresa", tipoNegocio: tipo.get(id) ?? null }));
    },
  });
}

export interface PessoaTecnico {
  id: string;
  organization_id: string;
  nome_completo: string;
  cargo: string | null;
  email_trabalho: string | null;
  telefone_trabalho: string | null;
  local_trabalho: string | null;
}

/** As pessoas ativas de um conjunto de empresas (RH): os técnicos das subempresas. A RLS de `pessoas` decide o que se vê. */
export function usePessoasDe(orgIds: string[]) {
  const org = useOrgAtivaBms();
  return useQuery({
    queryKey: [CHAVE, org, "pessoas", [...orgIds].sort().join(",")],
    enabled: orgIds.length > 0,
    queryFn: () =>
      ler<PessoaTecnico[]>(
        db
          .from("pessoas")
          .select("id, organization_id, nome_completo, cargo, email_trabalho, telefone_trabalho, local_trabalho")
          .in("organization_id", orgIds)
          .is("deleted_at", null)
          .eq("estado_registo", "activo")
          .order("nome_completo")
          .limit(1000),
      ),
  });
}

// ---------- escritas ----------

function useGravar<V, R>(fazer: (v: V, org: string) => Promise<R>, ok: string | null | ((r: R, v: V) => string | null)) {
  const qc = useQueryClient();
  const org = useOrgAtivaBms();
  return useMutation<R, unknown, V>({
    mutationFn: async (v) => {
      exigirQueSejaEu();
      if (!org) throw new Error("Sem empresa ativa.");
      return fazer(v, org);
    },
    onSuccess: async (r, v) => {
      await qc.invalidateQueries({ queryKey: [CHAVE, org] });
      const diz = typeof ok === "function" ? ok(r, v) : ok;
      if (diz) toast({ title: diz });
    },
    onError: (e) => {
      toast({ title: "Não foi possível gravar", description: mensagemErro(e), variant: "destructive" });
    },
  });
}

type SemSistema<T> = Omit<T, "id" | "organization_id" | "created_at" | "updated_at">;

export function useGravarCliente() {
  return useGravar<{ id?: string; dados: Partial<SemSistema<Cliente>> }, Cliente>(async ({ id, dados }, org) => {
    const q = id
      ? db.from("bmg_beta_clientes").update(dados).eq("id", id).select("*").single()
      : db.from("bmg_beta_clientes").insert({ ...dados, organization_id: org }).select("*").single();
    return ler<Cliente>(q);
  }, (_r, v) => (v.id ? "Cliente atualizado" : "Cliente criado"));
}

export function useGravarEdificio() {
  return useGravar<{ id?: string; dados: Partial<SemSistema<Edificio>> }, Edificio>(async ({ id, dados }, org) => {
    const q = id
      ? db.from("bmg_beta_edificios").update(dados).eq("id", id).select("*").single()
      : db.from("bmg_beta_edificios").insert({ ...dados, organization_id: org }).select("*").single();
    return ler<Edificio>(q);
  }, (_r, v) => (v.id ? "Edifício atualizado" : "Edifício criado"));
}

export function useGravarAtivo() {
  return useGravar<{ id?: string; dados: Partial<SemSistema<Ativo>> }, Ativo>(async ({ id, dados }, org) => {
    const q = id
      ? db.from("bmg_beta_ativos").update(dados).eq("id", id).select("*").single()
      : db.from("bmg_beta_ativos").insert({ ...dados, organization_id: org }).select("*").single();
    return ler<Ativo>(q);
  }, (r, v) => (v.id ? "Ativo atualizado" : `Ativo ${r.codigo ?? ""} criado`.trim()));
}

/** Tira um ativo da lista (fica na base com deleted_at). */
export function useRetirarAtivo() {
  return useGravar<{ id: string }, void>(async ({ id }) => {
    await ler(db.from("bmg_beta_ativos").update({ deleted_at: new Date().toISOString() }).eq("id", id).select("id").single());
  }, "Ativo retirado");
}

export function useGravarNegocio() {
  return useGravar<{ id?: string; dados: Partial<SemSistema<Negocio>>; /** O ecrã já mostra o que mudou: sem aviso. */ calado?: boolean }, Negocio>(async ({ id, dados }, org) => {
    const q = id
      ? db.from("bmg_beta_negocios").update(dados).eq("id", id).select("*").single()
      : db.from("bmg_beta_negocios").insert({ ...dados, organization_id: org }).select("*").single();
    return ler<Negocio>(q);
  }, (_r, v) => (v.calado ? null : v.id ? "Negócio atualizado" : "Negócio criado"));
}
