// As janelas da venda, uma por passo: ligar, partilhar a proposta, assinar pela BMG e confirmar o pagamento.
import { useState } from "react";
import { Link } from "react-router-dom";
import { CalendarClock, Check, Copy, Eye, Mail, MessageCircle, Phone, PhoneMissed, ThumbsDown, ThumbsUp, type LucideIcon } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { mensagemErro, useGravarNegocio } from "@/hooks/bms/useBms";
import { useTemCobrancas } from "@/hooks/bms/useCobrancasBms";
import { useAssinarPelaBmg, useComoPagar, useConfirmarPagamento, useContratoAssinado, useCriarLigacao, useGravarComoPagar, type SituacaoVenda } from "@/hooks/bms/usePercursoBms";
import { SERVICOS, ouNulo, type FaseNegocio, type Negocio, type Servico, type TipoEdificio } from "@/lib/bms/tipos";
import { cn } from "@/lib/utils";
import { Predio } from "../Predio";
import { JanelaForm } from "../contratos/JanelaForm";
import { dataPorExtenso, hoje } from "../contratos/regrasContratos";
import { ASPETO_SERVICO, BotaoLigeiro, BotaoPrincipal, BotaoSecundario, Campo, Carregando, EscolhaCartoes, Etiqueta, Pastilhas, TOM, type Tom } from "../pecas";
import { diaLisboa } from "../tarefas/regrasTarefas";
import { EscolhaTipoEdificio } from "./EscolhaTipoEdificio";
import { PdfDaEnviada } from "./pdf/CartaoPdf";
import { PedidosDaPessoa } from "./JanelaEntradas";
import { TextoContrato } from "./PercursoCliente";
import { CamposPerdido } from "./PerderNegocio";
import { validarPerdido, type MotivoPerdido } from "./regrasHistorico";
import { atalhosDeDia, diaUtilDaquiA, dinheiro, eUnica, ligacaoDoCliente, pedeData, telefoneLimpo, textoDoConvite, type ResultadoChamada } from "./regrasPercurso";

const OPCOES_SERVICO = SERVICOS.map((s) => ({ id: s.id, nome: s.nome, ...ASPETO_SERVICO[s.id] }));

// ---------------------------------------------------------------------------------------------------------------- 1. ligar
const RESULTADOS: readonly { id: ResultadoChamada; nome: string; Icone: LucideIcon; tom: Tom }[] = [
  { id: "quer", nome: "Quer proposta", Icone: ThumbsUp, tom: "menta" },
  { id: "pensar", nome: "Ligar depois", Icone: CalendarClock, tom: "azul" },
  { id: "nao_atendeu", nome: "Não atendeu", Icone: PhoneMissed, tom: "aviso" },
  { id: "nao_quer", nome: "Não quer", Icone: ThumbsDown, tom: "neutro" },
];

/** `comVias`: a base já guarda o tipo de edifício e o levantamento por duas vias. `dito`: voltou-se atrás a uma chamada já gravada; é essa que se
 * corrige, com o que se tinha escolhido, em vez de contar outra. */
