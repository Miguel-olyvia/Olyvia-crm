// BMG Services: o edifício em 3D, ligado à base (especificação, secções 7.3, 9.2, 11.2 e 20). Lê os ativos, a planta, a saúde, os
// pedidos, os técnicos em serviço e o levantamento, e entrega tudo ao Mundo (Mundo.tsx), que só mostra e deixa mexer. É leve: o
// three carrega-se à parte (carregarMundo.ts).
//  - Edificio3D: a ficha do edifício, para a equipa. Quem edita constrói; por baixo ficam os pedidos do cliente e o levantamento.
//  - Vista3DEdificio: o portal do cliente. Só vê, ou com `podeDecorar` arruma e decora (sem mexer na estrutura: 20.2).
import { Component, Suspense, lazy, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useAlteracoesAtivos, usePedirAlteracaoAtivo } from "@/hooks/bms/useAlteracoesAtivosBms";
import { orgDoPortal } from "@/lib/bms/ligacaoPortal";
import { mensagemErro, useAtivos, useGravarAtivo, useRetirarAtivo } from "@/hooks/bms/useBms";
import { useTarefas } from "@/hooks/bms/useOperacao";
import { useMedidas, useRegistarObjetos } from "@/hooks/bms/useLevantamentoBms";
import { useGravarPlanta, usePlantaEdificio } from "@/hooks/bms/usePlantaBms";
import { useSaudeDoEdificio } from "@/hooks/bms/useSaudeBms";
import { useModeloEdificio } from "@/hooks/bms/useTresDBms";
import type { EstadoTarefa } from "@/lib/bms/tiposOperacao";
import { PedidosEquipamento } from "../jogo/PedidosEquipamento";
import { ativoDoPedido, ativosAEsperaDeSair, equipamentosAEspera } from "../jogo/regrasAlteracoes";
import { GerarEdificio } from "../gerar/GerarEdificio";
import { Carregando, MaisDetalhes } from "../pecas";
import { PorRegistar } from "./PorRegistar";
import { nomeLivre } from "../tresd/modeloDoAtivo";
import { aparelhosNoDesenho } from "../gerar/regrasGerado";
import { LevantamentoEdificio } from "../tresd/Levantamento";
import { tabelaEmFalta } from "../tresd/regrasPlanta";
import { ArrumarRepetidos } from "./ArrumarRepetidos";
import { novoMundo, temWebGL } from "./carregarMundo";
import type { MundoProps, ObjetoTocado, PedidosPendentes, TecnicoEmServico } from "./Mundo";

const SEM_EDIFICIOS: readonly string[] = [];

export interface Edificio3DProps {
  edificioId: string; nomeEdificio?: string; podeEditar: boolean;
  /** O ativo escolhido fora do 3D (a lista da ficha): o 3D vai até ele. */ ativoSelecionadoId?: string | null;
  /** Tocar num ativo no 3D (ou num sítio vazio: null). */ aoSelecionarAtivo?: (id: string | null) => void;
  /** O supervisor manda um técnico ao ativo escolhido. */ aoDarOrdem?: (ativoId: string) => void;
}
export interface Vista3DEdificioProps {
  edificioId: string; nomeEdificio?: string; ativoSelecionadoId?: string | null; aoSelecionarAtivo?: (id: string | null) => void;
  /** O botão grande do cartão do ativo escolhido. Sem rótulo: «Reportar problema». */ acaoAtivo?: { rotulo?: string; aoClicar: (ativoId: string) => void };
  /** Mostrar os técnicos em serviço. Por omissão, sim. */ mostrarTecnicos?: boolean;
  /** Tocar num equipamento do desenho que ainda não é um ativo: pedir um técnico. */ aoPedirAjuda?: (o: ObjetoTocado) => void;
  /** O cliente pode decorar e mudar equipamentos de lugar; juntar ou tirar um equipamento é um pedido à BMG. */ podeDecorar?: boolean;
}
type Foco = NonNullable<MundoProps["foco"]>;

