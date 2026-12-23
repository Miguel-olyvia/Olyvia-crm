// BMLar Beta: contratos e rotinas de um cliente (especificação, secção 8). Só a mãe escreve (a RLS também o garante).
// Rotina nova ou contrato que passa a ativo → bmg_beta_gerar_tarefas; rotina com a agenda mudada → bmg_beta_rotina_refazer.
import { useQuery } from "@tanstack/react-query";
import { mensagemErro, useEscopoBms } from "@/hooks/bms/useBms";
import { CHAVE_BMS, dbBms, lerBms, useEscreverBms } from "@/hooks/bms/useOperacao";
import type { Contrato, EstadoContrato, Rotina } from "@/lib/bms/tiposOperacao";
import { avisoTarefas, contratoMudouDatas, rotinaMudouAgenda, type DadosRotina } from "@/components/bms/contratos/regrasContratos";
import { textoEntrega } from "@/components/bms/contratos/tecnicoRotina";
import { darTecnico, type Entrega } from "@/hooks/bms/useTecnicoFixoBms";

type DadosContrato = Partial<Omit<Contrato, "id" | "organization_id" | "created_at" | "cliente_id">>;
type DadosRotinaBase = Partial<Omit<Rotina, "id" | "organization_id" | "created_at" | "contrato_id">>;

/** Os contratos de um cliente da empresa ativa (mãe), os mais recentes primeiro. */
export function useContratos(clienteId: string | undefined) {
  const { org, ehMae, pronto } = useEscopoBms();
  return useQuery({
    queryKey: [CHAVE_BMS, org, "contratos", clienteId],
    enabled: pronto && ehMae && !!clienteId,
    queryFn: () =>
      lerBms<Contrato[]>(
        dbBms.from("bmg_beta_contratos").select("*").eq("organization_id", org).eq("cliente_id", clienteId).is("deleted_at", null).order("data_inicio", { ascending: false }),
      ),
  });
}

/** As rotinas de um contrato (ativas e paradas), por nome. */
export function useRotinas(contratoId: string | undefined) {
  const { org, ehMae, pronto } = useEscopoBms();
  return useQuery({
    queryKey: [CHAVE_BMS, org, "rotinas", contratoId],
    enabled: pronto && ehMae && !!contratoId,
    queryFn: () =>
      lerBms<Rotina[]>(dbBms.from("bmg_beta_rotinas").select("*").eq("contrato_id", contratoId).eq("organization_id", org).is("deleted_at", null).order("nome")),
  });
}

export interface Gravado<T> {
  registo: T;
  /** Preenchido quando o registo ficou gravado mas a geração das tarefas falhou. */
  avisoTarefas: string | null;
}

/** Corre uma RPC das tarefas; um erro não anula a escrita já feita: volta como aviso. */
async function tentarRpc(nome: string, args: Record<string, unknown>): Promise<string | null> {
  try {
    await lerBms(dbBms.rpc(nome, args));
    return null;
  } catch (e) {
    return mensagemErro(e);
  }
}

const primeiroAviso = (erros: (string | null)[]) => avisoTarefas(erros.find((e) => !!e));

/** Quantas tarefas futuras da rotina já têm técnico (voltam a «Por atribuir» quando a rotina é refeita). */
export async function contarTarefasAtribuidas(rotinaId: string): Promise<number> {
  const { count, error } = await dbBms
    .from("bmg_beta_tarefas")
    .select("id", { count: "exact", head: true })
    .eq("rotina_id", rotinaId)
    .eq("estado", "atribuida")
    .gt("inicio_previsto", new Date().toISOString())
    .is("deleted_at", null);
  if (error) throw error;
  return count ?? 0;
}