export function JanelaLigar({ negocio: n, dito, fechar, voltar, querProposta, comVias }: { negocio: Negocio; dito?: Negocio; fechar: () => void; voltar?: () => void; querProposta: (n: Negocio) => void; comVias: boolean }) {
  const gravar = useGravarNegocio();
  const [telefone, setTelefone] = useState((dito ?? n).contacto_telefone ?? "");
  const [resultado, setResultado] = useState<ResultadoChamada | null>(dito ? "quer" : null);
  const [quando, setQuando] = useState(() => diaUtilDaquiA(hoje(), 1));
  const [nota, setNota] = useState("");
  const guarda = useTemCobrancas(), [motivo, setMotivo] = useState<MotivoPerdido | null>(null), [volta, setVolta] = useState("");
  const [servicos, setServicos] = useState<Servico[]>((dito ?? n).servicos), [tipo, setTipo] = useState<TipoEdificio | null>((dito ?? n).tipo_edificio ?? null);
  const [erro, setErro] = useState<string | null>(null);
  const numero = telefoneLimpo(telefone);
  const datas = atalhosDeDia(hoje());

  async function submeter() {
    if (!resultado) return setErro("Diz como correu a chamada.");
    if (pedeData(resultado) && (!quando || quando < hoje())) return setErro("Escolhe o dia para voltar a ligar.");
    if (resultado === "quer" && comVias && !tipo) return setErro("Que edifício é? Escolhe o tipo.");
    if (resultado === "quer" && !servicos.length) return setErro("O que é que precisa? Escolhe pelo menos um serviço.");
    if (resultado === "nao_quer" && guarda === undefined) return setErro("Ainda não deu para ler tudo. Espera um instante e tenta outra vez.");
    const semMotivo = resultado === "nao_quer" && guarda ? validarPerdido(motivo, volta, hoje()) : null;
    if (semMotivo) return setErro(semMotivo);
    setErro(null);
    // voltar a falar com um negócio perdido abre-o outra vez, a não ser que torne a dizer que não
    const fase: FaseNegocio = resultado === "quer" ? "orcamento" : resultado === "nao_quer" ? "perdido" : n.fase === "perdido" ? "lead" : n.fase;
    const linha = nota.trim() ? `${dataPorExtenso(hoje())}: ${nota.trim()}` : null;
    const jaEscritas = (dito ?? n).notas;
    const r = await gravar.mutateAsync({
      id: n.id,
      dados: {
        fase,
        contacto_telefone: ouNulo(telefone),
        chamadas: (n.chamadas ?? 0) + 1,
        ultima_chamada_em: new Date().toISOString(),
        ultima_chamada: resultado === "nao_atendeu" ? "nao_atendeu" : "atendeu",
        proximo_contacto: pedeData(resultado) ? quando : resultado === "nao_quer" && guarda ? volta || null : null,
        ...(resultado === "nao_quer" && guarda ? { perdido_motivo: motivo } : {}),
        ...(resultado === "quer" ? { servicos, ...(comVias ? { tipo_edificio: tipo } : {}) } : {}),
        ...(linha ? { notas: jaEscritas ? `${linha}\n${jaEscritas}` : linha } : {}),
      },
      calado: true,
    }).catch(() => null);
    if (!r) return setErro("Não ficou gravado. Tenta outra vez.");
    if (resultado === "quer") querProposta({ ...n, ...r });
    else fechar();
  }

  return (
    <JanelaForm
      titulo={n.contacto_nome || n.titulo} descricao={n.contacto_nome && n.contacto_nome !== n.titulo ? n.titulo : undefined}
      etiqueta={n.chamadas ? `${n.chamadas + 1}.ª chamada` : "Primeira chamada"}
      figura={<Predio semente={n.id} humor="feliz" className="h-14" />}
      erro={erro} aGravar={gravar.isPending} aoSubmeter={submeter} fechar={fechar} voltar={voltar} gravarRotulo={resultado === "quer" ? "Seguinte" : "Guardar"}
    >
      {numero ? (
        <a href={`tel:${numero}`} className={cn("bms-mola flex min-h-20 items-center gap-4 rounded-[1.75rem] px-5 text-2xl font-bold tabular-nums", TOM.menta)}>
          <span className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-card"><Phone className="h-6 w-6" aria-hidden="true" /></span>
          <span className="min-w-0 break-words"><span className="sr-only">Ligar para </span>{telefone}</span>
        </a>
      ) : null}
      {!telefoneLimpo(n.contacto_telefone) ? (
        <Campo id="lg-tel" rotulo="Telefone"><Input id="lg-tel" type="tel" value={telefone} onChange={(e) => setTelefone(e.target.value)} placeholder="912 345 678" className="h-12" /></Campo>
      ) : null}
      <PedidosDaPessoa negocioId={n.id} entradas={n.entradas} />
      {/* de que proposta se está a falar, quando a lead nasceu de uma antiga */}
      {n.notas?.includes("Retomado da proposta") ? <p className={cn("rounded-3xl px-5 py-3 text-sm font-semibold [overflow-wrap:anywhere]", TOM.azul)}>{n.notas.split("\n").find((l) => l.startsWith("Retomado da proposta"))}</p> : null}
      <div className="space-y-2">
        <Etiqueta className="pl-1 text-sm text-foreground">Como correu?</Etiqueta>
        <div role="group" aria-label="Como correu?" className="grid grid-cols-2 gap-2">
          {RESULTADOS.map(({ id, nome, Icone, tom }) => (
            <button key={id} type="button" aria-pressed={resultado === id} onClick={() => { setResultado(id); setErro(null); }}
              className={cn("bms-mola flex min-h-16 items-center gap-3 rounded-3xl px-3 text-left text-[15px] font-bold", resultado === id ? cn(TOM[tom], "ring-[3px] ring-primary") : "bg-[hsl(var(--cartao-dentro))] hover:text-foreground")}>
              <span className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-full", TOM[tom])}><Icone className="h-5 w-5" aria-hidden="true" /></span>{nome}
            </button>
          ))}
        </div>
      </div>
      {pedeData(resultado) ? (
        <div className="space-y-2">
          <Etiqueta className="pl-1 text-sm text-foreground">Voltar a ligar</Etiqueta>
          <Pastilhas rotulo="Voltar a ligar" valor={quando} opcoes={datas} aoMudar={setQuando} className="w-full" />
          <Input type="date" aria-label="Outro dia" value={quando} min={hoje()} onChange={(e) => setQuando(e.target.value)} className="h-11" />
        </div>
      ) : null}
      {resultado === "quer" ? <div className="bms-entra space-y-5">
        {comVias ? <div className="space-y-2"><Etiqueta className="pl-1 text-sm text-foreground">Que edifício é?</Etiqueta><EscolhaTipoEdificio valor={tipo} aoMudar={setTipo} /></div> : null}
        <div className="space-y-2"><Etiqueta className="pl-1 text-sm text-foreground">O que precisa?</Etiqueta><EscolhaCartoes rotulo="O que precisa?" opcoes={OPCOES_SERVICO} escolhido={(s: Servico) => servicos.includes(s)} aoTocar={(s) => setServicos((l) => (l.includes(s) ? l.filter((x) => x !== s) : [...l, s]))} /></div>
      </div> : null}
      {resultado === "nao_quer" && guarda ? <CamposPerdido motivo={motivo} volta={volta} mudarMotivo={(m) => { setMotivo(m); setErro(null); }} mudarVolta={setVolta} /> : null}
      {resultado ? <Campo id="lg-nota" rotulo="O que disse? (opcional)"><Textarea id="lg-nota" rows={2} value={nota} onChange={(e) => setNota(e.target.value)} /></Campo> : null}
    </JanelaForm>
  );
}

