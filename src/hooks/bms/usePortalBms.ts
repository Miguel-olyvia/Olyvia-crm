// BMLar Beta: leituras e escritas do portal do cliente BMG em pré-visualização (especificação, secção 13).
// A equipa da BMG Services abre o portal «como o cliente»: lê com as permissões da equipa (mãe), por isso TODAS as leituras daqui
// filtram pelo cliente (e pelos edifícios dele) e só pedem as colunas que o cliente pode ver (regrasPortal.ts).
// A entrada real do cliente, com conta e políticas próprias, fica para depois (decisão do dono do produto).
import { useQuery } from "@tanstack/react-query";
import { useEscopoBms } from "@/hooks/bms/useBms";
import { CHAVE_BMS, carregarFicheiroBms, dbBms, lerBms, useEscreverBms } from "@/hooks/bms/useOperacao";
import { reduzirImagem } from "@/hooks/bms/usePulseBms";
import { mensagemErro } from "@/hooks/bms/useBms";
import type { Servico } from "@/lib/bms/tipos";
import type { EmCurso, FaturaPortal } from "@/components/bms/portal/regrasAlertas";
import { DIAS_AVALIAR, type ServicoPorAvaliar } from "@/components/bms/portal/regrasAvaliar";
import { tabelaEmFalta } from "@/components/bms/tresd/regrasPlanta";
import type { TipoPedido } from "@/lib/bms/tiposOperacao";
import {
  COLUNAS_ATIVO, COLUNAS_CLIENTE, COLUNAS_CONTRATO, COLUNAS_EDIFICIO, COLUNAS_PEDIDO, COLUNAS_ROTINA, pedidoParaCliente, soDoCliente,
  type AtivoPortal, type ClientePortal, type ContratoPortal, type EdificioPortal, type PedidoPortal, type RotinaPortal,
} from "@/components/bms/portal/regrasPortal";

/** Só a mãe lê contratos e pedidos (RLS): o portal em pré-visualização abre-se na BMG Services. */
function usePortalEscopo() {
  const { org, ehMae, pronto } = useEscopoBms();
  return { org, ehMae, pronto, ativo: pronto && ehMae };
}

export function usePortalCliente(clienteId: string) {
  const { org, ativo } = usePortalEscopo();
  return useQuery({
    queryKey: [CHAVE_BMS, org, "portal", clienteId, "cliente"],
    enabled: ativo && !!clienteId,
    queryFn: () =>
      lerBms<ClientePortal | null>(
        dbBms.from("bmg_beta_clientes").select(COLUNAS_CLIENTE).eq("id", clienteId).eq("organization_id", org).is("deleted_at", null).maybeSingle(),
      ),
  });
}

export function usePortalEdificios(clienteId: string) {
  const { org, ativo } = usePortalEscopo();
  return useQuery({
    queryKey: [CHAVE_BMS, org, "portal", clienteId, "edificios"],
    enabled: ativo && !!clienteId,
    queryFn: async () => {
      const linhas = await lerBms<EdificioPortal[]>(
        dbBms.from("bmg_beta_edificios").select(COLUNAS_EDIFICIO).eq("cliente_id", clienteId).eq("organization_id", org).is("deleted_at", null).order("nome"),
      );
      return soDoCliente(linhas, clienteId);
    },
  });
}

/** Os ativos dos edifícios do cliente (os ids vêm de usePortalEdificios, já filtrados pelo cliente). */
export function usePortalAtivos(clienteId: string, edificioIds: readonly string[]) {
  const { org, ativo } = usePortalEscopo();
  const ids = [...edificioIds].sort();
  return useQuery({
    queryKey: [CHAVE_BMS, org, "portal", clienteId, "ativos", ids.join(",")],
    enabled: ativo && ids.length > 0,
    queryFn: async () => {
      const linhas = await lerBms<AtivoPortal[]>(
        dbBms.from("bmg_beta_ativos").select(COLUNAS_ATIVO).in("edificio_id", ids).eq("organization_id", org).is("deleted_at", null)
          .order("piso", { nullsFirst: true }).order("nome").limit(5000),
      );
      return linhas.filter((a) => ids.includes(a.edificio_id));
    },
  });
}

