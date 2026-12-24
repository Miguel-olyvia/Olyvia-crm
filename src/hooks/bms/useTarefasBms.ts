// BMLar Beta (18/12/2026): as escritas e as leituras auxiliares das Tarefas e da Agenda (especificação, secções 10 e 11.1).
// Escritas só pelas RPC (bmg_beta_atribuir_tarefa, bmg_beta_tarefa_cancelar, bmg_beta_gerar_tarefas): a base decide quem pode e recusa
// técnicos ocupados ou ausentes (BMS103). Chaves de leitura [CHAVE_BMS, org, …]: uma escrita refaz tudo da empresa ativa.
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useClientes, useEdificios, useEscopoBms } from "@/hooks/bms/useBms";
import { CHAVE_BMS, dbBms, lerBms, useEscreverBms } from "@/hooks/bms/useOperacao";
import type { Tarefa } from "@/lib/bms/tiposOperacao";

/** Atribui um técnico à tarefa; `pessoa` null tira o técnico (volta a «Por atribuir»). Só a BMG Services. */
export function useAtribuirTarefa() {
  return useEscreverBms<{ tarefa: string; pessoa: string | null; nome?: string | null }, unknown>(
    ({ tarefa, pessoa }) => lerBms(dbBms.rpc("bmg_beta_atribuir_tarefa", { p_tarefa: tarefa, p_pessoa: pessoa })),
    (_r, v) => (v.pessoa ? `Tarefa atribuída${v.nome ? ` a ${v.nome}` : ""}.` : "O técnico saiu da tarefa. Fica por atribuir."),
  );
}

/** Cancela a tarefa com o motivo (obrigatório). Só a BMG Services. */
export function useCancelarTarefa() {
  return useEscreverBms<{ tarefa: string; motivo: string }, unknown>(
    ({ tarefa, motivo }) => lerBms(dbBms.rpc("bmg_beta_tarefa_cancelar", { p_tarefa: tarefa, p_motivo: motivo })),
    "Tarefa cancelada.",
  );
}

/** Cria as tarefas em falta das rotinas ativas (de hoje aos próximos 28 dias). Devolve quantas criou. */
export function useGerarTarefas() {
  return useEscreverBms<void, number>(
    async (_v, org) => Number((await lerBms<number | null>(dbBms.rpc("bmg_beta_gerar_tarefas", { p_org: org }))) ?? 0),
    (n) => (n === 0 ? "Não havia tarefas em falta: as rotinas já estão todas na agenda." : n === 1 ? "Foi criada 1 tarefa." : `Foram criadas ${n} tarefas.`),
  );
}

/** Uma tarefa pelo id, no âmbito da empresa ativa (para abrir por ?tarefa= quando está fora do período da lista). */
export function useTarefa(id: string | null | undefined) {
  const { org, ehMae, pronto } = useEscopoBms();
  return useQuery({
    queryKey: [CHAVE_BMS, org, "tarefa", ehMae, id ?? null],
    enabled: pronto && !!id,
    queryFn: () =>
      lerBms<Tarefa | null>(
        dbBms.from("bmg_beta_tarefas").select("*").eq("id", id).is("deleted_at", null)
          .eq(ehMae ? "organization_id" : "empresa_responsavel_id", org).maybeSingle(),
      ),
  });
}

/** Os nomes dos ativos das tarefas (id → «AVAC-01 · Chiller»). A RLS dos ativos decide o que se vê. */
export function useNomesAtivos(ids: readonly string[]) {
  const { org, ehMae, pronto } = useEscopoBms();
  const lista = [...new Set(ids)].sort();
  return useQuery({
    queryKey: [CHAVE_BMS, org, ehMae, "nomes-ativos", lista.join(",")],
    enabled: pronto && lista.length > 0,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      // aos cem: com centenas de ativos, o endereço do pedido ficava grande de mais
      const blocos = Array.from({ length: Math.ceil(lista.length / 100) }, (_, i) => lista.slice(i * 100, i * 100 + 100));
      const linhas = (await Promise.all(blocos.map((b) => lerBms<{ id: string; nome: string; codigo: string | null }[]>(
        dbBms.from("bmg_beta_ativos").select("id, nome, codigo").in("id", b).is("deleted_at", null),
      )))).flat();
      return new Map(linhas.map((a) => [a.id, a.codigo ? `${a.codigo} · ${a.nome}` : a.nome]));
    },
  });
}