// ---------------------------------------------------------------------------------------------------------------- 3. partilhar
export function JanelaPartilhar({ negocio: n, propostaId, clienteId, nova, assinar, fechar, voltar, refazer, rever }: {
  negocio: Negocio; propostaId: string; clienteId: string | null; nova: boolean; assinar: boolean; fechar: () => void; voltar?: () => void; refazer?: () => void; /** Emendar o contrato que o cliente ainda não assinou. */ rever?: () => void;
}) {
  const criar = useCriarLigacao();
  const [url, setUrl] = useState<string | null>(null);
  const [copiado, setCopiado] = useState<"sim" | "nao" | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const tel = telefoneLimpo(n.contacto_telefone);
  const texto = url ? textoDoConvite(n.contacto_nome, url) : "";
  function gerar() {
    setErro(null);
    criar.mutate(propostaId, { onSuccess: (c) => setUrl(ligacaoDoCliente(window.location.origin, c)), onError: (e) => setErro(mensagemErro(e)) });
  }
  async function copiar() {
    try { await navigator.clipboard.writeText(url!); setCopiado("sim"); } catch { setCopiado("nao"); }
  }
  return (
    <JanelaForm
      titulo={nova ? "Está no portal!" : assinar ? "Falta o cliente assinar" : "À espera do cliente"} etiqueta={n.titulo}
      descricao="O cliente abre a ligação no telemóvel, sem conta e sem palavra-passe. Aceita, assina e vê como pagar."
      figura={<Predio semente={n.id} humor="feliz" className="h-14" />} semGravar
      erro={erro} aGravar={false} aoSubmeter={fechar} fechar={fechar} voltar={voltar}
      acaoExtra={refazer ? <BotaoLigeiro type="button" onClick={refazer}>Corrigir a proposta</BotaoLigeiro> : rever ? <BotaoLigeiro type="button" onClick={rever}>Emendar o contrato</BotaoLigeiro> : undefined}
    >
      {!url ? (
        <div className="space-y-3 rounded-[1.75rem] bg-card p-5 text-center shadow-cartao">
          <p className="text-sm text-muted-foreground">{nova ? "Cria a ligação e envia-a ao cliente. Se ele já tinha uma, deixa de funcionar." : "Se o cliente já tem uma ligação deste negócio, ela abre esta proposta. Criar outra faz a antiga deixar de funcionar."}</p>
          <BotaoPrincipal type="button" onClick={gerar} disabled={criar.isPending} className="w-full">{criar.isPending ? "A criar…" : nova ? "Criar a ligação do cliente" : "Criar uma ligação nova"}</BotaoPrincipal>
        </div>
      ) : (
        <div className="bms-entra space-y-3 rounded-[1.75rem] bg-card p-5 shadow-cartao">
          <Input aria-label="Ligação do cliente" readOnly value={url} onFocus={(e) => e.target.select()} className="h-11" />
          <div className="grid gap-2 sm:grid-cols-3">
            <BotaoSecundario type="button" onClick={() => void copiar()}><Copy className="h-4 w-4" aria-hidden="true" />{copiado === "sim" ? "Copiada" : copiado === "nao" ? "Copia à mão" : "Copiar"}</BotaoSecundario>
            <BotaoSecundario asChild><a href={`https://wa.me/${tel ? tel.slice(1) : ""}?text=${encodeURIComponent(texto)}`} target="_blank" rel="noopener noreferrer"><MessageCircle className="h-4 w-4" aria-hidden="true" />WhatsApp</a></BotaoSecundario>
            <BotaoSecundario asChild><a href={`mailto:${encodeURIComponent(n.contacto_email ?? "")}?subject=${encodeURIComponent(`Proposta: ${n.titulo}`)}&body=${encodeURIComponent(texto)}`}><Mail className="h-4 w-4" aria-hidden="true" />Email</a></BotaoSecundario>
          </div>
          <p className="text-sm text-muted-foreground">Guarda-a ou envia-a já: por segurança, não volta a aparecer aqui.</p>
        </div>
      )}
      <PdfDaEnviada negocio={n} propostaId={propostaId} />
      <InstrucoesPagamento soSeFaltar />
      {clienteId ? <BotaoLigeiro asChild className="w-full"><Link to={`/bmg/portal/${clienteId}?sep=proposta`}><Eye className="h-4 w-4" aria-hidden="true" />Ver como o cliente</Link></BotaoLigeiro> : null}
    </JanelaForm>
  );
}

