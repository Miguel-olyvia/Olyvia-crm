// BMLar Beta: o 3D do edifício na ficha (especificação, secções 7.3, 9.2, 11.2 e 20.4 fase 4 «Edifício vivo»). Este ficheiro é a
// ligação à base: lê os ativos, as tarefas, a planta construída, o modelo do levantamento, a saúde (as barras «Em dia») e os pedidos
// de equipamentos, e entrega tudo ao ecrã (visorEdificio.tsx), que é só apresentação. É leve (não importa three): a cena
// (Cena3D.tsx) carrega-se à parte, com reserva se não houver WebGL ou se o ficheiro do 3D não carregar.
//  - seletor de piso, tocar num ativo no 3D ou na lista da ficha (os dois sentidos), o cartão do ativo com a barra «Em dia»;
//  - a cor do estado de cada ativo, os marcadores (problema, técnico em serviço, à espera da BMG) e os equipamentos pedidos;
//  - «Mover ativos» (só quem edita): escolher um ativo, tocar no chão do piso, «Guardar posição» (pos_x, pos_y, pos_z);
//  - o boneco do técnico de cada tarefa em curso (refaz-se de 30 em 30 segundos); quando a tarefa conclui, sai com som e estrela;
//  - «Construir» (só quem edita): fazer o edifício à mão; o que se constrói passa a ser o 3D deste edifício (bmg_beta_plantas);
//  - por baixo, os pedidos de equipamentos do cliente (só quem edita) e o levantamento (vídeo, fotos e o modelo .glb);
//  - abre no piso dos técnicos em serviço, se estiverem todos no mesmo piso e ninguém tiver escolhido piso nem ativo.
// Vista3DEdificio é o mesmo 3D para o portal do cliente: sem «Mover ativos», sem levantamento e sem «Construir»; com
// `podeDecorar`, o cliente abre o editor em papel de cliente («Decorar e arrumar», especificação 20.2).
import { lazy, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { useAlteracoesAtivos } from "@/hooks/bms/useAlteracoesAtivosBms";
import { mensagemErro, useAtivos, useGravarAtivo } from "@/hooks/bms/useBms";
import { useTarefas } from "@/hooks/bms/useOperacao";
import { usePlantaEdificio } from "@/hooks/bms/usePlantaBms";
import { useSaudeDoEdificio } from "@/hooks/bms/useSaudeBms";
import { useModeloEdificio } from "@/hooks/bms/useTresDBms";
import type { EstadoTarefa } from "@/lib/bms/tiposOperacao";
import { PedidosEquipamento } from "../jogo/PedidosEquipamento";
import type { AlteracaoAtivo } from "../jogo/regrasAlteracoes";
import { Carregando, ErroLeitura } from "../pecas";
import { LevantamentoEdificio } from "./Levantamento";
import { tabelaEmFalta } from "./regrasPlanta";
import { VisorEdificio, type TarefaVisor, type VisorEdificioProps } from "./visorEdificio";

const ConstruirEdificio = lazy(() => import("./ConstruirEdificio"));

export interface Edificio3DProps {
  edificioId: string;
  /** O nome do edifício (título do modo «Construir»). */
  nomeEdificio?: string;
  podeEditar: boolean;
  /** O ativo escolhido fora do 3D (a lista da ficha): realça-o, muda para o piso dele e enquadra a câmara. */
  ativoSelecionadoId?: string | null;
  /** Tocar num ativo no 3D (ou num sítio vazio: null). */
  aoSelecionarAtivo?: (id: string | null) => void;
}

const EM_CURSO: readonly EstadoTarefa[] = ["em_curso"];
const CONCLUIDAS: readonly EstadoTarefa[] = ["concluida"];
const SEM_TAREFAS: readonly TarefaVisor[] = [];
/** Até quantos dias atrás (pela data prevista) se procuram as tarefas acabadas de concluir. */
const DIAS_CONCLUIDAS = 7;

type Foco = NonNullable<VisorEdificioProps["foco"]>;

export function Edificio3D({ edificioId, nomeEdificio, podeEditar, ativoSelecionadoId, aoSelecionarAtivo }: Edificio3DProps) {
  const ativos = useAtivos(edificioId);
  // o pedido (ou o ativo de um pedido) que a lista dos pedidos mandou mostrar no 3D
  const [foco, setFoco] = useState<Foco | null>(null);
  const mostrar = (p: AlteracaoAtivo) => setFoco((f) => {
    const n = (f?.n ?? 0) + 1;
    return p.acao === "apagar" && p.ativoId ? { tipo: "ativo", id: p.ativoId, n } : { tipo: "pedido", id: p.id, n };
  });
  return (
    <div className="space-y-8">
      <Vista3D edificioId={edificioId} nomeEdificio={nomeEdificio} podeEditar={podeEditar} ativoSelecionadoId={ativoSelecionadoId} aoSelecionarAtivo={aoSelecionarAtivo} foco={foco} />
      {podeEditar ? <PedidosEquipamento edificioId={edificioId} ativos={ativos.data ?? []} aoMostrar={mostrar} emFocoId={foco?.tipo === "pedido" ? foco.id : null} /> : null}
      <LevantamentoEdificio edificioId={edificioId} podeEditar={podeEditar} />
    </div>
  );
}

export interface Vista3DEdificioProps {
  edificioId: string;
  /** O nome do edifício (título do editor, em «Decorar e arrumar»). */
  nomeEdificio?: string;
  /** Seleção controlada de fora (a lista de ativos). */
  ativoSelecionadoId?: string | null;
  /** Tocar num ativo no 3D (ou no vazio: null). */
  aoSelecionarAtivo?: (id: string | null) => void;
  /** O botão grande do cartão do ativo escolhido. Sem rótulo: «Reportar problema». */
  acaoAtivo?: { rotulo?: string; aoClicar: (ativoId: string) => void };
  /** Mostrar os bonecos dos técnicos em serviço. Por omissão true. */
  mostrarTecnicos?: boolean;
  /**
   * O cliente pode decorar e mudar equipamentos de lugar: aparece «Decorar e arrumar», que abre o editor em papel de cliente (sem
   * mexer na estrutura; juntar ou tirar um equipamento é um pedido). Só com WebGL, a planta lida e sem modelo do levantamento.
   */
  podeDecorar?: boolean;
}

/** O 3D do edifício para o portal do cliente: o mesmo do Edificio3D, sem «Mover ativos», sem levantamento e sem «Construir». */
export function Vista3DEdificio({ edificioId, nomeEdificio, ativoSelecionadoId, aoSelecionarAtivo, acaoAtivo, mostrarTecnicos = true, podeDecorar = false }: Vista3DEdificioProps) {
  return (
    <Vista3D
      edificioId={edificioId}
      nomeEdificio={nomeEdificio}
      podeEditar={false}
      leitura
      ativoSelecionadoId={ativoSelecionadoId}
      aoSelecionarAtivo={aoSelecionarAtivo}
      acaoAtivo={acaoAtivo}
      mostrarTecnicos={mostrarTecnicos}
      podeDecorar={podeDecorar}
    />
  );
}

interface Vista3DProps extends Edificio3DProps {
  /** Só de leitura (portal): nada de edição e os textos não falam da «ficha». */
  leitura?: boolean;
  acaoAtivo?: Vista3DEdificioProps["acaoAtivo"];
  mostrarTecnicos?: boolean;
  podeDecorar?: boolean;
  foco?: Foco | null;
}

/** A ligação do visor à base: os dados chegam por aqui e o ecrã (VisorEdificio) só os mostra. */
function Vista3D({ edificioId, nomeEdificio, podeEditar: podeEditarPedido, ativoSelecionadoId, aoSelecionarAtivo, leitura = false, acaoAtivo, mostrarTecnicos = true, podeDecorar = false, foco = null }: Vista3DProps) {
  const podeEditar = podeEditarPedido && !leitura;
  const { data: ativos, isLoading, error } = useAtivos(edificioId);
  const tarefas = useTarefas({ edificioId, estados: EM_CURSO }, { refazerMs: 30_000, ativo: mostrarTecnicos });
  // as concluídas há pouco só se leem enquanto há (ou acabou de haver) técnicos no edifício: servem para festejar a tarefa que
  // acabou. Se esta leitura falhar, não há festa (o resto do 3D não depende dela).
  const [seguirConclusoes, setSeguirConclusoes] = useState(false);
  const [desde] = useState(() => `${new Date(Date.now() - DIAS_CONCLUIDAS * 86_400_000).toISOString().slice(0, 10)}T00:00:00Z`);
  const haEmCurso = (tarefas.data ?? []).some((t) => t.estado === "em_curso");
  const concluidas = useTarefas({ edificioId, estados: CONCLUIDAS, de: desde }, { refazerMs: 30_000, ativo: mostrarTecnicos && (haEmCurso || seguirConclusoes) });
  const idsConcluidas = useMemo(() => new Set((concluidas.data ?? []).map((t) => t.id)), [concluidas.data]);
  const modelo = useModeloEdificio(edificioId);
  const gravar = useGravarAtivo();
  const plantaGravada = usePlantaEdificio(edificioId);
  const saude = useSaudeDoEdificio(edificioId);
  const alteracoes = useAlteracoesAtivos(edificioId);

  const [modeloFalhou, setModeloFalhou] = useState<string | null>(null); // o id do modelo que não abriu
  const [aRefazerModelo, setARefazerModelo] = useState(false);
  /** Volta a ler o levantamento e pede um endereço novo para o modelo (os endereços duram 1 hora). */
  const tentarModeloDeNovo = async () => {
    setARefazerModelo(true);
    try {
      await modelo.tentarDeNovo();
    } finally {
      setModeloFalhou(null);
      setARefazerModelo(false);
    }
  };

  const lista = useMemo(() => ativos ?? [], [ativos]);
  const tarefasEmCurso = mostrarTecnicos ? tarefas.data ?? SEM_TAREFAS : SEM_TAREFAS;
  const modeloUrl = modelo.modelo && modeloFalhou !== modelo.modelo.id ? modelo.url : null;

  if (isLoading) return <Carregando texto="A preparar o 3D…" />;
  if (error) {
    return (
      <p role="status" className="border border-border bg-card px-4 py-3 text-sm text-muted-foreground">
        Não foi possível ler os ativos para o 3D. {leitura ? "Tente de novo daqui a pouco." : "A lista da ficha mostra o porquê."}
      </p>
    );
  }

  // só depois de lida a planta gravada: construir (ou decorar) por cima de uma leitura falhada apagava a que lá está
  const plantaLida = plantaGravada.isSuccess && !!plantaGravada.data;
  const tarefasLidas = ativos !== undefined && (!mostrarTecnicos || tarefas.data !== undefined || !!tarefas.error);

  // o modelo do levantamento: erro de leitura, sem endereço, ou não abriu. Nunca cair calado no 3D dos ativos.
  const nomeModelo = modelo.modelo?.nome_ficheiro;
  let avisoModelo: string | null = null;
  if (modelo.erro && !tabelaEmFalta(modelo.erro)) avisoModelo = `Não foi possível ler o modelo do levantamento (${mensagemErro(modelo.erro)}).`;
  else if (modelo.semEndereco) avisoModelo = `O modelo ${nomeModelo} está registado, mas não foi possível obter o endereço para o abrir.`;
  else if (modelo.modelo && modeloFalhou === modelo.modelo.id) avisoModelo = `O modelo ${nomeModelo} não abriu.`;

  return (
    <VisorEdificio
      ativos={lista}
      construcao={plantaGravada.data?.construcao ?? null}
      modeloUrl={modeloUrl}
      leitura={leitura}
      podeEditar={podeEditar}
      podeConstruir={podeEditar && plantaLida}
      podeDecorar={leitura && podeDecorar && plantaLida}
      editor={(papel, fechar) => (plantaGravada.data ? (
        <ConstruirEdificio
          edificioId={edificioId}
          nomeEdificio={nomeEdificio ?? "Edifício"}
          ativos={lista}
          gravada={plantaGravada.data}
          aoSair={fechar}
          papel={papel}
        />
      ) : null)}
      ativoSelecionadoId={ativoSelecionadoId}
      aoSelecionarAtivo={aoSelecionarAtivo}
      acaoAtivo={acaoAtivo}
      tarefasEmCurso={tarefasEmCurso}
      tarefasLidas={tarefasLidas}
      tarefasConcluidas={idsConcluidas}
      aoSeguirConclusoes={setSeguirConclusoes}
      barras={saude.error ? null : saude.saude?.barras ?? null}
      aLerEstado={saude.isLoading}
      erroEstado={!!saude.error}
      avisoEstado={saude.error ? null : saude.parcial}
      alteracoes={alteracoes.data?.lista}
      foco={foco}
      aGravarPosicao={gravar.isPending}
      aoGravarPosicao={(id, pos, feito) => gravar.mutate(
        { id, dados: pos ? { pos_x: pos.x, pos_y: pos.y, pos_z: pos.z } : { pos_x: null, pos_y: null, pos_z: null } },
        { onSuccess: feito },
      )}
      aoFalharModelo={() => setModeloFalhou(modelo.modelo?.id ?? null)}
      avisoTopo={plantaGravada.error && !leitura ? (
        <p role="status" className="border border-warning/60 bg-card px-4 py-3 text-sm">
          Não foi possível ler a planta construída ({mensagemErro(plantaGravada.error)}). Mostramos o 3D feito a partir dos ativos.
        </p>
      ) : null}
      avisosFim={(
        <>
          {tarefas.error ? (
            tabelaEmFalta(tarefas.error) ? (
              <p className="text-xs text-muted-foreground">Os técnicos em serviço ainda não aparecem no 3D: as tarefas não estão disponíveis nesta base.</p>
            ) : (
              <ErroLeitura erro={tarefas.error} />
            )
          ) : null}
          {avisoModelo ? (
            <div role="status" className="flex flex-wrap items-center gap-3 border border-warning/60 bg-card px-4 py-3 text-sm">
              <p className="min-w-0 flex-1 break-words">{avisoModelo} Mostramos o 3D feito a partir dos ativos.</p>
              <Button variant="outline" className="min-h-11 rounded-none" disabled={aRefazerModelo} onClick={() => void tentarModeloDeNovo()}>
                {aRefazerModelo ? "A tentar…" : "Tentar de novo"}
              </Button>
            </div>
          ) : null}
        </>
      )}
    />
  );
}
