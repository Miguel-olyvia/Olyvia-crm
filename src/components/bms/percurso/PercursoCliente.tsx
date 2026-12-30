// O que o cliente vê e faz, do princípio ao fim, numa só página: aceitar a proposta (ou pedir um ajuste), assinar o contrato, pagar e ver o serviço começar.
// Serve a ligação do cliente (sem conta) e o portal em pré-visualização: quem chama é que sabe como se grava (`agir`).
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Check, Copy, FileText, HeartHandshake, Hourglass, MessageCircle, PenLine, Printer, Sparkles } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { Predio, type Humor } from "../Predio";
import { Festa, useFesta } from "../jogo/Festa";
import { dataPorExtenso } from "../contratos/regrasContratos";
import { BotaoLigeiro, BotaoPrincipal, BotaoSecundario, CARTAO, Campo, TOM } from "../pecas";
import type { AcaoPercurso } from "@/hooks/bms/usePercursoBms";
import { diaLisboa } from "../tarefas/regrasTarefas";
import { MAX_AJUSTE, PASSOS_CLIENTE, TEMAS_AJUSTE, cadaQuanto, comIva, dinheiro, eUnica, etapaDoPercurso, oQueMudou, passosFeitos, semCondicoes, textoDoAjuste, type ConteudoContrato, type EtapaCliente, type Percurso } from "./regrasPercurso";
import { BlocoServico, DocumentoProposta, mesesPorExtenso } from "./DocumentoProposta";
import { diasDoTrabalho } from "./contrato/minuta";
import { imprimirContrato } from "./imprimirContrato";
import { textoRotina } from "./orcamento/contas";

const HUMOR: Record<EtapaCliente, Humor> = {
  responder: "feliz", a_ajustar: "assim", a_preparar: "feliz", assinar: "feliz", falta_bmg: "feliz", pagar: "feliz", a_confirmar: "feliz", servico: "feliz", suspenso: "dorme", fora_de_prazo: "dorme", recusada: "assim", terminado: "dorme", em_revisao: "dorme",
};

export function PercursoCliente({ percurso: p, agir, aAgir, erro, previa }: { percurso: Percurso; agir: (a: AcaoPercurso) => Promise<unknown>; aAgir: boolean; erro: string | null; /** A equipa está a ver antes de enviar: lê-se tudo, mas não se responde. */ previa?: boolean }) {
  const etapa = etapaDoPercurso(p);
  const { quando, festejar } = useFesta();
  const topo = useRef<HTMLDivElement>(null);
  const antes = useRef(etapa);
  useEffect(() => {
    if (antes.current === etapa) return;
    // a assinatura do cliente também se festeja, embora o passo só acabe com a nossa
    const avancou = passosFeitos(etapa) > passosFeitos(antes.current) || etapa === "falta_bmg";
    antes.current = etapa;
    if (avancou) festejar();
    topo.current?.scrollIntoView({ block: "start", behavior: "smooth" });
    topo.current?.focus({ preventScroll: true });
  }, [etapa, festejar]);

  const nome = (p.cliente.contacto ?? "").trim().split(/\s+/)[0] || p.cliente.nome;
  const [titulo, texto] = frases(etapa, nome, p);
  const mostrarPassos = !["recusada", "fora_de_prazo", "suspenso", "terminado", "em_revisao"].includes(etapa);

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <Festa quando={quando} />
      <div ref={topo} tabIndex={-1} className="scroll-mt-4 space-y-4 text-center outline-none">
        {/* na proposta, o edifício já está na capa */}
        {etapa === "responder" || etapa === "a_ajustar" ? null : <Predio key={etapa} semente={p.negocio_id} humor={HUMOR[etapa]} className="bms-entra mx-auto h-28" />}
        <div className="space-y-1.5" aria-live="polite">
          <h1 className="text-balance text-3xl font-bold leading-tight sm:text-4xl">{titulo}</h1>
          <p className="mx-auto max-w-md text-pretty text-base text-muted-foreground">{texto}</p>
        </div>
        {mostrarPassos ? <Passos feitos={passosFeitos(etapa)} /> : null}
      </div>

      {etapa === "responder" && p.anteriores?.[0] ? <OQueMudou p={p} /> : null}
      {etapa === "a_ajustar" && p.ajuste?.pedido ? <Pedido rotulo="O que pediu" texto={p.ajuste.pedido} em={p.ajuste.em} /> : null}
      {etapa === "responder" || etapa === "a_ajustar" ? <Proposta key={p.id} p={p} previa={previa} aEspera={etapa === "a_ajustar"} agir={agir} aAgir={aAgir} erro={erro} /> : null}
      {etapa === "a_preparar" && p.contrato ? <section aria-label="O que aceitou" className={cn(CARTAO, "space-y-4 p-4 sm:p-6")}><h2 className="px-1 text-xl font-bold">O que aceitou</h2><Resumo c={p.contrato.conteudo} /><Anexo c={p.contrato.conteudo} /></section> : null}
      {etapa === "assinar" && p.contrato ? <Assinar key={p.id} p={p} conteudo={p.contrato.conteudo} agir={agir} aAgir={aAgir} erro={erro} /> : null}
      {(etapa === "pagar" || etapa === "a_confirmar") && p.fatura ? <Pagar p={p} fatura={p.fatura} aConfirmar={etapa === "a_confirmar"} agir={agir} aAgir={aAgir} erro={erro} /> : null}
      {p.contrato?.assinado_em ? <ContratoAssinado p={p} contrato={p.contrato} /> : null}
    </div>
  );
}

