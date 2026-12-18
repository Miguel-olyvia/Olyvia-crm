// BMLar Beta: o 3D do edifício na ficha (especificação, secções 7.3, 9.2 e 11.2). Este ficheiro é leve (não importa three): a cena
// (Cena3D.tsx) carrega-se à parte, com reserva se não houver WebGL ou se o ficheiro do 3D não carregar (por exemplo depois de um deploy).
//  - seletor de piso («Todos» ou um piso), tocar num ativo no 3D ou na lista da ficha (os dois sentidos), alertas com texto;
//  - «Mover ativos» (só quem edita): escolher um ativo, tocar no chão do piso, «Guardar posição» (pos_x, pos_y, pos_z);
//  - o boneco do técnico de cada tarefa em curso (refaz-se de 30 em 30 segundos; quando a tarefa conclui, sai);
//  - «Construir» (só quem edita): fazer o edifício à mão (salas, paredes, portas, janelas, objetos, andares e caves); o que se
//    constrói passa a ser o 3D deste edifício, com os ativos por cima (Construtor.tsx, bmg_beta_plantas);
//  - por baixo, o levantamento (vídeo, fotos e o modelo .glb);
//  - abre no piso dos técnicos em serviço, se estiverem todos no mesmo piso e ninguém tiver escolhido piso nem ativo.
// Vista3DEdificio é o mesmo 3D só de leitura (portal do cliente): sem «Mover ativos», sem levantamento, sem edição.
import { Component, Suspense, lazy, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Hammer, Move } from "lucide-react";
import { Button } from "@/components/ui/button";
import { mensagemErro, useAtivos, useGravarAtivo } from "@/hooks/bms/useBms";
import { useTarefas } from "@/hooks/bms/useOperacao";
import { usePlantaEdificio } from "@/hooks/bms/usePlantaBms";
import { useModeloEdificio } from "@/hooks/bms/useTresDBms";
import { forceReload } from "@/lib/recargaDeploy";
import { isModuleLoadError } from "@/lib/sentry/scrub";
import { NOME_ESTADO, NOME_TIPO } from "@/lib/bms/tipos";
import type { EstadoTarefa } from "@/lib/bms/tiposOperacao";
import { cn } from "@/lib/utils";
import { BotaoPrincipal, Carregando, Chip, ErroLeitura, Etiqueta } from "../pecas";
import { novaCena, temWebGL } from "./carregarCena";
import type { InfoAtivo3D } from "./Cena3D";
import { LevantamentoEdificio } from "./Levantamento";
import { bonecosDasTarefas, gerarPlanta, pisoInicialComTecnicos, tabelaEmFalta, temAlerta } from "./regrasPlanta";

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
const arred = (n: number) => Math.round(n * 100) / 100;

/** Se a cena falhar (o ficheiro do 3D não carregou, ou o WebGL rebentou), a ficha continua: aviso curto e o que fazer. */
class Falha3DBms extends Component<{ tentarDeNovo: () => void; children: ReactNode }, { erro: unknown; falhou: boolean }> {
  state = { erro: null as unknown, falhou: false };
  static getDerivedStateFromError(erro: unknown) { return { erro, falhou: true }; }
  componentDidCatch(e: unknown) { console.warn("[3D do edifício] a cena falhou:", e); }
  render() {
    if (!this.state.falhou) return this.props.children;
    const versao = isModuleLoadError(this.state.erro);
    return (
      <div role="status" className="flex h-full flex-col items-start justify-center gap-3 p-6 text-sm">
        <p>{versao ? "Há uma versão nova da aplicação. Recarregue a página para ver o 3D." : "O 3D não abriu neste momento. A lista de ativos continua a funcionar."}</p>
        {versao ? (
          <Button className="min-h-11 rounded-none" onClick={forceReload}>Recarregar a página</Button>
        ) : (
          <Button variant="outline" className="min-h-11 rounded-none" onClick={this.props.tentarDeNovo}>Tentar de novo</Button>
        )}
      </div>
    );
  }
}