export function usePortalContratos(clienteId: string) {
  const { org, ativo } = usePortalEscopo();
  return useQuery({
    queryKey: [CHAVE_BMS, org, "portal", clienteId, "contratos"],
    enabled: ativo && !!clienteId,
    queryFn: async () => {
      const linhas = await lerBms<ContratoPortal[]>(
        // os rascunhos são trabalho interno: nem chegam ao browser (o valor da avença de um rascunho não é para o cliente)
        dbBms.from("bmg_beta_contratos").select(COLUNAS_CONTRATO).eq("cliente_id", clienteId).eq("organization_id", org).neq("estado", "rascunho")
          .is("deleted_at", null).order("data_inicio", { ascending: false }),
      );
      return soDoCliente(linhas, clienteId);
    },
  });
}

/** As rotinas dos contratos do cliente (os ids vêm de usePortalContratos, já filtrados pelo cliente). */
export function usePortalRotinas(clienteId: string, contratoIds: readonly string[]) {
  const { org, ativo } = usePortalEscopo();
  const ids = [...contratoIds].sort();
  return useQuery({
    queryKey: [CHAVE_BMS, org, "portal", clienteId, "rotinas", ids.join(",")],
    enabled: ativo && ids.length > 0,
    queryFn: async () => {
      const linhas = await lerBms<RotinaPortal[]>(
        dbBms.from("bmg_beta_rotinas").select(COLUNAS_ROTINA).in("contrato_id", ids).eq("organization_id", org).eq("ativa", true).is("deleted_at", null)
          .order("nome"),
      );
      return linhas.filter((r) => ids.includes(r.contrato_id));
    },
  });
}

/** O máximo de pedidos que o portal traz. */
export const LIMITE_PEDIDOS_PORTAL = 500;

/** Os pedidos do cliente, já sem o que o cliente não vê (o valor só nas propostas). */
export function usePortalPedidos(clienteId: string) {
  const { org, ativo } = usePortalEscopo();
  return useQuery({
    queryKey: [CHAVE_BMS, org, "portal", clienteId, "pedidos"],
    enabled: ativo && !!clienteId,
    queryFn: async () => {
      const linhas = await lerBms<PedidoPortal[]>(
        dbBms.from("bmg_beta_pedidos").select(COLUNAS_PEDIDO).eq("cliente_id", clienteId).eq("organization_id", org).is("deleted_at", null)
          .order("created_at", { ascending: false }).limit(LIMITE_PEDIDOS_PORTAL),
      );
      return soDoCliente(linhas, clienteId).map(pedidoParaCliente);
    },
  });
}

/** Os pagamentos do cliente. Uma base ainda sem faturas lê-se como vazia. */
export function usePortalFaturas(clienteId: string) {
  const { org, ativo } = usePortalEscopo();
  return useQuery({
    queryKey: [CHAVE_BMS, org, "portal", clienteId, "faturas"],
    enabled: ativo && !!clienteId,
    queryFn: async () => {
      try {
        return await lerBms<FaturaPortal[]>(
          dbBms.from("bmg_beta_faturas").select("id, contrato_id, descricao, periodo_inicio, periodo_fim, total, vencimento, estado, pagamento_avisado_em, paga_em, documento").eq("cliente_id", clienteId).eq("organization_id", org).neq("estado", "anulada")
            .order("periodo_inicio", { ascending: false }).limit(200),
        );
      } catch (e) {
        if (tabelaEmFalta(e)) return [];
        throw e;
      }
    },
  });
}

