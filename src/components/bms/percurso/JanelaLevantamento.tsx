// O levantamento, entre a chamada e o orçamento: onde é (cliente e edifício) e o que lá há (áreas e equipamentos). O que há vem do
// 3D feito pelo Claude, do 3D desenhado à mão ou de uma lista rápida. Quando já chega para orçamentar, segue-se.
import { useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, CalendarHeart, Check, ClipboardList, Hammer, Sparkles, type LucideIcon } from "lucide-react";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { mensagemErro, useAtivos, useClientes, useEdificios } from "@/hooks/bms/useBms";
import { useAbrirLevantamento, useGravarListaRapida, useMedidas } from "@/hooks/bms/useLevantamentoBms";
import { siglaDoNome, type Negocio } from "@/lib/bms/tipos";
import { cn } from "@/lib/utils";
import { Predio } from "../Predio";
import { JanelaForm } from "../contratos/JanelaForm";
import { DesenharEdificio, type EstadoDesenho, type ImagensDoCliente } from "../gerar/GerarEdificio";
import { BotaoLigeiro, BotaoSecundario, Campo, CARTAO, Carregando, ErroLeitura, TOM, type Tom } from "../pecas";
import { clienteComONome } from "../regrasFluxo";
import { CamposListaRapida, useListaRapida } from "./CamposListaRapida";
import { TEXTO_FALTA, equipamentosPreenchidos, areasPreenchidas, oQueFalta, postosPreenchidos, resumoMedidas, validarListaRapida } from "./regrasLevantamento";

export function JanelaLevantamento({ negocio: n, fechar, voltar, orcamentar, unico }: { negocio: Negocio; fechar: () => void; voltar?: () => void; orcamentar: (edificioId: string) => void; /** Orçamentar um trabalho de uma só vez, sem levantamento. */ unico?: (edificioId: string) => void }) {
  const [edificioId, setEdificioId] = useState<string | null>(n.edificio_id ?? null), [trocar, setTrocar] = useState(false);
  return edificioId && !trocar
    ? <OQueHa negocio={n} edificioId={edificioId} fechar={fechar} voltar={voltar} orcamentar={() => orcamentar(edificioId)} unico={unico && (() => unico(edificioId))} trocar={() => setTrocar(true)} />
    : <OndeE negocio={n} atual={edificioId} fechar={fechar} voltar={trocar ? () => setTrocar(false) : voltar} feito={(id) => { setEdificioId(id); setTrocar(false); }} />;
}

/** Só o sítio: um trabalho de uma só vez não precisa das áreas nem dos equipamentos. */
export const JanelaOnde = (p: { negocio: Negocio; fechar: () => void; voltar?: () => void; feito: (edificioId: string) => void }) => <OndeE {...p} atual={p.negocio.edificio_id ?? null} unico />;