// ---------------------------------------------------------------------------------------------------------------- 4. a nossa assinatura
/** O cliente já assinou. Lê-se o mesmo contrato e assina-se num toque; só depois há o que pagar. */
export function JanelaAssinar({ negocio: n, contratoId, fechar, assinado }: { negocio: Negocio; contratoId: string; fechar: () => void; assinado: () => void }) {
  const c = useContratoAssinado(contratoId), assinar = useAssinarPelaBmg(), uma = eUnica(c.data?.conteudo.periodicidade);
  const [erro, setErro] = useState<string | null>(null);
  const [porGuardar, setPorGuardar] = useState(false);
  function submeter() {
    // ao assinar, o cliente passa logo a ver como pagar: o que está escrito não se pode perder
    if (porGuardar) { setErro("Guarda primeiro as instruções de pagamento, ou apaga o que escreveste."); return; }
    setErro(null);
    assinar.mutate(contratoId, { onSuccess: assinado, onError: (e) => setErro(mensagemErro(e)) });
  }
  return (
    <JanelaForm
      larga titulo="Falta a nossa assinatura" etiqueta={n.titulo} descricao={uma ? "Ao assinar, o cliente vê como pagar e o trabalho entra na agenda, à espera de lhe dares técnico." : "Ao assinar, o cliente passa a ver como fazer o primeiro pagamento."}
      figura={<Predio semente={n.id} humor="feliz" className="h-14" />} erro={erro ?? (c.error ? `Não foi possível abrir o contrato: ${mensagemErro(c.error)}` : null)}
      aGravar={assinar.isPending} semGravar={!c.data} aoSubmeter={submeter} fechar={fechar} gravarRotulo="Assinar pela BMG Services"
    >
      {c.isLoading ? <Carregando texto="A abrir o contrato…" /> : null}
      {c.data ? (
        <>
          <p className={cn("flex items-center gap-3 rounded-3xl px-5 py-4 text-[15px] font-semibold", TOM.menta)}><Check className="h-6 w-6 shrink-0" aria-hidden="true" /><span className="min-w-0 break-words">{c.data.assinado_nome} assinou a {dataPorExtenso(diaLisboa(c.data.assinado_em))}</span></p>
          {c.data.assinado_pre_visualizacao ? <p role="status" className={cn("rounded-3xl px-5 py-4 text-[15px] font-semibold", TOM.aviso)}>Esta assinatura foi feita pela nossa equipa, na vista do cliente. Confirma com ele antes de assinares.</p> : null}
          <div className="rounded-[1.75rem] bg-card p-4 shadow-cartao sm:p-5"><TextoContrato c={c.data.conteudo} aberto={false} /></div>
          <p className="px-1 text-sm text-muted-foreground">Fica assinado com o teu nome, a data e a hora.</p>
          <InstrucoesPagamento soSeFaltar porGuardar={setPorGuardar} />
        </>
      ) : null}
    </JanelaForm>
  );
}

