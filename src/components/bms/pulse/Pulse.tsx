// BMLar Beta (18/12/2026): o Pulse do técnico (especificação, secções 11.1 a 11.3). Telemóvel primeiro (375 px).
// Hoje e «A seguir» (a agenda); tocar numa tarefa abre o detalhe (cliente, morada, mapa, a tarefa e o ativo).
// Ao chegar, um só botão verde: «Fazer check-in» pede a localização (nunca antes desse toque) e, a menos de RAIO_CHECKIN_M da morada,
// faz logo o check-in; o técnico entra no 3D. No fim, o mesmo sítio diz «Terminei». O check-out exige fotos e notas. A localização desliga-se no check-in, ao mudar
// de tarefa e ao sair do ecrã (regrasPulse.localizacaoLigada + useLocalizacao): não se segue o técnico entre serviços.
// Com `emMoldura` (um gestor no Overview) o ecrã é só de leitura: sem localização, sem check-in e sem check-out.
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { ArrowLeft, BookOpen, Camera, Check, ChevronRight, ExternalLink, Loader2, MapPin, X } from "lucide-react";
import { Button, type ButtonProps } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { mensagemErro } from "@/hooks/bms/useBms";
import { useFecharTarefa, useMarcarRecebida } from "@/hooks/bms/useOrdensBms";
import { vistaAberta } from "@/lib/verComo";
import { useGuiaDoPosto } from "@/hooks/bms/useGuiaBms";
import { usePassosDaTarefa } from "@/hooks/bms/usePassosBms";
import { useEnderecosAssinados, useTarefas, useTecnicosBeta } from "@/hooks/bms/useOperacao";
import {
  carregarFotoTarefa,
  useCheckin,
  useDevolverTarefa,
  useEdificiosPorId,
  useLocalTarefa,
  useAgora,
  useLocalizacao,
  useTarefaPorId,
  type EdificioCurto,
  type LocalTarefa,
  type Localizacao,
  FotoPorPreparar,
} from "@/hooks/bms/usePulseBms";
import { NOME_ESTADO_TAREFA, RAIO_CHECKIN_M, type EstadoTarefa, type Tarefa } from "@/lib/bms/tiposOperacao";
import { DIAS_DO_3D, abre3DDeFora, tecnicoDeFora } from "@/lib/bms/ligacaoParceiro";
import { cn } from "@/lib/utils";
import { JanelaMotivo } from "../fornecedores/pecasFornecedor";
import { GuiaDoPosto } from "../edificio/guia/GuiaDoPosto";
import { temGuia } from "../edificio/guia/regrasGuia";
import { PassosDaTarefa } from "../passos/PassosDaTarefa";
import { progresso, textoFaltam } from "../passos/regrasPassos";
import { BotaoSecundario, Carregando, Chip, Dados, ErroLeitura, Etiqueta, TOM, Vazio } from "../pecas";
import { Sitio3D } from "../mundo/Edificio3D";
import {
  AJUDA_LOCALIZACAO,
  TEXTO_LONGE,
  agruparPorDia,
  avaliarCheckin,
  chaveDia,
  dataPorExtenso,
  duracaoTexto,
  MAX_FOTOS_CHECKOUT,
  MAX_LETRAS_NOTAS,
  atrasada,
  textoAtraso,
  cedoParaCheckin,
  ms,
  posicaoValida,
  faltaParaCheckout,
  horaLisboa,
  horasPrevistas,
  intervaloDias,
  ligacaoMapa,
  localizacaoLigada,
  ordenarHoje,
  resumoDoDia,
  textoDistanciaCheckin,
  textoErroLocalizacao,
} from "./regrasPulse";

const ESTADOS_HOJE: readonly EstadoTarefa[] = ["atribuida", "em_curso", "concluida"];
const ESTADOS_ABERTOS: readonly EstadoTarefa[] = ["em_curso"];
const ESTADOS_SEGUIR: readonly EstadoTarefa[] = ["atribuida"];
const ESTADOS_ATRASADAS: readonly EstadoTarefa[] = ["atribuida"];

const TOM_ESTADO: Record<EstadoTarefa, "neutro" | "azul" | "ok" | "alerta" | "aviso"> = {
  por_atribuir: "aviso", atribuida: "neutro", em_curso: "azul", concluida: "ok", cancelada: "alerta",
};

/** O botão verde do técnico: chegar e terminar. `pulsa` só quando é a vez de lhe tocar. */
function BotaoVerde({ pulsa, className, children, ...props }: ButtonProps & { pulsa: boolean }) {
  return (
    <Button {...props} className={cn("bms-mola h-16 w-full gap-3 rounded-full bg-[hsl(var(--bms-verde))] text-lg font-bold text-white hover:bg-[hsl(var(--bms-verde)/0.92)] disabled:opacity-60", pulsa && "bms-pulsa", className)}>{children}</Button>
  );
}

/** A barra de ação ao alcance do polegar: presa ao fundo do ecrã (ou da moldura), com a margem do iPhone. */
function BarraAcao({ children }: { children: ReactNode }) {
  return (
    <div className="sticky bottom-0 z-10 -mx-4 mt-6 space-y-2 rounded-t-[1.75rem] bg-card px-4 pt-4 shadow-[0_-12px_28px_-18px_rgba(34,38,90,0.3)] pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
      {children}
    </div>
  );
}

