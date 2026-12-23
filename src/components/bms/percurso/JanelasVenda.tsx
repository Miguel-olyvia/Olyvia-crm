// As janelas da venda, uma por passo: ligar, fazer o orçamento, partilhar a proposta, assinar pela BMG e confirmar o pagamento.
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { CalendarClock, Check, Copy, Eye, Mail, MessageCircle, Phone, PhoneMissed, Ruler, ThumbsDown, ThumbsUp, type LucideIcon } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { NativeSelect } from "@/components/ui/native-select";
import { mensagemErro, useAtivos, useClientes, useEdificio, useGravarNegocio } from "@/hooks/bms/useBms";
import { useTemCobrancas } from "@/hooks/bms/useCobrancasBms";
import { useContratoRenovado } from "@/hooks/bms/useHistoricoBms";
import { useMedidas } from "@/hooks/bms/useLevantamentoBms";
import { useAssinarPelaBmg, useComoPagar, useConfirmarPagamento, useContratoAssinado, useCriarLigacao, useEnviarProposta, useGravarComoPagar, usePropostaAnterior, type SituacaoVenda } from "@/hooks/bms/usePercursoBms";
import { SERVICOS, ouNulo, type Ativo, type FaseNegocio, type Negocio, type Servico, type TipoEdificio } from "@/lib/bms/tipos";
import { cn } from "@/lib/utils";
import { Predio } from "../Predio";
import { JanelaForm } from "../contratos/JanelaForm";
import { dataPorExtenso, hoje } from "../contratos/regrasContratos";
import { ASPETO_SERVICO, BotaoLigeiro, BotaoPrincipal, BotaoSecundario, Campo, Carregando, EscolhaCartoes, Etiqueta, MaisDetalhes, Pastilhas, TOM, type Tom } from "../pecas";
import { clienteComONome } from "../regrasFluxo";
import { diaLisboa } from "../tarefas/regrasTarefas";
import { EscolhaTipoEdificio } from "./EscolhaTipoEdificio";
import { PedidosDaPessoa } from "./JanelaEntradas";
import { TextoContrato } from "./PercursoCliente";
import { CamposPerdido } from "./PerderNegocio";
import { validarPerdido, type MotivoPerdido } from "./regrasHistorico";
import { TEXTO_FALTA, descricaoDoLevantamento, oQueFalta, precoUnitario, resumoMedidas, type Medidas } from "./regrasLevantamento";
import {
  CONDICOES_BASE, PERIODICIDADES, cadaQuanto, comIva, diaUtilDaquiA, dinheiro, inicioDaRenovacao, ligacaoDoCliente, orcamentoDaProposta, orcamentoParaBase, pedeData, servicosDoForm, telefoneLimpo, textoDoConvite, totalDoForm,
  validarOrcamento, type FormOrcamento, type Periodicidade, type ResultadoChamada,
} from "./regrasPercurso";

const OPCOES_SERVICO = SERVICOS.map((s) => ({ id: s.id, nome: s.nome, ...ASPETO_SERVICO[s.id] }));
const NOME_SERVICO = new Map(SERVICOS.map((s) => [s.id, s.nome]));

// ---------------------------------------------------------------------------------------------------------------- 1. ligar
const RESULTADOS: readonly { id: ResultadoChamada; nome: string; Icone: LucideIcon; tom: Tom }[] = [
  { id: "quer", nome: "Quer proposta", Icone: ThumbsUp, tom: "menta" },
  { id: "pensar", nome: "Ligar depois", Icone: CalendarClock, tom: "azul" },
  { id: "nao_atendeu", nome: "Não atendeu", Icone: PhoneMissed, tom: "aviso" },
  { id: "nao_quer", nome: "Não quer", Icone: ThumbsDown, tom: "neutro" },
];