function OndeE({ negocio: n, atual, fechar, voltar, feito, unico }: { unico?: boolean; negocio: Negocio; atual: string | null; fechar: () => void; voltar?: () => void; feito: (edificioId: string) => void }) {
  const { data: clientes, isLoading, error } = useClientes();
  const edificios = useEdificios(), abrir = useAbrirLevantamento();
  const [clienteEscolhido, setCliente] = useState<string | null>(null), [nomeCliente, setNomeCliente] = useState(n.titulo);
  const [edificio, setEdificio] = useState<string | null>(null), [nome, setNome] = useState("Sede"), [morada, setMorada] = useState(n.visita_onde ?? ""), [erro, setErro] = useState<string | null>(null);
  const clienteId = n.cliente_id ?? clienteEscolhido ?? clienteComONome(n.titulo, clientes ?? [])?.id ?? "";
  const doCliente = clienteId ? (edificios.data ?? []).filter((e) => e.cliente_id === clienteId) : [];
  const edificioId = edificio !== null && (edificio === "" || doCliente.some((e) => e.id === edificio)) ? edificio : (doCliente.find((e) => e.id === atual) ?? doCliente[0])?.id ?? "";
  // com a lista por ler não se cria nada: nascia um cliente ou um edifício repetido
  const erroListas = error ?? edificios.error;

  function submeter() {
    const problema = !clienteId && !nomeCliente.trim() ? "Escreve o nome do cliente." : !edificioId && !nome.trim() ? "Escreve o nome do edifício." : null;
    setErro(problema);
    if (problema) return;
    abrir.mutate(
      { negocioId: n.id, clienteId: clienteId || null, clienteNome: clienteId ? null : nomeCliente.trim(), edificioId: edificioId || null, edificioNome: edificioId ? null : nome.trim(), sigla: edificioId ? null : siglaDoNome(nome), morada: edificioId ? null : morada.trim(), trocar: !!atual },
      { onSuccess: feito, onError: (e) => setErro(mensagemErro(e)) },
    );
  }
  return (
    <JanelaForm
      titulo="Onde é?" etiqueta={n.titulo} descricao={unico ? "É para lá que os técnicos vão. O resto dizes a seguir." : "Primeiro o edifício, depois o que lá há. Só com isso o orçamento bate certo."}
      figura={<Predio semente={n.id} humor="feliz" className="h-14" />} erro={erro} aGravar={abrir.isPending || isLoading || edificios.isLoading} aoSubmeter={submeter} fechar={fechar} voltar={voltar} gravarRotulo="Continuar" semGravar={!!erroListas}
    >
      {erroListas ? <ErroLeitura erro={erroListas} /> : null}
      {!n.cliente_id ? (
        <Campo id="lv-cliente" rotulo="Cliente">
          <NativeSelect id="lv-cliente" value={clienteId} onValueChange={(v) => { setCliente(v); setEdificio(null); }} options={[{ value: "", label: "Um cliente novo" }, ...(clientes ?? []).map((c) => ({ value: c.id, label: c.nome }))]} className="h-11" />
          {!clienteId ? <Input aria-label="Nome do cliente novo" value={nomeCliente} maxLength={200} onChange={(e) => setNomeCliente(e.target.value)} className="mt-2 h-11" /> : null}
        </Campo>
      ) : null}
      {doCliente.length ? (
        <Campo id="lv-edificio" rotulo="Edifício">
          <NativeSelect id="lv-edificio" value={edificioId} onValueChange={setEdificio} options={[...doCliente.map((e) => ({ value: e.id, label: e.nome })), { value: "", label: "Um edifício novo" }]} className="h-11" />
        </Campo>
      ) : null}
      {!edificioId ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <Campo id="lv-nome" rotulo="Nome do edifício"><Input id="lv-nome" value={nome} maxLength={120} onChange={(e) => setNome(e.target.value)} className="h-11" /></Campo>
          <Campo id="lv-morada" rotulo="Morada (opcional)"><Input id="lv-morada" value={morada} maxLength={500} onChange={(e) => setMorada(e.target.value)} className="h-11" /></Campo>
        </div>
      ) : null}
    </JanelaForm>
  );
}