export function Edificio3D({ edificioId, nomeEdificio, podeEditar, ativoSelecionadoId, aoSelecionarAtivo, aoDarOrdem }: Edificio3DProps) {
  const ativos = useAtivos(edificioId), [foco, setFoco] = useState<Foco | null>(null), [ficheiros, setFicheiros] = useState(false);
  return (
    <div className="space-y-8">
      {podeEditar ? <GerarEdificio edificioId={edificioId} nome={nomeEdificio ?? "O edifício"} /> : null}
      <Vivo edificioId={edificioId} nome={nomeEdificio} papel="equipa" podeMudar={podeEditar} ativoSelecionadoId={ativoSelecionadoId} aoSelecionarAtivo={aoSelecionarAtivo} acao={aoDarOrdem ? { rotulo: "Mandar um técnico", aoClicar: aoDarOrdem } : undefined} foco={foco} />
      {podeEditar ? <PedidosEquipamento edificioId={edificioId} ativos={ativos.data ?? []} aoMostrar={(p) => setFoco((f) => ({ ...(p.acao === "apagar" && p.ativoId ? { tipo: "ativo" as const, id: p.ativoId } : { tipo: "pedido" as const, id: p.id }), n: (f?.n ?? 0) + 1 }))} emFocoId={foco?.tipo === "pedido" ? foco.id : null} /> : null}
      <MaisDetalhes rotulo="Ficheiros do levantamento" aberto={ficheiros} aoMudar={setFicheiros}><LevantamentoEdificio edificioId={edificioId} podeEditar={podeEditar} /></MaisDetalhes>
    </div>
  );
}
/** O técnico em serviço: vê onde está o que vai fazer, sem mexer em nada. */
export function Sitio3D({ edificioId, nomeEdificio, ativoId, tarefaId }: { edificioId: string; nomeEdificio?: string; ativoId: string | null; tarefaId?: string }) {
  const [sel, setSel] = useState<string | null>(ativoId);
  return <Vivo edificioId={edificioId} nome={nomeEdificio} papel="equipa" podeMudar={false} ativoSelecionadoId={sel} aoSelecionarAtivo={setSel} seguirTarefaId={tarefaId} baixo />;
}
export function Vista3DEdificio({ edificioId, nomeEdificio, ativoSelecionadoId, aoSelecionarAtivo, acaoAtivo, aoPedirAjuda, mostrarTecnicos = true, podeDecorar = false }: Vista3DEdificioProps) {
  return <Vivo edificioId={edificioId} nome={nomeEdificio} papel="cliente" podeMudar={podeDecorar} ativoSelecionadoId={ativoSelecionadoId} aoSelecionarAtivo={aoSelecionarAtivo} acao={acaoAtivo} aoPedirAjuda={aoPedirAjuda} semTecnicos={!mostrarTecnicos} />;
}

const EM_CURSO: readonly EstadoTarefa[] = ["em_curso"], CONCLUIDAS: readonly EstadoTarefa[] = ["concluida"];
/** Quanto tempo um técnico que acabou continua no 3D («Concluído»). */ const MOSTRAR_CONCLUIDA_MS = 15 * 60_000;
const ModeloLevantamento = lazy(() => import("./ModeloLevantamento"));

function useTecnicos(edificioId: string, ativo: boolean) {
  const emCurso = useTarefas({ edificioId, estados: EM_CURSO }, { refazerMs: 30_000, ativo }), ha = (emCurso.data ?? []).length > 0, [seguir, setSeguir] = useState(false);
  useEffect(() => { if (ha) setSeguir(true); }, [ha]);
  // as que acabaram há pouco só se leem quando houve alguém no edifício: servem para festejar
  const [desde] = useState(() => `${new Date(Date.now() - 7 * 86_400_000).toISOString().slice(0, 10)}T00:00:00Z`), feitas = useTarefas({ edificioId, estados: CONCLUIDAS, de: desde }, { refazerMs: 30_000, ativo: ativo && (ha || seguir) });
  const lista = useMemo<TecnicoEmServico[]>(() => {
    if (!ativo) return []; const agora = Date.now();
    return [
      ...(emCurso.data ?? []).filter((t) => t.checkin_em).map((t) => ({ tarefaId: t.id, ativoId: t.ativo_id, nome: t.tecnico_nome ?? "Técnico", checkin: t.checkin_em, duracaoMin: t.duracao_min, concluida: false })),
      ...(feitas.data ?? []).filter((t) => t.checkout_em && agora - new Date(t.checkout_em).getTime() < MOSTRAR_CONCLUIDA_MS).map((t) => ({ tarefaId: t.id, ativoId: t.ativo_id, nome: t.tecnico_nome ?? "Técnico", checkin: t.checkin_em, duracaoMin: t.duracao_min, concluida: true })),
    ];
  }, [ativo, emCurso.data, feitas.data]);
  return { lista, erro: ativo ? emCurso.error : null };
}

