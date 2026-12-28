// O que o Controlo de Gestão lê (24/12/2026): contratos, cobranças, serviços e estrelas dos últimos seis meses, o custo de cada pessoa e o
// que está em proposta. Só a BMG Services, e só lê. O custo por hora chega a `null` a quem não tem permissão para o ver.
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { hoje } from "@/components/bms/contratos/regrasContratos";
import { custosDeFora, mesDe, somarAoMes, type Marcada, type ContratoGestao, type CustoPessoa, type DadosGestao, type FaturaGestao, type TarefaGestao } from "@/components/bms/gestao/contasGestao";
import { diasDoPeriodo, instantesDosDias } from "@/components/bms/tarefas/regrasTarefas";
import { faltaSqlDoPercurso } from "@/components/bms/percurso/regrasPercurso";
import { useEscopoBms, useNegocios } from "@/hooks/bms/useBms";
import { useFornecedores } from "@/hooks/bms/useFornecedoresBms";
import { paginas } from "@/hooks/bms/useHojeBms";
import { CHAVE_BMS, dbBms, lerBms, useTecnicosBeta } from "@/hooks/bms/useOperacao";
import type { Servico } from "@/lib/bms/tipos";

export const MESES = 6;
/** Sem a migração de uma tabela, essa parte vem vazia; qualquer outro erro mostra-se. */
const seHouver = async <T,>(p: Promise<T[]>): Promise<T[] | null> => { try { return await p; } catch (e) { if (faltaSqlDoPercurso(e)) return null; throw e; } };

export function useGestao() {
  const { org, ehMae, pronto } = useEscopoBms(), dia = hoje(), primeiro = somarAoMes(mesDe(dia), 1 - MESES);
  const tecnicos = useTecnicosBeta(), fora = useFornecedores(), negocios = useNegocios();
  const q = useQuery({
    queryKey: [CHAVE_BMS, org, "gestao", dia], enabled: pronto && ehMae, staleTime: 60_000,
    queryFn: async () => {
      // um dia de folga para o fuso; as contas voltam a ver o mês de cada serviço em Lisboa
      const de = new Date(Date.parse(`${primeiro}-01T00:00:00Z`) - 864e5).toISOString(), ate = new Date(Date.parse(`${somarAoMes(mesDe(dia), 1)}-01T00:00:00Z`) + 864e5).toISOString();
      const da = (t: string, c: string) => dbBms.from(`bmg_beta_${t}`).select(c).eq("organization_id", org);
      const { de: marcadasDe, ate: marcadasAte } = diasDoPeriodo("28dias", dia), i = instantesDosDias(marcadasDe, marcadasAte);
      const [contratos, faturas, tarefas, marcadas, avaliacoes, pedidos, veCustos] = await Promise.all([
        paginas<ContratoGestao>((a, b) => da("contratos", "id, cliente_id, titulo, estado, data_inicio, data_fim, tem_avenca, valor_avenca, periodicidade_pagamento, linhas:conteudo->linhas").is("deleted_at", null).order("id").range(a, b)),
        // tudo o que está por pagar, o que se criou ou se pagou nestes meses, e o que se pagou adiantado e ainda cobre algum deles
        seHouver(paginas<FaturaGestao>((a, b) => da("faturas", "cliente_id, contrato_id, pedido_id, valor, total, vencimento, estado, pagamento_avisado_em, paga_em, created_at, periodo_inicio, periodo_fim").or(`estado.eq.preparada,created_at.gte.${de},paga_em.gte.${de},periodo_fim.gte.${primeiro}-01`).order("id").range(a, b))),
        paginas<TarefaGestao & { pedido_id: string | null }>((a, b) => da("tarefas", "id, cliente_id, pedido_id, servico, inicio_previsto, duracao_min, estado, tecnico_pessoa_id, tecnico_nome, checkin_em, checkout_em").is("deleted_at", null).neq("estado", "cancelada").gte("inicio_previsto", de).lt("inicio_previsto", ate).order("id").range(a, b)),
        // o que está marcado: os mesmos 28 dias da página das tarefas, para os números baterem certo
        paginas<Marcada>((a, b) => da("tarefas", "id, cliente_id, servico, inicio_previsto, estado").is("deleted_at", null).in("estado", ["por_atribuir", "atribuida"]).gte("inicio_previsto", i.de).lt("inicio_previsto", i.ate).order("id").range(a, b)),
        seHouver(paginas<{ tarefa_id: string; estrelas: number }>((a, b) => da("avaliacoes", "tarefa_id, estrelas").eq("pre_visualizacao", false).gte("created_at", de).order("tarefa_id").range(a, b))),
        paginas<{ id: string; servico: Servico | null }>((a, b) => da("pedidos", "id, servico").order("id").range(a, b)),
        // é a mesma regra com que a base decide mostrar o custo de cada pessoa: assim «sem permissão» não se confunde com «sem custo posto»
        lerBms<boolean>(dbBms.rpc("bmg_beta_pode_editar", { p_org: org })),
      ]);
      const servico = new Map(pedidos.map((p) => [p.id, p.servico]));
      return { contratos, faturas: (faturas ?? []).map((f) => ({ ...f, servico: f.pedido_id ? servico.get(f.pedido_id) ?? null : null })), semCobrancas: !faturas, veCustos: veCustos === true, tarefas, marcadas, estrelas: new Map((avaliacoes ?? []).map((x) => [x.tarefa_id, x.estrelas])) };
    },
  });
  const dados = useMemo((): DadosGestao | null => {
    if (!q.data || !tecnicos.data || !fora.data) return null;
    const custos = new Map<string, CustoPessoa>(custosDeFora(fora.data.tecnicos, fora.data.servicos));
    // quem é da casa conta pelo custo dos recursos humanos; um técnico de fora só o tem se lho puseram lá
    for (const t of tecnicos.data) if (Number(t.custo_hora) > 0) custos.set(t.pessoa_id, { hora: Number(t.custo_hora) });
    return { ...q.data, custos, hoje: dia };
  }, [q.data, tecnicos.data, fora.data, dia]);
  return { dados, dia, primeiro, ehMae, pronto, semCobrancas: !!q.data?.semCobrancas, negocios: negocios.data ?? null, erro: q.error ?? tecnicos.error ?? fora.error ?? negocios.error ?? null };
}
