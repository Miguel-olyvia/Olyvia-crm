// Os passos das rotinas e das tarefas, e as fotos deles (30/12/2026, migração 20270192100000). Cada gravação é uma versão nova: uma tarefa
// por começar mostra a que está em vigor e, depois do check-in, a versão com que começou. Sem o SQL, nada disto aparece.
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "@/hooks/use-toast";
import { mensagemErro, useEscopoBms, useOrgAtivaBms } from "@/hooks/bms/useBms";
import { CHAVE_BMS, carregarFicheiroBms, dbBms, enderecosAssinadosBms, lerBms, nomeSeguro, useEscreverBms } from "@/hooks/bms/useOperacao";
import { reduzirImagem } from "@/hooks/bms/usePulseBms";
import { caminhoFotoEdificio, lerPassos, type Feitos, type Passo } from "@/components/bms/passos/regrasPassos";
import { faltaSqlDoPercurso } from "@/components/bms/percurso/regrasPercurso";
import { exigirQueSejaEu } from "@/lib/verComo";
import type { Rotina } from "@/lib/bms/tiposOperacao";

export interface PassosDaTarefa { passos: Passo[]; feitos: Feitos }
const chaveTarefa = (org: string | null | undefined, id: string) => [CHAVE_BMS, org, "passos-tarefa", id];

/** null: falta o SQL. Sem passos: lista vazia. */
export function usePassosDaTarefa(tarefaId: string) {
  const { org, pronto } = useEscopoBms();
  return useQuery({
    queryKey: chaveTarefa(org, tarefaId), enabled: pronto, retry: 1,
    queryFn: async (): Promise<PassosDaTarefa | null> => {
      try {
        const d = await lerBms<{ passos: unknown; feitos: Feitos | null } | null>(dbBms.rpc("bmg_beta_tarefa_passos", { p_tarefa: tarefaId }));
        return { passos: lerPassos(d?.passos), feitos: d?.feitos ?? {} };
      } catch (e) { if (faltaSqlDoPercurso(e)) return null; throw e; }
    },
  });
}

/** Marca ou desmarca um passo. Vê-se logo; os toques seguidos gravam-se por ordem e, se um falhar, relê-se o que ficou na base. */
export function useMarcarPasso(tarefaId: string) {
  const org = useOrgAtivaBms(), qc = useQueryClient(), chave = chaveTarefa(org, tarefaId), minhas = { mutationKey: ["bms-passo", tarefaId] };
  const muda = (f: (d: PassosDaTarefa) => PassosDaTarefa) => qc.setQueryData<PassosDaTarefa | null>(chave, (d) => (d ? f(d) : d));
  return useMutation({
    ...minhas, scope: { id: `bms-passo-${tarefaId}` },
    mutationFn: async ({ passo, feito }: { passo: string; feito: boolean }) => { exigirQueSejaEu(); return lerBms<Feitos | null>(dbBms.rpc("bmg_beta_tarefa_passo", { p_tarefa: tarefaId, p_passo: passo, p_feito: feito })); },
    onMutate: async ({ passo, feito }) => {
      await qc.cancelQueries({ queryKey: chave });
      muda((d) => { const feitos = { ...d.feitos }; if (feito) feitos[passo] = { em: new Date().toISOString() }; else delete feitos[passo]; return { ...d, feitos }; });
    },
    // com outros toques à espera, a resposta deste já está atrasada
    onSuccess: (feitos) => { if (feitos && qc.isMutating(minhas) === 1) muda((d) => ({ ...d, feitos })); },
    onError: (e) => { void qc.invalidateQueries({ queryKey: chave }); toast({ title: "O passo não ficou marcado", description: mensagemErro(e), variant: "destructive" }); },
  });
}

/** Os passos em vigor de várias rotinas, pelo id da rotina. `ligado` falso: a base ainda não os guarda. */
export function usePassosDasRotinas(rotinas: readonly Rotina[]) {
  const { org, pronto } = useEscopoBms(), ids = [...new Set(rotinas.flatMap((r) => r.passos_id ?? []))].sort();
  const q = useQuery({
    queryKey: [CHAVE_BMS, org, "passos-rotinas", ids.join()], enabled: pronto && ids.length > 0, placeholderData: keepPreviousData,
    queryFn: async () => new Map((await lerBms<{ id: string; passos: unknown }[]>(dbBms.from("bmg_beta_passos").select("id, passos").in("id", ids))).map((x) => [x.id, lerPassos(x.passos)])),
  });
  const de = (r: Rotina): Passo[] => (r.passos_id ? q.data?.get(r.passos_id) ?? [] : []);
  return { ligado: rotinas.some((r) => r.passos_id !== undefined), aLer: q.isLoading && ids.length > 0, erro: q.error, de };
}

/** Grava os passos em todas as rotinas dadas (as iguais, feitas por várias pessoas). `base`: a versão que se estava a ver na primeira. */
export function useGravarPassos() {
  return useEscreverBms<{ rotinas: string[]; passos: Passo[]; base: string | null }, unknown>(
    ({ rotinas, passos, base }) => lerBms(dbBms.rpc("bmg_beta_rotina_passos", { p_rotinas: rotinas, p_passos: passos, p_base: base })), "Passos guardados");
}

/** Os endereços das fotos. As que ainda não foram carregadas ficam de fora. */
export function useFotosBms(caminhos: readonly string[]) {
  const org = useOrgAtivaBms(), unicos = [...new Set(caminhos)].sort();
  return useQuery({ queryKey: [CHAVE_BMS, org, "fotos", unicos.join("|")], enabled: !!org && unicos.length > 0, staleTime: 40 * 60_000, refetchInterval: 45 * 60_000, placeholderData: keepPreviousData, queryFn: () => enderecosAssinadosBms(unicos) });
}

/** Reduz a foto e põe-na ao pé dos ficheiros do edifício. Devolve o caminho. */
export async function carregarFotoEdificio(org: string, edificioId: string, ficheiro: File): Promise<string> {
  const reduzida = await reduzirImagem(ficheiro, 2000, 0.85), nome = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  return reduzida ? carregarFicheiroBms(caminhoFotoEdificio(org, edificioId, `${nome}.jpg`), reduzida, "image/jpeg") : carregarFicheiroBms(caminhoFotoEdificio(org, edificioId, `${nome}-${nomeSeguro(ficheiro.name)}`), ficheiro, ficheiro.type || undefined);
}

/** Põe na base as fotos que os passos e o guia já citam: o caminho está escrito, falta só o ficheiro. */
export function useCarregarFotosEmFalta() {
  return useEscreverBms<{ pares: { caminho: string; ficheiro: File }[]; aoAvancar: (n: number) => void }, number>(async ({ pares, aoAvancar }) => {
    let n = 0;
    for (const { caminho, ficheiro } of pares) {
      // a que já lá estiver (de uma tentativa que parou a meio) conta como carregada
      try { await carregarFicheiroBms(caminho, ficheiro, ficheiro.type || "image/jpeg"); } catch (e) { if (!/already exists/i.test((e as { message?: string }).message ?? "")) throw e; }
      aoAvancar(++n);
    }
    return n;
  }, (n) => (n === 1 ? "1 foto carregada" : `${n} fotos carregadas`));
}
