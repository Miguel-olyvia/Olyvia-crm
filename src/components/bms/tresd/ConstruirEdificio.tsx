// BMLar Beta: liga o modo «Construir» (Construtor.tsx) à base: parte da planta gravada (ou da automática, na primeira vez) e guarda
// em bmg_beta_plantas, com a posição dos ativos que mudaram de sítio. Carrega-se só quando a pessoa carrega em «Construir».
// Os equipamentos (especificação 20.2): o cliente PEDE para juntar ou tirar (bmg_beta_alteracoes_ativos, a BMG valida); a equipa
// cria logo o ativo. O Construtor só recebe funções: os hooks vivem aqui.
import { useEffect, useMemo, useRef, useState } from "react";
import { useTarefas } from "@/hooks/bms/useOperacao";
import type { EstadoTarefa } from "@/lib/bms/tiposOperacao";
import { useAlteracoesAtivos, usePedirAlteracaoAtivo } from "@/hooks/bms/useAlteracoesAtivosBms";
import { useGravarAtivo, useRetirarAtivo } from "@/hooks/bms/useBms";
import { useGravarPlanta, type PlantaGravada } from "@/hooks/bms/usePlantaBms";
import { useSaudeDoEdificio } from "@/hooks/bms/useSaudeBms";
import { ativoDoPedido, ativosAEsperaDeSair, equipamentosAEspera } from "../jogo/regrasAlteracoes";
import { Construtor, type PedidosPendentes, type TecnicoEmServico } from "./Construtor";
import { construcaoDaPlanta } from "./regrasConstrucao";
import type { Papel } from "./regrasConstrutor";
import { gerarPlanta, type AtivoPlanta } from "./regrasPlanta";

export interface ConstruirEdificioProps {
  edificioId: string;
  nomeEdificio: string;
  ativos: readonly AtivoPlanta[];
  /** A planta lida da base (o botão «Construir» só aparece depois de lida). */
  gravada: PlantaGravada;
  aoSair: () => void;
  /** Quem usa o editor: a equipa da BMG (por omissão) constrói tudo; o cliente só decora, arruma e pede equipamentos. */
  papel?: Papel;
}

const EM_CURSO: readonly EstadoTarefa[] = ["em_curso"];
const CONCLUIDAS: readonly EstadoTarefa[] = ["concluida"];
/** Durante quanto tempo um técnico que acabou continua no 3D, com a barra cheia («Concluído»). */
const MOSTRAR_CONCLUIDA_MS = 15 * 60_000;