export function Edificio3D({ edificioId, nomeEdificio, podeEditar, ativoSelecionadoId, aoSelecionarAtivo }: Edificio3DProps) {
  return (
    <div className="space-y-8">
      <Vista3D edificioId={edificioId} nomeEdificio={nomeEdificio} podeEditar={podeEditar} ativoSelecionadoId={ativoSelecionadoId} aoSelecionarAtivo={aoSelecionarAtivo} />
      <LevantamentoEdificio edificioId={edificioId} podeEditar={podeEditar} />
    </div>
  );
}

export interface Vista3DEdificioProps {
  edificioId: string;
  /** Seleção controlada de fora (a lista de ativos). */
  ativoSelecionadoId?: string | null;
  /** Tocar num ativo no 3D (ou no vazio: null). */
  aoSelecionarAtivo?: (id: string | null) => void;
  /** Botão no cartão do ativo selecionado, por exemplo «Reportar avaria». */
  acaoAtivo?: { rotulo: string; aoClicar: (ativoId: string) => void };
  /** Mostrar os bonecos dos técnicos em serviço. Por omissão true. */
  mostrarTecnicos?: boolean;
}

/** O 3D do edifício só de leitura (portal do cliente): o mesmo do Edificio3D, sem «Mover ativos», sem levantamento e sem edição. */
export function Vista3DEdificio({ edificioId, ativoSelecionadoId, aoSelecionarAtivo, acaoAtivo, mostrarTecnicos = true }: Vista3DEdificioProps) {
  return (
    <Vista3D
      edificioId={edificioId}
      podeEditar={false}
      leitura
      ativoSelecionadoId={ativoSelecionadoId}
      aoSelecionarAtivo={aoSelecionarAtivo}
      acaoAtivo={acaoAtivo}
      mostrarTecnicos={mostrarTecnicos}
    />
  );
}

interface Vista3DProps extends Edificio3DProps {
  /** Só de leitura (portal): nada de edição e os textos não falam da «ficha». */
  leitura?: boolean;
  acaoAtivo?: Vista3DEdificioProps["acaoAtivo"];
  mostrarTecnicos?: boolean;
}

