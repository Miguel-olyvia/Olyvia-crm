// Os fornecedores e subcontratados, do lado da BMG Services (23/12/2026, migração 20270170800000). Sem o SQL, `semSql` vem a verdadeiro.
import { useQuery } from "@tanstack/react-query";
import { mudarPrimeiro } from "@/components/bms/fornecedores/areasFornecedor";
import { lerOficios, lerPreco, type Fornecedor, type FormServico, type FormTecnico, type LigacaoFornecedor, type ServicoFornecedor, type TecnicoFornecedor } from "@/components/bms/fornecedores/regrasFornecedores";
import { faltaSqlDoPercurso } from "@/components/bms/percurso/regrasPercurso";
import { useEscopoBms } from "@/hooks/bms/useBms";
import { CHAVE_BMS, dbBms, lerBms, useEscreverBms } from "@/hooks/bms/useOperacao";

export interface Fornecedores { semSql: boolean; /** Falta o «BMG 27»: ainda não há especialidades. */ semAreas: boolean; fornecedores: Fornecedor[]; servicos: ServicoFornecedor[]; tecnicos: TecnicoFornecedor[]; ligacoes: LigacaoFornecedor[] }
const COLUNAS = "id, organization_id, nome, tipo, nif, contacto_nome, email, telefone, zona, notas, created_at", COLUNAS_AREAS = `${COLUNAS}, descricao, areas, primeira_escolha, empresas, ultimo_movimento_em, movimentos`;
const SEM_AREAS = { descricao: null, areas: [], primeira_escolha: [], empresas: [], ultimo_movimento_em: null, movimentos: {} };
const VAZIO: Omit<Fornecedores, "semSql"> = { semAreas: false, fornecedores: [], servicos: [], tecnicos: [], ligacoes: [] };

export function useFornecedores(opcoes: { ativo?: boolean; refazerMs?: number } = {}) {
  const { org, ehMae, pronto } = useEscopoBms();
  return useQuery({
    queryKey: [CHAVE_BMS, org, "fornecedores"],
    enabled: pronto && ehMae && (opcoes.ativo ?? true),
    refetchInterval: opcoes.refazerMs,
    queryFn: async (): Promise<Fornecedores> => {
      const de = (t: string, c: string) => dbBms.from(`bmg_beta_fornecedor${t}`).select(c).eq("organization_id", org);
      try {
        const ler = (c: string) => lerBms<Fornecedor[]>(de("es", c).is("deleted_at", null).order("nome").limit(1000));
        let semAreas = false;
        const [fornecedores, servicos, tecnicos, ligacoes] = await Promise.all([
          // sem as colunas novas, a lista continua a abrir com o que havia
          ler(COLUNAS_AREAS).catch(async (e) => { if ((e as { code?: string } | null)?.code !== "42703") throw e; semAreas = true; return (await ler(COLUNAS)).map((f) => ({ ...f, ...SEM_AREAS })); }),
          lerBms<ServicoFornecedor[]>(de("_servicos", "id, fornecedor_id, servico, nome, preco, unidade, estado, motivo, updated_at").is("deleted_at", null).order("created_at").limit(5000)),
          lerBms<TecnicoFornecedor[]>(de("_tecnicos", "id, fornecedor_id, pessoa_id, nome, telefone, email, servico, oficios, zona, estado, motivo").order("nome").limit(5000)),
          lerBms<LigacaoFornecedor[]>(de("_ligacoes", "id, fornecedor_id, tecnico_id, ate, ultima_visita_em, created_at").is("revogada_em", null).gt("ate", new Date().toISOString()).limit(5000)),
        ]);
        const vivos = new Set(fornecedores.map((f) => f.id)), so = <T extends { fornecedor_id?: string }>(l: T[]) => l.filter((x) => vivos.has(x.fornecedor_id!));
        const porTecnico = new Map(ligacoes.filter((l) => l.tecnico_id).map((l) => [l.tecnico_id!, l]));
        return { semSql: false, semAreas, fornecedores, servicos: so(servicos), ligacoes: so(ligacoes), tecnicos: so(tecnicos).map((t) => ({ ...t, ligacao: porTecnico.get(t.id) ?? null })) };
      } catch (e) {
        if (faltaSqlDoPercurso(e)) return { semSql: true, ...VAZIO };
        throw e;
      }
    },
  });
}

export type DadosFornecedor = Pick<Fornecedor, "nome" | "tipo" | "nif" | "contacto_nome" | "email" | "telefone" | "zona" | "notas"> & Partial<Pick<Fornecedor, "descricao" | "areas" | "primeira_escolha" | "empresas">>;
export const useGravarFornecedor = () => useEscreverBms<{ id: string | null; dados: DadosFornecedor }, string>(async ({ id, dados }, org) => {
  const q = id ? dbBms.from("bmg_beta_fornecedores").update(dados).eq("id", id) : dbBms.from("bmg_beta_fornecedores").insert({ ...dados, organization_id: org });
  return (await lerBms<{ id: string }>(q.select("id").single())).id;
}, "Fornecedor gravado");
/** Quem se chama primeiro numa área. Só há um: o que lá estava deixa de o ser. */
export const usePrimeiraEscolha = () => useEscreverBms<{ id: string; nome: string; area: string; nomeArea: string; sim: boolean }, unknown>(async ({ id, area, sim }, org) => {
  const l = await lerBms<Pick<Fornecedor, "id" | "primeira_escolha">[]>(dbBms.from("bmg_beta_fornecedores").select("id, primeira_escolha").eq("organization_id", org).is("deleted_at", null).limit(1000));
  for (const m of mudarPrimeiro(l, id, area, sim)) await lerBms(dbBms.from("bmg_beta_fornecedores").update({ primeira_escolha: m.primeira_escolha }).eq("id", m.id).select("id").single());
}, (_r, v) => (v.sim ? `${v.nome} é quem se chama primeiro em ${v.nomeArea}` : `${v.nomeArea} ficou sem 1.ª escolha`));
export const useApagarFornecedor = () => useEscreverBms<string, unknown>((id) => lerBms(dbBms.from("bmg_beta_fornecedores").update({ deleted_at: new Date().toISOString() }).eq("id", id).select("id").single()), "Fornecedor apagado");