function frases(e: EtapaCliente, nome: string, p: Percurso): [string, string] {
  const uma = eUnica(p.proposta.periodicidade);
  switch (e) {
    case "responder": return p.anteriores?.[0] ? ["Já vimos o que nos disse", p.proposta.mensagem || "Esta é a proposta nova. Veja o que mudou e responda quando quiser."] : [`Olá, ${nome}!`, p.proposta.mensagem || "Aqui está a nossa proposta. Veja com calma e aceite quando quiser."];
    case "assinar": return ["Obrigado! Falta assinar", "O contrato já está pronto, com o que acabou de aceitar. Leia e assine aqui mesmo."];
    case "a_preparar": return ["Obrigado pela confiança!", "Estamos a preparar o contrato com tudo o que aceitou. Aparece nesta mesma página para assinar."];
    case "a_ajustar": return ["Recebemos o seu pedido", "Vamos ajustar a proposta. A nova aparece nesta mesma página."];
    case "falta_bmg": return ["A sua assinatura já cá está", `Falta só a nossa. Assim que assinarmos, aparece aqui como ${uma ? "pagar" : "fazer o primeiro pagamento"}.`];
    case "pagar": return [p.bmg?.em ? "Está assinado pelos dois" : "Está assinado", uma ? "Com o pagamento, fica tudo certo para o dia do trabalho." : "Com o primeiro pagamento, começamos a trabalhar."];
    case "a_confirmar": return ["Obrigado!", `Assim que o pagamento nos chegar, o serviço fica ${uma ? "confirmado" : "ativo"}. Não precisa de fazer mais nada.`];
    case "servico": return uma ? ["Está tudo certo", p.contrato ? `Vamos aí ${diasDoTrabalho(p.contrato.conteudo)}.` : "O trabalho está confirmado."] : ["Está tudo a andar", p.contrato ? `O seu serviço começa a ${dataPorExtenso(p.contrato.data_inicio)}.` : "O seu serviço está ativo."];
    case "suspenso": return ["O serviço está em pausa", "Para o retomar, fale com a BMG Services."];
    case "fora_de_prazo": return ["Esta proposta já passou do prazo", "Fale com a BMG Services e preparamos uma nova, com os valores de hoje."];
    case "recusada": return p.fechado ? ["Esta proposta ficou por aqui", "Se quiser retomar, fale com a BMG Services."] : ["Obrigado pela resposta", "Vamos ver o que podemos ajustar e voltamos a falar consigo."];
    case "em_revisao": return ["Estamos a preparar uma proposta nova", "Fica disponível nesta mesma página quando estiver pronta."];
    default: return uma ? ["Está feito!", "Obrigado pela confiança. Se precisar de mais alguma coisa, fale com a BMG Services."] : ["Este contrato terminou", "Se quiser voltar a trabalhar connosco, fale com a BMG Services."];
  }
}

