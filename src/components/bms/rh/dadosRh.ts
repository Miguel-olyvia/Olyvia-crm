// O acesso às tabelas dos processos do RH (SQL «BMG 46»). Uma leitura diz sempre em que estado ficou: sem acesso, sem o SQL, com erro
// ou pronta. Nunca uma lista vazia no lugar de uma falha. A base é que decide quem pode ler e escrever.
import { useCallback } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCompany } from "@/contexts/CompanyContext";
import { supabase } from "@/integrations/supabase/client";
import { hrFrom, hrRpc, isPermissionError } from "@/lib/hr/hrDb";
import { captureFlowError } from "@/lib/observability/captureFlowError";
import { semTabela } from "./useNotasDeSaida";

export const CHAVE_RH = "rh-processos";
export type EstadoLeitura = "a_carregar" | "sem_acesso" | "sem_sql" | "erro" | "pronto";
export interface Leitura<T> { estado: EstadoLeitura; dados: T[]; reler: () => void }

const semFuncao = (erro: unknown): boolean => ["42883", "PGRST202"].includes(String((erro as { code?: unknown } | null)?.code ?? ""));
class Paragem extends Error {
  constructor(readonly motivo: "sem_acesso" | "sem_sql") { super(motivo); }
}

// O tipo do construtor de consultas do hrFrom é solto de propósito (as tabelas não estão nos tipos gerados).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Consulta = any;
const PAGINA = 1000;

/** Lê todas as linhas (a API corta nas 1000, em silêncio). `id` desempata, para nenhuma se repetir nem faltar. */
export async function lerTudo<T>(tabela: string, colunas: string, filtro: (q: Consulta) => Consulta, porId = true): Promise<T[]> {
  const tudo: T[] = [];
  for (let de = 0; ; de += PAGINA) {
    const q = filtro(hrFrom(tabela).select(colunas));
    const { data, error } = await (porId ? q.order("id", { ascending: true }) : q).range(de, de + PAGINA - 1);
    if (error) throw semTabela(error) ? new Paragem("sem_sql") : isPermissionError(error) ? new Paragem("sem_acesso") : error;
    tudo.push(...((data ?? []) as T[]));
    if ((data ?? []).length < PAGINA) return tudo;
  }
}

export function useLeitura<T>(chave: readonly unknown[], ler: (org: string) => Promise<T[]>, ligada = true): Leitura<T> {
  const org = useCompany().activeCompany?.id;
  const q = useQuery({
    queryKey: [CHAVE_RH, org, ...chave],
    enabled: Boolean(org) && ligada,
    retry: (n, e) => !(e instanceof Paragem) && n < 1,
    queryFn: () => ler(org as string),
  });
  const estado: EstadoLeitura = !ligada ? "sem_acesso" : q.data ? "pronto" : q.error instanceof Paragem ? q.error.motivo : q.isError ? "erro" : "a_carregar";
  return { estado, dados: q.data ?? (VAZIO as T[]), reler: () => void q.refetch() };
}
const VAZIO: unknown[] = [];

/** As linhas de uma pessoa numa das tabelas dos processos (sem as que foram retiradas). */
export function useDaPessoa<T>(tabela: string, colunas: string, pessoaId: string, ordem: string, crescente = false, ligada = true): Leitura<T> {
  return useLeitura<T>([tabela, pessoaId], (org) => lerTudo<T>(tabela, colunas, (q) => q.eq("organization_id", org).eq("pessoa_id", pessoaId).is("deleted_at", null).order(ordem, { ascending: crescente })), ligada);
}
/** As linhas da empresa inteira. */
export function useDaEmpresa<T>(tabela: string, colunas: string, filtro: (q: Consulta) => Consulta = (q) => q, chave: readonly unknown[] = [], ligada = true): Leitura<T> {
  return useLeitura<T>([tabela, "empresa", ...chave], (org) => lerTudo<T>(tabela, colunas, (q) => filtro(q.eq("organization_id", org))), ligada);
}