/** O que está a ser feito agora nos edifícios do cliente (sem dizer quem). */
export function usePortalEmCurso(clienteId: string) {
  const { org, ativo } = usePortalEscopo();
  return useQuery({
    queryKey: [CHAVE_BMS, org, "portal", clienteId, "em-curso"],
    enabled: ativo && !!clienteId,
    refetchInterval: 60_000,
    queryFn: () => lerBms<EmCurso[]>(
      dbBms.from("bmg_beta_tarefas").select("id, edificio_id, ativo_id, titulo, checkin_em").eq("cliente_id", clienteId).eq("organization_id", org).eq("estado", "em_curso").is("deleted_at", null).order("checkin_em", { ascending: false }).limit(20)),
  });
}

/** Os últimos serviços feitos nos edifícios do cliente, para os documentos. */
export function useServicosDoCliente(clienteId: string) {
  const { org, ativo } = usePortalEscopo();
  return useQuery({
    queryKey: [CHAVE_BMS, org, "portal", clienteId, "servicos"],
    enabled: ativo && !!clienteId,
    queryFn: () => lerBms<{ id: string; edificio_id: string; titulo: string; servico: Servico; checkout_em: string }[]>(
      dbBms.from("bmg_beta_tarefas").select("id, edificio_id, titulo, servico, checkout_em").eq("cliente_id", clienteId).eq("organization_id", org).eq("estado", "concluida").is("deleted_at", null)
        .not("checkout_em", "is", null).order("checkout_em", { ascending: false }).limit(20)),
  });
}

/** Os serviços acabados há pouco nos edifícios do cliente e as estrelas que ele já deu. Uma base sem estrelas lê-se como sem nada a perguntar. */
export function useServicosPorAvaliar(clienteId: string, edificioIds: readonly string[]) {
  const { org, ativo } = usePortalEscopo(), ids = [...edificioIds].sort();
  return useQuery({
    // começa por «avaliacoes»: dar estrelas em qualquer sítio volta a ler isto
    queryKey: [CHAVE_BMS, org, "avaliacoes", "portal", clienteId, ids.join(",")],
    enabled: ativo && !!clienteId && ids.length > 0,
    refetchInterval: 5 * 60_000,
    queryFn: async (): Promise<ServicoPorAvaliar[]> => {
      const desde = new Date(Date.now() - DIAS_AVALIAR * 86_400_000).toISOString();
      try {
        const [servicos, dadas] = await Promise.all([
          lerBms<Omit<ServicoPorAvaliar, "avaliada_em">[]>(dbBms.from("bmg_beta_tarefas").select("id, edificio_id, titulo, origem, checkout_em").eq("cliente_id", clienteId).eq("organization_id", org).eq("estado", "concluida").is("deleted_at", null).gte("checkout_em", desde).order("checkout_em", { ascending: false }).limit(500)),
          // só se dão estrelas depois de o serviço acabar: as destes serviços também são recentes
          lerBms<{ tarefa_id: string; created_at: string }[]>(dbBms.from("bmg_beta_avaliacoes").select("tarefa_id, created_at").eq("organization_id", org).in("edificio_id", ids).gte("created_at", desde).limit(1000)),
        ]);
        const quando = new Map(dadas.map((a) => [a.tarefa_id, a.created_at]));
        return servicos.map((s) => ({ ...s, avaliada_em: quando.get(s.id) ?? null }));
      } catch (e) {
        if (tabelaEmFalta(e)) return [];
        throw e;
      }
    },
  });
}

// ---------------------------------------------------------------------------------------------------------------- escritas

export interface NovoPedidoPortal {
  cliente_id: string;
  edificio_id: string;
  ativo_id: string | null;
  tipo: TipoPedido;
  servico: Servico;
  titulo: string;
  descricao: string | null;
  fotos?: File[];
}

export interface PedidoEnviado {
  id: string;
  /** Preenchido quando o pedido ficou registado mas alguma foto não foi enviada. */
  avisoFotos: string | null;
  /** As fotos que falharam: podem tentar-se outra vez no mesmo pedido (useReenviarFotosPedidoPortal). */
  porEnviar: File[];
  /** Os caminhos já carregados no bucket (ligados ao pedido, ou por ligar se `porLigar`). */
  caminhos: string[];
  /** As fotos carregaram, mas a ligação ao pedido falhou. */
  porLigar: boolean;
}