function Passos({ feitos }: { feitos: number }) {
  return (
    <ol className="mx-auto flex max-w-md items-start justify-between" aria-label="O caminho até começar">
      {PASSOS_CLIENTE.map((n, i) => {
        const feito = i < feitos;
        const agora = i === feitos;
        return (
          <li key={n} aria-current={agora ? "step" : undefined} className="relative flex min-w-0 flex-1 flex-col items-center gap-1.5">
            {i > 0 ? <span aria-hidden="true" className={cn("absolute right-1/2 top-4 h-1 w-full -translate-y-1/2 rounded-full transition-colors duration-500", i <= feitos ? "bg-primary" : "bg-muted")} /> : null}
            <span className={cn("bms-mola relative z-10 grid h-8 w-8 place-items-center rounded-full text-sm font-bold", feito ? "bg-primary text-primary-foreground" : agora ? "scale-110 bg-card text-primary shadow-cartao ring-4 ring-primary/25" : "bg-muted text-muted-foreground")}>
              {feito ? <Check className="h-4 w-4" aria-hidden="true" /> : i + 1}
            </span>
            <span className={cn("text-xs font-semibold", agora || feito ? "text-foreground" : "text-muted-foreground")}>{n}<span className="sr-only">{feito ? ", feito" : agora ? ", agora" : ""}</span></span>
          </li>
        );
      })}
    </ol>
  );
}

function Condicoes({ texto, aberto = false }: { texto: string; aberto?: boolean }) {
  return (
    <details open={aberto} className="group rounded-3xl bg-[hsl(var(--cartao-dentro))]">
      <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 rounded-3xl px-4 text-[15px] font-bold [&::-webkit-details-marker]:hidden">
        <span className="flex items-center gap-2"><FileText className="h-5 w-5 text-muted-foreground" aria-hidden="true" />Condições</span>
        <span className="text-sm font-semibold text-primary group-open:hidden">Ler</span>
        <span className="hidden text-sm font-semibold text-primary group-open:inline">Fechar</span>
      </summary>
      <p className="whitespace-pre-line break-words px-4 pb-4 text-[15px] leading-relaxed">{texto}</p>
    </details>
  );
}

const Factos = ({ itens }: { itens: [string, ReactNode][] }) => (
  <dl className="grid grid-cols-2 gap-x-4 gap-y-3 px-1">
    {itens.map(([r, v]) => <div key={r} className="min-w-0"><dt className="text-[13px] text-muted-foreground">{r}</dt><dd className="break-words text-[15px] font-bold">{v}</dd></div>)}
  </dl>
);
const Erro = ({ texto }: { texto: string | null }) => (texto ? <p role="alert" className="rounded-2xl bg-destructive/10 px-4 py-3 text-sm font-semibold text-destructive">{texto}</p> : null);

interface Accao { p: Percurso; agir: (a: AcaoPercurso) => Promise<unknown>; aAgir: boolean; erro: string | null }

/** O que o cliente escreveu, tal como o escreveu. */
function Pedido({ rotulo, texto, em }: { rotulo: string; texto: string; em: string | null }) {
  return (
    <div className="flex items-start gap-3">
      <span className={cn("grid h-11 w-11 shrink-0 place-items-center rounded-full", TOM.azul)}><MessageCircle className="h-5 w-5" aria-hidden="true" /></span>
      <div className="min-w-0 rounded-3xl rounded-tl-lg bg-card px-4 py-3 shadow-cartao">
        <p className="text-[13px] font-semibold text-muted-foreground">{rotulo}{em ? `, a ${dataPorExtenso(diaLisboa(em))}` : ""}</p>
        <p className="whitespace-pre-line break-words text-[15px] font-semibold">{texto}</p>
      </div>
    </div>
  );
}