function Vista3D({ edificioId, nomeEdificio, podeEditar: podeEditarPedido, ativoSelecionadoId, aoSelecionarAtivo, leitura = false, acaoAtivo, mostrarTecnicos = true }: Vista3DProps) {
  const podeEditar = podeEditarPedido && !leitura;
  const ondeLista = leitura ? "na lista de ativos" : "na lista da ficha";
  const { data: ativos, isLoading, error } = useAtivos(edificioId);
  const tarefas = useTarefas({ edificioId, estados: EM_CURSO }, { refazerMs: 30_000, ativo: mostrarTecnicos });
  const modelo = useModeloEdificio(edificioId);
  const gravar = useGravarAtivo();
  const plantaGravada = usePlantaEdificio(edificioId);
  const [aConstruir, setAConstruir] = useState(false);
  const [cena, setCena] = useState(() => ({ Cena: novaCena(), n: 0 }));
  const [webgl] = useState(() => temWebGL());

  // seleção: controlada pela ficha (ativoSelecionadoId) ou interna, se a ficha não a passar
  const controlada = ativoSelecionadoId !== undefined;
  const [selInterna, setSelInterna] = useState<string | null>(null);
  const sel = controlada ? (ativoSelecionadoId ?? null) : selInterna;
  const tratada = useRef<string | null>(null); // a última seleção já tratada (a que veio do 3D não volta a mexer na câmara)
  /** Já se decidiu o piso de abertura (pelo técnico em serviço) ou a pessoa já escolheu piso ou ativo: não se muda mais sozinho. */
  const aberturaDecidida = useRef(false);

  const [piso, setPiso] = useState<string | null>(null); // null = todos
  const [enquadrar, setEnquadrar] = useState<{ n: number; alvo: "piso" | "ativo" }>({ n: 0, alvo: "piso" });
  const [mover, setMover] = useState(false);
  const [provisoria, setProvisoria] = useState<{ id: string; x: number; z: number; y: number } | null>(null);
  const [modeloFalhou, setModeloFalhou] = useState<string | null>(null); // o id do modelo que não abriu
  const [contextoPerdido, setContextoPerdido] = useState(false);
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
  const novaCenaLimpa = () => { setContextoPerdido(false); setCena((c) => ({ Cena: novaCena(), n: c.n + 1 })); };

  const lista = useMemo(() => ativos ?? [], [ativos]);
  const modeloUrl = modelo.modelo && modeloFalhou !== modelo.modelo.id ? modelo.url : null;
  // o que foi construído à mão; com o modelo do levantamento à vista, manda o modelo
  const construcao = modeloUrl ? null : plantaGravada.data?.construcao ?? null;
  const planta = useMemo(
    () => gerarPlanta(lista, { construcao, ...(provisoria ? { provisorias: { [provisoria.id]: { x: provisoria.x, z: provisoria.z, y: provisoria.y } } } : {}) }),
    [lista, provisoria, construcao],
  );
  const construido = planta.pisos.some((p) => p.construido);
  const info = useMemo(() => {
    const m: Record<string, InfoAtivo3D> = {};
    for (const a of lista) m[a.id] = { nome: a.nome, codigo: a.codigo, estado: a.estado };
    return m;
  }, [lista]);
  const bonecos = useMemo(() => (mostrarTecnicos ? bonecosDasTarefas(tarefas.data ?? [], planta) : []), [mostrarTecnicos, tarefas.data, planta]);
  const ativoSel = sel ? lista.find((a) => a.id === sel) : undefined;
  const colSel = sel ? planta.porAtivo[sel] : undefined;

  function escolher(id: string | null) {
    if (id) aberturaDecidida.current = true;
    tratada.current = id;
    if (!controlada) setSelInterna(id);
    if (mover && provisoria && provisoria.id !== id) setProvisoria(null);
    aoSelecionarAtivo?.(id);
  }

  // seleção vinda de fora (a lista da ficha): muda para o piso do ativo e enquadra-o
  useEffect(() => {
    if (sel === tratada.current) return;
    if (!sel) { tratada.current = null; return; }
    const c = planta.porAtivo[sel];
    if (!c) return; // os ativos ainda não chegaram: trata-se quando chegarem
    tratada.current = sel;
    aberturaDecidida.current = true;
    setPiso(c.piso);
    setEnquadrar((e) => ({ n: e.n + 1, alvo: "ativo" }));
    if (provisoria && provisoria.id !== sel) setProvisoria(null);
  }, [sel, planta, provisoria]);

  // ao abrir: com técnicos em serviço todos no mesmo piso, e sem piso nem ativo escolhidos, abre nesse piso (uma vez só: a
  // releitura de 30 em 30 segundos não volta a mudar a vista)
  const tarefasLidas = !mostrarTecnicos || tarefas.data !== undefined || !!tarefas.error;
  useEffect(() => {
    if (aberturaDecidida.current || ativos === undefined || !tarefasLidas) return;
    aberturaDecidida.current = true;
    if (sel || piso !== null) return;
    const inicial = pisoInicialComTecnicos(bonecos, planta.pisos);
    if (inicial) {
      setPiso(inicial);
      setEnquadrar((e) => ({ n: e.n + 1, alvo: "piso" }));
    }
  }, [ativos, tarefasLidas, sel, piso, bonecos, planta]);

  // no modo «Mover ativos», mostra-se só o piso do ativo escolhido (o toque no chão é nesse piso)
  useEffect(() => {
    if (mover && colSel && piso !== colSel.piso) {
      setPiso(colSel.piso);
      setEnquadrar((e) => ({ n: e.n + 1, alvo: "piso" }));
    }
  }, [mover, colSel, piso]);

  if (isLoading) return <Carregando texto="A preparar o 3D…" />;
  if (error) {
    return (
      <p role="status" className="border border-border bg-card px-4 py-3 text-sm text-muted-foreground">
        Não foi possível ler os ativos para o 3D. {leitura ? "Tente de novo daqui a pouco." : "A lista da ficha mostra o porquê."}
      </p>
    );
  }

  const escolherPiso = (k: string | null) => {
    aberturaDecidida.current = true;
    setPiso(k);
    setEnquadrar((e) => ({ n: e.n + 1, alvo: "piso" }));
  };
  const nAlertas = lista.filter((a) => temAlerta(a.estado)).length;
  const rotulo = [
    `3D do edifício com ${planta.pisos.length} ${planta.pisos.length === 1 ? "piso" : "pisos"} e ${lista.length} ativos`,
    nAlertas ? `${nAlertas} com problema` : "",
    bonecos.length ? `${bonecos.length} ${bonecos.length === 1 ? "técnico" : "técnicos"} em serviço` : "",
  ].filter(Boolean).join(", ") + `. Os mesmos ativos estão ${ondeLista}.`;
  const aColocar = mover && !!colSel;
  const semNada = lista.length === 0 && !modeloUrl && !construido;
  // só depois de lida a planta gravada: construir por cima de uma leitura falhada apagava a que lá está
  const podeConstruir = podeEditar && webgl && plantaGravada.isSuccess;

  return (
    <section aria-label="3D do edifício" className="space-y-3">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0 space-y-1">
          <p className="text-sm text-muted-foreground">
            {modeloUrl ? "Modelo do levantamento." : construido ? "Construído à mão no modo Construir." : "Feito a partir dos ativos, até haver o modelo do levantamento."} Toque num ativo para o ver.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {podeConstruir ? (
            <Button
              variant="outline"
              className="min-h-11 gap-2 rounded-none text-xs font-semibold uppercase tracking-[0.14em]"
              onClick={() => { setMover(false); setProvisoria(null); setAConstruir(true); }}
            >
              <Hammer className="h-4 w-4" aria-hidden="true" />
              Construir
            </Button>
          ) : null}
          {podeEditar && webgl && !semNada ? (
            <Button
              variant={mover ? "default" : "outline"}
              aria-pressed={mover}
              className="min-h-11 gap-2 rounded-none text-xs font-semibold uppercase tracking-[0.14em]"
              onClick={() => { setMover((m) => !m); setProvisoria(null); }}
            >
              <Move className="h-4 w-4" aria-hidden="true" />
              {mover ? "Sair de mover" : "Mover ativos"}
            </Button>
          ) : null}
        </div>
      </div>
      {aConstruir && plantaGravada.data ? (
        <Falha3DBms tentarDeNovo={() => setAConstruir(false)}>
          <Suspense fallback={null}>
            <ConstruirEdificio
              edificioId={edificioId}
              nomeEdificio={nomeEdificio ?? "Edifício"}
              ativos={lista}
              gravada={plantaGravada.data}
              aoSair={() => setAConstruir(false)}
            />
          </Suspense>
        </Falha3DBms>
      ) : null}
      {plantaGravada.error && !leitura ? (
        <p role="status" className="border border-warning/60 bg-card px-4 py-3 text-sm">
          Não foi possível ler a planta construída ({mensagemErro(plantaGravada.error)}). Mostramos o 3D feito a partir dos ativos.
        </p>
      ) : null}

      {planta.pisos.length > 1 ? (
        <div role="group" aria-label="Piso a mostrar" className="flex flex-wrap gap-2">
          {[{ chave: null as string | null, nome: "Todos" }, ...planta.pisos].map((p) => {
            const ativo = piso === p.chave;
            const bloqueado = mover && !!colSel && p.chave !== colSel.piso;
            return (
              <button
                key={p.chave ?? "todos"}
                type="button"
                aria-pressed={ativo}
                disabled={bloqueado}
                onClick={() => escolherPiso(p.chave)}
                className={cn(
                  "min-h-11 min-w-11 border px-4 text-xs font-semibold uppercase tracking-[0.14em] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40",
                  ativo ? "border-foreground bg-foreground text-background" : "border-border bg-background text-foreground hover:border-foreground",
                )}
              >
                {p.nome}
              </button>
            );
          })}
        </div>
      ) : null}

      {semNada ? (
        <p className="border border-dashed border-border bg-card px-4 py-6 text-sm text-muted-foreground">
          Ainda não há ativos neste edifício. O 3D aparece quando houver espaços, equipamentos ou postos, ou quando chegar o modelo do levantamento.
          {podeConstruir ? " Também o pode fazer à mão: carregue em «Construir»." : ""}
        </p>
      ) : !webgl ? (
        <p role="status" className="border border-border bg-card px-4 py-3 text-sm">
          Este navegador não consegue mostrar o 3D. {leitura ? "A lista de ativos continua a funcionar." : "A lista de ativos da ficha continua a funcionar."}
        </p>
      ) : contextoPerdido ? (
        <div role="status" className="flex h-[40vh] min-h-[240px] w-full flex-col items-start justify-center gap-3 border border-border p-6 text-sm">
          <p>O 3D parou (o navegador libertou a memória do 3D, por exemplo com o telemóvel em segundo plano).</p>
          <Button variant="outline" className="min-h-11 rounded-none" onClick={novaCenaLimpa}>Tentar de novo</Button>
        </div>
      ) : (
        <div className="relative h-[60vh] min-h-[320px] max-h-[680px] w-full overflow-hidden border border-border">
          <Falha3DBms key={cena.n} tentarDeNovo={novaCenaLimpa}>
            <Suspense fallback={<p role="status" className="grid h-full place-items-center text-sm text-muted-foreground">A abrir o 3D…</p>}>
              <cena.Cena
                planta={planta}
                info={info}
                pisoVisivel={piso}
                selecionadoId={sel}
                bonecos={bonecos}
                modeloUrl={modeloUrl}
                enquadrar={enquadrar}
                aColocar={aColocar}
                aoTocarAtivo={(id) => escolher(id)}
                aoTocarVazio={() => { if (!mover) escolher(null); }}
                aoTocarChao={(x, z) => {
                  if (!sel || !colSel) return;
                  const cx = Math.min(planta.largura, Math.max(0, x)), cz = Math.min(planta.profundidade, Math.max(0, z));
                  // a posição grava-se em metros absolutos (com construção, a laje não começa no zero)
                  setProvisoria({ id: sel, x: arred(cx + planta.origemX), z: arred(cz + planta.origemZ), y: ativoSel?.pos_y ?? 0 });
                }}
                aoFalharModelo={() => setModeloFalhou(modelo.modelo?.id ?? null)}
                aoPerderContexto={() => setContextoPerdido(true)}
                rotulo={rotulo}
              />
            </Suspense>
          </Falha3DBms>
          {aColocar ? (
            <p className="pointer-events-none absolute inset-x-0 top-0 border-b border-border bg-background/95 px-3 py-2 text-xs">
              Toque no chão do piso para pôr <b>{ativoSel?.nome}</b> nesse sítio.
            </p>
          ) : null}
        </div>
      )}

      {/* o mesmo que o 3D mostra, em texto (leitores de ecrã e quem não vê bem as cores) */}
      <div aria-live="polite" className="min-h-6 text-sm">
        {ativoSel ? (
          <p className="flex flex-wrap items-center gap-2">
            <span className="font-semibold">{ativoSel.nome}</span>
            {ativoSel.codigo ? <span className="text-muted-foreground">{ativoSel.codigo}</span> : null}
            <span className="text-muted-foreground">{NOME_TIPO[ativoSel.tipo]}</span>
            {ativoSel.estado !== "ok" ? <Chip tom={ativoSel.estado === "avaria" ? "alerta" : "aviso"}>{NOME_ESTADO[ativoSel.estado]}</Chip> : null}
            {colSel && !colSel.automatica && !leitura ? <span className="text-muted-foreground">· posição gravada</span> : null}
            {acaoAtivo ? (
              <Button variant="outline" className="min-h-11 rounded-none" onClick={() => acaoAtivo.aoClicar(ativoSel.id)}>
                {acaoAtivo.rotulo}
              </Button>
            ) : null}
          </p>
        ) : mover ? (
          <p className="text-muted-foreground">Escolha o ativo a mover: toque nele no 3D ou na lista.</p>
        ) : null}
      </div>

      {mover && ativoSel ? (
        <div className="flex flex-wrap gap-2 border-y border-border py-3">
          <BotaoPrincipal
            seta={false}
            disabled={!provisoria || provisoria.id !== ativoSel.id || gravar.isPending}
            onClick={() => {
              if (!provisoria) return;
              gravar.mutate({ id: provisoria.id, dados: { pos_x: provisoria.x, pos_y: provisoria.y, pos_z: provisoria.z } }, { onSuccess: () => setProvisoria(null) });
            }}
          >
            {gravar.isPending ? "A gravar…" : "Guardar posição"}
          </BotaoPrincipal>
          <Button
            variant="outline"
            className="min-h-11 rounded-none"
            disabled={gravar.isPending || (ativoSel.pos_x == null && ativoSel.pos_z == null && !provisoria)}
            onClick={() => gravar.mutate({ id: ativoSel.id, dados: { pos_x: null, pos_y: null, pos_z: null } }, { onSuccess: () => setProvisoria(null) })}
          >
            Repor a posição automática
          </Button>
          {provisoria ? (
            <Button variant="ghost" className="min-h-11 rounded-none" onClick={() => setProvisoria(null)}>Desfazer</Button>
          ) : null}
          <Button variant="ghost" className="min-h-11 rounded-none" onClick={() => escolher(null)}>Escolher outro</Button>
        </div>
      ) : null}

      {bonecos.length ? (
        <div className="text-sm">
          <Etiqueta>Técnicos no edifício</Etiqueta>
          <ul className="mt-1 space-y-1">
            {bonecos.map((b) => {
              const t = tarefas.data?.find((x) => x.id === b.tarefaId);
              const onde = t?.ativo_id ? info[t.ativo_id]?.nome : null;
              return <li key={b.tarefaId}>{b.etiqueta}{onde ? `, em ${onde}` : ", à entrada"}</li>;
            })}
          </ul>
        </div>
      ) : null}

      {tarefas.error ? (
        tabelaEmFalta(tarefas.error) ? (
          <p className="text-xs text-muted-foreground">Os técnicos em serviço ainda não aparecem no 3D: as tarefas não estão disponíveis nesta base.</p>
        ) : (
          <ErroLeitura erro={tarefas.error} />
        )
      ) : null}

      {/* o modelo do levantamento: erro de leitura, sem endereço, ou não abriu. Nunca cair calado no 3D dos ativos. */}
      {(() => {
        const nome = modelo.modelo?.nome_ficheiro;
        let texto: string | null = null;
        if (modelo.erro && !tabelaEmFalta(modelo.erro)) texto = `Não foi possível ler o modelo do levantamento (${mensagemErro(modelo.erro)}).`;
        else if (modelo.semEndereco) texto = `O modelo ${nome} está registado, mas não foi possível obter o endereço para o abrir.`;
        else if (modelo.modelo && modeloFalhou === modelo.modelo.id) texto = `O modelo ${nome} não abriu.`;
        if (!texto) return null;
        return (
          <div role="status" className="flex flex-wrap items-center gap-3 border border-warning/60 bg-card px-4 py-3 text-sm">
            <p className="min-w-0 flex-1 break-words">{texto} Mostramos o 3D feito a partir dos ativos.</p>
            <Button variant="outline" className="min-h-11 rounded-none" disabled={aRefazerModelo} onClick={() => void tentarModeloDeNovo()}>
              {aRefazerModelo ? "A tentar…" : "Tentar de novo"}
            </Button>
          </div>
        );
      })()}
    </section>
  );
}
