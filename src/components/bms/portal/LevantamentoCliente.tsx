// O possível cliente mostra o que tem, no telemóvel e sem conta: diz que imóvel é, filma ou fotografa, escreve a lista do que lá há e
// envia. A BMG Services confirma antes de orçamentar. Um imóvel de cada vez, sempre com um só passo seguinte à vista.
import { useId, useState } from "react";
import { Camera, Check, ClipboardList, Pencil, Plus, Send, Trash2, X, type LucideIcon } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { mensagemErro } from "@/hooks/bms/useBms";
import { useAgirNoLevantamento, useEnviarImagens, type ImovelDoCliente } from "@/hooks/bms/useLevantamentoClienteBms";
import { NOME_TIPO_EDIFICIO, siglaDoNome, type TipoEdificio } from "@/lib/bms/tipos";
import { cn } from "@/lib/utils";
import { JanelaForm } from "../contratos/JanelaForm";
import { BotaoCamara, CamaraLevantamento, ListaGravacoes, proximaDivisao, temCamara, type Gravacao } from "../gerar/CamaraLevantamento";
import { MAX_DESENHO, MAX_IMAGENS, aPreparar, origemDoFicheiro, prepararImagens, type ImagemPronta } from "../gerar/imagens";
import { Festa, useFesta } from "../jogo/Festa";
import { BotaoLigeiro, BotaoPrincipal, Campo, CARTAO, Etiqueta, TOM } from "../pecas";
import { CamposListaRapida, useListaRapida } from "../percurso/CamposListaRapida";
import { EscolhaTipoEdificio } from "../percurso/EscolhaTipoEdificio";
import { escolherParaDesenho } from "../percurso/regrasVias";
import { areasPreenchidas, ativosDaListaRapida, equipamentosPreenchidos, metros, postosPreenchidos, validarListaRapida } from "../percurso/regrasLevantamento";
import { Predio } from "../Predio";
import { estadoDoImovel, porqueNaoEnvia, resumoDaLista } from "./regrasLevantamentoCliente";

type Aberta = { que: "imovel"; imovel: ImovelDoCliente | null } | { que: "lista" | "imagens"; imovel: ImovelDoCliente } | { que: "enviar"; negocioId: string } | null;

export function LevantamentoCliente({ imoveis }: { imoveis: readonly ImovelDoCliente[] }) {
  const [aberta, setAberta] = useState<Aberta>(null), { quando, festejar } = useFesta();
  const primeiro = imoveis.find((i) => estadoDoImovel(i) === "por_dizer") ?? null, vistos = imoveis.filter((i) => i.edificio);
  const abertos = imoveis.filter((i) => !i.enviado_em && !i.validado_em), impede = porqueNaoEnvia(imoveis), aEnviar = abertos.find((i) => i.edificio), fechar = () => setAberta(null);
  return (
    <section aria-label="Mostre-nos os seus imóveis" className="space-y-5">
      <Festa quando={quando} />
      {abertos.length ? (
        <div className={cn("flex items-center gap-4 rounded-[2rem] p-5 sm:p-6", TOM.lilas)}>
          <Predio semente="mostrar" humor="feliz" className="h-20 shrink-0" />
          <div className="min-w-0"><h2 className="text-balance text-2xl font-bold leading-tight">Mostre-nos o que tem</h2><p className="mt-1 text-sm">Um vídeo a andar pelas salas chega. Com isso desenhamos o seu edifício em 3D e fazemos um orçamento certo.</p></div>
        </div>
      ) : null}

      <ul className="space-y-4">{vistos.map((i) => <li key={i.negocio_id}><Imovel imovel={i} abrir={(que) => setAberta({ que, imovel: i })} /></li>)}</ul>

      {abertos.length ? <div className="grid gap-3">
        {!vistos.some((i) => !i.enviado_em && !i.validado_em) ? <BotaoPrincipal type="button" onClick={() => setAberta({ que: "imovel", imovel: primeiro })} className="w-full"><Plus className="h-5 w-5" aria-hidden="true" />Juntar o meu imóvel</BotaoPrincipal> : <>
          <BotaoPrincipal type="button" disabled={!!impede} onClick={() => aEnviar && setAberta({ que: "enviar", negocioId: aEnviar.negocio_id })} className="w-full"><Send className="h-5 w-5" aria-hidden="true" />Enviar à BMG Services</BotaoPrincipal>
          {impede ? <p className="text-center text-sm text-muted-foreground">{impede}</p> : null}
          <BotaoLigeiro type="button" onClick={() => setAberta({ que: "imovel", imovel: primeiro })} className="mx-auto"><Plus className="h-4 w-4" aria-hidden="true" />Tenho outro imóvel</BotaoLigeiro>
        </>}
      </div> : null}

      {aberta?.que === "imovel" ? <JanelaImovel imovel={aberta.imovel} fechar={fechar} /> : null}
      {aberta?.que === "imagens" ? <JanelaImagens imovel={aberta.imovel} fechar={fechar} /> : null}
      {aberta?.que === "lista" ? <JanelaLista imovel={aberta.imovel} fechar={fechar} /> : null}
      {/* o imóvel fica na janela: ao chegar a resposta ele já não está por enviar, e é a janela que festeja e fecha */}
      {aberta?.que === "enviar" ? <JanelaEnviar negocioId={aberta.negocioId} fechar={fechar} enviado={() => { fechar(); festejar(); }} /> : null}
    </section>
  );
}