const TEXTO_ERRO: Record<string, string> = {
  contrato_sem_vigor: "Este contrato já não está em vigor.",
  saida_ja_registada: "A saída deste contrato já está registada.",
  saida_incompleta: "Falta escrever o motivo ou uma das datas.",
  saida_datas: "O último dia não pode ser antes do início do contrato nem antes da comunicação.",
  saida_ja_fechada: "Esta saída já ficou fechada. Para a pessoa voltar, crie um contrato novo.",
  HRV14: "Ainda há equipamento por devolver.",
};
/** O que se diz a quem está a usar. Os defeitos vão para o registo. */
export function textoDoErro(erro: unknown): string {
  const e = erro as { code?: string; message?: string } | null;
  const chave = Object.keys(TEXTO_ERRO).find((k) => e?.message?.includes(k) || e?.code === k);
  if (chave) return TEXTO_ERRO[chave];
  if (semTabela(erro) || semFuncao(erro)) return "Falta correr o SQL «BMG 46» nesta base de dados.";
  if (isPermissionError(erro)) return "A sua conta não tem permissão para isto.";
  if (e?.code === "23505") return "Isto já existe. Atualize a página.";
  if (e?.code === "23514" || e?.code === "22P02") return "Há um campo com um valor que não é aceite. Reveja-o.";
  captureFlowError(erro, "rh-processos");
  return "Não ficou gravado. Tente outra vez.";
}

export type Gravado = { erro: string | null; id?: string };

/** As escritas. Devolvem o texto do erro, ou `null` quando correu bem, e refazem as leituras dos processos. */
export function useAcoesRh() {
  const org = useCompany().activeCompany?.id;
  const cliente = useQueryClient();
  const refazer = useCallback(() => cliente.invalidateQueries({ queryKey: [CHAVE_RH, org] }), [cliente, org]);

  const correr = useCallback(async (faz: () => Promise<{ data?: unknown; error: unknown }>): Promise<Gravado> => {
    try {
      const { data, error } = await faz();
      if (error) return { erro: textoDoErro(error) };
      await refazer();
      return { erro: null, id: (data as { id?: string } | null)?.id ?? (typeof data === "string" ? data : undefined) };
    } catch (e) {
      return { erro: textoDoErro(e) };
    }
  }, [refazer]);

  const criar = useCallback((tabela: string, linha: Record<string, unknown>) =>
    correr(() => hrFrom(tabela).insert({ ...linha, organization_id: org }).select("id").single()), [correr, org]);

  /** Uma escrita que não mudou nenhuma linha é uma recusa da base, não um sucesso. */
  const mudar = useCallback((tabela: string, id: string, patch: Record<string, unknown>, coluna = "id") => correr(async () => {
    const r = await hrFrom(tabela).update(patch, { count: "exact" }).eq(coluna, id).eq("organization_id", org);
    return { error: r.error ?? (r.count === 0 ? { code: "42501", message: "insufficient_privilege" } : null) };
  }), [correr, org]);

  const retirar = useCallback((tabela: string, id: string) => mudar(tabela, id, { deleted_at: new Date().toISOString() }), [mudar]);
  const apagarModelo = useCallback((tabela: "hr_kits_equipamento" | "hr_tarefas_modelos", id: string) => correr(async () => {
    const r = await hrFrom(tabela).delete({ count: "exact" }).eq("id", id).eq("organization_id", org);
    return { error: r.error ?? (r.count === 0 ? { code: "42501", message: "insufficient_privilege" } : null) };
  }), [correr, org]);
  const chamar = useCallback((funcao: string, args: Record<string, unknown>) => correr(async () => hrRpc(funcao, args)), [correr]);

  return { org, criar, mudar, retirar, apagarModelo, chamar, refazer };
}

// ------------------------------------------------------------------------------------------------------------------ ficheiros
export type AreaFicheiro = "documento" | "medicina" | "formacao" | "acidente" | "ocorrencia" | "saida" | "baixa";
export interface FicheiroRh { id: string; area: AreaFicheiro; ref_id: string | null; nome: string; caminho: string; mime: string; tamanho: number; created_at: string }
export const COLUNAS_FICHEIRO = "id, area, ref_id, nome, caminho, mime, tamanho, created_at";
const BALDE = "hr-processos";
const EXTENSAO: Record<string, string> = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png" };
export const ACEITA_FICHEIROS = Object.keys(EXTENSAO).join(",");