function novoUuid(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return `${Date.now().toString(16)}-${Math.random().toString(16).slice(2)}`;
}

/** Carrega uma foto do pedido para `{org}/pedidos/{pedido}/{uuid}.jpg` (reduzida, se der). */
async function carregarFotoPedido(org: string, pedidoId: string, ficheiro: File): Promise<string> {
  const reduzida = await reduzirImagem(ficheiro);
  if (reduzida) return carregarFicheiroBms(`${org}/pedidos/${pedidoId}/${novoUuid()}.jpg`, reduzida, "image/jpeg");
  const ext = (ficheiro.name.split(".").pop() ?? "").toLowerCase();
  const extensao = /^(jpe?g|png|webp|heic|heif)$/.test(ext) ? ext : "jpg";
  return carregarFicheiroBms(`${org}/pedidos/${pedidoId}/${novoUuid()}.${extensao}`, ficheiro, ficheiro.type || undefined);
}

/**
 * Um pedido feito no portal: origem «portal», estado «recebido», sem preço. As fotos (só na avaria) vão para o bucket depois de o
 * pedido existir; se alguma falhar, o pedido fica registado e vem um aviso com o que falhou.
 */
export function useCriarPedidoPortal() {
  return useEscreverBms<NovoPedidoPortal, PedidoEnviado>(
    async ({ fotos, ...v }, org) => {
      const { id } = await lerBms<{ id: string }>(
        // pre_visualizacao: sem contas de cliente, quem cria aqui é a equipa «como o cliente»; o funil mostra a marca
        dbBms.from("bmg_beta_pedidos").insert({ ...v, organization_id: org, origem: "portal", pre_visualizacao: true, estado: "recebido", fotos: [] }).select("id").single(),
      );
      if (!fotos?.length) return { id, avisoFotos: null, porEnviar: [], caminhos: [], porLigar: false };
      return enviarFotosPedido(org, id, fotos, []);
    },
    (r, v) => r.avisoFotos ?? (v.tipo === "avaria" ? "Avaria reportada." : "Pedido enviado."),
  );
}

/** Carrega as fotos e liga ao pedido tudo o que já está no bucket. O que falhar fica em `porEnviar`, para tentar outra vez. */
async function enviarFotosPedido(org: string, id: string, ficheiros: File[], carregadas: string[]): Promise<PedidoEnviado> {
  const caminhos = [...carregadas];
  const porEnviar: File[] = [];
  const falhas: string[] = [];
  for (const f of ficheiros) {
    try {
      caminhos.push(await carregarFotoPedido(org, id, f));
    } catch (e) {
      porEnviar.push(f);
      falhas.push(`${f.name}: ${mensagemErro(e)}`);
    }
  }
  if (caminhos.length) {
    try {
      await lerBms(dbBms.from("bmg_beta_pedidos").update({ fotos: caminhos }).eq("id", id).eq("organization_id", org).select("id").single());
    } catch (e) {
      return { id, caminhos, porEnviar, porLigar: true, avisoFotos: `O pedido ficou registado, mas as fotos não ficaram ligadas a ele. ${mensagemErro(e)}` };
    }
  }
  const aviso = falhas.length
    ? `O pedido ficou registado, mas ${falhas.length === 1 ? "uma foto não foi enviada" : `${falhas.length} fotos não foram enviadas`}. ${falhas.join(" · ")}`
    : null;
  return { id, caminhos, porEnviar, porLigar: false, avisoFotos: aviso };
}

/** Tenta outra vez as fotos que falharam, no MESMO pedido (não cria outro). */
export function useReenviarFotosPedidoPortal() {
  return useEscreverBms<Pick<PedidoEnviado, "id" | "porEnviar" | "caminhos">, PedidoEnviado>(
    (v, org) => enviarFotosPedido(org, v.id, v.porEnviar, v.caminhos),
    (r) => r.avisoFotos ?? "Fotos enviadas.",
  );
}