/** Cria ou atualiza um contrato. Passa a «ativo»: gera as tarefas. Ativo que muda de datas: refaz as rotinas ativas. */
export function useGravarContrato() {
  return useEscreverBms<
    { id?: string; clienteId: string; dados: DadosContrato; antes?: Pick<Contrato, "estado" | "data_inicio" | "data_fim"> },
    Gravado<Contrato>
  >(
    async ({ id, clienteId, dados, antes }, org) => {
      const q = id
        ? dbBms.from("bmg_beta_contratos").update(dados).eq("id", id).select("*").single()
        : dbBms.from("bmg_beta_contratos").insert({ ...dados, organization_id: org, cliente_id: clienteId }).select("*").single();
      const registo = await lerBms<Contrato>(q);
      const erros: (string | null)[] = [];
      if (dados.estado === "ativo" && antes?.estado !== "ativo") erros.push(await tentarRpc("bmg_beta_gerar_tarefas", { p_org: org }));
      else if (id && antes && contratoMudouDatas(antes, registo)) {
        try {
          const rotinas = await lerBms<{ id: string }[]>(dbBms.from("bmg_beta_rotinas").select("id").eq("contrato_id", id).eq("ativa", true).is("deleted_at", null));
          for (const r of rotinas) erros.push(await tentarRpc("bmg_beta_rotina_refazer", { p_rotina: r.id }));
        } catch (e) {
          erros.push(mensagemErro(e));
        }
      }
      return { registo, avisoTarefas: primeiroAviso(erros) };
    },
    (r, v) => r.avisoTarefas ?? (v.id ? "Contrato atualizado" : "Contrato criado"),
  );
}

type ComTecnico = Pick<Rotina, "tecnico_pessoa_id">;
/** Mudou só quem faz? Então as tarefas não se refazem: passam de uma pessoa para a outra (e as trocas de um só dia ficam). */
export function soMudouTecnico(antes: DadosRotina & ComTecnico, dados: DadosRotina & ComTecnico): boolean {
  if (dados.tecnico_pessoa_id === undefined || (dados.tecnico_pessoa_id ?? null) === (antes.tecnico_pessoa_id ?? null)) return false;
  // a empresa vem com o técnico: não conta como mudança da agenda
  return !rotinaMudouAgenda(antes, dados.tecnico_pessoa_id ? { ...dados, empresa_responsavel_id: antes.empresa_responsavel_id } : dados);
}

/**
 * Cria ou atualiza uma rotina. Nova: gera as tarefas. Alterada: se mudou a agenda ou o que as tarefas copiam, refaz as futuras
 * (as passadas ficam). `antes` é a rotina como estava. Se a RPC falhar, o registo fica gravado e vem um aviso.
 */
export function useGravarRotina() {
  return useEscreverBms<{ id?: string; contratoId: string; dados: DadosRotinaBase & DadosRotina; antes?: DadosRotina & ComTecnico; tecnicoNome?: string | null }, Gravado<Rotina | null> & { entrega?: Entrega }>(
    async ({ id, contratoId, dados, antes }, org) => {
      if (id && antes && soMudouTecnico(antes, dados)) return { registo: null, avisoTarefas: null, entrega: await darTecnico([id], dados.tecnico_pessoa_id ?? null) };
      const q = id
        ? dbBms.from("bmg_beta_rotinas").update(dados).eq("id", id).select("*").single()
        : dbBms.from("bmg_beta_rotinas").insert({ ...dados, organization_id: org, contrato_id: contratoId }).select("*").single();
      const registo = await lerBms<Rotina>(q);
      let erro: string | null = null;
      if (!id) erro = await tentarRpc("bmg_beta_gerar_tarefas", { p_org: org });
      else if (!antes || rotinaMudouAgenda(antes, dados)) erro = await tentarRpc("bmg_beta_rotina_refazer", { p_rotina: id });
      return { registo, avisoTarefas: avisoTarefas(erro) };
    },
    (r, v) => (r.entrega ? textoEntrega(v.tecnicoNome ?? null, r.entrega) : r.avisoTarefas ?? (v.id ? "Rotina atualizada" : "Rotina criada")),
  );
}

/** Pára uma rotina (ativa = false) e retira as tarefas futuras ainda por fazer. Um update filtrado pela RLS dá erro. */
export function useDesativarRotina() {
  return useEscreverBms<{ id: string }, Gravado<null>>(
    async ({ id }) => {
      await lerBms(dbBms.from("bmg_beta_rotinas").update({ ativa: false }).eq("id", id).select("id").single());
      return { registo: null, avisoTarefas: avisoTarefas(await tentarRpc("bmg_beta_rotina_refazer", { p_rotina: id })) };
    },
    (r) => r.avisoTarefas ?? "Rotina parada",
  );
}
