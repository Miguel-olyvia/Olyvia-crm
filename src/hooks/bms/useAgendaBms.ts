// A Agenda à mão (30/12/2026, migração 20270190000000): mudar de dia, de hora e de técnico, juntar técnicos e substituir.
// Trocar só o técnico usa a função de sempre: arrastar entre pessoas funciona mesmo numa base que ainda não tem a migração nova.
import { useQuery } from "@tanstack/react-query";
import { chaveTrabalho, type Mudanca } from "@/components/bms/agenda/regrasTrabalhos";
import { faltaSqlDoPercurso } from "@/components/bms/percurso/regrasPercurso";
import { mensagemErro, useEscopoBms } from "@/hooks/bms/useBms";
import { CHAVE_BMS, dbBms, lerBms, useEscreverBms } from "@/hooks/bms/useOperacao";
import { darTecnico } from "@/hooks/bms/useTecnicoFixoBms";
import type { Tarefa } from "@/lib/bms/tiposOperacao";

const FALTA = "Nesta base ainda só se troca de técnico. Para mudar o dia ou juntar técnicos falta correr o «BMG 60».";
const comAviso = async <T,>(fazer: () => Promise<T>): Promise<T> => {
  try { return await fazer(); } catch (e) { throw faltaSqlDoPercurso(e) ? new Error(FALTA) : e; }
};
const atribuir = (tarefa: string, pessoa: string | null) => lerBms(dbBms.rpc("bmg_beta_atribuir_tarefa", { p_tarefa: tarefa, p_pessoa: pessoa }));

/** Sem aviso quando corre bem: quem chama diz o que mudou e oferece «Desfazer». */
export function useMudarTarefas() {
  return useEscreverBms<Mudanca, unknown>(async (m) => {
    if (!m.dia && !m.hora && m.ids.length === 1) return atribuir(m.ids[0]!, m.pessoa);
    return comAviso(() => lerBms(dbBms.rpc("bmg_beta_tarefas_mudar", { p_tarefas: m.ids, p_dia: m.dia, p_hora: m.hora, p_trocar: m.trocar, p_pessoa: m.trocar ? m.pessoa : null })));
  }, null);
}

/** Mais um técnico na mesma tarefa: devolve o lugar novo, ainda por atribuir. */
export const useJuntarTecnico = () => useEscreverBms<{ tarefa: string }, string>((v) => comAviso(() => lerBms<string>(dbBms.rpc("bmg_beta_tarefa_juntar", { p_tarefa: v.tarefa }))), "Há mais um lugar. Escolhe quem vai.");
export const useDispensarTecnico = () => useEscreverBms<{ tarefa: string }, unknown>((v) => comAviso(() => lerBms(dbBms.rpc("bmg_beta_tarefa_dispensar", { p_tarefa: v.tarefa }))), "O lugar a mais saiu da tarefa.");

/** Todos os que vão à mesma tarefa: o mesmo trabalho, no mesmo sítio, à mesma hora. */
export function useEquipaDaTarefa(t: Tarefa) {
  const { org, ehMae, pronto } = useEscopoBms(), chave = chaveTrabalho(t);
  return useQuery({
    queryKey: [CHAVE_BMS, org, "tarefas", "equipa", chave], enabled: pronto && ehMae,
    queryFn: async () => (await lerBms<Tarefa[]>(dbBms.from("bmg_beta_tarefas").select("*").eq("organization_id", org).eq("edificio_id", t.edificio_id).eq("inicio_previsto", t.inicio_previsto).is("deleted_at", null).neq("estado", "cancelada").order("created_at").order("id")))
      .filter((x) => chaveTrabalho(x) === chave).sort((a, b) => a.titulo.localeCompare(b.titulo, "pt", { numeric: true })),
  });
}

export interface PedidoSubstituir { entra: string; nome: string; tarefas: readonly string[]; /** As rotinas que passam a ser dele daqui em diante. */ rotinas: readonly string[] }
export interface FeitoSubstituir { passaram: number; falharam: string[] }
/** Passa as tarefas uma a uma: se uma não puder, as outras seguem, e diz-se quantas ficaram e porquê. */
export function useSubstituir(aoAndar?: (n: number) => void) {
  return useEscreverBms<PedidoSubstituir, FeitoSubstituir>(async (v) => {
    const r: FeitoSubstituir = { passaram: 0, falharam: [] };
    for (const id of v.tarefas) {
      try { await atribuir(id, v.entra); r.passaram++; } catch (e) { r.falharam.push(mensagemErro(e)); }
      aoAndar?.(r.passaram + r.falharam.length);
    }
    if (v.tarefas.length && !r.passaram && r.falharam[0]) throw new Error(r.falharam[0]);
    // as rotinas no fim: assim as que já têm quem vá não são mexidas duas vezes
    if (v.rotinas.length) { const e = await darTecnico(v.rotinas, v.entra); if (e.falta) r.falharam.push(`${e.falta} rotinas ficaram com o técnico antigo.`); }
    return r;
  }, (r, v) => `${r.passaram === 1 ? "1 tarefa passou" : `${r.passaram} tarefas passaram`} para ${v.nome}${r.falharam.length ? `. ${r.falharam.length === 1 ? "1 ficou" : `${r.falharam.length} ficaram`} como estava` : ""}`);
}

/** As rotinas ativas que este técnico faz sempre. Sem a coluna na base não há nenhuma. */
export function useRotinasDoTecnico(pessoa: string | null) {
  const { org, ehMae, pronto } = useEscopoBms();
  return useQuery({
    queryKey: [CHAVE_BMS, org, "rotinas", "do-tecnico", pessoa], enabled: pronto && ehMae && !!pessoa,
    queryFn: async () => {
      try { return (await lerBms<{ id: string }[]>(dbBms.from("bmg_beta_rotinas").select("id").eq("organization_id", org).eq("tecnico_pessoa_id", pessoa).eq("ativa", true).is("deleted_at", null).order("id").limit(1000))).map((x) => x.id); }
      catch (e) { if (faltaSqlDoPercurso(e)) return []; throw e; }
    },
  });
}