function Imovel({ imovel: i, abrir }: { imovel: ImovelDoCliente; abrir: (que: "imovel" | "lista" | "imagens") => void }) {
  const agir = useAgirNoLevantamento(), estado = estadoDoImovel(i), e = i.edificio!, lista = resumoDaLista(i.ativos), [certo, setCerto] = useState(false);
  return (
    <article className={cn(CARTAO, "bms-entra space-y-4 p-5")}>
      <div className="flex items-start gap-4">
        <Predio semente={i.negocio_id} humor={estado === "vazio" ? "assim" : "feliz"} className="h-16 shrink-0" />
        <div className="min-w-0 flex-1"><h3 className="break-words text-xl font-bold leading-tight">{e.nome}</h3><p className="break-words text-sm text-muted-foreground">{[i.tipo ? NOME_TIPO_EDIFICIO[i.tipo] : "", e.morada].filter(Boolean).join(" · ") || "Sem morada"}</p></div>
        {estado === "vazio" || estado === "com_coisas" ? <button type="button" aria-label={`Mudar o nome ou a morada de ${e.nome}`} onClick={() => abrir("imovel")} className="grid h-11 w-11 shrink-0 place-items-center rounded-full hover:bg-foreground/[0.06]"><Pencil className="h-4 w-4" aria-hidden="true" /></button> : null}
      </div>
      {estado === "enviado" || estado === "a_orcamentar" ? (
        <p role="status" className={cn("flex items-center gap-3 rounded-3xl px-5 py-4 text-sm font-semibold", TOM.menta)}><Check className="h-5 w-5 shrink-0" aria-hidden="true" />{estado === "enviado" ? "Recebemos tudo. Estamos a ver com atenção." : "Está tudo certo. Estamos a preparar o seu orçamento, que vai aparecer aqui."}</p>
      ) : (
        <>
          {i.falta ? <div className={cn("rounded-3xl px-5 py-4 text-sm", TOM.aviso)}><p className="font-bold">A BMG Services pede só mais isto</p><p className="mt-1 whitespace-pre-line break-words">{i.falta}</p></div> : null}
          <div className="grid gap-3 sm:grid-cols-2">
            <Passo Icone={Camera} feito={i.imagens > 0} titulo="Vídeo, fotos ou planta" texto={i.imagens ? `${i.imagens} ${i.imagens === 1 ? "imagem guardada" : "imagens guardadas"}. Pode juntar mais.` : "O mais fácil: filme a andar devagar."} onClick={() => abrir("imagens")} />
            <Passo Icone={ClipboardList} feito={!!lista} titulo="O que lá há" texto={lista || "Salas e equipamentos, se souber."} onClick={() => abrir("lista")} />
          </div>
          {estado === "vazio" ? <BotaoLigeiro type="button" disabled={agir.isPending} onClick={() => (certo ? agir.mutate({ acao: "tirar_imovel", dados: { negocio_id: i.negocio_id } }) : setCerto(true))} className="w-full"><Trash2 className="h-4 w-4" aria-hidden="true" />{agir.isPending ? "A tirar…" : certo ? "Sim, tirar este imóvel" : "Tirar"}</BotaoLigeiro> : null}
          {agir.error ? <p role="alert" className="text-sm font-semibold text-destructive">{mensagemErro(agir.error)}</p> : null}
        </>
      )}
    </article>
  );
}