const TEXTO_DESENHO: Record<NonNullable<EstadoDesenho>, string> = { a_desenhar: "O 3D está a ser desenhado…", pronto: "O 3D está pronto", falhou: "O 3D não ficou feito" };
/** O desenho do 3D ao lado do resto: esconde-se enquanto trabalha e um aviso diz como vai. Fechar tudo a meio pede para confirmar. */
// eslint-disable-next-line react-refresh/only-export-components
export function useDesenho(p: { edificioId: string; nome: string; negocioId: string; doCliente?: ImagensDoCliente }) {
  const [janela, setJanela] = useState<"aberta" | "escondida" | null>(null), [estado, setEstado] = useState<EstadoDesenho>(null), [avisado, setAvisado] = useState(false);
  return {
    abrir: () => { setAvisado(false); setJanela("aberta"); }, estado,
    /** Sair com um desenho a meio perdia-o: da primeira vez avisa, da segunda sai. */
    sair: (fazer: () => void) => () => { if (estado && estado !== "falhou" && !avisado) setAvisado(true); else fazer(); },
    aviso: avisado ? "O 3D ainda não está guardado. Se saíres agora, perde-se." : null,
    fita: estado && janela === "escondida" ? (
      <button type="button" onClick={() => setJanela("aberta")} className={cn("bms-mola bms-entra flex min-h-14 w-full items-center gap-3 rounded-3xl px-5 py-3 text-left font-bold", TOM[estado === "pronto" ? "menta" : estado === "falhou" ? "aviso" : "lilas"])}>
        <Sparkles className={cn("h-5 w-5 shrink-0", estado === "a_desenhar" && "motion-safe:animate-pulse")} aria-hidden="true" /><span role="status" className="min-w-0 flex-1">{TEXTO_DESENHO[estado]}</span>{estado === "a_desenhar" ? null : "Ver"}<ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
      </button>
    ) : null,
    janela: janela ? <DesenharEdificio {...p} escondida={janela === "escondida"} aoEsconder={() => setJanela("escondida")} aoEstado={setEstado} fechar={() => { setJanela(null); setAvisado(false); }} /> : null,
  };
}

function OQueHa({ negocio: n, edificioId, fechar, voltar, orcamentar, unico, trocar }: { unico?: () => void; negocio: Negocio; edificioId: string; fechar: () => void; voltar?: () => void; orcamentar: () => void; trocar: () => void }) {
  const ids = useMemo(() => [edificioId], [edificioId]), medidas = useMedidas(ids), m = medidas.porEdificio.get(edificioId);
  const [lista, setLista] = useState(false), desenho = useDesenho({ edificioId, nome: n.titulo, negocioId: n.id });
  const ativos = useAtivos(edificioId), falta = oQueFalta(n.servicos, edificioId, m), resumo = m ? resumoMedidas({ ...m, postos: ativos.data?.filter((a) => a.tipo === "posto").length }) : "";
  const podeTrocar = n.fase === "lead" || n.fase === "qualificacao" || n.fase === "orcamento";
  // o edifício foi apagado entretanto: escolhe-se outro
  if (medidas.lidas && !m) return <JanelaForm semGravar titulo="O que há no edifício?" etiqueta={n.titulo} erro={null} aGravar={false} fechar={fechar} voltar={voltar} aoSubmeter={() => undefined}><p role="alert" className={cn("rounded-3xl px-5 py-4 text-sm font-semibold", TOM.aviso)}>O edifício deste negócio já não existe.</p><BotaoSecundario type="button" onClick={trocar}>Escolher outro edifício</BotaoSecundario></JanelaForm>;
  return (
    <>
      {lista ? <ListaRapida negocio={n} edificioId={edificioId} doDesenho={!!m?.doDesenho} fechar={desenho.sair(fechar)} aviso={desenho.aviso} voltar={() => setLista(false)} extra={desenho.fita} /> : (
        <JanelaForm
          titulo="O que há no edifício?" etiqueta={n.titulo} descricao="O 3D mede as salas e encontra os equipamentos. Enquanto ele se desenha, podes ir fazendo a lista."
          figura={<Predio semente={n.id} humor="feliz" className="h-14" />} erro={desenho.aviso} aGravar={false} fechar={desenho.sair(fechar)} voltar={voltar && desenho.sair(voltar)} aoSubmeter={desenho.sair(orcamentar)} gravarRotulo="Fazer orçamento" semGravar={!m || !!falta}
        >
          {medidas.error ? <ErroLeitura erro={medidas.error} /> : !medidas.lidas && !m ? <Carregando texto="A ver o que já há…" /> : (
            <div aria-live="polite" className={cn("flex items-center gap-3 rounded-3xl px-5 py-4", falta ? TOM.aviso : TOM.menta)}>
              {falta ? <ClipboardList className="h-6 w-6 shrink-0" aria-hidden="true" /> : <Check className="h-6 w-6 shrink-0" aria-hidden="true" />}
              <p className="min-w-0 text-sm font-semibold">{resumo ? <span className="block text-base">{resumo}</span> : null}{falta ? TEXTO_FALTA[falta] : "Já chega para orçamentar."}</p>
            </div>
          )}
          {desenho.fita}
          <div className="grid gap-3 sm:grid-cols-2">
            {desenho.fita ? null : <Caminho Icone={Sparkles} tom="lilas" titulo={m?.doDesenho ? "Refazer o 3D" : "Criar o 3D"} texto="Com um vídeo, fotografias ou a planta." onClick={desenho.abrir} />}
            <Caminho Icone={ClipboardList} tom="pessego" titulo="Lista rápida" texto="Áreas, equipamentos e postos de front desk." onClick={() => setLista(true)} />
          </div>
          {/* com um desenho a meio, mudar de página perdia-o */}
          {desenho.fita ? null : <BotaoSecundario asChild className="w-full"><Link to={`/bmg/edificios/${edificioId}?ver=3d`}><Hammer className="h-4 w-4" aria-hidden="true" />Abrir o edifício e construir à mão</Link></BotaoSecundario>}
          {unico && !desenho.fita ? <BotaoLigeiro type="button" onClick={unico} className="w-full"><CalendarHeart className="h-4 w-4" aria-hidden="true" />Afinal é um trabalho de uma só vez</BotaoLigeiro> : null}
          {podeTrocar && !desenho.fita ? <BotaoLigeiro type="button" onClick={trocar} className="w-full">É outro edifício</BotaoLigeiro> : null}
        </JanelaForm>
      )}
      {desenho.janela}
    </>
  );
}

