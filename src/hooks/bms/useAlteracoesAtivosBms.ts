// BMLar Beta (18/12/2026, especificação 20.2): os pedidos do cliente para juntar ou apagar um equipamento, em
// bmg_beta_alteracoes_ativos. O cliente pede; a equipa da BMG Services aceita (e o equipamento entra ou sai) ou recusa com motivo.
// Ainda não há contas de cliente: no portal, quem pede é a equipa «como o cliente» (pre_visualizacao), como nos pedidos do portal.
// A tabela pode ainda não existir numa base (falta correr o SQL): nesse caso `semTabela` e nada rebenta.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEscopoBms } from "@/hooks/bms/useBms";
import { CHAVE_BMS, dbBms, lerBms, useEscreverBms } from "@/hooks/bms/useOperacao";
import { ativoDoPedido, lerAlteracao, lerDadosJuntar, type AlteracaoAtivo, type DadosJuntar } from "@/components/bms/jogo/regrasAlteracoes";
import { tabelaEmFalta } from "@/components/bms/tresd/regrasPlanta";

export interface AlteracoesAtivos {
  lista: AlteracaoAtivo[];
  /** A tabela ainda não existe nesta base: não se pode pedir nem decidir. */
  semTabela: boolean;
  /** Linhas que a aplicação não consegue ler (uma versão mais nova gravou algo que esta não conhece): o ecrã avisa que existem. */
  ilegiveis: number;
  /** Vieram tantos quantos o limite: pode haver pedidos mais antigos que não aparecem. */
  haMais: boolean;
}

const LIMITE = 100;

const COLUNAS = "id, edificio_id, ativo_id, acao, dados, nota, estado, motivo_recusa, pre_visualizacao, created_at, decidido_em";

/** Os pedidos de um edifício (os pendentes e os decididos mais recentes), do mais novo para o mais antigo. */
export function useAlteracoesAtivos(edificioId: string | null | undefined) {
  const { org, ehMae, pronto } = useEscopoBms();
  return useQuery({
    queryKey: [CHAVE_BMS, org, "alteracoes-ativos", edificioId ?? null],
    // só a mãe lê esta tabela (as políticas não a mostram às subempresas)
    enabled: pronto && ehMae && !!edificioId,
    retry: 1,
    queryFn: async (): Promise<AlteracoesAtivos> => {
      try {
        const linhas = await lerBms<unknown[]>(
          dbBms.from("bmg_beta_alteracoes_ativos").select(COLUNAS).eq("edificio_id", edificioId).is("deleted_at", null)
            .order("created_at", { ascending: false }).limit(LIMITE),
        );
        const lista: AlteracaoAtivo[] = [];
        let ilegiveis = 0;
        for (const l of linhas ?? []) {
          const a = lerAlteracao(l);
          if (a) lista.push(a);
          else {
            ilegiveis++;
            console.warn("[pedidos de equipamentos] linha que não se consegue ler:", l);
          }
        }
        return { lista, semTabela: false, ilegiveis, haMais: (linhas ?? []).length >= LIMITE };
      } catch (e) {
        if (tabelaEmFalta(e)) return { lista: [], semTabela: true, ilegiveis: 0, haMais: false };
        throw e;
      }
    },
  });
}

export type NovoPedidoDeAtivo =
  | { edificioId: string; acao: "juntar"; dados: DadosJuntar; nota?: string | null }
  | { edificioId: string; acao: "apagar"; ativoId: string; nota?: string | null };

/** O cliente pede para juntar ou apagar um equipamento. Fica «pendente» até a BMG decidir. */
export function usePedirAlteracaoAtivo() {
  return useEscreverBms<NovoPedidoDeAtivo, { id: string }>(async (v, org) => {
    const base = { organization_id: org, edificio_id: v.edificioId, acao: v.acao, nota: v.nota?.trim().slice(0, 500) || null, pre_visualizacao: true };
    // o que se grava tem de se conseguir ler depois: um pedido ilegível ninguém o conseguia aceitar
    const dados = v.acao === "juntar" ? lerDadosJuntar(v.dados) : null;
    if (v.acao === "juntar" && !dados) throw new Error("Os dados do equipamento não são válidos (nome, tipo ou sítio).");
    const linha = v.acao === "juntar" ? { ...base, dados } : { ...base, ativo_id: v.ativoId, dados: {} };
    try {
      return await lerBms<{ id: string }>(dbBms.from("bmg_beta_alteracoes_ativos").insert(linha).select("id").single());
    } catch (e) {
      const codigo = (e as { code?: string } | null)?.code;
      if (codigo === "23505" && v.acao === "apagar") throw new Error("Já há um pedido para tirar este equipamento, à espera da BMG.");
      if (tabelaEmFalta(e)) throw new Error("Os pedidos de equipamentos ainda não estão ligados nesta base.");
      throw e;
    }
  }, (_r, v) => (v.acao === "juntar" ? "Pedido enviado. O equipamento entra quando a BMG validar." : "Pedido enviado. O equipamento sai quando a BMG validar."));
}

export interface DecisaoAlteracao {
  pedido: AlteracaoAtivo;
  aceitar: boolean;
  /** Obrigatório ao recusar. */
  motivo?: string;
}

/**
 * A equipa decide, numa só transação na base (função bmg_beta_alteracao_ativo_decidir): ao aceitar, o pedido fica aceite E o
 * equipamento entra ou sai, ou não acontece nada. Se outra pessoa já decidiu, a base diz (BMS051) e a lista refaz-se.
 */
export function useDecidirAlteracaoAtivo() {
  const qc = useQueryClient();
  return useEscreverBms<DecisaoAlteracao, { ativoId: string | null }>(async ({ pedido, aceitar, motivo }, org) => {
    if (!aceitar && !motivo?.trim()) throw new Error("Escreva o motivo da recusa.");
    if (aceitar && pedido.acao === "juntar" && !pedido.juntar) throw new Error("Os dados deste pedido não se conseguem ler. Recuse-o e crie o equipamento na ficha.");
    try {
      const ativoId = await lerBms<string | null>(dbBms.rpc("bmg_beta_alteracao_ativo_decidir", {
        p_id: pedido.id,
        p_aceitar: aceitar,
        p_motivo: aceitar ? null : motivo!.trim().slice(0, 500),
        p_categoria: aceitar && pedido.juntar ? ativoDoPedido(pedido.juntar).categoria : null,
        p_subcategoria: aceitar && pedido.juntar ? ativoDoPedido(pedido.juntar).subcategoria : null,
      }));
      return { ativoId: ativoId ?? null };
    } catch (e) {
      const codigo = (e as { code?: string } | null)?.code;
      // a função ainda não existe nesta base (falta correr o SQL)
      if (codigo === "PGRST202" || codigo === "42883" || tabelaEmFalta(e)) throw new Error("Os pedidos de equipamentos ainda não estão ligados nesta base.");
      // o que está no ecrã pode estar desatualizado (outra pessoa decidiu, o equipamento já saiu): refaz a lista antes do aviso
      void qc.invalidateQueries({ queryKey: [CHAVE_BMS, org, "alteracoes-ativos"] });
      throw e;
    }
  }, (_r, v) => {
    if (!v.aceitar) return "Pedido recusado";
    return v.pedido.acao === "juntar" ? "Equipamento criado. Complete a ficha dele." : "Equipamento retirado";
  });
}