function Passo({ Icone, feito, titulo, texto, onClick }: { Icone: LucideIcon; feito: boolean; titulo: string; texto: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className={cn("bms-mola flex min-h-20 w-full items-center gap-4 rounded-3xl px-4 py-3 text-left", feito ? TOM.menta : "bg-[hsl(var(--cartao-dentro))]")}>
      <span aria-hidden="true" className={cn("grid h-12 w-12 shrink-0 place-items-center rounded-full", feito ? "bg-card" : TOM.lilas)}>{feito ? <Check className="h-5 w-5" /> : <Icone className="h-5 w-5" />}</span>
      <span className="min-w-0"><span className="block font-bold">{titulo}</span><span className="block text-sm opacity-80">{texto}</span></span>
    </button>
  );
}

function JanelaImovel({ imovel, fechar }: { imovel: ImovelDoCliente | null; fechar: () => void }) {
  const agir = useAgirNoLevantamento(), e = imovel?.edificio, [nome, setNome] = useState(e?.nome ?? ""), [morada, setMorada] = useState(e?.morada ?? ""), [tipo, setTipo] = useState<TipoEdificio | null>(imovel?.tipo ?? null), [erro, setErro] = useState<string | null>(null);
  function submeter() {
    const problema = !tipo ? "Escolha o tipo de edifício." : !nome.trim() ? "Escreva um nome para este imóvel." : null;
    setErro(problema);
    if (!problema) agir.mutate({ acao: "imovel", dados: { negocio_id: imovel?.negocio_id ?? null, nome: nome.trim(), sigla: siglaDoNome(nome), morada: morada.trim(), tipo } }, { onSuccess: fechar, onError: (x) => setErro(mensagemErro(x)) });
  }
  return (
    <JanelaForm titulo={e ? "Este imóvel" : "Que imóvel é?"} erro={erro} aGravar={agir.isPending} aoSubmeter={submeter} fechar={fechar} gravarRotulo={e ? "Guardar" : "Continuar"}>
      <div className="space-y-2"><Etiqueta className="pl-1 text-sm text-foreground">Tipo</Etiqueta><EscolhaTipoEdificio valor={tipo} aoMudar={setTipo} /></div>
      <Campo id="im-nome" rotulo="Nome"><Input id="im-nome" value={nome} maxLength={120} onChange={(x) => setNome(x.target.value)} placeholder="Ex.: Escola de Benfica" className="h-12" /></Campo>
      <Campo id="im-morada" rotulo="Morada"><Input id="im-morada" value={morada} maxLength={500} autoComplete="street-address" onChange={(x) => setMorada(x.target.value)} className="h-12" /></Campo>
    </JanelaForm>
  );
}

/** Os nossos erros já vêm escritos para quem lê; os da base passam pelo mensagemErro. */
const SEM_REDE = /failed to fetch|load failed|networkerror|network request failed/i;
const diz = (e: unknown) => (SEM_REDE.test((e as { message?: string } | null)?.message ?? "") ? "Sem ligação à internet. Tente outra vez quando voltar." : e instanceof Error && !(e as { code?: string }).code ? e.message : mensagemErro(e));