// ---------------------------------------------------------------------------------------------------------------- 5. o pagamento
/** Escreve-se uma vez: pede-se quando ainda não há; depois só se muda. */
export function InstrucoesPagamento({ soSeFaltar, porGuardar }: { soSeFaltar?: boolean; /** Diz a quem a mostra se há texto escrito e ainda não guardado. */ porGuardar?: (sim: boolean) => void }) {
  const instrucoes = useComoPagar();
  const gravar = useGravarComoPagar();
  const [texto, setTexto] = useState<string | null>(null);
  if (instrucoes.isLoading) return soSeFaltar ? null : <Carregando />;
  if (instrucoes.error) return <p role="alert" className="text-sm text-destructive">Não foi possível ler as instruções de pagamento.</p>;
  if (instrucoes.data && texto === null) return soSeFaltar ? null : <BotaoLigeiro type="button" onClick={() => setTexto(instrucoes.data!)}>Mudar as instruções de pagamento</BotaoLigeiro>;
  return (
    <div className="space-y-3 rounded-[1.75rem] bg-card p-4 shadow-cartao">
      <Campo id="pg-como" rotulo="Como é que os clientes pagam?" ajuda="Escreve uma vez. Aparece a todos os clientes na altura de pagar.">
        <Textarea id="pg-como" rows={3} maxLength={1000} value={texto ?? ""} onChange={(e) => { setTexto(e.target.value); porGuardar?.(!!e.target.value.trim()); }} placeholder="Ex.: transferência para a conta da BMG Services, com o nome da empresa na descrição." />
      </Campo>
      <BotaoSecundario type="button" disabled={gravar.isPending || !texto?.trim()} onClick={() => gravar.mutate(texto!, { onSuccess: () => { setTexto(null); porGuardar?.(false); } })}>Guardar instruções</BotaoSecundario>
    </div>
  );
}

export function JanelaPagamento({ negocio: n, situacao, fechar, recebido }: { negocio: Negocio; situacao: SituacaoVenda; fechar: () => void; recebido: (clienteId: string) => void }) {
  const confirmar = useConfirmarPagamento();
  const [documento, setDocumento] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const f = situacao.fatura!;
  function submeter() {
    setErro(null);
    confirmar.mutate({ faturaId: f.id, documento: ouNulo(documento) }, { onSuccess: recebido, onError: (e) => setErro(mensagemErro(e)) });
  }
  return (
    <JanelaForm
      titulo="O dinheiro entrou?" etiqueta={n.titulo} descricao="Ao confirmar, o contrato fica ativo e o serviço começa."
      figura={<Predio semente={n.id} humor="feliz" className="h-14" />} erro={erro} aGravar={confirmar.isPending} aoSubmeter={submeter} fechar={fechar} gravarRotulo="Sim, recebemos"
    >
      <div className={cn("rounded-3xl px-5 py-4 text-center", f.avisadoEm ? TOM.menta : TOM.aviso)}>
        <p className="text-4xl font-bold tabular-nums">{dinheiro(f.total)}</p>
        <p className="mt-1 text-sm font-semibold">{f.avisadoEm ? `O cliente diz que pagou a ${dataPorExtenso(diaLisboa(f.avisadoEm))}` : `A pagar até ${dataPorExtenso(f.vencimento)}. O cliente ainda não avisou.`}</p>
      </div>
      <Campo id="pg-doc" rotulo="Número da fatura do TOConline (opcional)"><Input id="pg-doc" maxLength={80} value={documento} onChange={(e) => setDocumento(e.target.value)} className="h-11" /></Campo>
      <InstrucoesPagamento />
    </JanelaForm>
  );
}