/** `null` = serve. */
export function recusaDoFicheiro(f: { type: string; size: number }): string | null {
  if (!EXTENSAO[f.type]) return "Escolha um PDF, um JPG ou um PNG.";
  if (f.size === 0) return "Esse ficheiro está vazio.";
  return f.size > 10 * 1024 * 1024 ? "Esse ficheiro passa dos 10 MB." : null;
}

export function useFicheirosRh(pessoaId: string) {
  const { org, criar, retirar } = useAcoesRh();
  const juntar = useCallback(async (area: AreaFicheiro, refId: string | null, f: File): Promise<Gravado> => {
    const recusa = recusaDoFicheiro(f);
    if (recusa) return { erro: recusa };
    if (!org) return { erro: "Escolha primeiro a empresa." };
    const caminho = `${org}/${pessoaId}/${area}/${crypto.randomUUID()}.${EXTENSAO[f.type]}`;
    const { error } = await supabase.storage.from(BALDE).upload(caminho, f, { contentType: f.type });
    if (error) {
      captureFlowError(error, "rh-ficheiro-subir");
      return { erro: "O ficheiro não subiu. Confirme a ligação e se a sua conta tem permissão." };
    }
    return criar("pessoas_ficheiros_rh", { pessoa_id: pessoaId, area, ref_id: refId, nome: f.name.slice(0, 200), caminho, mime: f.type, tamanho: f.size });
  }, [criar, org, pessoaId]);

  /** Abre num separador novo. A janela abre-se já, no toque, para o browser não a bloquear. */
  const abrir = useCallback(async (caminho: string): Promise<string | null> => {
    const w = window.open("", "_blank");
    if (w) w.opener = null;
    const { data, error } = await supabase.storage.from(BALDE).createSignedUrl(caminho, 60);
    if (error || !data?.signedUrl) {
      w?.close();
      return "Não foi possível abrir o ficheiro. Confirme se a sua conta o pode ver.";
    }
    if (w) w.location.href = data.signedUrl;
    else window.location.assign(data.signedUrl);
    return null;
  }, []);
  return { juntar, abrir, retirar: useCallback((id: string) => retirar("pessoas_ficheiros_rh", id), [retirar]) };
}

// --------------------------------------------------------------------------------------------------------------- configuração
export interface ConfigRh {
  organization_id: string; avisos_desligados: string[]; emails_ativos: boolean; emails_para: string[]; contactos: Record<string, string>;
  mapa_dia: number; alteracoes_dia: number; ferias_automaticas: boolean; ferias_dias: number; formacao_horas: number;
  salario_minimo: number | null; compensacao_dias_ano: number | null; docs_por_local: Record<string, string[]>; docs_por_cargo: Record<string, string[]>;
  /** O que falhou na última volta (escreve o servidor). */
  volta_erros: string[];
}
const COLUNAS_CONFIG = "organization_id, avisos_desligados, emails_ativos, emails_para, contactos, mapa_dia, alteracoes_dia, ferias_automaticas, ferias_dias, formacao_horas, salario_minimo, compensacao_dias_ano, docs_por_local, docs_por_cargo, volta_erros";
export const CONFIG_BASE: Omit<ConfigRh, "organization_id"> = {
  avisos_desligados: [], emails_ativos: true, emails_para: [], contactos: {}, mapa_dia: 5, alteracoes_dia: 20, ferias_automaticas: true, ferias_dias: 22,
  formacao_horas: 40, salario_minimo: null, compensacao_dias_ano: null, docs_por_local: {}, docs_por_cargo: {}, volta_erros: [],
};
export function useConfigRh() {
  const l = useLeitura<ConfigRh>(["hr_rh_config"], (org) => lerTudo<ConfigRh>("hr_rh_config", COLUNAS_CONFIG, (q) => q.eq("organization_id", org), false));
  return { ...l, existe: l.dados.length > 0, config: l.dados[0] ?? CONFIG_BASE };
}