/** O que a base aceita por imóvel (migração 20270169700000). */
const MAX_POR_IMOVEL = 60, CHEIO = `Este imóvel já tem ${MAX_POR_IMOVEL} imagens, que é o máximo. Para mandar mais, fale com a BMG Services.`;

function JanelaImagens({ imovel: i, fechar }: { imovel: ImovelDoCliente; fechar: () => void }) {
  const id = useId(), enviar = useEnviarImagens(), [ficheiros, setFicheiros] = useState<File[]>([]), [andar, setAndar] = useState<string | null>(null), [erro, setErro] = useState<string | null>(null), [porChegar, setPorChegar] = useState<ImagemPronta[]>([]), [naoCouberam, setNaoCouberam] = useState(0), [gravacoes, setGravacoes] = useState<Gravacao[]>([]), [aFilmar, setAFilmar] = useState(false), [avisado, setAvisado] = useState(false);
  // o que se filmou só existe aqui até chegar: à primeira avisa, à segunda sai
  const sair = () => { if (andar != null) return; if ((gravacoes.length || porChegar.length) && !avisado) { setAvisado(true); setErro("O que filmou ainda não foi enviado. Se sair agora, perde-se."); return; } fechar(); };
  function escolher(l: FileList | null) {
    const novos = [...(l ?? [])], bons = novos.filter((f) => origemDoFicheiro(f));
    if (!novos.length) return;
    setFicheiros((a) => [...a, ...bons.filter((f) => !a.some((x) => x.name === f.name && x.size === f.size))]);
    setErro(bons.length < novos.length ? "Só servem vídeos, fotografias e PDF." : null);
  }
  async function submeter() {
    if (!ficheiros.length && !gravacoes.length && !porChegar.length) return setErro("Filme, ou escolha um vídeo, fotografias ou uma planta.");
    setErro(null); setAvisado(false);
    let prontas = porChegar;
    try {
      let deFora = naoCouberam;
      if (ficheiros.length) {
        setAndar("A preparar as imagens…");
        const r = await prepararImagens(ficheiros, (a, b) => setAndar(aPreparar(a, b)));
        // as que já estavam por chegar vão primeiro; as preparadas ficam guardadas aqui até se saber que chegaram
        prontas = [...porChegar, ...r.imagens]; deFora += r.deFora;
        setFicheiros([]); setPorChegar(prontas); setNaoCouberam(deFora);
      }
      if (gravacoes.length) { prontas = [...prontas, ...gravacoes.flatMap((g) => g.imagens)]; setGravacoes([]); setPorChegar(prontas); }
      // cada imóvel leva até 60: o que passa disso diz-se já, em vez de falhar no último lote
      const cabem = Math.max(0, MAX_POR_IMOVEL - i.imagens);
      if (prontas.length > cabem) {
        deFora += prontas.length - cabem; prontas = cabem ? escolherParaDesenho(prontas, cabem) : [];
        setPorChegar(prontas); setNaoCouberam(deFora);
        if (!cabem) { setNaoCouberam(0); setErro(CHEIO); return; }
      }
      setAndar("A enviar…");
      // a base recebe até 20 de cada vez: o que ainda não foi fica sempre em `porChegar`, para nada se perder se a rede cair a meio
      const falhadas: ImagemPronta[] = [], total = prontas.length;
      for (let k = 0; k < total; k += MAX_IMAGENS) {
        const lote = prontas.slice(k, k + MAX_IMAGENS), depois = prontas.slice(k + MAX_IMAGENS);
        const feito = await enviar.mutateAsync({ negocioId: i.negocio_id, imagens: lote, aoAndar: (a) => setAndar(`A enviar… ${k + a} de ${total}`) });
        falhadas.push(...feito.porChegar);
        setPorChegar([...falhadas, ...depois]);
      }
      const r = { porChegar: falhadas };
      if (r.porChegar.length) setErro(`${r.porChegar.length === 1 ? "Uma imagem não chegou" : `${r.porChegar.length} imagens não chegaram`}. Tente outra vez, só com ${r.porChegar.length === 1 ? "essa" : "essas"}.${deFora ? ` E ${deFora === 1 ? "uma não coube" : `${deFora} não couberam`}: junte-as depois.` : ""}`);
      else if (deFora) { setNaoCouberam(0); setErro(`As outras ficaram guardadas. ${deFora === 1 ? "Uma não coube" : `${deFora} não couberam`} desta vez: junte-as num novo envio, se ainda fizerem falta.`); }
      else fechar();
    } catch (e) {
      console.warn("[levantamento] imagens", e);
      // a base já não aceita mais: insistir não adianta
      if (/BMS405/.test((e as { message?: string } | null)?.message ?? "")) { setPorChegar([]); setNaoCouberam(0); }
      setErro(diz(e));
    } finally { setAndar(null); }
  }
  return (
    <JanelaForm titulo="Mostre o imóvel" etiqueta={i.edificio!.nome} erro={erro} aGravar={andar != null} aoSubmeter={submeter} fechar={sair} gravarRotulo={porChegar.length ? "Tentar outra vez" : "Guardar"} semGravar={!ficheiros.length && !gravacoes.length && !porChegar.length}>
      {andar ? <div className="grid justify-items-center gap-5 py-8"><Predio semente={i.negocio_id} humor="feliz" className="h-24 motion-safe:animate-pulse" /><p role="status" className="text-center font-semibold">{andar}</p><p className="text-center text-sm text-muted-foreground">Não feche esta página.</p></div> : <>
        {temCamara() ? <BotaoCamara outra={gravacoes.length > 0} abrir={() => setAFilmar(true)} /> : null}
        {aFilmar ? <CamaraLevantamento max={MAX_DESENHO} primeira={proximaDivisao(gravacoes)} fechar={() => setAFilmar(false)} pronta={(g) => { setGravacoes((a) => [...a, g]); setAFilmar(false); setErro(null); }} /> : null}
        <ListaGravacoes gravacoes={gravacoes} aoTirar={(k) => setGravacoes((a) => a.filter((g) => g.id !== k))} />
        <label htmlFor={`${id}-f`} className="grid cursor-pointer justify-items-center gap-3 rounded-[2rem] bg-card px-5 py-8 text-center shadow-cartao focus-within:ring-2 focus-within:ring-ring">
          <span aria-hidden="true" className={cn("grid h-14 w-14 place-items-center rounded-full", TOM.lilas)}><Camera className="h-6 w-6" /></span>
          <span className="text-lg font-bold">{ficheiros.length || gravacoes.length ? "Juntar vídeo, fotos ou planta" : "Escolher vídeo, fotos ou planta"}</span>
          <span className="text-sm text-muted-foreground">Do telemóvel ou do computador. Uma planta com medidas é o ideal.</span>
          <input id={`${id}-f`} type="file" multiple accept="video/*,image/*,application/pdf,.pdf" className="sr-only" onChange={(e) => { escolher(e.target.files); e.target.value = ""; }} />
        </label>
        {ficheiros.length ? <ul className="flex flex-wrap gap-2">{ficheiros.map((f) => <li key={`${f.name}-${f.size}`} className="flex max-w-full items-center gap-1 rounded-full bg-card pl-4 text-sm shadow-cartao"><span className="truncate">{f.name}</span><button type="button" aria-label={`Tirar ${f.name}`} onClick={() => setFicheiros((a) => a.filter((x) => x !== f))} className="grid h-11 w-11 shrink-0 place-items-center rounded-full hover:bg-foreground/[0.06]"><X className="h-4 w-4" aria-hidden="true" /></button></li>)}</ul> : null}
        <p className="text-sm text-muted-foreground">O vídeo não sai do seu telemóvel: guardamos só algumas imagens dele. Só a BMG Services as vê, e podem seguir para o Claude, da Anthropic, que desenha o 3D. Evite apanhar pessoas e documentos.</p>
      </>}
    </JanelaForm>
  );
}