/** O que a equipa escreve já fica aceite. */
export const useGravarServico = () => useEscreverBms<{ id: string | null; fornecedor: string; form: FormServico }, unknown>(({ id, fornecedor, form: f }, org) => {
  const dados = { servico: f.servico, nome: f.nome.trim(), preco: lerPreco(f.preco) ?? null, unidade: f.unidade, estado: "aceite", motivo: null };
  return lerBms((id ? dbBms.from("bmg_beta_fornecedor_servicos").update(dados).eq("id", id) : dbBms.from("bmg_beta_fornecedor_servicos").insert({ ...dados, organization_id: org, fornecedor_id: fornecedor })).select("id").single());
}, "Serviço gravado");
export const useDecidirServico = () => useEscreverBms<{ id: string; visto: string | undefined; aceitar: boolean; motivo: string | null }, unknown>(
  // só se decide o que se viu e ainda está à espera: se o fornecedor mudou o preço, o tirou, ou outra pessoa já respondeu, diz-se
  async ({ id, visto, aceitar, motivo }) => {
    let q = dbBms.from("bmg_beta_fornecedor_servicos").update({ estado: aceitar ? "aceite" : "recusado", motivo }).eq("id", id).eq("estado", "proposto").is("deleted_at", null);
    if (visto) q = q.eq("updated_at", visto);
    const l = await lerBms<{ id: string }[]>(q.select("id"));
    if (!l.length) throw new Error("BMS705: este serviço mudou entretanto: o fornecedor alterou-o ou tirou-o, ou alguém já o decidiu. Vê como está agora.");
  },
  (_r, v) => (v.aceitar ? "Serviço aceite" : "Serviço não aceite. O fornecedor vê o motivo"),
);
export const useTirarServico = () => useEscreverBms<string, unknown>((id) => lerBms(dbBms.from("bmg_beta_fornecedor_servicos").update({ deleted_at: new Date().toISOString() }).eq("id", id).select("id").single()), "Serviço retirado");

export const dadosDoTecnico = (f: FormTecnico, id: string | null) => ({ id, nome: f.nome.trim(), telefone: f.telefone.trim(), email: f.email.trim(), servico: f.servico, oficios: lerOficios(f.oficios), zona: f.zona.trim() });
export const useJuntarTecnico = () => useEscreverBms<{ id: string | null; fornecedor: string; form: FormTecnico }, string>(({ id, fornecedor, form }) => lerBms<string>(dbBms.rpc("bmg_beta_parceiro_tecnico_juntar", { p_fornecedor: fornecedor, p_dados: dadosDoTecnico(form, id) })), "Técnico gravado");
export const useDecidirTecnico = () => useEscreverBms<{ id: string; nome: string; aceitar: boolean; motivo: string | null }, string | null>(
  ({ id, aceitar, motivo }) => lerBms<string | null>(dbBms.rpc("bmg_beta_parceiro_tecnico_decidir", { p_tecnico: id, p_aceitar: aceitar, p_motivo: motivo })),
  (_r, v) => (v.aceitar ? `${v.nome} já pode receber serviços` : "Técnico não aceite. O fornecedor vê o motivo"),
);
export const useRetirarTecnico = () => useEscreverBms<{ id: string; motivo: string | null }, number>(({ id, motivo }) => lerBms<number>(dbBms.rpc("bmg_beta_parceiro_tecnico_retirar", { p_tecnico: id, p_motivo: motivo })),
  (n) => (n ? `Técnico retirado. ${n === 1 ? "Um serviço ficou" : `${n} serviços ficaram`} sem técnico` : "Técnico retirado"));
export const useCriarLigacaoParceiro = () => useEscreverBms<{ fornecedor: string; tecnico: string | null }, string>(({ fornecedor, tecnico }) => lerBms<string>(dbBms.rpc("bmg_beta_parceiro_link", { p_fornecedor: fornecedor, p_tecnico: tecnico })), null);
export const useDesligarParceiro = () => useEscreverBms<{ fornecedor: string; tecnico: string | null }, boolean>(({ fornecedor, tecnico }) => lerBms<boolean>(dbBms.rpc("bmg_beta_parceiro_desligar", { p_fornecedor: fornecedor, p_tecnico: tecnico })), (_r, v) => (v.tecnico ? "A ligação deixou de abrir" : "O portal e as agendas dos técnicos deixaram de abrir"));
