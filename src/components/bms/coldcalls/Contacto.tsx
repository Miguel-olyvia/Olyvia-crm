// Um contacto frio: quem é, ligar com um toque, o que falta pedir ao Apollo e como correu a chamada.
import { useId, useState } from "react";
import { Ban, Building2, CalendarClock, Check, Globe, Linkedin, Mail, MapPin, Phone, PhoneMissed, ThumbsDown, ThumbsUp, Users, type LucideIcon } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useChamadaFria, useChamadasFrias, usePedirContacto, type Chegadas } from "@/hooks/bms/useColdCallsBms";
import { mensagemErro } from "@/hooks/bms/useBms";
import { toast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { hoje as diaDeHoje } from "../contratos/regrasContratos";
import { BotaoLigeiro, BotaoPrincipal, BotaoSecundario, Campo, Chip, ErroLeitura, MaisDetalhes, TOM, type Tom } from "../pecas";
import { atalhosDeDia, telefoneLimpo } from "../percurso/regrasPercurso";
import { diaLisboa, diaPorExtenso, horaLisboa } from "../tarefas/regrasTarefas";
import { NOME_ESTADO, NOME_RESULTADO, cabem, notaDaData, numeroDe, pedeDia, podePedir, vivo, type EstadoFrios, type Frio, type ResultadoFrio } from "./regrasColdCalls";

const RESULTADOS: readonly { id: ResultadoFrio; nome: string; Icone: LucideIcon; tom: Tom }[] = [
  { id: "interessado", nome: "Tem interesse", Icone: ThumbsUp, tom: "menta" }, { id: "voltar", nome: "Voltar a ligar", Icone: CalendarClock, tom: "azul" }, { id: "nao_atendeu", nome: "Não atendeu", Icone: PhoneMissed, tom: "aviso" },
  { id: "sem_interesse", nome: "Não quer agora", Icone: ThumbsDown, tom: "neutro" }, { id: "nao_ligar", nome: "Não voltar a ligar", Icone: Ban, tom: "alerta" },
];
const sitio = (v: string): string => (/^https?:\/\//.test(v) ? v : `https://${v}`);

function Historico({ frio }: { frio: string }) {
  const q = useChamadasFrias(frio);
  if (q.error) return <ErroLeitura erro={q.error} />;
  if (!q.data?.length) return null;
  return (
    <section aria-label="Chamadas anteriores" className="space-y-2"><h3 className="text-base font-semibold">Chamadas anteriores</h3>
      <ul className="space-y-2">{q.data.map((c) => <li key={c.id} className="rounded-2xl bg-[hsl(var(--cartao-dentro))] px-4 py-3 text-[15px]"><b>{NOME_RESULTADO[c.resultado]}</b><span className="block text-sm text-muted-foreground">{diaPorExtenso(diaLisboa(c.created_at))}, {horaLisboa(c.created_at)}{c.quem_nome ? ` · ${c.quem_nome}` : ""}</span>{c.nota ? <span className="mt-1 block whitespace-pre-wrap break-words">{c.nota}</span> : null}</li>)}</ul>
    </section>
  );
}

function Apollo({ f, estado, chegadas }: { f: Frio; estado: EstadoFrios | undefined; chegadas: Chegadas }) {
  const pedir = usePedirContacto(), [erro, setErro] = useState<string | null>(null), pode = podePedir(f), espera = f.telemovel === "a_chegar";
  const ja = (telemovel: boolean) => { setErro(null); pedir.mutateAsync({ frio: f.id, telemovel }).then((r) => {
    if (!r.encontrou) setErro("O Apollo já não encontrou esta pessoa. Não gastou créditos.");
    else if (r.bloqueado) toast({ title: "Não se pode contactar", description: "Esta pessoa já tinha pedido para não ser contactada." });
    else if (r.incerto) setErro("O Apollo não respondeu sobre o telemóvel. Os créditos podem ter sido gastos.");
  }, (e) => setErro(mensagemErro(e))); };
  const aviso = erro ?? (espera && chegadas.erro ? mensagemErro(chegadas.erro) : null);
  if (!pode.contacto && !pode.telemovel && f.telemovel === "nao_pedido" && !aviso) return null;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {pode.contacto ? <BotaoSecundario type="button" disabled={pedir.isPending || !cabem(estado, 1)} onClick={() => ja(false)}><Mail className="h-4 w-4" aria-hidden="true" />Pedir o email · 1 crédito</BotaoSecundario> : null}
        {pode.telemovel ? <BotaoSecundario type="button" disabled={pedir.isPending || !cabem(estado, 9)} onClick={() => ja(true)}><Phone className="h-4 w-4" aria-hidden="true" />Pedir o telemóvel · até 9 créditos</BotaoSecundario> : null}
      </div>
      {estado && ((pode.contacto && !cabem(estado, 1)) || (pode.telemovel && !cabem(estado, 9))) ? <p className="pl-1 text-sm font-semibold text-muted-foreground">Restam {Math.max(0, estado.limite - estado.gastos)} créditos este mês.</p> : null}
      <p role="status" className="pl-1 text-[15px] empty:hidden">{pedir.isPending ? "A pedir ao Apollo…" : espera ? (chegadas.parou ? "O telemóvel ainda não chegou." : "O telemóvel vem a caminho. Demora uns minutos e aparece aqui sozinho.") : f.telemovel === "nao_ha" && !f.telefone ? "O Apollo não tem o telemóvel desta pessoa." : ""}</p>
      {espera && (chegadas.parou || chegadas.erro) ? <BotaoSecundario type="button" disabled={chegadas.aVer} onClick={chegadas.ver}>{chegadas.aVer ? "A ver…" : "Ver se já chegou"}</BotaoSecundario> : null}
      {aviso ? <p role="alert" className="pl-1 text-[15px] font-semibold text-destructive">{aviso}</p> : null}
    </div>
  );
}

/** Registar a chamada: um toque no que aconteceu. Só pede o dia quando é preciso. */
function ComoCorreu({ f, feito }: { f: Frio; feito: (r: ResultadoFrio) => void }) {
  const id = useId(), gravar = useChamadaFria(), hoje = diaDeHoje(), dias = atalhosDeDia(hoje), [r, setR] = useState<ResultadoFrio | null>(null), [nota, setNota] = useState(""), [volta, setVolta] = useState(dias[0]!.id);
  const ja = () => { if (r) void gravar.mutateAsync({ id: f.id, resultado: r, nota: nota.trim(), volta: pedeDia(r) ? volta : null }).then(() => feito(r), () => undefined); };
  return (
    <section aria-label="Como correu" className="space-y-4">
      <h3 className="text-lg font-semibold">Como correu?</h3>
      <div role="group" aria-label="Resultado da chamada" className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {RESULTADOS.map((x) => <button key={x.id} type="button" aria-pressed={r === x.id} disabled={gravar.isPending} onClick={() => setR(x.id)} className={cn("bms-mola flex min-h-16 items-center gap-2.5 rounded-3xl p-2.5 text-left text-[15px] font-bold leading-tight", r === x.id ? cn(TOM[x.tom], "ring-[3px] ring-primary") : "bg-[hsl(var(--cartao-dentro))]")}><span className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-full", TOM[x.tom])}><x.Icone className="h-5 w-5" aria-hidden="true" /></span>{x.nome}</button>)}
      </div>
      {r ? (
        <div className="bms-entra space-y-4">
          {pedeDia(r) ? (
            <div className="space-y-2"><p className="pl-1 text-sm font-semibold">Voltar a ligar</p>
              <div className="flex flex-wrap items-center gap-2">{dias.map((d) => <button key={d.id} type="button" aria-pressed={volta === d.id} onClick={() => setVolta(d.id)} className={cn("bms-mola min-h-11 rounded-full px-4 text-[15px] font-bold", volta === d.id ? "bg-primary text-primary-foreground" : "bg-secondary text-secondary-foreground")}>{d.nome}</button>)}
                <Input type="date" aria-label="Outro dia" min={hoje} value={volta} onChange={(e) => setVolta(e.target.value)} className="h-11 w-auto rounded-full" /></div>
            </div>
          ) : null}
          {r === "nao_ligar" ? <p className="text-[15px]">Apagam-se as notas e o email. Fica só o número, para ninguém voltar a ligar.</p> : <Campo id={id} rotulo="Nota (opcional)"><Textarea id={id} rows={2} maxLength={1000} value={nota} onChange={(e) => setNota(e.target.value)} /></Campo>}
          <BotaoPrincipal type="button" disabled={gravar.isPending || (pedeDia(r) && (!volta || volta < hoje))} onClick={ja} className="h-14 w-full text-lg"><Check className="h-5 w-5" aria-hidden="true" />{gravar.isPending ? "A gravar…" : r === "interessado" ? "Criar a lead" : "Gravar e seguir"}</BotaoPrincipal>
        </div>
      ) : null}
    </section>
  );
}

/** Quem já tem a conversa fechada também pode pedir para não ser contactado. */
function JaNaoQuer({ f, feito }: { f: Frio; feito: (r: ResultadoFrio) => void }) {
  const gravar = useChamadaFria(), [certeza, setCerteza] = useState(false);
  if (!certeza) return <BotaoLigeiro type="button" className="text-destructive" onClick={() => setCerteza(true)}><Ban className="h-4 w-4" aria-hidden="true" />Não voltar a ligar</BotaoLigeiro>;
  return (
    <div className="bms-entra space-y-3 rounded-3xl bg-[hsl(var(--cartao-dentro))] p-4 text-[15px]">
      <p>Apagam-se as notas e o email. Fica só o número, para ninguém voltar a ligar.{f.estado === "interessado" ? " A lead continua no Pipeline: fecha-a lá." : ""}</p>
      <div className="flex flex-wrap gap-2"><BotaoPrincipal type="button" disabled={gravar.isPending} onClick={() => void gravar.mutateAsync({ id: f.id, resultado: "nao_ligar", nota: "", volta: null }).then(() => feito("nao_ligar"), () => undefined)}>{gravar.isPending ? "A gravar…" : "Sim, não ligar mais"}</BotaoPrincipal><BotaoLigeiro type="button" onClick={() => setCerteza(false)}>Voltar</BotaoLigeiro></div>
    </div>
  );
}

export function Contacto({ f, estado, chegadas, feito, nivel: H = "h2" }: { f: Frio; estado: EstadoFrios | undefined; chegadas: Chegadas; feito: (r: ResultadoFrio) => void; /** Dentro de uma janela o nome já está no título. */ nivel?: "h2" | null }) {
  const [guiao, setGuiao] = useState(false), n = numeroDe(f), tel = telefoneLimpo(n?.numero), data = notaDaData(f, diaDeHoje()), primeiro = f.nome.trim().split(/\s+/)[0];
  return (
    <div className="space-y-5">
      <div className="space-y-2">
        {H ? <H className="break-words text-3xl font-semibold leading-tight">{f.nome}</H> : null}
        <p className="text-lg">{[f.cargo, f.empresa].filter(Boolean).join(" · ") || "Sem empresa"}</p>
        <p className="flex flex-wrap gap-1.5"><Chip tom={NOME_ESTADO[f.estado].tom}>{NOME_ESTADO[f.estado].nome}</Chip>{data ? <Chip tom="aviso">{data}</Chip> : null}{f.chamadas ? <Chip>{f.chamadas} {f.chamadas === 1 ? "chamada" : "chamadas"}</Chip> : null}</p>
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[15px] text-muted-foreground">
          {f.setor ? <li className="flex min-h-8 items-center gap-1.5"><Building2 className="h-4 w-4" aria-hidden="true" />{f.setor}</li> : null}
          {f.trabalhadores ? <li className="flex min-h-8 items-center gap-1.5"><Users className="h-4 w-4" aria-hidden="true" />{f.trabalhadores} pessoas</li> : null}
          {f.cidade ? <li className="flex min-h-8 items-center gap-1.5"><MapPin className="h-4 w-4" aria-hidden="true" />{f.cidade}</li> : null}
          {f.empresa_site ? <li><a href={sitio(f.empresa_site)} target="_blank" rel="noopener noreferrer" className="flex min-h-11 items-center gap-1.5 font-semibold text-primary"><Globe className="h-4 w-4" aria-hidden="true" />Site</a></li> : null}
          {f.linkedin ? <li><a href={f.linkedin} target="_blank" rel="noopener noreferrer" className="flex min-h-11 items-center gap-1.5 font-semibold text-primary"><Linkedin className="h-4 w-4" aria-hidden="true" />LinkedIn</a></li> : null}
          {f.email ? <li className="min-w-0"><a href={`mailto:${f.email}`} className="flex min-h-11 items-center gap-1.5 break-all font-semibold text-primary"><Mail className="h-4 w-4 shrink-0" aria-hidden="true" />{f.email}</a></li> : null}
        </ul>
        {f.notas ? <p className="whitespace-pre-wrap break-words rounded-2xl bg-[hsl(var(--cartao-dentro))] px-4 py-3 text-[15px]">{f.notas}</p> : null}
      </div>
      {vivo(f) && tel ? (
        <div className="space-y-1.5 text-center">
          <a href={`tel:${tel}`} className="bms-mola bms-pulsa flex min-h-16 w-full items-center justify-center gap-3 rounded-full bg-[hsl(var(--bms-verde))] px-6 text-xl font-bold text-white"><Phone className="h-6 w-6" aria-hidden="true" />Ligar a {primeiro}</a>
          <p className="text-sm text-muted-foreground">{n!.numero}{n!.geral ? " · número geral da empresa" : ""}</p>
        </div>
      ) : vivo(f) ? <p className="rounded-2xl bg-[hsl(var(--cartao-dentro))] px-4 py-3 text-[15px]">Ainda não há número para esta pessoa.</p> : null}
      <Apollo key={f.id} f={f} estado={estado} chegadas={chegadas} />
      {vivo(f) ? (
        <MaisDetalhes rotulo="O que dizer" aberto={guiao} aoMudar={setGuiao}>
          <div className="space-y-2 rounded-3xl bg-[hsl(var(--cartao-dentro))] p-4 text-[15px] leading-relaxed">
            <p>«Olá {primeiro}, fala da BMG Services. Tratamos da limpeza, da manutenção e da receção de edifícios. Tem um minuto?»</p>
            <p>«Quem trata hoje disso {f.empresa ? `na ${f.empresa}` : "aí"}? O que é que gostava que corresse melhor?»</p>
            <p>«Posso passar aí para ver o edifício e mandar uma proposta sem compromisso?»</p>
            <p><b>Se perguntar de onde veio o contacto:</b> de uma base de contactos profissionais{f.apollo_id ? ", o Apollo" : ""}. Se não quiser mais chamadas, carrega em «Não voltar a ligar».</p>
          </div>
        </MaisDetalhes>
      ) : null}
      {vivo(f) ? <ComoCorreu key={`${f.id}${f.chamadas}`} f={f} feito={feito} /> : f.estado === "nao_ligar" ? null : <JaNaoQuer f={f} feito={feito} />}
      <Historico frio={f.id} />
    </div>
  );
}