function JanelaLista({ imovel: i, fechar }: { imovel: ImovelDoCliente; fechar: () => void }) {
  const agir = useAgirNoLevantamento(), lista = useListaRapida(), [tirados, setTirados] = useState<ReadonlySet<string>>(new Set()), [erro, setErro] = useState<string | null>(null);
  const ja = i.ativos.filter((a) => !tirados.has(a.id));
  function submeter() {
    const problema = validarListaRapida(lista.areas, lista.equips, lista.postos, true);
    setErro(problema);
    if (!problema) agir.mutate({ acao: "lista", dados: { negocio_id: i.negocio_id, linhas: ativosDaListaRapida(areasPreenchidas(lista.areas), equipamentosPreenchidos(lista.equips), postosPreenchidos(lista.postos)) } }, { onSuccess: fechar, onError: (e) => setErro(mensagemErro(e)) });
  }
  const tirar = (id: string) => agir.mutate({ acao: "tirar", dados: { negocio_id: i.negocio_id, ativo_id: id } }, { onSuccess: () => setTirados((s) => new Set(s).add(id)), onError: (e) => setErro(mensagemErro(e)) });
  return (
    <JanelaForm larga titulo="O que lá há" etiqueta={i.edificio!.nome} descricao="Só o que souber. Os metros podem ser aproximados, ou ficar em branco." erro={erro} aGravar={agir.isPending} aoSubmeter={submeter} fechar={fechar} gravarRotulo="Guardar">
      {ja.length ? <section aria-label="Já na lista" className={cn(CARTAO, "p-4 sm:p-5")}><h3 className="text-lg font-bold">Já na lista</h3><ul className="mt-1">{ja.map((a) => <li key={a.id} className="flex items-center gap-2 text-sm"><span className="min-w-0 flex-1 break-words">{a.nome}{a.area_m2 ? <span className="text-muted-foreground"> · {metros(Number(a.area_m2))}</span> : a.horario ? <span className="text-muted-foreground"> · {a.horario}</span> : null}</span><button type="button" aria-label={`Tirar ${a.nome}`} onClick={() => tirar(a.id)} className="grid h-11 w-11 shrink-0 place-items-center rounded-full hover:bg-foreground/[0.06]"><X className="h-4 w-4" aria-hidden="true" /></button></li>)}</ul></section> : null}
      <CamposListaRapida lista={lista} semPostos={!i.aceita_postos} />
    </JanelaForm>
  );
}

function JanelaEnviar({ negocioId, fechar, enviado }: { negocioId: string; fechar: () => void; enviado: () => void }) {
  const agir = useAgirNoLevantamento(), [nota, setNota] = useState(""), [erro, setErro] = useState<string | null>(null);
  return (
    <JanelaForm titulo="Enviar à BMG Services" descricao="Vemos tudo e preparamos o orçamento. Depois de enviar, para mudar alguma coisa fale connosco." figura={<Predio semente="enviar" humor="feliz" className="h-14" />} erro={erro} aGravar={agir.isPending} fechar={fechar} gravarRotulo="Enviar"
      aoSubmeter={() => { setErro(null); agir.mutate({ acao: "enviar", dados: { negocio_id: negocioId, nota: nota.trim() } }, { onSuccess: enviado, onError: (e) => setErro(mensagemErro(e)) }); }}>
      <Campo id="ev-nota" rotulo="Quer dizer-nos alguma coisa? (opcional)"><Textarea id="ev-nota" rows={3} maxLength={2000} value={nota} onChange={(e) => setNota(e.target.value)} placeholder="Ex.: a limpeza tem de ser depois das 19 horas." /></Campo>
    </JanelaForm>
  );
}