/** A proposta nova ao lado da resposta anterior: o que ele pediu e o que ficou diferente. */
function OQueMudou({ p }: { p: Percurso }) {
  const antes = p.anteriores![0]!, mudou = oQueMudou(antes, p.proposta, dataPorExtenso, textoRotina);
  return (
    <section aria-label="O que mudou" className="bms-entra space-y-3">
      {antes.pedido ? <Pedido rotulo="O que nos disse" texto={antes.pedido} em={antes.em} /> : null}
      <div className={cn("rounded-3xl px-5 py-4", TOM.menta)}>
        <p className="flex items-center gap-2 font-bold"><Sparkles className="h-5 w-5" aria-hidden="true" />{mudou.length ? "O que mudou" : "Os valores e as datas ficam iguais"}</p>
        {mudou.length ? <ul className="mt-2 space-y-1.5 text-[15px]">{mudou.map((m) => <li key={m} className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /><span className="min-w-0 break-words">{m}</span></li>)}</ul> : null}
      </div>
    </section>
  );
}

function PedirAjuste({ p, agir, aAgir, voltar }: Omit<Accao, "erro"> & { voltar: () => void }) {
  const [temas, setTemas] = useState<string[]>([]);
  const [texto, setTexto] = useState("");
  const [falta, setFalta] = useState(false);
  const caixa = useRef<HTMLTextAreaElement>(null);
  function enviar() {
    const motivo = textoDoAjuste(temas, texto);
    if (!motivo) { setFalta(true); caixa.current?.focus(); return; }
    void agir({ acao: "ajustar", nome: p.cliente.contacto ?? undefined, motivo });
  }
  return (
    <form className="bms-entra space-y-4 rounded-3xl bg-secondary/60 p-4 sm:p-5" onSubmit={(e) => { e.preventDefault(); enviar(); }}>
      <p className="text-lg font-bold">O que quer ajustar?</p>
      <div role="group" aria-label="Sobre o quê" className="flex flex-wrap gap-2">
        {TEMAS_AJUSTE.map((t) => {
          const sim = temas.includes(t);
          return <button key={t} type="button" aria-pressed={sim} onClick={() => setTemas((l) => (sim ? l.filter((x) => x !== t) : [...l, t]))} className={cn("bms-mola min-h-11 rounded-full px-4 text-sm font-bold", sim ? "bg-primary text-primary-foreground" : "bg-card text-foreground")}>{t}</button>;
        })}
      </div>
      <Campo id="pc-ajuste" rotulo="Diga-nos como gostava que ficasse">
        <Textarea ref={caixa} id="pc-ajuste" rows={3} maxLength={MAX_AJUSTE} value={texto} aria-invalid={falta} aria-describedby={falta ? "pc-ajuste-falta" : undefined} onChange={(e) => { setTexto(e.target.value); setFalta(false); }} placeholder="Ex.: limpeza só duas vezes por semana" className="bg-card" />
      </Campo>
      {falta ? <p id="pc-ajuste-falta" role="alert" className="text-sm font-semibold text-destructive">Escreva o que gostava de mudar.</p> : null}
      <div className="flex flex-wrap justify-end gap-2">
        <BotaoLigeiro type="button" onClick={voltar}>Voltar</BotaoLigeiro>
        <BotaoPrincipal type="submit" disabled={aAgir} className="max-sm:flex-1">{aAgir ? "A enviar…" : "Enviar pedido"}</BotaoPrincipal>
      </div>
    </form>
  );
}

