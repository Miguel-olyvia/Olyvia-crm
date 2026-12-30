// O levantamento por duas vias: escolher (visita ou o cliente mostra), marcar a visita, dar o acesso ao cliente e confirmar o que ele
// enviou. Regras em regrasVias.ts; o que se escreve do lado do cliente está em portal/LevantamentoCliente.tsx.
import { useMemo, useState } from "react";
import { CalendarClock, CalendarHeart, Check, ClipboardList, Footprints, MapPin, MessageCircleQuestion, PencilLine, Phone, Search, Smartphone, Sparkles } from "lucide-react";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { mensagemErro, useAtivos, useClientes, useEdificio, useGravarNegocio, useNegocios } from "@/hooks/bms/useBms";
import { useMedidas } from "@/hooks/bms/useLevantamentoBms";
import { useLigacaoDoPortal } from "@/hooks/bms/useLigacaoPortalBms";
import { useQuemPode } from "@/hooks/bms/useOrdensBms";
import { imagensParaDesenho, useEnvios, usePedirAoCliente, useVerEnvios } from "@/hooks/bms/useViasBms";
import { NOME_TIPO_EDIFICIO, ouNulo, type Negocio } from "@/lib/bms/tipos";
import { cn } from "@/lib/utils";
import { Predio } from "../Predio";
import { JanelaForm } from "../contratos/JanelaForm";
import { dataPorExtenso, hoje } from "../contratos/regrasContratos";
import { LinhaTecnico } from "../ordens/LinhaTecnico";
import { BotaoLigeiro, BotaoPrincipal, BotaoSecundario, Campo, CARTAO, Carregando, Chip, ErroLeitura, Etiqueta, Pastilhas, TOM } from "../pecas";
import { PartilharLigacao } from "../portal/LigacaoDoPortal";
import { clienteComONome } from "../regrasFluxo";
import { diaLisboa, normalizar } from "../tarefas/regrasTarefas";
import { Caminho, useDesenho } from "./JanelaLevantamento";
import { TEXTO_FALTA, metros, oQueFalta, resumoMedidas } from "./regrasLevantamento";
import { atalhosDeDia, diaUtilDaquiA, ligacaoDoPortal, telefoneLimpo } from "./regrasPercurso";
import { horaDaVisita, instanteEmLisboa, visitaAoMesmoTempo } from "./regrasVias";

const figura = (n: Negocio) => <Predio semente={n.id} humor="feliz" className="h-14" />;
const NADA = () => undefined;

export function JanelaVia({ negocio: n, fechar, voltar, visita, cliente, agora, unico, livre }: { /** Escrever o orçamento à mão, sem levantamento. */ livre?: () => void; /** Um trabalho de uma só vez: não precisa de levantamento. */ unico?: () => void; negocio: Negocio; fechar: () => void; voltar?: () => void; visita: () => void; cliente: () => void; agora: () => void }) {
  return (
    <JanelaForm semGravar titulo="Como fazemos o levantamento?" etiqueta={n.titulo} descricao="É com ele que o orçamento bate certo: as áreas, os equipamentos e o edifício em 3D." figura={figura(n)} erro={null} aGravar={false} aoSubmeter={NADA} fechar={fechar} voltar={voltar}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Caminho Icone={Footprints} tom="menta" titulo="Visita ao local" texto="Vai lá alguém nosso, filma e lista o que há." onClick={visita} />
        <Caminho Icone={Smartphone} tom="azul" titulo="O cliente mostra" texto="Recebe um acesso e filma ele próprio, no telemóvel." onClick={cliente} />
      </div>
      {unico ? (
        <button type="button" onClick={unico} className={cn("bms-mola bms-levanta flex w-full items-center gap-4 rounded-[1.75rem] p-5 text-left", TOM.pessego)}>
          <span aria-hidden="true" className="grid h-14 w-14 shrink-0 place-items-center rounded-full bg-card"><CalendarHeart className="h-6 w-6" /></span>
          <span className="min-w-0"><span className="block text-lg font-bold">É um trabalho de uma só vez</span><span className="block text-sm">Lavar uns vidros, uma reparação… Sem levantamento: dizes quem vai, as horas e o material.</span></span>
        </button>
      ) : null}
      {livre ? (
        <button type="button" onClick={livre} className={cn("bms-mola bms-levanta flex w-full items-center gap-4 rounded-[1.75rem] p-5 text-left", TOM.lilas)}>
          <span aria-hidden="true" className="grid h-14 w-14 shrink-0 place-items-center rounded-full bg-card"><PencilLine className="h-6 w-6" /></span>
          <span className="min-w-0"><span className="block text-lg font-bold">Orçamento livre</span><span className="block text-sm">Sem levantamento nem 3D: escreves as linhas e o preço.</span></span>
        </button>
      ) : null}
      <BotaoLigeiro type="button" onClick={agora} className="w-full"><ClipboardList className="h-4 w-4" aria-hidden="true" />Já tenho os dados, faço já</BotaoLigeiro>
    </JanelaForm>
  );
}