export function Caminho({ Icone, tom, titulo, texto, onClick }: { Icone: LucideIcon; tom: Tom; titulo: string; texto: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className={cn(CARTAO, "bms-mola bms-levanta flex w-full items-center gap-4 p-5 text-left sm:flex-col sm:items-start")}>
      <span aria-hidden="true" className={cn("grid h-14 w-14 shrink-0 place-items-center rounded-full", TOM[tom])}><Icone className="h-6 w-6" /></span>
      <span className="min-w-0"><span className="block text-lg font-bold">{titulo}</span><span className="block text-sm text-muted-foreground">{texto}</span></span>
    </button>
  );
}

function ListaRapida({ negocio: n, edificioId, doDesenho, fechar, aviso, voltar, extra }: { negocio: Negocio; edificioId: string; doDesenho: boolean; fechar: () => void; aviso: string | null; voltar: () => void; extra: ReactNode }) {
  const gravar = useGravarListaRapida(), lista = useListaRapida(), { areas, equips, postos } = lista, [erro, setErro] = useState<string | null>(null);
  function submeter() {
    const problema = validarListaRapida(areas, equips, postos);
    setErro(problema);
    if (!problema) gravar.mutate({ negocioId: n.id, edificioId, areas: areasPreenchidas(areas), equipamentos: equipamentosPreenchidos(equips), postos: postosPreenchidos(postos) }, { onSuccess: voltar, onError: (e) => setErro(mensagemErro(e)) });
  }
  return (
    <JanelaForm larga titulo="Lista rápida" etiqueta={n.titulo} descricao="Chega um número aproximado. Afina-se depois no 3D." erro={aviso ?? erro} aGravar={gravar.isPending} aoSubmeter={submeter} fechar={fechar} voltar={voltar} gravarRotulo="Guardar">
      {extra}
      <CamposListaRapida lista={lista} semAreas={doDesenho ? "As áreas já vêm das salas do 3D. Para as mudar, abre o edifício e ajusta o desenho." : undefined} />
    </JanelaForm>
  );
}