/** `aEspera`: já pediu um ajuste. Enquanto a nova não chega, ainda pode aceitar esta como está. */
function Proposta({ p, agir, aAgir, erro, aEspera, previa }: Accao & { aEspera: boolean; previa?: boolean }) {
  const x = p.proposta, total = comIva(x.valor_mes * x.meses, x.iva_taxa);
  const [modo, setModo] = useState<"ajustar" | "recusar" | null>(null);
  const [motivo, setMotivo] = useState("");
  return (
    <div className="space-y-4">
      <DocumentoProposta
        semente={p.negocio_id} empresa="BMG Services" cliente={p.cliente.nome} edificio={p.edificio?.nome ?? null} titulo={x.titulo} enviada={diaLisboa(x.enviada_em)} referencia={x.referencia} linhas={x.linhas} documento={x.documento} condicoes={x.condicoes}
        valor={{ valor_mes: Number(x.valor_mes), meses: x.meses, iva_taxa: Number(x.iva_taxa), periodicidade: x.periodicidade, data_inicio: x.data_inicio, data_fim: x.data_fim ?? null, duracao_meses: x.duracao_meses, validade: x.validade }}
      />
      <Erro texto={erro} />
      {modo === "ajustar" && !aEspera ? <PedirAjuste p={p} agir={agir} aAgir={aAgir} voltar={() => setModo(null)} /> : modo === "recusar" ? (
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void agir({ acao: "recusar", nome: p.cliente.contacto ?? undefined, motivo }); }}>
          <Campo id="pc-motivo" rotulo="O que podemos melhorar? (opcional)">
            <Textarea id="pc-motivo" autoFocus rows={3} maxLength={1000} value={motivo} onChange={(e) => setMotivo(e.target.value)} />
          </Campo>
          <div className="flex flex-wrap justify-end gap-2">
            <BotaoLigeiro type="button" onClick={() => setModo(null)}>Voltar</BotaoLigeiro>
            <BotaoSecundario type="submit" disabled={aAgir}>{aAgir ? "A enviar…" : "Não avançar"}</BotaoSecundario>
          </div>
        </form>
      ) : aEspera ? (
        <div className="flex flex-col items-center gap-1">
          {p.ajuste?.aceita ? <BotaoSecundario type="button" onClick={() => void agir({ acao: "aceitar", nome: p.cliente.contacto ?? undefined })} disabled={aAgir} className="h-12 w-full"><HeartHandshake className="h-5 w-5" aria-hidden="true" />{aAgir ? "A aceitar…" : "Afinal aceito como está"}</BotaoSecundario> : <p className="text-center text-sm text-muted-foreground">Esta já não se pode aceitar. A nova vem com tudo atualizado.</p>}
          <BotaoLigeiro type="button" onClick={() => setModo("recusar")}>Já não quero avançar</BotaoLigeiro>
        </div>
      ) : (
        <fieldset disabled={previa} className="contents">
          {/* o documento pode ser comprido: a resposta anda com quem lê */}
          <div className={cn("flex w-full flex-wrap items-center gap-3 rounded-[1.75rem] bg-card p-3 sm:pl-4", previa ? "shadow-cartao" : "sticky bottom-3 z-10 shadow-[0_18px_44px_-14px_rgba(34,38,90,0.45)]")}>
            <p className="min-w-0 pl-2 sm:flex-1"><span className="block text-lg font-bold leading-tight tabular-nums sm:text-xl">{dinheiro(total)}</span><span className="block text-xs text-muted-foreground">{cadaQuanto(x.periodicidade)}{x.iva_taxa > 0 ? ", com IVA" : ""}</span></p>
            <BotaoPrincipal onClick={() => void agir({ acao: "aceitar", nome: p.cliente.contacto ?? undefined })} disabled={aAgir} className="h-14 flex-1 text-lg">
              <HeartHandshake className="h-6 w-6" aria-hidden="true" />{aAgir ? "A aceitar…" : <span>Aceitar<span className="max-sm:sr-only"> a proposta</span></span>}
            </BotaoPrincipal>
          </div>
          <div className="flex flex-col items-center gap-2">
          {p.ajuste ? <BotaoSecundario type="button" onClick={() => setModo("ajustar")} disabled={aAgir} className="h-12 w-full"><MessageCircle className="h-5 w-5" aria-hidden="true" />Pedir um ajuste</BotaoSecundario> : null}
          <BotaoLigeiro type="button" onClick={() => setModo("recusar")}>{p.ajuste ? "Não quero avançar" : "Agora não"}</BotaoLigeiro>
          </div>
        </fieldset>
      )}
    </div>
  );
}

