// O arquivo dos clientes (migração 20270171300000). Sem o SQL, tudo aqui devolve `null` e os ecrãs ficam como estavam.
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { faltaSqlDoPercurso } from "@/components/bms/percurso/regrasPercurso";
import { useEscopoBms } from "@/hooks/bms/useBms";
import { CHAVE_BMS, dbBms, lerBms, paginas } from "@/hooks/bms/useOperacao";
import { GRUPOS_DOCUMENTO, type Documento, type GrupoDocumento, type ResumoArquivo } from "@/lib/bms/arquivo";

const semSql = async <T,>(ler: () => Promise<T>): Promise<T | null> => { try { return await ler(); } catch (e) { if (faltaSqlDoPercurso(e)) return null; throw e; } };

/** O que cada cliente tem no arquivo, numa só leitura. */
export function useResumoArquivo() {
  const { org, ehMae, pronto } = useEscopoBms();
  return useQuery({
    queryKey: [CHAVE_BMS, org, "arquivo-resumo"], enabled: pronto && ehMae, staleTime: 5 * 60_000,
    queryFn: () => semSql(async (): Promise<ReadonlyMap<string, ResumoArquivo>> => {
      const l = await lerBms<({ c: string } & ResumoArquivo)[]>(dbBms.rpc("bmg_beta_arquivo_resumo", { p_org: org }));
      return new Map(l.map(({ c, ...r }) => [c, r]));
    }),
  });
}

export function useDocumentosDoCliente(clienteId: string | undefined) {
  const { org, ehMae, pronto } = useEscopoBms();
  return useQuery({
    queryKey: [CHAVE_BMS, org, "arquivo-cliente", clienteId], enabled: pronto && ehMae && !!clienteId,
    queryFn: () => semSql(() => paginas<Documento>((a, b) => dbBms.from("bmg_beta_documentos").select("id, cliente_id, empresa_id, tipo, titulo, numero, data, valor, valor_por, servicos, situacao, inicio, fim, descricao, quantidade, origem, caminho")
      .eq("organization_id", org).eq("cliente_id", clienteId).is("deleted_at", null).order("id").range(a, b))),
  });
}

export const POR_PAGINA = 50;
export interface FiltroArquivo { texto: string; grupo: GrupoDocumento; empresa: string | null; ano: number | null; /** A partir de 0. */ pagina: number }
export type DocumentoAchado = Documento & { cliente: string };
export function useProcurarArquivo(f: FiltroArquivo) {
  const { org, ehMae, pronto } = useEscopoBms(), tipos = GRUPOS_DOCUMENTO.find((g) => g.id === f.grupo)?.tipos ?? [];
  return useQuery({
    queryKey: [CHAVE_BMS, org, "arquivo", f], enabled: pronto && ehMae, placeholderData: keepPreviousData,
    queryFn: () => semSql(() => lerBms<{ total: number; linhas: DocumentoAchado[] }>(dbBms.rpc("bmg_beta_arquivo_procurar", {
      p_org: org, p_texto: f.texto.trim() || null, p_tipos: tipos.length ? tipos : null, p_empresa: f.empresa, p_ano: f.ano, p_de: f.pagina * POR_PAGINA, p_quantos: POR_PAGINA,
    }))),
  });
}