export default function ConstruirEdificio({ edificioId, nomeEdificio, ativos, gravada, aoSair, papel = "equipa" }: ConstruirEdificioProps) {
  const gravar = useGravarPlanta();
  const alteracoes = useAlteracoesAtivos(edificioId);
  const pedir = usePedirAlteracaoAtivo();
  const criar = useGravarAtivo();
  const retirar = useRetirarAtivo();
  // a saúde real do edifício (a mesma da ficha), para o painel «O seu edifício» ao lado do ambiente
  const saude = useSaudeDoEdificio(edificioId);
  // os técnicos com check-in (fase C, «Ver a viver»): os em curso e, enquanto os houver, os que acabaram há pouco (barra cheia)
  const emCurso = useTarefas({ edificioId, estados: EM_CURSO }, { refazerMs: 30_000 });
  const haEmCurso = (emCurso.data ?? []).length > 0;
  const [seguir, setSeguir] = useState(false);
  useEffect(() => { if (haEmCurso) setSeguir(true); }, [haEmCurso]);
  const [desde] = useState(() => `${new Date(Date.now() - 7 * 86_400_000).toISOString().slice(0, 10)}T00:00:00Z`);
  const concluidas = useTarefas({ edificioId, estados: CONCLUIDAS, de: desde }, { refazerMs: 30_000, ativo: haEmCurso || seguir });
  const tecnicos = useMemo<TecnicoEmServico[]>(() => {
    const agora = Date.now();
    const ativas = (emCurso.data ?? []).filter((t) => t.ativo_id && t.checkin_em)
      .map((t) => ({ tarefaId: t.id, ativoId: t.ativo_id!, nome: t.tecnico_nome ?? "Técnico", checkin: t.checkin_em, duracaoMin: t.duracao_min, concluida: false }));
    const acabadas = (concluidas.data ?? []).filter((t) => t.ativo_id && t.checkout_em && agora - new Date(t.checkout_em).getTime() < MOSTRAR_CONCLUIDA_MS)
      .map((t) => ({ tarefaId: t.id, ativoId: t.ativo_id!, nome: t.tecnico_nome ?? "Técnico", checkin: t.checkin_em, duracaoMin: t.duracao_min, concluida: true }));
    return [...ativas, ...acabadas];
  }, [emCurso.data, concluidas.data]);
  // a planta de partida e a versão fixam-se ao abrir: as releituras da base não mexem no que a pessoa está a construir
  const inicial = useRef(gravada?.construcao ?? null).current;
  const versao = useRef<number | null>(gravada?.versao ?? null);
  const partida = useMemo(() => inicial ?? construcaoDaPlanta(gerarPlanta(ativos), ativos), [inicial, ativos]);
  const partidaFixa = useRef(partida).current;
  const aviso = gravada?.semTabela
    ? "Nesta base ainda não se pode guardar a planta (falta correr o SQL do Construir). Pode experimentar à vontade."
    : gravada?.ilegivel ? "A planta gravada não se conseguiu ler. Ao guardar, fica esta no lugar dela."
    : gravada?.incompleta ? "Parte da planta gravada não se conseguiu ler. Ao guardar, fica só o que está à vista." : null;
  // os pedidos à espera da BMG (para os marcar no 3D); só se pode pedir quando a lista se leu e a tabela existe
  const lista = alteracoes.data?.lista;
  const pendentes = useMemo<PedidosPendentes | null>(() => (lista ? { juntar: equipamentosAEspera(lista), sair: ativosAEsperaDeSair(lista) } : null), [lista]);
  const podePedir = papel === "cliente" && !!alteracoes.data && !alteracoes.data.semTabela;
  return (
    <Construtor
      nomeEdificio={nomeEdificio}
      edificioId={edificioId}
      ativos={ativos}
      inicial={partidaFixa}
      aviso={aviso}
      aGravar={gravar.isPending}
      semGuardar={!!gravada?.semTabela}
      papel={papel}
      pedidosPendentes={pendentes}
      saude={saude.saude}
      saudeALer={saude.isLoading}
      tecnicos={tecnicos}
      aoGuardar={async (construcao, movidos) => {
        try {
          const r = await gravar.mutateAsync({ edificioId, construcao, versao: versao.current, movidos });
          versao.current = r.versao;
          return r.porMover.length === 0;
        } catch (e) {
          console.warn("[planta] a planta não ficou guardada:", e);
          return false; // o aviso com o porquê já apareceu (useEscreverBms)
        }
      }}
      aoPedirEquipamento={podePedir ? async (dados) => {
        try {
          await pedir.mutateAsync({ edificioId, acao: "juntar", dados });
          return true;
        } catch (e) {
          console.warn("[pedidos de equipamentos] o pedido para juntar não ficou feito:", e);
          return false; // o aviso com o porquê já apareceu (useEscreverBms)
        }
      } : undefined}
      aoPedirTirar={podePedir ? async (ativoId) => {
        try {
          await pedir.mutateAsync({ edificioId, acao: "apagar", ativoId });
          return true;
        } catch (e) {
          console.warn("[pedidos de equipamentos] o pedido para tirar não ficou feito:", e);
          return false;
        }
      } : undefined}
      aoCriarAtivo={papel === "equipa" ? async (d) => {
        try {
          const ativo = await criar.mutateAsync({ dados: { ...ativoDoPedido(d), edificio_id: edificioId } });
          return ativo.id || true; // o id deixa o Construtor guardar a rotação com que foi pousado
        } catch (e) {
          console.warn("[ativos] o equipamento não ficou criado:", e);
          return false; // o aviso com o porquê já apareceu (useGravar)
        }
      } : undefined}
      aoRetirarAtivo={papel === "equipa" ? async (ativoId) => {
        try {
          await retirar.mutateAsync({ id: ativoId });
          return true;
        } catch (e) {
          console.warn("[ativos] o equipamento não foi retirado:", e);
          return false; // o aviso com o porquê já apareceu (useGravar)
        }
      } : undefined}
      aoSair={aoSair}
    />
  );
}