const Parte = ({ rotulo, nome, nif, morada, representante }: { rotulo: string; nome: string; nif?: string | null; morada?: string | null; representante?: string | null }) => (
  <div className="min-w-0 flex-1 basis-56 rounded-3xl bg-[hsl(var(--cartao-dentro))] p-4">
    <p className="text-[13px] font-semibold text-muted-foreground">{rotulo}</p>
    <p className="break-words text-lg font-bold leading-snug">{nome}</p>
    {nif ? <p className="text-sm">NIF {nif}</p> : null}
    {morada ? <p className="whitespace-pre-line break-words text-sm">{morada}</p> : null}
    {representante ? <p className="break-words text-sm text-muted-foreground">Representada por {representante}</p> : null}
  </div>
);
function Resumo({ c }: { c: ConteudoContrato }) {
  return (
    <Factos itens={[
      ...(!eUnica(c.periodicidade) ? [["Início", dataPorExtenso(c.data_inicio)], ["Duração", mesesPorExtenso(c.duracao_meses)]] : c.data_fim && c.data_fim !== c.data_inicio ? [["De", dataPorExtenso(c.data_inicio)], ["Até", dataPorExtenso(c.data_fim)]] : [["Dia do trabalho", dataPorExtenso(c.data_inicio)]]) as [string, ReactNode][],
      [eUnica(c.periodicidade) ? "Paga uma só vez" : `Valor ${cadaQuanto(c.periodicidade)}`, dinheiro(comIva(Number(c.valor_periodo), Number(c.iva_taxa)))], ["IVA", c.iva_taxa > 0 ? `${c.iva_taxa}%, já incluído` : "Sem IVA"],
    ]} />
  );
}
const Anexo = ({ c }: { c: ConteudoContrato }) => <div className="space-y-2">{c.linhas.map((l, i) => <BlocoServico key={`${l.servico}-${i}`} l={l} dentro unica={eUnica(c.periodicidade)} />)}</div>;

/** O contrato como documento: quem o assina, as cláusulas numeradas e, em anexo, todas as linhas. Os de antes da minuta têm só as condições. */
export function TextoContrato({ c, aberto = true }: { c: ConteudoContrato; aberto?: boolean }) {
  const e = c.empresa_dados;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap gap-2">
        <Parte rotulo="Entre" nome={e?.nome || c.empresa} nif={e?.nif} morada={e?.morada} representante={e?.representante} />
        <Parte rotulo="E" nome={c.cliente.nome} nif={c.cliente.nif} morada={c.cliente.morada} representante={c.cliente.representante} />
      </div>
      <Resumo c={c} />
      {c.clausulas?.length ? (
        <>
          <ol className="space-y-4 px-1">
            {c.clausulas.map((x, i) => (
              <li key={i} className="space-y-1"><h3 className="break-words text-base font-bold">{i + 1}. {x.titulo}</h3><p className="whitespace-pre-line break-words text-[15px] leading-relaxed">{x.texto}</p></li>
            ))}
          </ol>
          {semCondicoes(c) ? <Condicoes texto={c.condicoes} aberto={aberto} /> : null}
          <section aria-label="Anexo" className="space-y-2"><h3 className="px-1 text-base font-bold">Anexo: os serviços</h3><Anexo c={c} /></section>
        </>
      ) : <><Anexo c={c} /><Condicoes texto={c.condicoes} aberto={aberto} /></>}
    </div>
  );
}