// ---------------------------------------------------------------------------------------------------------------- a visita
const HORAS = ["09:30", "11:00", "14:30", "16:00"].map((h) => ({ id: h, nome: h }));
export function JanelaVisita({ negocio: n, fechar, voltar, comecar, cliente }: { negocio: Negocio; fechar: () => void; voltar?: () => void; comecar: () => void; cliente: () => void }) {
  const marcada = n.levantamento_via === "visita" ? n.visita_em ?? null : null, edificio = useEdificio(n.edificio_id ?? undefined), [mudar, setMudar] = useState(false);
  const morada = n.visita_onde ?? edificio.data?.morada ?? "", tel = telefoneLimpo(n.contacto_telefone);
  if (!marcada || mudar) return <MarcarVisita negocio={n} marcada={marcada} morada={morada} fechar={fechar} voltar={marcada ? () => setMudar(false) : voltar} feito={fechar} />;
  return (
    <JanelaForm semGravar titulo="Visita ao local" etiqueta={n.titulo} figura={figura(n)} erro={null} aGravar={false} aoSubmeter={NADA} fechar={fechar} voltar={voltar}>
      <div className={cn("flex items-center gap-4 rounded-[1.75rem] px-5 py-5", TOM.menta)}>
        <span className="grid h-14 w-14 shrink-0 place-items-center rounded-full bg-card"><CalendarClock className="h-6 w-6" aria-hidden="true" /></span>
        <p className="min-w-0"><span className="block text-xl font-bold">{dataPorExtenso(diaLisboa(marcada))}, {horaDaVisita(marcada)}</span>{n.visita_quem ? <span className="block break-words text-sm">Vai {n.visita_quem}</span> : null}</p>
      </div>
      {morada || tel ? <div className="grid gap-2 sm:grid-cols-2">
        {morada ? <BotaoSecundario asChild><a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(morada)}`} target="_blank" rel="noopener noreferrer" className="min-w-0"><MapPin className="h-4 w-4 shrink-0" aria-hidden="true" /><span className="truncate">{morada}</span></a></BotaoSecundario> : null}
        {tel ? <BotaoSecundario asChild><a href={`tel:${tel}`}><Phone className="h-4 w-4" aria-hidden="true" />Ligar ao cliente</a></BotaoSecundario> : null}
      </div> : null}
      <BotaoPrincipal type="button" onClick={comecar} className="w-full">Começar o levantamento</BotaoPrincipal>
      <div className="flex flex-wrap justify-center gap-2">
        <BotaoLigeiro type="button" onClick={() => setMudar(true)}>Mudar a visita</BotaoLigeiro>
        <BotaoLigeiro type="button" onClick={cliente}>Afinal o cliente mostra</BotaoLigeiro>
      </div>
    </JanelaForm>
  );
}

const A_VISTA = 4;
function MarcarVisita({ negocio: n, marcada, morada: sabida, fechar, voltar, feito }: { negocio: Negocio; marcada: string | null; morada: string; fechar: () => void; voltar?: () => void; feito: () => void }) {
  const gravar = useGravarNegocio(), outros = useNegocios();
  const [dia, setDia] = useState(() => (marcada ? diaLisboa(marcada) : diaUtilDaquiA(hoje(), 1))), [hora, setHora] = useState(() => (marcada ? horaDaVisita(marcada) : "09:30"));
  // `pessoa`: quem se tocou na lista. `outra`: escreve-se o nome de alguém que não está nela (um comercial, por exemplo)
  const [pessoa, setPessoa] = useState<string | null>(null), [outra, setOutra] = useState<boolean | null>(null), [nome, setNome] = useState(n.visita_quem ?? "");
  const [todos, setTodos] = useState(false), [texto, setTexto] = useState(""), [onde, setOnde] = useState<string | null>(null), [erro, setErro] = useState<string | null>(null);
  const morada = onde ?? sabida, quando = instanteEmLisboa(dia, hora), inicio = quando ?? instanteEmLisboa(hoje(), "09:30")!;
  const dias = atalhosDeDia(hoje());

  const quem = useQuemPode({ id: "visita", edificio_id: n.edificio_id ?? "", servico: n.servicos[0] ?? "limpeza", especialidade: null, tecnico_pessoa_id: null, inicio_previsto: inicio, duracao_min: 60 });
  const lista = [...quem.lista.internos, ...quem.lista.subcontratados].map((a) => ({ a, visita: visitaAoMesmoTempo(outros.data ?? [], n.id, a.tecnico.nome, inicio) })).map((x) => ({ ...x, pode: x.a.podeEscolher && !x.visita })).sort((x, y) => Number(y.pode) - Number(x.pode));
  const lido = !quem.aLer && !quem.erro, daLista = lista.find((x) => (pessoa ? x.a.tecnico.pessoa_id === pessoa : x.a.tecnico.nome === n.visita_quem));
  const escreve = outra ?? (lido && (quem.semTecnicos || (!!n.visita_quem && !daLista))), vai = escreve ? undefined : daLista;
  const procura = normalizar(texto), achados = procura ? lista.filter((x) => normalizar(x.a.tecnico.nome).includes(procura)) : lista;
  // quem está escolhido vê-se sempre, mesmo que a lista esteja encolhida
  const aVer = todos ? achados : lista.filter((x, i) => i < A_VISTA || x === vai);

  function submeter() {
    const problema = !quando ? "Escolhe o dia e a hora." : dia < hoje() ? "Esse dia já passou." : escreve ? (nome.trim() ? null : "Escreve quem vai.") : quem.aLer ? "Ainda se está a ver quem está livre. Espera um instante." : !vai ? "Escolhe quem vai." : !vai.pode ? `${vai.a.tecnico.nome} não pode a essa hora. Escolhe outra pessoa ou muda a hora.` : null;
    setErro(problema);
    if (problema) return;
    // os dados da outra via saem daqui: com a visita marcada, já não se espera pelo cliente
    gravar.mutate({ id: n.id, calado: true, dados: { levantamento_via: "visita", visita_em: quando, visita_quem: vai ? vai.a.tecnico.nome : nome.trim(), visita_onde: ouNulo(morada), levantamento_enviado_em: null, levantamento_validado_em: null } }, { onSuccess: feito, onError: (e) => setErro(mensagemErro(e)) });
  }

  return (
    <JanelaForm titulo={marcada ? "Mudar a visita" : "Marcar a visita"} etiqueta={n.titulo} descricao="Combina o dia com o cliente. No local, filmas e vais fazendo a lista." figura={figura(n)} erro={erro} aGravar={gravar.isPending} aoSubmeter={submeter} fechar={fechar} voltar={voltar} gravarRotulo="Marcar">
      <div className="space-y-2">
        <Etiqueta className="pl-1 text-sm text-foreground">Dia</Etiqueta>
        <Pastilhas rotulo="Dia" valor={dia} opcoes={dias} aoMudar={setDia} className="w-full" />
        <Input type="date" aria-label="Outro dia" value={dia} min={hoje()} onChange={(e) => setDia(e.target.value)} className="h-11" />
      </div>
      <div className="space-y-2">
        <Etiqueta className="pl-1 text-sm text-foreground">Hora</Etiqueta>
        <Pastilhas rotulo="Hora" valor={hora} opcoes={HORAS} aoMudar={setHora} className="w-full" />
        <Input type="time" aria-label="Outra hora" value={hora} onChange={(e) => setHora(e.target.value)} className="h-11" />
      </div>
      <div className="space-y-2">
        <Etiqueta className="pl-1 text-sm text-foreground">Quem vai</Etiqueta>
        {escreve ? (
          <>
            <Input id="vs-quem" aria-label="Quem vai" value={nome} maxLength={200} placeholder="Nome de quem vai" onChange={(e) => setNome(e.target.value)} className="h-11" />
            {quem.semTecnicos ? <p className="px-1 text-sm text-muted-foreground">Ainda não há técnicos registados.</p> : <BotaoLigeiro type="button" onClick={() => setOutra(false)}>Escolher um técnico</BotaoLigeiro>}
          </>
        ) : quem.aLer ? <Carregando texto="A ver quem está livre…" /> : (
          <>
            {quem.erro ? <ErroLeitura erro={quem.erro} /> : null}
            {todos && lista.length > 8 ? (
              <div className="relative">
                <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                <Input type="search" aria-label="Procurar técnico" placeholder="Procurar pelo nome" value={texto} onChange={(e) => setTexto(e.target.value)} className="h-11 pl-10" />
              </div>
            ) : null}
            <div role="radiogroup" aria-label="Quem vai" className="space-y-2">
              {aVer.map((x) => <LinhaTecnico key={x.a.tecnico.pessoa_id} a={x.a} pode={x.pode} outraArea={false} escolhido={x === vai} escolher={() => { setPessoa(x.a.tecnico.pessoa_id); setErro(null); }} estado={x.visita ? <Chip tom="alerta">Visita às {horaDaVisita(x.visita.visita_em!)}</Chip> : undefined} />)}
            </div>
            {procura && !achados.length ? <p role="status" className="px-1 text-sm text-muted-foreground">Não há ninguém com esse nome.</p> : null}
            <div className="flex flex-wrap gap-1">
              {!todos && lista.length > aVer.length ? <BotaoLigeiro type="button" onClick={() => setTodos(true)}>Ver os {lista.length}</BotaoLigeiro> : null}
              <BotaoLigeiro type="button" onClick={() => { setOutra(true); if (daLista) setNome(""); }}>Outra pessoa</BotaoLigeiro>
            </div>
            {quem.erroAusencias ? <p role="alert" className="px-1 text-sm text-muted-foreground">Não foi possível ver as ausências. Confirma com a pessoa.</p> : null}
          </>
        )}
      </div>
      <Campo id="vs-onde" rotulo="Morada"><Input id="vs-onde" value={morada} maxLength={500} onChange={(e) => setOnde(e.target.value)} className="h-11" /></Campo>
    </JanelaForm>
  );
}

// ---------------------------------------------------------------------------------------------------------------- o cliente mostra
export function JanelaAcesso({ negocio: n, fechar, voltar, visita, fazer }: { negocio: Negocio; fechar: () => void; voltar?: () => void; visita: () => void; fazer: () => void }) {
  const { data: clientes, isLoading, error } = useClientes(), pedir = usePedirAoCliente();
  const [escolhido, setEscolhido] = useState<string | null>(null), [feito, setFeito] = useState<{ url: string | null } | null>(null), [erro, setErro] = useState<string | null>(null);
  const pedido = n.levantamento_via === "cliente", clienteId = n.cliente_id ?? escolhido ?? "", parecido = n.cliente_id ? undefined : clienteComONome(n.titulo, clientes ?? []);
  const primeiro = n.contacto_nome?.trim().split(/\s+/)[0];
  const texto = feito?.url ? `Olá${primeiro ? ` ${primeiro}` : ""}, para prepararmos o orçamento da BMG Services, mostre-nos aqui os seus imóveis. Basta um vídeo a andar pelas salas, fotografias ou a planta, e abre no telemóvel sem palavra-passe: ${feito.url}` : "";
  const dar = (nova: boolean) => { setErro(null); pedir.mutate({ negocioId: n.id, clienteId: clienteId || null, nova }, { onSuccess: (r) => setFeito({ url: r.codigo ? ligacaoDoPortal(window.location.origin, r.codigo) : null }), onError: (e) => setErro(mensagemErro(e)) }); };
  const aberto = pedido || !!feito;
  /** A ligação só se vê uma vez: não se sai enquanto está a nascer. */
  const comCalma = (sair: () => void) => () => { if (!pedir.isPending) sair(); };
  return (
    <JanelaForm semGravar titulo="O cliente mostra" etiqueta={n.titulo} descricao="Junta os imóveis dele com vídeo, fotografias ou planta e envia. Depois confirmas tu, antes do orçamento."
      figura={figura(n)} erro={erro} aGravar={false} aoSubmeter={NADA} fechar={comCalma(fechar)} voltar={voltar && comCalma(voltar)}>
      {error ? <ErroLeitura erro={error} /> : null}
      {feito?.url ? <PartilharLigacao url={feito.url} texto={texto} assunto="Mostre-nos os seus imóveis" telefone={n.contacto_telefone} email={n.contacto_email} /> : null}
      {aberto ? <ComoVai negocio={n} semLigacaoNova={!!feito && !feito.url} /> : !n.cliente_id && clientes?.length ? (
        <Campo id="ac-quem" rotulo="Cliente"><NativeSelect id="ac-quem" value={clienteId} onValueChange={setEscolhido} options={[{ value: "", label: `Um cliente novo: ${n.titulo}` }, ...clientes.map((c) => ({ value: c.id, label: c.nome }))]} className="h-11" />
          {parecido && clienteId !== parecido.id ? <p className={cn("mt-2 rounded-2xl px-4 py-3 text-sm", TOM.aviso)}>Já há um cliente chamado «{parecido.nome}». Escolhe-o só se for o mesmo: quem receber a ligação vê os contratos e as faturas dele.</p> : null}</Campo>
      ) : null}
      {feito?.url ? null : aberto
        ? <BotaoSecundario type="button" disabled={pedir.isPending} onClick={() => dar(true)} className="w-full">{pedir.isPending ? "A criar…" : "Criar uma ligação nova"}</BotaoSecundario>
        : <BotaoPrincipal type="button" disabled={pedir.isPending || isLoading || !!error} onClick={() => dar(false)} className="w-full">{pedir.isPending ? "A criar…" : "Dar o acesso"}</BotaoPrincipal>}
      <div className="flex flex-wrap justify-center gap-2">
        <BotaoLigeiro type="button" disabled={pedir.isPending} onClick={visita}>Marcar uma visita</BotaoLigeiro>
        {pedido && n.edificio_id ? <BotaoLigeiro type="button" disabled={pedir.isPending} onClick={fazer}>Acabo eu o levantamento</BotaoLigeiro> : null}
      </div>
    </JanelaForm>
  );
}

function ComoVai({ negocio: n, semLigacaoNova }: { negocio: Negocio; semLigacaoNova: boolean }) {
  const ligacao = useLigacaoDoPortal(n.cliente_id ?? ""), envios = useEnvios(n.id), ativos = useAtivos(n.edificio_id ?? undefined);
  const viva = ligacao.data?.ligacao, itens = n.edificio_id ? (ativos.data ?? []).filter((a) => a.negocio_id === n.id).length : 0, imagens = envios.data?.length ?? 0;
  const erro = ligacao.error ?? envios.error ?? ativos.error;
  if (erro) return <ErroLeitura erro={erro} />;
  if ((n.cliente_id && ligacao.isLoading) || envios.isLoading) return <Carregando texto="A ver como vai…" />;
  const mostrou = [imagens ? `${imagens} ${imagens === 1 ? "imagem" : "imagens"}` : "", itens ? `${itens} ${itens === 1 ? "item" : "itens"} na lista` : ""].filter(Boolean).join(" · ");
  return (
    <div className={cn("rounded-3xl px-5 py-4 text-sm", mostrou ? TOM.menta : TOM.azul)} aria-live="polite">
      <p className="text-base font-bold">{mostrou || (viva?.ultima_visita_em ? "Já abriu, ainda não mostrou nada" : "Ainda não abriu o portal")}</p>
      <p>{viva ? viva.ultima_visita_em ? `Entrou pela última vez a ${dataPorExtenso(diaLisboa(viva.ultima_visita_em))}.` : `A ligação dele foi criada a ${dataPorExtenso(diaLisboa(viva.created_at))}.` : n.cliente_id ? "A ligação dele já não está ativa: cria uma nova." : ""}{semLigacaoNova ? " Este cliente já tinha portal: o pedido aparece-lhe lá, na mesma ligação." : ""}{viva ? " Criar outra faz a antiga deixar de abrir." : ""}</p>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------- confirmar
/** O cliente enviou: ver as imagens e a lista, desenhar o 3D com elas, e dizer que está certo ou pedir o que falta. */
export function JanelaValidar({ negocio: n, fechar, voltar, certo, completar }: { negocio: Negocio; fechar: () => void; voltar?: () => void; certo: () => void; completar: () => void }) {
  const edificioId = n.edificio_id!, ids = useMemo(() => [edificioId], [edificioId]), medidas = useMedidas(ids), m = medidas.porEdificio.get(edificioId);
  const edificio = useEdificio(edificioId), envios = useEnvios(n.id), ver = useVerEnvios(envios.data), ativos = useAtivos(edificioId), gravar = useGravarNegocio();
  const [aPedir, setAPedir] = useState(false), [pedido, setPedido] = useState(""), [erro, setErro] = useState<string | null>(null), [grande, setGrande] = useState<string | null>(null);
  const imagens = envios.data ?? [], falta = oQueFalta(n.servicos, edificioId, m), resumo = m ? resumoMedidas(m) : "", lista = (ativos.data ?? []).filter((a) => a.negocio_id === n.id);
  const desenho = useDesenho({ edificioId, nome: edificio.data?.nome ?? n.titulo, negocioId: n.id, doCliente: imagens.length ? { quantas: imagens.length, ler: (max) => imagensParaDesenho(imagens, max) } : undefined });
  const falhou = envios.error ?? ativos.error ?? edificio.error ?? medidas.error, aLer = envios.isLoading || (envios.isFetching && !envios.isFetchedAfterMount) || ativos.isLoading || edificio.isLoading || !medidas.lidas;

  const confirmar = () => gravar.mutate({ id: n.id, calado: true, dados: { levantamento_validado_em: new Date().toISOString() } }, { onSuccess: falta ? completar : certo, onError: (e) => setErro(mensagemErro(e)) });
  function pedirMais() {
    if (!pedido.trim()) return setErro("Escreve o que falta.");
    setErro(null);
    // o pedido conta a partir de hoje: é daqui que se vê se o cliente está a demorar
    gravar.mutate({ id: n.id, calado: true, dados: { levantamento_falta: pedido.trim(), levantamento_enviado_em: null, levantamento_pedido_em: new Date().toISOString() } }, { onSuccess: fechar, onError: (e) => setErro(mensagemErro(e)) });
  }

  if (aPedir) return (
    <JanelaForm titulo="O que falta?" etiqueta={n.titulo} descricao="O cliente lê isto no portal dele e volta a poder juntar imagens e a mexer na lista." figura={figura(n)} erro={erro} aGravar={gravar.isPending} aoSubmeter={pedirMais} fechar={fechar} voltar={() => { setAPedir(false); setErro(null); }} gravarRotulo="Pedir ao cliente">
      <Campo id="vl-falta" rotulo="Escreve como se falasses com o cliente"><Textarea id="vl-falta" rows={4} maxLength={1000} value={pedido} onChange={(e) => setPedido(e.target.value)} placeholder="Ex.: faltam as fotografias da casa das máquinas e saber se há elevador." autoFocus /></Campo>
    </JanelaForm>
  );
  return (
    <>
      <JanelaForm larga titulo={edificio.data?.nome ?? "O que o cliente enviou"} etiqueta={[n.titulo, n.tipo_edificio ? NOME_TIPO_EDIFICIO[n.tipo_edificio] : ""].filter(Boolean).join(" · ")} descricao={edificio.data?.morada ?? undefined} figura={figura(n)}
        erro={desenho.aviso ?? erro} aGravar={gravar.isPending} semGravar={!!falhou || aLer} aoSubmeter={desenho.sair(confirmar)} fechar={desenho.sair(fechar)} voltar={voltar && desenho.sair(voltar)} gravarRotulo={falta ? "Está certo, completo eu" : "Está certo, orçamentar"}
        acaoExtra={<BotaoLigeiro type="button" onClick={desenho.sair(() => setAPedir(true))}><MessageCircleQuestion className="h-4 w-4" aria-hidden="true" />Pedir mais</BotaoLigeiro>}>
        {falhou ? <ErroLeitura erro={falhou} /> : aLer ? <Carregando texto="A abrir o que o cliente enviou…" /> : <>
          {n.levantamento_nota ? <blockquote className={cn("break-words rounded-3xl px-5 py-4 text-[15px]", TOM.azul)}>«{n.levantamento_nota}»</blockquote> : null}
          <div className={cn("flex items-center gap-3 rounded-3xl px-5 py-4", falta ? TOM.aviso : TOM.menta)}>
            {falta ? <ClipboardList className="h-6 w-6 shrink-0" aria-hidden="true" /> : <Check className="h-6 w-6 shrink-0" aria-hidden="true" />}
            <p className="min-w-0 text-sm font-semibold">{resumo ? <span className="block text-base">{resumo}</span> : null}{falta ? TEXTO_FALTA[falta] : "Já chega para orçamentar."}</p>
          </div>
          {desenho.fita ?? <Caminho Icone={Sparkles} tom="lilas" titulo={m?.doDesenho ? "Refazer o 3D" : "Desenhar o 3D"} texto={imagens.length ? "Com as imagens do cliente. Vês antes de guardar." : "O cliente não mandou imagens: junta tu um vídeo, fotografias ou a planta."} onClick={desenho.abrir} />}
          {imagens.length ? (
            <section aria-label="Imagens do cliente" className="ph-no-capture space-y-2">
              <Etiqueta className="pl-1 text-sm text-foreground">{imagens.length === 1 ? "1 imagem" : `${imagens.length} imagens`}</Etiqueta>
              {ver.error ? <ErroLeitura erro={ver.error} /> : <ul className="grid grid-cols-3 gap-2 sm:grid-cols-5">{imagens.map((e, i) => { const u = ver.data?.get(e.caminho); return (
                <li key={e.id} className="aspect-square overflow-hidden rounded-2xl bg-[hsl(var(--cartao-dentro))]">{u ? <button type="button" aria-label={`Ver a imagem ${i + 1} em grande`} onClick={() => setGrande(u)} className="h-full w-full"><img src={u} alt="" loading="lazy" className="h-full w-full object-cover" /></button> : <span className="grid h-full place-items-center p-2 text-center text-xs text-muted-foreground">{ver.isLoading ? "…" : "Não abre"}</span>}</li>); })}</ul>}
              {grande ? <button type="button" onClick={() => setGrande(null)} aria-label="Fechar a imagem grande" className="bms-entra block w-full overflow-hidden rounded-[1.75rem] bg-[hsl(var(--cartao-dentro))]"><img src={grande} alt="Imagem enviada pelo cliente" className="mx-auto max-h-[60dvh] w-auto max-w-full object-contain" /></button> : null}
            </section>
          ) : null}
          {lista.length ? (
            <section aria-label="Lista do cliente" className={cn(CARTAO, "p-5")}>
              <h3 className="text-lg font-bold">A lista do cliente</h3>
              <ul className="mt-2 grid gap-x-6 sm:grid-cols-2">{lista.map((a) => <li key={a.id} className="flex min-h-9 items-center justify-between gap-3 text-sm"><span className="min-w-0 break-words">{a.nome}</span>{a.area_m2 ? <span className="shrink-0 tabular-nums text-muted-foreground">{metros(Number(a.area_m2))}</span> : a.tipo === "espaco" ? <span className="shrink-0 text-muted-foreground">sem m²</span> : null}</li>)}</ul>
            </section>
          ) : null}
        </>}
      </JanelaForm>
      {desenho.janela}
    </>
  );
}