const Linha = ({ children, tentar, aTentar }: { children: ReactNode; tentar?: () => void; aTentar?: boolean }) => (
  <div role="status" className="flex flex-wrap items-center gap-3 rounded-3xl bg-[hsl(var(--bms-sol))] px-4 py-2 text-[hsl(var(--bms-sol-t))] text-sm"><p className="min-w-0 flex-1 break-words">{children}</p>{tentar ? <button type="button" disabled={aTentar} onClick={tentar} className="min-h-11 rounded-full bg-foreground/[0.06] px-4 text-sm font-semibold hover:bg-foreground/[0.06] disabled:opacity-50">{aTentar ? "A tentar…" : "Tentar de novo"}</button> : null}</div>
);

function Vivo({ edificioId, nome = "O edifício", papel, podeMudar, ativoSelecionadoId, aoSelecionarAtivo, acao, aoPedirAjuda, semTecnicos = false, foco = null, baixo = false, seguirTarefaId = null }: { seguirTarefaId?: string | null; /** Mais baixo, para caber no ecrã do técnico. */ baixo?: boolean; edificioId: string; nome?: string; papel: "equipa" | "cliente"; podeMudar: boolean; ativoSelecionadoId?: string | null; aoSelecionarAtivo?: (id: string | null) => void; acao?: Vista3DEdificioProps["acaoAtivo"]; aoPedirAjuda?: (o: ObjetoTocado) => void; semTecnicos?: boolean; foco?: Foco | null }) {
  const equipa = papel === "equipa", ativos = useAtivos(edificioId), planta = usePlantaEdificio(edificioId), saude = useSaudeDoEdificio(edificioId), alteracoes = useAlteracoesAtivos(edificioId), modelo = useModeloEdificio(edificioId), tecnicos = useTecnicos(edificioId, !semTecnicos);
  const gravar = useGravarPlanta(), pedir = usePedirAlteracaoAtivo(), criar = useGravarAtivo(), retirar = useRetirarAtivo(), registar = useRegistarObjetos(), levantamento = useMedidas(SEM_EDIFICIOS); // só para saber se a base já deixa registar
  const [Mundo, setMundo] = useState(() => novoMundo()), [semGl, setSemGl] = useState(() => !temWebGL()), [falhou, setFalhou] = useState<string | null>(null), [aTentar, setATentar] = useState(false), [vista, setVista] = useState<"maquete" | "levantamento" | null>(null);
  const lista = useMemo(() => ativos.data ?? [], [ativos.data]), l = alteracoes.data?.lista, pedidos = useMemo<PedidosPendentes | null>(() => (l ? { juntar: equipamentosAEspera(l), sair: ativosAEsperaDeSair(l) } : null), [l]);
  const ficheiro = modelo.modelo, comModelo = !!ficheiro && !!modelo.url && falhou !== ficheiro.id;
  // a versão da planta fixa-se quando se começa a construir: assim, se outra pessoa guardar entretanto, a base dá por isso. A planta
  // de partida também (as releituras não mexem no que se está a fazer)
  const versao = useRef<number | null>(null), [fixa, setFixa] = useState(false), p = planta.data, gravada = p?.construcao ?? null;
  if (!fixa && p && (p.versao ?? 0) >= (versao.current ?? 0)) versao.current = p.versao;

  const altura = baixo ? "h-[clamp(320px,46vh,460px)]" : "h-[clamp(400px,68vh,680px)]", moldura = `${altura} w-full overflow-hidden rounded-[2rem] bg-[#E8DFD0] shadow-cartao`;
  if (ativos.isLoading || planta.isLoading) return <div className={`${moldura} grid place-items-center`}><Carregando texto="A preparar o edifício…" /></div>;
  if (ativos.error) return <Linha tentar={() => void ativos.refetch()} aTentar={ativos.isFetching}>Não foi possível ler os ativos para o 3D ({mensagemErro(ativos.error)}).</Linha>;

  // só se constrói por cima de uma planta lida: por cima de uma leitura falhada apagava-se a que lá está
  const lida = planta.isSuccess && !!p, vazio = !gravada && !lista.length, podeAgora = podeMudar && lida && (!!gravada || !orgDoPortal()); // o cliente arruma o que a BMG já desenhou, não começa do zero
  const aviso = p?.semTabela ? "Nesta base ainda não se pode guardar. Pode experimentar à vontade." : p?.ilegivel ? "A planta gravada não se conseguiu ler. Ao guardar, fica esta no lugar dela." : p?.incompleta ? "Parte da planta gravada não se conseguiu ler. Ao guardar, fica só o que está à vista." : null;
  const podePedir = !equipa && !!alteracoes.data && !alteracoes.data.semTabela, tenta = async (f: () => Promise<unknown>, diz: string) => { try { await f(); return true; } catch (e) { console.warn(`BMG 3D: ${diz}`, e); return false; /* o porquê já apareceu ao utilizador (useEscreverBms e useGravar) */ } };
  const podeRegistar = podeAgora && !!gravada && levantamento.lidas && !levantamento.semSql;
  const mostra = vista ?? (comModelo && !gravada ? "levantamento" : "maquete");

  return (
    <section aria-label="O edifício em 3D" className="space-y-2">
      {comModelo ? <div role="group" aria-label="O que ver" className="inline-flex gap-1 rounded-full bg-card p-1 shadow-cartao">{([["maquete", "Edifício"], ["levantamento", "Levantamento"]] as const).map(([id, t]) => <button key={id} type="button" aria-pressed={mostra === id} onClick={() => setVista(id)} className={`min-h-11 rounded-full px-5 text-sm font-semibold ${mostra === id ? "bg-primary text-primary-foreground" : "hover:bg-foreground/[0.06]"}`}>{t}</button>)}</div> : null}
      {semGl ? <p className="rounded-3xl bg-card px-5 py-8 shadow-cartao text-sm text-muted-foreground">Este browser não mostra 3D. Os ativos estão todos na lista desta página.</p>
        : vazio && !podeAgora && mostra === "maquete" ? <p className="rounded-3xl bg-card px-5 py-8 shadow-cartao text-sm text-muted-foreground">{equipa ? "Ainda não há ativos nem planta neste edifício. O 3D aparece assim que houver." : "A BMG ainda está a preparar o 3D deste edifício."}</p>
          : <div className={moldura}>
            <Guarda key={`${mostra}`} aoTentar={() => setMundo(() => novoMundo())}>
              <Suspense fallback={<div className="grid h-full place-items-center"><Carregando texto="A montar a maquete…" /></div>}>
                {mostra === "levantamento" && ficheiro && modelo.url ? <ModeloLevantamento url={modelo.url} nome={ficheiro.nome_ficheiro} aoFalhar={() => { setFalhou(ficheiro.id); setVista(null); }} />
                  : <Mundo nome={nome} ativos={lista} gravada={gravada} papel={papel} podeMudar={podeAgora} saude={saude.error ? null : saude.saude} saudeALer={saude.isLoading} pedidos={pedidos} tecnicos={tecnicos.lista} seguirTarefaId={seguirTarefaId} semFicha={baixo} selecionadoId={ativoSelecionadoId} aoSelecionar={aoSelecionarAtivo} acao={acao ? { rotulo: acao.rotulo ?? "Reportar problema", aoClicar: acao.aoClicar } : null} foco={foco}
                    aviso={aviso} semGuardar={!!p?.semTabela} aGravar={gravar.isPending} aoErro={() => setSemGl(true)} aoComecar={() => setFixa(true)} aoAcabar={() => setFixa(false)}
                    aoGuardar={async (construcao, movidos) => { try { const r = await gravar.mutateAsync({ edificioId, construcao, versao: versao.current, movidos }); versao.current = r.versao; return r.porMover.length === 0; } catch (e) { console.warn("BMG 3D: a planta não ficou guardada.", e); return false; } }}
                    aoPedirEquipamento={podePedir ? (dados) => tenta(() => pedir.mutateAsync({ edificioId, acao: "juntar", dados }), "o pedido para juntar não ficou feito.") : undefined}
                    aoPedirTirar={podePedir ? (ativoId) => tenta(() => pedir.mutateAsync({ edificioId, acao: "apagar", ativoId }), "o pedido para tirar não ficou feito.") : undefined}
                    aoCriarAtivo={equipa ? async (d) => { try { return (await criar.mutateAsync({ dados: { ...ativoDoPedido(d), edificio_id: edificioId } })).id || true; } catch (e) { console.warn("BMG 3D: o equipamento não ficou criado.", e); return false; } } : undefined}
                    aoPedirAjuda={aoPedirAjuda} aoRegistarObjeto={podeRegistar ? (o) => tenta(() => registar.mutateAsync({ edificioId, objetos: [{ id: o.id, modelo: o.modelo, nome: nomeLivre(o.nome, lista.map((a) => a.nome)) }], portal: !equipa }), "o objeto não ficou registado como ativo.") : undefined}
                    aoRetirarAtivo={equipa ? (id) => tenta(() => retirar.mutateAsync({ id }), "o equipamento não foi retirado.") : undefined} />}
              </Suspense>
            </Guarda>
          </div>}
      {equipa && podeAgora && gravada && !p.semTabela && !p.incompleta && !baixo && !fixa && mostra === "maquete" ? <ArrumarRepetidos key={edificioId} gravada={gravada} ativos={lista} versao={p.versao} aGravar={gravar.isPending} aoGuardar={async (construcao) => { try { const r = await gravar.mutateAsync({ edificioId, construcao, versao: versao.current, movidos: {} }); versao.current = r.versao; return r.versao; } catch (e) { console.warn("BMG 3D: a planta arrumada não ficou guardada.", e); return null; } }} /> : null}
      {equipa && podeRegistar && !baixo && !fixa && mostra === "maquete" ? <PorRegistar aparelhos={aparelhosNoDesenho(gravada!)} ativos={lista} aTratar={registar.isPending} aoRegistar={(objetos) => tenta(() => registar.mutateAsync({ edificioId, objetos, portal: false }), "os aparelhos não ficaram registados.")} /> : null}
      {planta.error ? <Linha tentar={() => void planta.refetch()} aTentar={planta.isFetching}>{equipa ? `Não foi possível ler a planta (${mensagemErro(planta.error)}). O que se vê foi feito a partir dos ativos, e não se pode construir até ela se ler.` : "Não foi possível ler a planta do edifício. O que se vê é uma aproximação."}</Linha> : null}
      {saude.error ? <Linha>Não foi possível ler o estado dos equipamentos.</Linha> : saude.parcial ? <p role="status" className="text-xs text-muted-foreground">{saude.parcial}</p> : null}
      {tecnicos.erro && equipa ? <Linha>{tabelaEmFalta(tecnicos.erro) ? "Os técnicos em serviço ainda não aparecem no 3D: as tarefas não estão disponíveis nesta base." : `Não foi possível ler os técnicos em serviço (${mensagemErro(tecnicos.erro)}).`}</Linha> : null}
      {equipa && modelo.erro && !tabelaEmFalta(modelo.erro) ? <Linha>Não foi possível ler o levantamento ({mensagemErro(modelo.erro)}).</Linha> : ficheiro && (modelo.semEndereco || falhou === ficheiro.id) ? <Linha aTentar={aTentar} tentar={async () => { setATentar(true); try { await modelo.tentarDeNovo(); } finally { setFalhou(null); setATentar(false); } }}>O modelo do levantamento{equipa ? ` (${ficheiro.nome_ficheiro})` : ""} não abriu.</Linha> : null}
    </section>
  );
}

/** Se o ficheiro do 3D não carregar (rede, ou uma versão nova publicada a meio), diz-se e tenta-se outra vez. */
class Guarda extends Component<{ children: ReactNode; aoTentar: () => void }, { erro: boolean }> {
  state = { erro: false };
  static getDerivedStateFromError() { return { erro: true }; }
  componentDidCatch(e: unknown) { console.warn("BMG 3D: o 3D não abriu.", e); }
  render() {
    if (!this.state.erro) return this.props.children;
    return <div role="alert" className="grid h-full place-content-center justify-items-center gap-3 p-6 text-center"><p className="text-sm">O 3D não abriu. Pode ser da ligação, ou de uma versão nova que acabou de sair.</p><div className="flex flex-wrap justify-center gap-2"><button type="button" onClick={() => { this.props.aoTentar(); this.setState({ erro: false }); }} className="min-h-11 bg-primary px-5 text-sm font-semibold text-primary-foreground">Tentar de novo</button><button type="button" onClick={() => location.reload()} className="min-h-11 rounded-full bg-foreground/[0.06] px-5 text-sm">Abrir a página de novo</button></div></div>;
  }
}