/**
 * As ausências aprovadas dos técnicos entre dois dias (inclusive), pelo livro de dias do RH (pessoas_ausencias_dias).
 * Só vêm as que a RLS deixa ler a quem está a usar (hr.ausencias.view na empresa da pessoa): a falta de uma linha NÃO quer dizer que
 * a pessoa está presente. Quem garante é a RPC de atribuir, que recusa ausentes com BMS103.
 * Devolve `pessoa_id|YYYY-MM-DD` → «dia» (dia inteiro) ou «parcial».
 */
export function useAusenciasTecnicos(pessoaIds: readonly string[], de: string | null, ate: string | null) {
  const { org, pronto } = useEscopoBms();
  const lista = [...new Set(pessoaIds)].sort();
  return useQuery({
    queryKey: [CHAVE_BMS, org, "ausencias-tecnicos", lista.join(","), de, ate],
    enabled: pronto && lista.length > 0 && !!de && !!ate,
    staleTime: 60_000,
    queryFn: async () => {
      const linhas = await lerBms<{ pessoa_id: string; data: string; fraccao_dia: number | string }[]>(
        dbBms.from("pessoas_ausencias_dias").select("pessoa_id, data, fraccao_dia")
          .in("pessoa_id", lista).eq("estado", "aprovado").gte("data", de).lte("data", ate).limit(2000),
      );
      const somas = new Map<string, number>();
      for (const l of linhas) {
        const k = `${l.pessoa_id}|${l.data}`;
        somas.set(k, (somas.get(k) ?? 0) + (Number(l.fraccao_dia) || 0));
      }
      return new Map([...somas].map(([k, s]) => [k, s >= 1 ? "dia" : "parcial"] as const));
    },
  });
}

/**
 * Os nomes para mostrar as tarefas: clientes, edifícios e ativos. Os mapas ficam vazios enquanto carregam.
 * A mãe lê os seus clientes; uma subempresa não lê a ficha dos clientes, só o nome dos que serve (RPC bmg_beta_clientes_nomes).
 */
export function useNomesTarefas(tarefas: readonly Pick<Tarefa, "ativo_id" | "cliente_id">[]) {
  const { org, ehMae, pronto } = useEscopoBms();
  const clientesDaMae = useClientes();
  const idsClientes = [...new Set(tarefas.map((t) => t.cliente_id))].sort();
  const clientesServidos = useQuery({
    queryKey: [CHAVE_BMS, org, "clientes-nomes", idsClientes.join(",")],
    enabled: pronto && !ehMae && idsClientes.length > 0,
    staleTime: 5 * 60_000,
    queryFn: () => lerBms<{ id: string; nome: string }[] | null>(dbBms.rpc("bmg_beta_clientes_nomes", { p_ids: idsClientes })),
  });
  const edificios = useEdificios();
  const ativos = useNomesAtivos(tarefas.map((t) => t.ativo_id).filter((x): x is string => !!x));
  const cliente = new Map((ehMae ? clientesDaMae.data ?? [] : clientesServidos.data ?? []).map((c) => [c.id, c.nome]));
  const edificio = new Map((edificios.data ?? []).map((e) => [e.id, e]));
  const leituras = [ehMae ? clientesDaMae : clientesServidos, edificios, ativos];
  // O primeiro erro das leituras dos nomes (sem ele, as tarefas apareciam só com «Edifício», sem aviso).
  const erro = leituras.find((l) => l.error)?.error ?? null;
  const aCarregar = leituras.some((l) => l.isLoading);
  return { cliente, edificio, ativo: ativos.data ?? new Map<string, string>(), erro, aCarregar };
}
export type NomesTarefas = ReturnType<typeof useNomesTarefas>;

const diaDeLisboa = (d: Date = new Date()): string =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Lisbon", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);

/** O dia de hoje em Lisboa («YYYY-MM-DD»), que passa ao dia seguinte à meia-noite mesmo com a página aberta (vê a cada minuto). */
export function useHojeLisboa(): string {
  const [hoje, setHoje] = useState(() => diaDeLisboa());
  useEffect(() => {
    const id = window.setInterval(() => {
      const agora = diaDeLisboa();
      setHoje((h) => (h === agora ? h : agora));
    }, 60_000);
    return () => window.clearInterval(id);
  }, []);
  return hoje;
}