function Assinar({ p, conteudo, agir, aAgir, erro }: Accao & { conteudo: ConteudoContrato }) {
  const [nome, setNome] = useState("");
  const [li, setLi] = useState(false);
  const [falta, setFalta] = useState<string | null>(null);
  // o «li» vale para o texto que estava à frente: se a equipa o mudar entretanto, lê-se outra vez
  const versao = p.contrato?.versao, [lida, setLida] = useState(versao), [mudou, setMudou] = useState(false);
  if (versao !== lida) { setLida(versao); setLi(false); setMudou(true); }
  function submeter() {
    if (nome.trim().length < 3) return setFalta("Escreva o seu nome completo.");
    if (!li) return setFalta("Confirme que leu e aceita o contrato.");
    setFalta(null);
    void agir({ acao: "assinar", nome: nome.trim(), motivo: versao });
  }
  return (
    <section aria-label="O contrato" className={cn(CARTAO, "space-y-5 p-5 sm:p-7")}>
      <h2 className="break-words text-xl font-bold">Contrato: {p.proposta.titulo}</h2>
      {mudou ? <p role="alert" className={cn("rounded-3xl px-5 py-4 text-[15px] font-semibold", TOM.aviso)}>O contrato foi atualizado agora mesmo. Leia-o outra vez antes de assinar.</p> : null}
      <TextoContrato c={conteudo} />
      <form className="space-y-4 rounded-3xl bg-secondary/60 p-4 sm:p-5" onSubmit={(e) => { e.preventDefault(); submeter(); }}>
        <Campo id="pc-nome" rotulo="O seu nome completo">
          <Input id="pc-nome" autoComplete="name" maxLength={200} value={nome} onChange={(e) => { setNome(e.target.value); setFalta(null); }} className="h-12 bg-card" />
        </Campo>
        <p aria-hidden="true" className="flex h-16 items-end justify-center overflow-hidden rounded-2xl bg-card px-3 pb-2 text-[clamp(1.25rem,6vw,1.875rem)]" style={{ fontFamily: '"Segoe Script", "Snell Roundhand", "Brush Script MT", cursive' }}>
          <span className="max-w-full truncate leading-tight">{nome.trim() || <span className="font-sans text-sm text-muted-foreground">A sua assinatura aparece aqui</span>}</span>
        </p>
        <label className="flex min-h-11 cursor-pointer items-center gap-3 text-[15px] font-semibold">
          <input type="checkbox" checked={li} onChange={(e) => { setLi(e.target.checked); setFalta(null); }} className="h-6 w-6 shrink-0 accent-[hsl(var(--primary))]" />
          Li o contrato e aceito as condições.
        </label>
        <Erro texto={falta ?? erro} />
        <BotaoPrincipal type="submit" disabled={aAgir} className="h-14 w-full text-lg"><PenLine className="h-6 w-6" aria-hidden="true" />{aAgir ? "A assinar…" : "Assinar o contrato"}</BotaoPrincipal>
      </form>
    </section>
  );
}