export function Pulse({ pessoaId, emMoldura }: { pessoaId: string; emMoldura?: boolean }) {
  const [params] = useSearchParams(), navigate = useNavigate(), { hash } = useLocation();
  const tarefaId = params.get("tarefa");
  const agora = useAgora();
  const dia = chaveDia(agora);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const hoje = useMemo(() => intervaloDias(agora), [dia]);
  const [semanas, setSemanas] = useState<1 | 4>(1);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const seguinte = useMemo(() => intervaloDias(agora, 1, semanas * 7), [dia, semanas]);

  const tecnicos = useTecnicosBeta();
  const tecnico = tecnicos.data?.find((t) => t.pessoa_id === pessoaId);
  const qHoje = useTarefas({ tecnicoPessoaId: pessoaId, de: hoje.de, ate: hoje.ate, estados: ESTADOS_HOJE }, { refazerMs: 60_000 });
  const qAbertas = useTarefas({ tecnicoPessoaId: pessoaId, estados: ESTADOS_ABERTOS }, { refazerMs: 60_000 });
  // as atribuídas de dias anteriores que ficaram sem check-in (a base aceita-o sem limite depois da hora): entram em «Hoje»
  const qAtrasadas = useTarefas({ tecnicoPessoaId: pessoaId, ate: hoje.de, estados: ESTADOS_ATRASADAS }, { refazerMs: 60_000 });
  const qSeguir = useTarefas({ tecnicoPessoaId: pessoaId, de: seguinte.de, ate: seguinte.ate, estados: ESTADOS_SEGUIR });

  const listaHoje = useMemo(
    () => ordenarHoje([...(qAbertas.data ?? []), ...(qAtrasadas.data ?? []), ...(qHoje.data ?? [])]),
    [qAbertas.data, qAtrasadas.data, qHoje.data],
  );
  const listaSeguir = useMemo(() => agruparPorDia(qSeguir.data ?? []), [qSeguir.data]);
  const todas = useMemo(() => [...listaHoje, ...(qSeguir.data ?? [])], [listaHoje, qSeguir.data]);
  const edificios = useEdificiosPorId(todas.map((t) => t.edificio_id));
  const resumo = resumoDoDia(listaHoje, agora);
  const nasListas = tarefaId ? todas.find((t) => t.id === tarefaId) ?? null : null;
  const aCarregar = qHoje.isLoading || qAbertas.isLoading || qAtrasadas.isLoading;
  const erro = qHoje.error ?? qAbertas.error ?? qAtrasadas.error;
  const listasProntas = !aCarregar && !qSeguir.isLoading && !erro && !qSeguir.error;
  // `?tarefa=` que não está nas listas (por exemplo concluída de um dia anterior): lê-se pelo id
  const porId = useTarefaPorId(tarefaId, pessoaId, { ativo: !!tarefaId && listasProntas && !nasListas });
  const escolhida = nasListas ?? porId.data ?? null;

  // A localização: só a tarefa para a qual o técnico tocou em «Ativar a localização», e só enquanto está atribuída.
  const [pedidaPara, setPedidaPara] = useState<string | null>(null);
  const ligada = !emMoldura && localizacaoLigada(escolhida, pedidaPara);
  const localizacao = useLocalizacao(ligada);
  // ao mudar de tarefa (ou voltar à lista), o pedido cai: a localização só volta com um toque novo
  useEffect(() => {
    if (pedidaPara && pedidaPara !== tarefaId) setPedidaPara(null);
  }, [tarefaId, pedidaPara]);

  // o guia do posto abre-se por cima de tudo: numa emergência não se procura a tarefa
  const guiaDe = params.get("guia"), perto = [...new Set([...listaHoje, ...listaSeguir.flatMap((g) => g.tarefas)].map((t) => t.edificio_id))].slice(0, 3);
  const abrir = (id: string | null, campo: "tarefa" | "guia" = "tarefa") => {
    const p = new URLSearchParams(params);
    if (id) p.set(campo, id);
    else p.delete(campo);
    // o que está depois do «#» fica: para um técnico de fora é a ligação dele
    navigate({ search: p.toString(), hash });
  };

  return (
    <div className="mx-auto flex w-full max-w-md flex-col px-4 pb-4">
      {emMoldura ? (
        <p role="note" className="-mx-4 bg-secondary px-4 py-2.5 text-sm text-secondary-foreground">
          Está a ver o ecrã de {tecnico?.nome ?? "este técnico"}. Aqui só se vê.
        </p>
      ) : null}
      <header className="py-4">
        <Etiqueta>Pulse{tecnico ? ` · ${tecnico.empresa_nome}` : ""}</Etiqueta>
        <p className="bms-titulo mt-1 break-words text-3xl font-semibold leading-tight">{tecnico?.nome ?? "Técnico"}</p>
        <p className="text-sm text-muted-foreground">{primeiraMaiuscula(dataPorExtenso(agora))}</p>
      </header>

      {guiaDe ? (
        <div className="space-y-4 pb-6">
          <button type="button" onClick={() => abrir(null, "guia")} className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-primary"><ArrowLeft className="h-4 w-4" aria-hidden="true" />Voltar</button>
          <GuiaDoPosto edificioId={guiaDe} ativos={SEM_ATIVOS} podeEditar={false} />
        </div>
      ) : tarefaId ? (
        escolhida ? (
          <DetalheTarefa
            key={escolhida.id}
            tarefa={escolhida}
            agora={agora}
            soLeitura={!!emMoldura}
            souEu={!emMoldura && !!tecnico?.sou_eu}
            localizacao={localizacao}
            ligada={ligada}
            aoPedirLocalizacao={() => setPedidaPara(escolhida.id)}
            aoDesligarLocalizacao={() => setPedidaPara(null)}
            aoVoltar={() => abrir(null)}
            aoGuia={(e) => abrir(e, "guia")}
          />
        ) : erro || qSeguir.error || porId.error ? (
          <div className="space-y-4 py-6">
            <ErroLeitura erro={erro ?? qSeguir.error ?? porId.error} />
            <VoltarLista aoVoltar={() => abrir(null)} />
          </div>
        ) : !listasProntas || porId.isLoading ? (
          <Carregando />
        ) : (
          <div className="space-y-4 py-6">
            <p className="text-sm text-muted-foreground">Esta tarefa já não está na sua agenda.</p>
            <VoltarLista aoVoltar={() => abrir(null)} />
          </div>
        )
      ) : aCarregar ? (
        <Carregando />
      ) : erro ? (
        <div className="py-6"><ErroLeitura erro={erro} /></div>
      ) : (
        <>
          <section aria-labelledby="pulse-hoje" className="py-5">
            <h2 id="pulse-hoje" className="text-lg font-semibold">Hoje</h2>
            {resumo ? <p className="text-sm text-muted-foreground">{resumo}</p> : null}
            {listaHoje.length === 0 ? (
              <Vazio titulo="Hoje está livre." texto="As tarefas novas aparecem aqui." />
            ) : (
              <ul className="mt-3 space-y-2">
                {listaHoje.map((t) => (
                  <li key={t.id}><LinhaTarefa tarefa={t} edificio={edificios.data?.get(t.edificio_id)} aoAbrir={() => abrir(t.id)} agora={agora} /></li>
                ))}
              </ul>
            )}
          </section>
          {perto.length ? <div className="space-y-2 pb-1 pt-5">{perto.map((e) => <AtalhoGuia key={e} edificioId={e} nome={edificios.data?.get(e)?.nome} aoAbrir={(x) => abrir(x, "guia")} />)}</div> : null}
          <section aria-labelledby="pulse-seguir" className="py-5">
            <h2 id="pulse-seguir" className="text-lg font-semibold">A seguir</h2>
            <p className="text-sm text-muted-foreground">{semanas === 1 ? "Os próximos 7 dias." : "As próximas 4 semanas."}</p>
            {qSeguir.isLoading ? <Carregando /> : qSeguir.error ? <ErroLeitura erro={qSeguir.error} /> : listaSeguir.length === 0 ? (
              <p className="mt-2 text-sm text-muted-foreground">Nada marcado.</p>
            ) : (
              <div className="mt-3 space-y-4">
                {listaSeguir.map((g) => (
                  <div key={g.dia}>
                    <Etiqueta>{g.titulo}</Etiqueta>
                    <ul className="mt-1 space-y-2">
                      {g.tarefas.map((t) => (
                        <li key={t.id}><LinhaTarefa tarefa={t} edificio={edificios.data?.get(t.edificio_id)} aoAbrir={() => abrir(t.id)} compacta /></li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            )}
            {qSeguir.data ? <BotaoSecundario type="button" className="mt-4 w-full" onClick={() => setSemanas((s) => (s === 1 ? 4 : 1))}>{semanas === 1 ? "Ver as próximas 4 semanas" : "Ver só 7 dias"}</BotaoSecundario> : null}
          </section>
        </>
      )}
    </div>
  );
}

const SEM_ATIVOS: never[] = [];
/** O atalho para o guia do posto. Só aparece onde há um guia que se possa ler. */
function AtalhoGuia({ edificioId, nome, aoAbrir }: { edificioId: string; nome?: string; aoAbrir: (edificioId: string) => void }) {
  const q = useGuiaDoPosto(tecnicoDeFora() ? undefined : edificioId);
  if (!temGuia(q.data?.guia)) return null;
  return (
    <button type="button" onClick={() => aoAbrir(edificioId)} className="bms-mola bms-entra flex min-h-16 w-full items-center gap-3 rounded-3xl bg-card px-4 py-3 text-left shadow-cartao focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">
      <span className={cn("grid h-11 w-11 shrink-0 place-items-center rounded-2xl", TOM.alerta)}><BookOpen className="h-5 w-5" aria-hidden="true" /></span>
      <span className="min-w-0 flex-1"><span className="block font-bold">Emergências e contactos</span><span className="block break-words text-sm text-muted-foreground">{nome ? `Guia do posto: ${nome}` : "Guia do posto"}</span></span>
      <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
    </button>
  );
}

function primeiraMaiuscula(s: string): string {
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}

function VoltarLista({ aoVoltar }: { aoVoltar: () => void }) {
  return (
    <button type="button" onClick={aoVoltar} className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-primary">
      <ArrowLeft className="h-4 w-4" aria-hidden="true" />
      Voltar às tarefas
    </button>
  );
}

function LinhaTarefa({ tarefa: t, edificio, aoAbrir, compacta, agora }: { tarefa: Tarefa; edificio?: EdificioCurto; aoAbrir: () => void; compacta?: boolean; agora?: Date }) {
  const porFechar = !!agora && t.estado === "em_curso" && ms(t.inicio_previsto) < ms(intervaloDias(agora).de);
  const emAtraso = !!agora && atrasada(t, agora);
  // uma ordem de um supervisor que o técnico ainda não abriu (as rotinas não contam: são o dia a dia)
  const nova = t.estado === "atribuida" && t.recebida_em === null && t.origem !== "rotina";
  return (
    <button
      type="button"
      onClick={aoAbrir}
      className="flex min-h-11 w-full items-start gap-3 bms-mola bms-levanta rounded-3xl bg-card px-5 py-4 text-left shadow-cartao focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
    >
      <span className="w-12 shrink-0 pt-0.5 text-sm font-semibold tabular-nums">{horaLisboa(t.inicio_previsto)}</span>
      <span className="min-w-0 flex-1">
        <span className="block break-words font-medium leading-snug">{t.titulo}</span>
        <span className="block break-words text-sm text-muted-foreground">
          {edificio?.nome ?? "Edifício"}
          {` · ${duracaoTexto(t.duracao_min)}`}
        </span>
        {!compacta && edificio?.morada ? <span className="mt-0.5 flex items-start gap-1 text-sm text-muted-foreground"><MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" /><span className="min-w-0 break-words">{edificio.morada}</span></span> : null}
        {!compacta ? (
          <span className="mt-1.5 flex flex-wrap gap-1.5">
            {nova ? <span className="inline-flex items-center rounded-full bg-primary px-2.5 py-1 text-xs font-bold text-primary-foreground">Ordem nova</span> : <Chip tom={TOM_ESTADO[t.estado]}>{NOME_ESTADO_TAREFA[t.estado]}</Chip>}
            {porFechar ? <Chip tom="aviso">Por fechar desde {dataPorExtenso(t.inicio_previsto)}</Chip> : null}
            {emAtraso && agora ? <Chip tom="alerta">{textoAtraso(t.inicio_previsto, agora)}</Chip> : null}
          </span>
        ) : null}
      </span>
      <ChevronRight className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
    </button>
  );
}

// ---------------------------------------------------------------------------------------------------------------- detalhe

interface PropsDetalhe {
  tarefa: Tarefa;
  agora: Date;
  soLeitura: boolean;
  /** É o próprio técnico: só assim a ordem fica «vista». */ souEu: boolean;
  localizacao: Localizacao & { tentarOutraVez: () => void };
  ligada: boolean;
  aoPedirLocalizacao: () => void;
  aoDesligarLocalizacao: () => void;
  aoVoltar: () => void;
  aoGuia: (edificioId: string) => void;
}

function DetalheTarefa({ tarefa: t, agora, soLeitura, souEu, localizacao, ligada, aoPedirLocalizacao, aoDesligarLocalizacao, aoVoltar, aoGuia }: PropsDetalhe) {
  const local = useLocalTarefa(t);
  const { mutate: marcarRecebida } = useMarcarRecebida(), porVer = souEu && !vistaAberta() && t.estado === "atribuida" && t.recebida_em === null;
  const pediu = useRef(false);
  useEffect(() => { if (!porVer || pediu.current) return; pediu.current = true; marcarRecebida(t.id, { onError: (e) => console.warn("BMG Pulse: a ordem não ficou marcada como vista.", e) }); }, [porVer, t.id, marcarRecebida]);
  const edificio = local.data?.edificio;
  const mapa = ligacaoMapa(edificio);
  const ativo = local.data?.ativo;
  // acabou de fazer check-in: o ecrã sobe até ao 3D, para se ver o técnico a entrar
  const sitio = useRef<HTMLDivElement>(null), estadoAntes = useRef(t.estado);
  useEffect(() => {
    if (estadoAntes.current === "atribuida" && t.estado === "em_curso") sitio.current?.scrollIntoView?.({ block: "center", behavior: "smooth" });
    estadoAntes.current = t.estado;
  }, [t.estado]);

  return (
    <div className="flex flex-1 flex-col">
      <div className="pt-2"><VoltarLista aoVoltar={aoVoltar} /></div>
      <div className="space-y-1 pb-4">
        <div className="flex flex-wrap items-center gap-2">
          <Chip tom={TOM_ESTADO[t.estado]}>{NOME_ESTADO_TAREFA[t.estado]}</Chip>
          <span className="text-sm text-muted-foreground">{primeiraMaiuscula(dataPorExtenso(t.inicio_previsto))}, {horasPrevistas(t)}</span>
        </div>
        <h2 className="break-words text-2xl font-semibold leading-tight">{t.titulo}</h2>
      </div>

      {edificio && t.estado === "atribuida" && tecnicoDeFora() && !abre3DDeFora(t, agora) ? <p className="mb-4 rounded-[1.5rem] bg-muted px-4 py-3 text-sm text-muted-foreground">O edifício em 3D abre {DIAS_DO_3D} dias antes do serviço.</p>
        : edificio && (t.estado === "atribuida" || t.estado === "em_curso") ? <div ref={sitio} className="-mx-2 mb-4"><Sitio3D key={t.id} edificioId={edificio.id} nomeEdificio={edificio.nome} ativoId={t.ativo_id} tarefaId={t.id} /></div> : null}

      {local.isLoading ? <Carregando texto="A ler a morada…" /> : local.error ? <ErroLeitura erro={local.error} /> : (
        <Dados
          linhas={[
            { rotulo: "Cliente", valor: local.data?.cliente?.nome ?? null },
            { rotulo: "Edifício", valor: edificio?.nome ?? null },
            { rotulo: "Morada", valor: edificio?.morada ?? null },
            { rotulo: "Em que ativo", valor: ativo ? [ativo.nome, ativo.codigo, ativo.piso].filter(Boolean).join(" · ") : t.ativo_id ? null : "No edifício (sem ativo)" },
          ]}
        />
      )}
      {mapa ? (
        <a href={mapa} target="_blank" rel="noopener noreferrer" className="mt-3 inline-flex min-h-11 items-center gap-2 self-start text-sm font-semibold text-primary underline-offset-4 hover:underline">
          <MapPin className="h-4 w-4" aria-hidden="true" />
          Abrir no mapa
          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          <span className="sr-only">(abre noutro separador)</span>
        </a>
      ) : null}

      <section aria-labelledby="pulse-fazer" className="mt-5">
        <h3 id="pulse-fazer" className="mb-2 text-lg font-semibold">O que fazer</h3>
        <PassosDaTarefa tarefa={t} podeMarcar={!soLeitura} descricao={t.descricao?.trim() || t.titulo} />
        {t.especialidade ? <p className="mt-1 text-sm text-muted-foreground">Ofício: {t.especialidade}</p> : null}
      </section>
      {t.estado === "atribuida" || t.estado === "em_curso" ? <div className="mt-5"><AtalhoGuia edificioId={t.edificio_id} aoAbrir={aoGuia} /></div> : null}

      {t.estado === "atribuida" && !soLeitura && tecnicoDeFora() ? <NaoPossoIr tarefa={t} aoVoltar={aoVoltar} /> : null}

      {/* `contents`: a barra do botão prende-se ao fundo do ecrã logo desde o cimo da tarefa, e não só quando se chega aqui */}
      <div className="contents [&>p]:mt-8 [&>section]:mt-8">
        {soLeitura && (t.estado === "atribuida" || t.estado === "em_curso") ? (
          <p className="text-sm text-muted-foreground">
            {t.estado === "em_curso"
              ? `Em curso${t.checkin_em ? ` desde as ${horaLisboa(t.checkin_em)}` : ""}${textoDistanciaCheckin(t.checkin_distancia_m) ? `, check-in ${textoDistanciaCheckin(t.checkin_distancia_m)} do edifício` : ""}. O check-out é feito pelo técnico.`
              : "À espera do check-in do técnico."}
          </p>
        ) : t.estado === "atribuida" ? (
          cedoParaCheckin(t, agora) ? (
            <>
              <p className="text-sm text-muted-foreground">{cedoParaCheckin(t, agora)}</p>
              <BarraAcao>
                <BotaoVerde type="button" pulsa={false} disabled>Fazer check-in</BotaoVerde>
              </BarraAcao>
            </>
          ) : (
            <BlocoCheckin
              tarefa={t}
              edificio={edificio}
              edificioPronto={!local.isLoading}
              localizacao={localizacao}
              ligada={ligada}
              aoPedir={aoPedirLocalizacao}
              aoDesligar={aoDesligarLocalizacao}
            />
          )
        ) : t.estado === "em_curso" ? (
          <BlocoCheckout tarefa={t} equipamento={ativo?.tipo === "equipamento" ? ativo.nome : null} />
        ) : t.estado === "concluida" ? (
          <ResumoConcluida tarefa={t} />
        ) : t.estado === "cancelada" ? (
          <p className="text-sm text-muted-foreground">Tarefa cancelada.{t.motivo_cancelamento ? ` ${t.motivo_cancelamento}` : ""}</p>
        ) : (
          <p className="text-sm text-muted-foreground">Esta tarefa ainda não tem técnico.</p>
        )}
      </div>
    </div>
  );
}

/** Só para os técnicos de fora: os da casa falam com o supervisor. */
function NaoPossoIr({ tarefa, aoVoltar }: { tarefa: Tarefa; aoVoltar: () => void }) {
  const [aberta, setAberta] = useState(false), devolver = useDevolverTarefa();
  return (
    <>
      <BotaoSecundario type="button" className="mt-5 self-start" onClick={() => setAberta(true)}>Não posso ir</BotaoSecundario>
      {aberta ? <JanelaMotivo titulo="Não posso ir" descricao="O serviço sai da sua agenda e a BMG Services procura outra pessoa." botao="Devolver o serviço" exemplo="Por exemplo: nesse dia estou noutro serviço" fechar={() => setAberta(false)} gravar={async (motivo) => { await devolver.mutateAsync({ tarefaId: tarefa.id, motivo }); aoVoltar(); }} /> : null}
    </>
  );
}

// ---------------------------------------------------------------------------------------------------------------- check-in

interface PropsCheckin {
  tarefa: Tarefa;
  edificio: LocalTarefa["edificio"];
  edificioPronto: boolean;
  localizacao: Localizacao & { tentarOutraVez: () => void };
  ligada: boolean;
  aoPedir: () => void;
  aoDesligar: () => void;
}

function BlocoCheckin({ tarefa, edificio, edificioPronto, localizacao, ligada, aoPedir, aoDesligar }: PropsCheckin) {
  const checkin = useCheckin();
  const [feito, setFeito] = useState(false);
  // relógio de 5 em 5 s enquanto a localização está ligada: uma posição com mais de 1 minuto deixa de contar
  const agora = useAgora(ligada ? 5_000 : 60_000).getTime();
  const avaliacao = avaliarCheckin(localizacao.estado, localizacao.posicao, edificio, agora);
  const valida = posicaoValida(localizacao.posicao, agora);
  const pode = ligada && edificioPronto && avaliacao.pode && valida && !checkin.isPending;
  const precisao = localizacao.posicao?.precisao;

  // O toque no botão verde vale até se saber onde o técnico está: perto, faz-se logo; longe ou com erro, o toque cai e é preciso outro
  // (assim ninguém faz check-in só por passar à porta).
  const [quer, setQuer] = useState(false);
  const fazer = () => {
    if (!pode || !localizacao.posicao || !posicaoValida(localizacao.posicao, Date.now())) return;
    checkin.mutate({ tarefaId: tarefa.id, posicao: localizacao.posicao }, { onSuccess: () => { setFeito(true); aoDesligar(); } });
  };
  const fazerJa = useRef(fazer);
  fazerJa.current = fazer;
  const falhouLocalizacao = ligada && !!localizacao.erro && localizacao.erro !== "tempo" && !localizacao.posicao;
  useEffect(() => {
    if (!quer || !ligada) return;
    if (pode) { setQuer(false); fazerJa.current(); }
    else if (falhouLocalizacao || (edificioPronto && (avaliacao.motivo === "longe" || avaliacao.motivo === "desatualizada"))) setQuer(false);
  }, [quer, ligada, pode, falhouLocalizacao, edificioPronto, avaliacao.motivo]);
  // a ajuda para ligar a localização está mais abaixo do que o botão: traz-se para a vista
  const ajuda = useRef<HTMLElement>(null);
  useEffect(() => { if (falhouLocalizacao) ajuda.current?.scrollIntoView?.({ block: "center", behavior: "smooth" }); }, [falhouLocalizacao]);

  // o check-in passou: a localização já está desligada; espera-se a tarefa refeita (em curso)
  if (feito) return <Carregando texto="Check-in feito. A abrir a tarefa…" />;

  if (!ligada) {
    return (
      <>
        <section aria-labelledby="pulse-loc" className="space-y-2">
          <h3 id="pulse-loc" className="text-lg font-semibold">Já chegou?</h3>
          <p className="text-sm leading-relaxed text-muted-foreground">
            Quando chegar, toque no botão verde. A localização só é lida até ao check-in, para confirmar que está a menos de {RAIO_CHECKIN_M} m do edifício.
          </p>
        </section>
        <BarraAcao>
          <BotaoVerde type="button" pulsa onClick={() => { setQuer(true); aoPedir(); }}>
            <MapPin className="h-5 w-5" aria-hidden="true" />
            Fazer check-in
          </BotaoVerde>
        </BarraAcao>
      </>
    );
  }

  const erro = localizacao.erro;
  return (
    <>
      <section ref={ajuda} aria-labelledby="pulse-loc" className="space-y-3" aria-live="polite">
        <h3 id="pulse-loc" className="text-lg font-semibold">Check-in</h3>
        {erro && !localizacao.posicao ? (
          <div role="alert" className="space-y-3 rounded-2xl bg-[hsl(var(--bms-rosa))] text-[hsl(var(--bms-rosa-t))] p-4 text-sm">
            <p className="font-semibold text-destructive">{textoErroLocalizacao(erro)}</p>
            {erro === "negada" || erro === "sem_suporte" || erro === "indisponivel" ? (
              <div className="space-y-2">
                <p className="font-semibold">Como ligar a localização</p>
                <ul className="space-y-2">
                  {AJUDA_LOCALIZACAO.map((a) => (
                    <li key={a.onde}><span className="font-semibold">{a.onde}:</span> {a.passos}</li>
                  ))}
                </ul>
              </div>
            ) : null}
            <Button type="button" variant="outline" className="min-h-11" onClick={localizacao.tentarOutraVez}>Tentar outra vez</Button>
          </div>
        ) : (
          <>
            <p className={cn("flex items-center gap-2 text-base font-semibold", avaliacao.motivo === "longe" && "text-destructive")}>
              {avaliacao.motivo === "a_procurar" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <MapPin className="h-4 w-4" aria-hidden="true" />}
              {avaliacao.texto}
            </p>
            {precisao != null && precisao > RAIO_CHECKIN_M ? (
              <p className="text-sm text-muted-foreground">O sinal do GPS está fraco (cerca de {Math.round(precisao)} m). Vá para a rua, junto à entrada.</p>
            ) : null}
            {erro === "tempo" && avaliacao.motivo !== "desatualizada" ? <p className="text-sm text-muted-foreground">{textoErroLocalizacao("tempo")}</p> : null}
            {avaliacao.motivo === "desatualizada" ? (
              <Button type="button" variant="outline" className="min-h-11" onClick={localizacao.tentarOutraVez}>Tentar outra vez</Button>
            ) : null}
          </>
        )}
        {checkin.error ? <p role="alert" className="text-sm font-semibold text-destructive">{mensagemErro(checkin.error)}</p> : null}
        <button type="button" onClick={aoDesligar} className="inline-flex min-h-11 items-center text-sm text-muted-foreground underline underline-offset-4">
          Desligar a localização
        </button>
      </section>
      <BarraAcao>
        <BotaoVerde type="button" pulsa={pode} disabled={!pode} onClick={fazer} aria-describedby={!pode && !checkin.isPending ? `checkin-ajuda-${tarefa.id}` : undefined}>
          {checkin.isPending ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" /> : <MapPin className="h-5 w-5" aria-hidden="true" />}
          Fazer check-in
        </BotaoVerde>
        {!pode && !checkin.isPending ? (
          <p id={`checkin-ajuda-${tarefa.id}`} className="text-center text-xs text-muted-foreground">
            {avaliacao.motivo === "longe" ? `${avaliacao.texto} ${TEXTO_LONGE}` : avaliacao.motivo === "desatualizada" ? avaliacao.texto : erro && !localizacao.posicao ? "Sem localização não é possível fazer o check-in." : "À espera da sua localização."}
          </p>
        ) : null}
      </BarraAcao>
    </>
  );
}

// ---------------------------------------------------------------------------------------------------------------- check-out

interface FotoLocal {
  chave: number;
  ficheiro: File;
  url: string;
  /** O caminho no bucket depois de carregada (não se carrega outra vez ao tentar de novo). */
  caminho?: string;
  falhou?: boolean;
}

let seqFoto = 0;
const urlLocal = (f: File) => (typeof URL !== "undefined" && typeof URL.createObjectURL === "function" ? URL.createObjectURL(f) : "");
const libertar = (u: string) => {
  if (u && typeof URL !== "undefined" && typeof URL.revokeObjectURL === "function") URL.revokeObjectURL(u);
};

function BlocoCheckout({ tarefa, equipamento }: { tarefa: Tarefa; /** O nome do equipamento, se a tarefa for num. */ equipamento: string | null }) {
  const checkout = useFecharTarefa(), p = usePassosDaTarefa(tarefa.id).data;
  const agora = useAgora();
  /** Já tocou em «Terminei»: só então se pedem as fotos e as notas. */
  const [aFechar, setAFechar] = useState(false);
  const minutos = tarefa.checkin_em ? Math.max(0, (agora.getTime() - new Date(tarefa.checkin_em).getTime()) / 60_000) : null;
  const [resolvido, setResolvido] = useState<boolean | null>(null);
  const [fotos, setFotos] = useState<FotoLocal[]>([]);
  const [notas, setNotas] = useState("");
  const [mostrarFalta, setMostrarFalta] = useState(false);
  const [aCarregar, setACarregar] = useState(false);
  const [erroFoto, setErroFoto] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const focou = useRef(false);
  const atuais = useRef<FotoLocal[]>([]);
  atuais.current = fotos;
  useEffect(() => () => atuais.current.forEach((f) => libertar(f.url)), []);

  const falta = [...faltaParaCheckout(fotos.length, notas), ...(equipamento && resolvido === null ? ["Diga se o equipamento ficou a funcionar."] : [])];
  const ocupado = aCarregar || checkout.isPending;

  const juntar = (lista: File[]) => {
    const cabem = Math.max(0, MAX_FOTOS_CHECKOUT - atuais.current.length);
    const imagens = lista.filter((f) => f.type.startsWith("image/") || f.type === "");
    const novas = imagens.slice(0, cabem).map((f) => ({ chave: ++seqFoto, ficheiro: f, url: urlLocal(f) }));
    setErroFoto(imagens.length > cabem ? `No máximo ${MAX_FOTOS_CHECKOUT} fotos. ${imagens.length - cabem === 1 ? "Uma ficou" : `${imagens.length - cabem} ficaram`} de fora.` : null);
    if (novas.length) setFotos((a) => [...a, ...novas]);
  };
  const tirar = (chave: number) => {
    setFotos((a) => {
      const fora = a.find((f) => f.chave === chave);
      if (fora) libertar(fora.url);
      return a.filter((f) => f.chave !== chave);
    });
    setErroFoto(null);
  };

  const submeter = async () => {
    if (falta.length) { setMostrarFalta(true); return; }
    if (ocupado) return;
    setErroFoto(null);
    setACarregar(true);
    const lista = [...atuais.current];
    for (let i = 0; i < lista.length; i++) {
      const f = lista[i];
      if (f.caminho) continue;
      try {
        const caminho = await carregarFotoTarefa(tarefa.organization_id, tarefa.id, f.ficheiro);
        lista[i] = { ...f, caminho, falhou: false };
        setFotos((a) => a.map((x) => (x.chave === f.chave ? { ...x, caminho, falhou: false } : x)));
      } catch (e) {
        setFotos((a) => a.map((x) => (x.chave === f.chave ? { ...x, falhou: true } : x)));
        // a base recusa fotos fora de uma tarefa em curso ou de quem não é o técnico dela: a mensagem dela diz porquê
        setErroFoto(e instanceof FotoPorPreparar ? `A foto ${i + 1} não se conseguiu preparar neste telemóvel. Retire-a e tire outra com a câmara. As notas ficam guardadas.`
          : `A foto ${i + 1} não carregou: ${mensagemErro(e)} Toque outra vez em «Fechar o serviço». As notas ficam guardadas.`);
        setACarregar(false);
        return;
      }
    }
    setACarregar(false);
    checkout.mutate(
      { tarefaId: tarefa.id, notas, fotos: lista.map((f) => f.caminho!), resolvido: equipamento ? resolvido : null },
      {
        onError: (e) => {
          // BMS102 depois de carregar: a base não encontrou alguma foto. Esquecem-se os caminhos para se carregarem de novo.
          if (/^BMS102:/.test((e as { message?: string } | null)?.message ?? "")) {
            setFotos((a) => a.map((x) => ({ ...x, caminho: undefined, falhou: false })));
          }
        },
      },
    );
  };

  // já fechou: espera-se a tarefa refeita (concluída), sem deixar fechar outra vez
  if (checkout.isSuccess) return <div className="mt-8"><Carregando texto="Serviço fechado. A abrir o resumo…" /></div>;

  if (!aFechar) {
    return (
      <>
        <section aria-labelledby="pulse-checkout">
          <h3 id="pulse-checkout" className="text-lg font-semibold">Em curso</h3>
          <p className="text-sm text-muted-foreground">
            {tarefa.checkin_em ? `Check-in às ${horaLisboa(tarefa.checkin_em)}` : "Check-in feito"}
            {textoDistanciaCheckin(tarefa.checkin_distancia_m) ? `, ${textoDistanciaCheckin(tarefa.checkin_distancia_m)} do edifício` : ""}.
            {minutos !== null && minutos >= 1 ? ` Está aqui há ${duracaoTexto(minutos)}.` : ""}
          </p>
        </section>
        <BarraAcao>
          {/* pulsa quando passa o tempo previsto: até lá está a trabalhar, e o botão espera sossegado */}
          <BotaoVerde type="button" pulsa={minutos !== null && minutos >= tarefa.duracao_min} onClick={() => setAFechar(true)}>
            <Check className="h-5 w-5" aria-hidden="true" />
            Terminei
          </BotaoVerde>
        </BarraAcao>
      </>
    );
  }

  return (
    <>
      <section aria-labelledby="pulse-checkout" className="space-y-5">
        <div>
          <h3 id="pulse-checkout" ref={(h) => { if (h && !focou.current) { focou.current = true; h.focus({ preventScroll: true }); h.scrollIntoView?.({ block: "start", behavior: "smooth" }); } }} tabIndex={-1} className="scroll-mt-4 text-lg font-semibold outline-none">Mostre como ficou</h3>
          <p className="text-sm text-muted-foreground">
            {tarefa.checkin_em ? `Check-in às ${horaLisboa(tarefa.checkin_em)}` : "Check-in feito"}
            {textoDistanciaCheckin(tarefa.checkin_distancia_m) ? `, ${textoDistanciaCheckin(tarefa.checkin_distancia_m)} do edifício` : ""}.
            {" "}Junte as fotos e as notas para fechar.
          </p>
          {p && textoFaltam(progresso(p.passos, p.feitos).faltam) ? <p className={cn("mt-3 rounded-2xl px-4 py-3 text-[15px]", TOM.aviso)}>{textoFaltam(progresso(p.passos, p.feitos).faltam)} Pode fechar na mesma: diga nas notas porquê.</p> : null}
        </div>

        {equipamento ? (
          <div className="space-y-2" role="radiogroup" aria-label="O equipamento ficou a funcionar?">
            <p className="break-words font-bold">{equipamento} ficou a funcionar?</p>
            <div className="grid grid-cols-2 gap-2">
              {([[true, "Sim"], [false, "Ainda não"]] as const).map(([v, nome]) => (
                <button key={nome} type="button" role="radio" aria-checked={resolvido === v} disabled={ocupado} onClick={() => setResolvido(v)} className={cn("bms-mola min-h-12 rounded-full font-bold shadow-cartao", resolvido === v ? "bg-primary text-primary-foreground" : "bg-card")}>{nome}</button>
              ))}
            </div>
          </div>
        ) : null}

        <div className="space-y-2">
          <p className="text-[13px] font-semibold text-muted-foreground">Fotos (pelo menos uma, até {MAX_FOTOS_CHECKOUT})</p>
          {fotos.length ? (
            <ul className="flex flex-wrap gap-3">
              {fotos.map((f, k) => (
                <li key={f.chave} className="relative">
                  {f.url ? (
                    <img src={f.url} alt={`Foto ${k + 1}`} width={96} height={96} className={cn("h-24 w-24 rounded-2xl object-cover", f.falhou && "ring-[3px] ring-destructive")} />
                  ) : (
                    <span className="grid h-24 w-24 place-items-center rounded-2xl bg-muted p-1 text-center text-xs text-muted-foreground">{f.ficheiro.name}</span>
                  )}
                  {f.falhou ? <span className="absolute inset-x-0 bottom-0 bg-destructive px-1 text-center text-xs font-semibold text-destructive-foreground">Não carregou</span> : null}
                  {f.caminho ? <span className="absolute inset-x-0 bottom-0 bg-foreground/80 px-1 text-center text-xs text-background">Carregada</span> : null}
                  <button
                    type="button"
                    aria-label={`Tirar a foto ${k + 1}`}
                    disabled={ocupado}
                    onClick={() => tirar(f.chave)}
                    className="absolute -right-3 -top-3 grid h-11 w-11 place-items-center"
                  >
                    <span className="grid h-7 w-7 place-items-center rounded-full bg-card shadow-cartao"><X className="h-3.5 w-3.5" aria-hidden="true" /></span>
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          <input
            ref={input}
            id={`fotos-${tarefa.id}`}
            type="file"
            accept="image/*"
            capture="environment"
            multiple
            className="sr-only"
            aria-label="Tirar ou escolher fotos"
            onChange={(e) => { juntar(Array.from(e.target.files ?? [])); e.target.value = ""; }}
          />
          <BotaoSecundario type="button" className="w-full" disabled={ocupado || fotos.length >= MAX_FOTOS_CHECKOUT} onClick={() => input.current?.click()}>
            <Camera className="mr-2 h-4 w-4" aria-hidden="true" />
            {fotos.length ? "Juntar mais fotos" : "Tirar fotos"}
          </BotaoSecundario>
        </div>

        <div className="space-y-1.5">
          <label htmlFor={`notas-${tarefa.id}`} className="text-[13px] font-semibold text-muted-foreground">Notas do que fez</label>
          <Textarea
            id={`notas-${tarefa.id}`}
            value={notas}
            onChange={(e) => setNotas(e.target.value)}
            disabled={ocupado}
            rows={4}
            maxLength={MAX_LETRAS_NOTAS}
            aria-describedby={`notas-conta-${tarefa.id}`}
            className="text-base"
            placeholder="O que fez, o que encontrou, o que ficou por fazer."
          />
          <p id={`notas-conta-${tarefa.id}`} className="text-right text-xs text-muted-foreground">{notas.length} de {MAX_LETRAS_NOTAS} letras</p>
        </div>

        {mostrarFalta && falta.length ? (
          <div role="alert" className="rounded-2xl bg-[hsl(var(--bms-rosa))] text-[hsl(var(--bms-rosa-t))] p-3 text-sm text-destructive">
            <p className="font-semibold">Falta:</p>
            <ul className="list-inside list-disc">{falta.map((f) => <li key={f}>{f}</li>)}</ul>
          </div>
        ) : null}
        {erroFoto ? <p role="alert" className="text-sm font-semibold text-destructive">{erroFoto}</p> : null}
        {checkout.error ? <p role="alert" className="text-sm font-semibold text-destructive">{mensagemErro(checkout.error)}</p> : null}
      </section>
      <BarraAcao>
        <BotaoVerde type="button" pulsa={!falta.length && !ocupado} disabled={ocupado} aria-disabled={falta.length > 0} onClick={() => void submeter()}>
          {ocupado ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" /> : <Check className="h-5 w-5" aria-hidden="true" />}
          {aCarregar ? "A carregar as fotos" : checkout.isPending ? "A fechar" : "Fechar o serviço"}
        </BotaoVerde>
        {falta.length && !ocupado ? <p className="text-center text-xs text-muted-foreground">{falta.join(" ")}</p> : null}
      </BarraAcao>
    </>
  );
}

// ---------------------------------------------------------------------------------------------------------------- concluída

function ResumoConcluida({ tarefa: t }: { tarefa: Tarefa }) {
  // a quem não tem conta a base diz só quantas fotos entregou
  const fotos = t.fotos_fecho ?? [], entregues = (t as Tarefa & { n_fotos?: number }).n_fotos ?? 0;
  const enderecos = useEnderecosAssinados(fotos);
  const tempo = t.checkin_em && t.checkout_em ? duracaoTexto((new Date(t.checkout_em).getTime() - new Date(t.checkin_em).getTime()) / 60_000) : null;
  return (
    <section aria-labelledby="pulse-feita" className="space-y-4">
      <h3 id="pulse-feita" className="text-lg font-semibold">Concluída</h3>
      <Dados
        linhas={[
          { rotulo: "Check-in", valor: t.checkin_em ? [horaLisboa(t.checkin_em), textoDistanciaCheckin(t.checkin_distancia_m)].filter(Boolean).join(", ") : null },
          { rotulo: "Check-out", valor: t.checkout_em ? horaLisboa(t.checkout_em) : null },
          { rotulo: "Tempo no local", valor: tempo },
          // com as fotos à vista por baixo, a linha não se repete
          ...(fotos.length ? [] : [{ rotulo: "Fotos", valor: entregues ? `${entregues} ${entregues === 1 ? "entregue" : "entregues"}` : null }]),
          { rotulo: "Notas", valor: t.notas_fecho ? <span className="whitespace-pre-wrap">{t.notas_fecho}</span> : null },
        ]}
      />
      {fotos.length ? (
        <div>
          <Etiqueta>Fotos</Etiqueta>
          {enderecos.isLoading ? <Carregando texto="A abrir as fotos…" /> : enderecos.error ? <ErroLeitura erro={enderecos.error} /> : (
            <ul className="mt-2 grid grid-cols-3 gap-2">
              {fotos.map((c, k) => {
                const url = enderecos.data?.[c];
                return (
                  <li key={c}>
                    {url ? (
                      <a href={url} target="_blank" rel="noopener noreferrer" className="block">
                        <img src={url} alt={`Foto ${k + 1} do check-out`} className="aspect-square w-full rounded-2xl object-cover" />
                      </a>
                    ) : (
                      <span className="grid aspect-square place-items-center rounded-2xl bg-muted text-xs text-muted-foreground">Sem prévia</span>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      ) : null}
    </section>
  );
}