/** `comVias`: a base já guarda o tipo de edifício e o levantamento por duas vias. */
export function JanelaLigar({ negocio: n, fechar, querProposta, comVias }: { negocio: Negocio; fechar: () => void; querProposta: (n: Negocio) => void; comVias: boolean }) {
  const gravar = useGravarNegocio();
  const [telefone, setTelefone] = useState(n.contacto_telefone ?? "");
  const [resultado, setResultado] = useState<ResultadoChamada | null>(null);
  const [quando, setQuando] = useState(() => diaUtilDaquiA(hoje(), 1));
  const [nota, setNota] = useState("");
  const guarda = useTemCobrancas(), [motivo, setMotivo] = useState<MotivoPerdido | null>(null), [volta, setVolta] = useState("");
  const [servicos, setServicos] = useState<Servico[]>(n.servicos), [tipo, setTipo] = useState<TipoEdificio | null>(n.tipo_edificio ?? null);
  const [erro, setErro] = useState<string | null>(null);
  const numero = telefoneLimpo(telefone);
  const datas = [{ id: diaUtilDaquiA(hoje(), 1), nome: "Amanhã" }, { id: diaUtilDaquiA(hoje(), 3), nome: "3 dias" }, { id: diaUtilDaquiA(hoje(), 7), nome: "Uma semana" }]
    .filter((d, i, l) => l.findIndex((x) => x.id === d.id) === i);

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
        ...(linha ? { notas: n.notas ? `${linha}\n${n.notas}` : linha } : {}),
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
      erro={erro} aGravar={gravar.isPending} aoSubmeter={submeter} fechar={fechar} gravarRotulo={resultado === "quer" ? "Seguinte" : "Guardar"}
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

// ---------------------------------------------------------------------------------------------------------------- 2. o orçamento
interface PropsOrcamento { /** O que o cliente disse da proposta anterior: pediu um ajuste, ou não aceitou. */ resposta?: { ajuste: boolean; texto: string } | null; negocio: Negocio; fechar: () => void; enviada: (propostaId: string) => void; /** Voltar ao levantamento sem perder o que já se escreveu; falta enquanto a base não o tiver. */ rever?: (r: Rascunho) => void; rascunho?: Rascunho }
/** O orçamento a meio, e os textos que vieram do levantamento: os que ninguém mudou voltam a escrever-se com os números novos. */
export interface Rascunho { form: FormOrcamento; doLevantamento: Partial<Record<Servico, string>> }
interface Levantado { medidas: Medidas; equipamentos: readonly Ativo[]; edificio: string }
/** `anterior`: a proposta que já se enviou neste negócio. Começa-se por ela, em vez de escrever tudo outra vez. */
export function JanelaOrcamento({ anterior: ultima, ...props }: PropsOrcamento & { anterior: string | null }) {
  // a que havia ao abrir: a que se acaba de enviar também passa a «anterior», e relê-la desmontava o formulário antes de ele avisar
  const [anterior] = useState(ultima);
  // uma renovação parte da proposta do contrato que acaba e começa no dia a seguir
  const [renova] = useState(anterior ? null : props.negocio.renova_contrato_id ?? null), velho = useContratoRenovado(renova);
  const p = usePropostaAnterior(anterior ?? velho.data?.proposta_id ?? null), n = props.negocio, comLevantamento = !!props.rever && !!n.edificio_id;
  const ids = useMemo(() => (n.edificio_id ? [n.edificio_id] : []), [n.edificio_id]);
  const medidas = useMedidas(ids), ativos = useAtivos(comLevantamento ? n.edificio_id! : undefined), edificio = useEdificio(comLevantamento ? n.edificio_id! : undefined);
  const erroLev = comLevantamento ? medidas.error ?? ativos.error ?? edificio.error : null;
  const m = n.edificio_id ? medidas.porEdificio.get(n.edificio_id) : undefined;
  // num negócio de equipamentos novos, orçamentam-se só esses: os outros já têm contrato
  const equipamentos = (ativos.data ?? []).filter((a) => a.tipo === "equipamento" && (n.origem !== "edificio" || a.negocio_id === n.id));
  const levantado: Levantado | null = comLevantamento && m && ativos.data ? { medidas: m, equipamentos, edificio: edificio.data?.nome ?? "" } : null;
  if (comLevantamento && !erroLev && (!medidas.lidas || ativos.isLoading || edificio.isLoading)) return <JanelaForm semGravar larga titulo="Orçamento" etiqueta={n.titulo} erro={null} aGravar={false} aoSubmeter={() => undefined} fechar={props.fechar}><Carregando texto="A juntar o levantamento…" /></JanelaForm>;
  if ((anterior || renova) && (p.isLoading || velho.isLoading)) return <JanelaForm semGravar larga titulo="Orçamento" etiqueta={props.negocio.titulo} erro={null} aGravar={false} aoSubmeter={() => undefined} fechar={props.fechar}><Carregando texto="A abrir a proposta anterior…" /></JanelaForm>;
  return <FormularioOrcamento {...props} levantado={levantado} renovacao={renova ? inicioDaRenovacao(velho.data?.data_fim ?? null, hoje()) : null} acaba={velho.data?.data_fim ?? null} partida={p.data ? { ...orcamentoDaProposta(p.data, hoje()), ...(props.resposta ? { mensagem: "" } : {}), ...(renova ? inicioDaRenovacao(velho.data?.data_fim ?? null, hoje()) : {}) } : null} aviso={erroLev ? `Não foi possível ler o levantamento: ${mensagemErro(erroLev)}` : velho.error ? `Não foi possível abrir o contrato que acaba: ${mensagemErro(velho.error)}. Confirma o dia em que o novo começa.` : p.error ? "Não foi possível abrir a proposta anterior: começa do zero." : null} />;
}

function FormularioOrcamento({ negocio: n, resposta, fechar, enviada, rever, rascunho, levantado, partida, aviso, renovacao, acaba }: PropsOrcamento & { levantado: Levantado | null; partida: FormOrcamento | null; aviso: string | null; /** Do contrato que se renova, quando não há proposta de onde partir. */ renovacao: Partial<FormOrcamento> | null; /** O fim do contrato que se renova. */ acaba: string | null }) {
  const enviar = useEnviarProposta();
  const { data: clientes, isLoading } = useClientes();
  const doLevantamento = (s: Servico) => (levantado ? descricaoDoLevantamento(s, levantado.medidas, levantado.equipamentos) : "");
  const [f, setF] = useState<FormOrcamento>(() => rascunho ? { ...rascunho.form, descricoes: Object.fromEntries((Object.entries(rascunho.form.descricoes) as [Servico, string][]).map(([s, t]) => [s, !t || t === rascunho.doLevantamento[s] ? doLevantamento(s) : t])) } : partida ?? ({
    // um só serviço herda o valor que já estava no negócio
    valores: Object.fromEntries(n.servicos.map((s) => [s, n.servicos.length === 1 && n.valor_mensal ? String(n.valor_mensal).replace(".", ",") : ""])),
    descricoes: Object.fromEntries(n.servicos.map((s) => [s, doLevantamento(s)])), periodicidade: "Mensal", data_inicio: diaUtilDaquiA(hoje(), 15), iva_taxa: 23, duracao_meses: "12", validade_dias: "30", mensagem: "", condicoes: CONDICOES_BASE, ...renovacao,
  }));
  const [clienteEscolhido, setCliente] = useState<string | null>(null);
  const [nome, setNome] = useState(n.titulo);
  const [detalhes, setDetalhes] = useState(false);
  // o que o cliente pagava na proposta a que respondeu, para se ver a diferença enquanto se ajusta
  const [antes] = useState(() => { const x = resposta ? partida : null; return x ? { total: comIva(totalDoForm(x) * PERIODICIDADES.find((q) => q.id === x.periodicidade)!.meses, x.iva_taxa), periodicidade: x.periodicidade } : null; });
  const [erro, setErro] = useState<string | null>(aviso);
  const mudar = <K extends keyof FormOrcamento>(k: K, v: FormOrcamento[K]) => setF((x) => ({ ...x, [k]: v }));
  const escolhidos = servicosDoForm(f);
  const total = totalDoForm(f);
  const meses = PERIODICIDADES.find((p) => p.id === f.periodicidade)!.meses;
  const clienteId = n.cliente_id ?? clienteEscolhido ?? clienteComONome(n.titulo, clientes ?? [])?.id ?? "";

  const emFalta = levantado ? oQueFalta(escolhidos, n.edificio_id, levantado.medidas) : null;

  function tocar(s: Servico) {
    setF((x) => {
      const valores = { ...x.valores };
      const entra = valores[s] === undefined;
      if (entra) valores[s] = ""; else delete valores[s];
      return { ...x, valores, descricoes: entra && !x.descricoes[s] ? { ...x.descricoes, [s]: doLevantamento(s) } : x.descricoes };
    });
  }
  function submeter() {
    const problema = validarOrcamento(f, hoje()) ?? (!clienteId && !nome.trim() ? "Escreve o nome do cliente." : null) ?? (emFalta ? TEXTO_FALTA[emFalta] : null);
    setErro(problema);
    if (problema) return;
    enviar.mutate({ negocioId: n.id, clienteId: clienteId || null, clienteNome: clienteId ? null : nome.trim(), dados: orcamentoParaBase(f) }, { onSuccess: enviada, onError: (e) => setErro(mensagemErro(e)) });
  }

  return (
    <JanelaForm
      larga titulo="Orçamento" etiqueta={n.titulo} erro={erro} aGravar={enviar.isPending || isLoading} aoSubmeter={submeter} fechar={fechar} gravarRotulo="Enviar para o portal"
      figura={<Predio semente={n.id} humor="feliz" className="h-14" />}
    >
      {resposta ? (
        <div className={cn("rounded-3xl px-5 py-4", resposta.ajuste ? TOM.azul : TOM.aviso)}>
          <p className="text-[13px] font-semibold">{resposta.ajuste ? "O cliente pediu" : "O cliente não aceitou"}</p>
          <p className="whitespace-pre-line break-words text-base font-bold">{resposta.texto}</p>
        </div>
      ) : null}
      {levantado ? (
        <div className={cn("flex flex-wrap items-center gap-x-4 gap-y-2 rounded-3xl py-2 pl-5 pr-2", emFalta ? TOM.aviso : TOM.menta)}>
          <p className="min-w-0 flex-1 basis-48 py-1.5 text-sm"><span className="block break-words font-bold">{levantado.edificio || "Levantamento"}</span>{emFalta ? TEXTO_FALTA[emFalta] : resumoMedidas(n.origem === "edificio" ? { ...levantado.medidas, areas: 0, m2: 0, equipamentos: levantado.equipamentos.length } : levantado.medidas)}</p>
          {rever ? <button type="button" onClick={() => rever({ form: f, doLevantamento: Object.fromEntries(OPCOES_SERVICO.map((o) => [o.id, doLevantamento(o.id)])) })} className="bms-mola inline-flex min-h-11 items-center gap-2 rounded-full bg-card px-4 text-sm font-semibold text-foreground"><Ruler className="h-4 w-4" aria-hidden="true" />{emFalta ? "Completar" : "Rever"}</button> : null}
        </div>
      ) : null}
      <EscolhaCartoes rotulo="Serviços" opcoes={OPCOES_SERVICO} escolhido={(s: Servico) => f.valores[s] !== undefined} aoTocar={tocar} />
      {escolhidos.map((s) => {
        const { Icone, tom } = ASPETO_SERVICO[s], unitario = levantado ? precoUnitario(s, f.valores[s], levantado.medidas, levantado.equipamentos.length) : null;
        return (
          <div key={s} className="bms-entra space-y-3 rounded-3xl bg-card p-4 shadow-cartao">
            <div className="flex items-center gap-3">
              <span className={cn("grid h-11 w-11 shrink-0 place-items-center rounded-full", TOM[tom])}><Icone className="h-5 w-5" aria-hidden="true" /></span>
              <label htmlFor={`or-${s}`} className="min-w-0 flex-1 text-base font-bold">{NOME_SERVICO.get(s)}{unitario ? <span className="block text-sm font-medium tabular-nums text-muted-foreground">{unitario}</span> : null}</label>
              <span className="relative w-[8.5rem] shrink-0 sm:w-44">
                <Input id={`or-${s}`} inputMode="decimal" value={f.valores[s]} onChange={(e) => mudar("valores", { ...f.valores, [s]: e.target.value })} placeholder="0" className="h-12 pl-2 pr-[4.25rem] text-right text-base font-bold sm:pl-3 sm:text-lg md:text-lg" />
                <span className="pointer-events-none absolute inset-y-0 right-3 grid place-items-center text-sm text-muted-foreground">€ / mês</span>
              </span>
            </div>
            <Input aria-label={`O que inclui: ${NOME_SERVICO.get(s)}`} value={f.descricoes[s] ?? ""} maxLength={500} onChange={(e) => mudar("descricoes", { ...f.descricoes, [s]: e.target.value })} placeholder="O que inclui? Ex.: 3 vezes por semana, 2 horas" className="h-11" />
          </div>
        );
      })}
      <div className="space-y-2">
        <Etiqueta className="pl-1 text-sm text-foreground">O cliente paga</Etiqueta>
        <Pastilhas rotulo="Periodicidade" valor={f.periodicidade} opcoes={PERIODICIDADES} aoMudar={(v: Periodicidade) => mudar("periodicidade", v)} className="w-full" />
      </div>
      <Campo id="or-inicio" rotulo="Começa a"><Input id="or-inicio" type="date" min={hoje()} value={f.data_inicio} onChange={(e) => mudar("data_inicio", e.target.value)} className="h-11" />{acaba && f.data_inicio && f.data_inicio <= acaba ? <p className="px-1 text-sm text-muted-foreground">O contrato atual vai até {dataPorExtenso(acaba)}. O que ainda não foi pago acerta-se sozinho. Se já pagou dias depois deste, desconta-os.</p> : null}</Campo>
      {total > 0 ? (
        <div aria-live="polite" className="flex flex-wrap items-baseline justify-between gap-x-4 rounded-3xl bg-secondary px-5 py-4 text-secondary-foreground">
          <span className="text-sm font-semibold">O cliente vê {cadaQuanto(f.periodicidade)}</span>
          <span className="text-3xl font-bold tabular-nums">{dinheiro(comIva(total * meses, f.iva_taxa))}</span>
          <span className="w-full text-sm">{dinheiro(total * meses)}{f.iva_taxa > 0 ? ` mais IVA a ${f.iva_taxa}%` : ", sem IVA"}{antes && (antes.total !== comIva(total * meses, f.iva_taxa) || antes.periodicidade !== f.periodicidade) ? `. Na anterior via ${dinheiro(antes.total)} ${cadaQuanto(antes.periodicidade)}` : ""}</span>
        </div>
      ) : null}
      {resposta ? <Campo id="or-msg" rotulo="O que respondes ao cliente?" ajuda={resposta.ajuste ? "Aparece em cima da proposta. O que mudou nos valores e nas datas diz-se sozinho." : "Aparece em cima da proposta."}><Textarea id="or-msg" rows={2} maxLength={2000} value={f.mensagem} onChange={(e) => mudar("mensagem", e.target.value)} placeholder="Ex.: baixámos para duas limpezas por semana, como pediu." /></Campo> : null}
      <MaisDetalhes aberto={detalhes} aoMudar={setDetalhes}>
        {!n.cliente_id ? (
          <Campo id="or-cliente" rotulo="Cliente">
            <NativeSelect id="or-cliente" value={clienteId} onValueChange={setCliente} options={[{ value: "", label: "Um cliente novo" }, ...(clientes ?? []).map((c) => ({ value: c.id, label: c.nome }))]} className="h-11" />
            {!clienteId ? <Input aria-label="Nome do cliente novo" value={nome} onChange={(e) => setNome(e.target.value)} className="mt-2 h-11" /> : null}
          </Campo>
        ) : null}
        <div className="grid gap-4 sm:grid-cols-3">
          <Campo id="or-iva" rotulo="IVA"><NativeSelect id="or-iva" value={String(f.iva_taxa)} onValueChange={(v) => mudar("iva_taxa", Number(v))} options={[{ value: "23", label: "23%" }, { value: "6", label: "6%" }, { value: "0", label: "Sem IVA" }]} className="h-11" /></Campo>
          <Campo id="or-dur" rotulo="Duração (meses)"><Input id="or-dur" inputMode="numeric" value={f.duracao_meses} onChange={(e) => mudar("duracao_meses", e.target.value)} className="h-11" /></Campo>
          <Campo id="or-val" rotulo="Válida (dias)"><Input id="or-val" inputMode="numeric" value={f.validade_dias} onChange={(e) => mudar("validade_dias", e.target.value)} className="h-11" /></Campo>
        </div>
        {resposta ? null : <Campo id="or-msg" rotulo="Mensagem para o cliente"><Textarea id="or-msg" rows={2} maxLength={2000} value={f.mensagem} onChange={(e) => mudar("mensagem", e.target.value)} placeholder="Aqui está a nossa proposta. Veja com calma e aceite quando quiser." /></Campo>}
        <Campo id="or-cond" rotulo="Condições" ajuda="Passam para o contrato tal como estão."><Textarea id="or-cond" rows={8} maxLength={20000} value={f.condicoes} onChange={(e) => mudar("condicoes", e.target.value)} /></Campo>
      </MaisDetalhes>
    </JanelaForm>
  );
}

// ---------------------------------------------------------------------------------------------------------------- 3. partilhar
export function JanelaPartilhar({ negocio: n, propostaId, clienteId, nova, assinar, fechar, refazer }: {
  negocio: Negocio; propostaId: string; clienteId: string | null; nova: boolean; assinar: boolean; fechar: () => void; refazer?: () => void;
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
      erro={erro} aGravar={false} aoSubmeter={fechar} fechar={fechar}
      acaoExtra={refazer ? <BotaoLigeiro type="button" onClick={refazer}>Corrigir a proposta</BotaoLigeiro> : undefined}
    >
      {!url ? (
        <div className="space-y-3 rounded-[1.75rem] bg-card p-5 text-center shadow-cartao">
          <p className="text-sm text-muted-foreground">Se o cliente já tem uma ligação deste negócio, ela abre esta proposta. Criar outra faz a antiga deixar de funcionar.</p>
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
      <InstrucoesPagamento soSeFaltar />
      {clienteId ? <BotaoLigeiro asChild className="w-full"><Link to={`/bmg/portal/${clienteId}?sep=proposta`}><Eye className="h-4 w-4" aria-hidden="true" />Ver como o cliente</Link></BotaoLigeiro> : null}
    </JanelaForm>
  );
}

// ---------------------------------------------------------------------------------------------------------------- 4. a nossa assinatura
/** O cliente já assinou. Lê-se o mesmo contrato e assina-se num toque; só depois há o que pagar. */
export function JanelaAssinar({ negocio: n, contratoId, fechar, assinado }: { negocio: Negocio; contratoId: string; fechar: () => void; assinado: () => void }) {
  const c = useContratoAssinado(contratoId), assinar = useAssinarPelaBmg();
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
      larga titulo="Falta a nossa assinatura" etiqueta={n.titulo} descricao="Ao assinar, o cliente passa a ver como fazer o primeiro pagamento."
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