function Pagar({ p, fatura: f, aConfirmar, agir, aAgir, erro }: Accao & { fatura: NonNullable<Percurso["fatura"]>; aConfirmar: boolean }) {
  const [copiado, setCopiado] = useState<"sim" | "nao" | null>(null), uma = eUnica(p.proposta.periodicidade);
  async function copiar(texto: string) {
    try { await navigator.clipboard.writeText(texto); setCopiado("sim"); } catch { setCopiado("nao"); }
    window.setTimeout(() => setCopiado(null), 2500);
  }
  return (
    <section aria-label="O pagamento" className={cn(CARTAO, "space-y-5 p-5 sm:p-7")}>
      <div className="rounded-3xl bg-secondary px-5 py-5 text-center text-secondary-foreground">
        <p className="text-sm font-semibold">{uma ? "O pagamento" : "Primeiro pagamento"}</p>
        <p className="text-5xl font-bold tabular-nums">{dinheiro(f.total)}</p>
        <p className="mt-1 text-sm">{uma ? "Paga uma só vez" : `${dataPorExtenso(f.periodo_inicio)} a ${dataPorExtenso(f.periodo_fim)}`}{f.iva_taxa > 0 ? `, com IVA a ${f.iva_taxa}%` : ""}</p>
      </div>
      {aConfirmar ? (
        <p className="flex items-center gap-3 rounded-3xl bg-[hsl(var(--bms-menta))] px-4 py-3 text-[15px] font-semibold text-[hsl(var(--bms-menta-t))]"><Check className="h-6 w-6 shrink-0" aria-hidden="true" />Avisou que pagou a {dataPorExtenso(diaLisboa(f.pagamento_avisado_em!))}. Estamos a confirmar.</p>
      ) : (
        <>
          <div className="space-y-2">
            <h2 className="px-1 text-lg font-bold">Como pagar</h2>
            {p.como_pagar ? (
              <div className="space-y-2 rounded-3xl bg-[hsl(var(--cartao-dentro))] p-4">
                <p className="whitespace-pre-line break-words text-[15px]">{p.como_pagar}</p>
                <BotaoSecundario type="button" onClick={() => void copiar(p.como_pagar!)}><Copy className="h-4 w-4" aria-hidden="true" />{copiado === "sim" ? "Copiado" : copiado === "nao" ? "Não deu. Selecione o texto" : "Copiar"}</BotaoSecundario>
              </div>
            ) : <p className="rounded-3xl bg-[hsl(var(--cartao-dentro))] p-4 text-[15px]">A BMG Services envia-lhe os dados para o pagamento.</p>}
            <p className="px-1 text-sm text-muted-foreground">Pagar até {dataPorExtenso(f.vencimento)}. Este resumo não serve de fatura: a fatura chega-lhe por email.</p>
          </div>
          <Erro texto={erro} />
          <BotaoPrincipal onClick={() => void agir({ acao: "avisar_pagamento" })} disabled={aAgir} className="h-14 w-full text-lg"><Check className="h-6 w-6" aria-hidden="true" />{aAgir ? "A avisar…" : "Já paguei"}</BotaoPrincipal>
        </>
      )}
    </section>
  );
}

function Assinatura({ quem, nome, em }: { quem: string; nome: string | null; em: string | null }) {
  return (
    <li className="flex items-center gap-3">
      <span className={cn("grid h-11 w-11 shrink-0 place-items-center rounded-full", em ? TOM.menta : TOM.aviso)}>{em ? <Check className="h-5 w-5" aria-hidden="true" /> : <Hourglass className="h-5 w-5" aria-hidden="true" />}</span>
      <span className="min-w-0">
        <span className="block font-bold">{quem}</span>
        <span className="block break-words text-sm text-muted-foreground">{em ? `Assinou ${nome}, a ${dataPorExtenso(diaLisboa(em))}` : "Falta assinar"}</span>
      </span>
    </li>
  );
}

function ContratoAssinado({ p, contrato: c }: { p: Percurso; contrato: NonNullable<Percurso["contrato"]> }) {
  return (
    <section aria-label="O contrato" className={cn(CARTAO, "flex flex-wrap items-center gap-x-3 gap-y-4 p-4 sm:p-5")}>
      <ul className="min-w-0 flex-1 basis-56 space-y-3" aria-label="As assinaturas">
        <Assinatura quem="Cliente" nome={c.assinado_nome} em={c.assinado_em} />
        {p.bmg?.em || p.bmg?.falta ? <Assinatura quem="BMG Services" nome={p.bmg.nome} em={p.bmg.em} /> : null}
      </ul>
      <BotaoSecundario type="button" onClick={() => imprimirContrato(p)}><Printer className="h-4 w-4" aria-hidden="true" />Guardar uma cópia</BotaoSecundario>
    </section>
  );
}
