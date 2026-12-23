// O meu ponto: um botão grande para entrar e para sair, com a hora do servidor e o sítio onde se está. Sem localização também se pica
// (uma falha do telemóvel não pode apagar horas de trabalho), mas fica dito. Quem se esqueceu de sair diz a que horas saiu.
import { useEffect, useId, useRef, useState } from "react";
import { LocateFixed, LogIn, LogOut, MapPin, ShieldCheck } from "lucide-react";
import { Input } from "@/components/ui/input";
import { toast } from "@/hooks/use-toast";
import { lerPosicao, usePicar, type PosicaoLida } from "@/hooks/bms/usePontoBms";
import { cn } from "@/lib/utils";
import { AJUDA_LOCALIZACAO, type ErroLocalizacao } from "../pulse/regrasPulse";
import { BotaoLigeiro, BotaoPrincipal, BotaoSecundario, CARTAO, Chip, Etiqueta, MaisDetalhes, TOM } from "../pecas";
import { diaLisboa, diaPorExtenso, duracaoTexto, horaLisboa, nomeDiaSemana, somarDias } from "../tarefas/regrasTarefas";
import { entradaAberta, esquecida, instante, minutosDoDia, periodosDoDia, saidaIndicada, textoSitio, type MeuPonto as Dados, type Periodo, type Picagem } from "./regrasPonto";

const PORQUE: Record<ErroLocalizacao, string> = {
  negada: "A localização está bloqueada para esta página.",
  indisponivel: "O telemóvel não está a conseguir saber onde está.",
  tempo: "A localização está a demorar.",
  sem_suporte: "Este browser não dá a localização.",
};

export function MeuPonto({ dados, agora }: { dados: Dados & { pessoa: NonNullable<Dados["pessoa"]> }; agora: Date }) {
  const picar = usePicar(), [aLer, setALer] = useState(false), [semPosicao, setSemPosicao] = useState<ErroLocalizacao | null>(null), [outraHora, setOutraHora] = useState(false);
  const montado = useRef(true);
  useEffect(() => { montado.current = true; return () => { montado.current = false; }; }, []);
  const dia = diaLisboa(agora), aberta = entradaAberta(dados.picagens, agora), velha = aberta && esquecida(aberta, agora) ? aberta : null, dentro = aberta && !velha ? aberta : null;
  const sentido = dentro ? "saida" as const : "entrada" as const, ocupado = aLer || picar.isPending;
  const minutos = minutosDoDia(dados.picagens, dia, agora), previstos = dados.turnos.reduce((s, x) => s + Math.max(0, instante(dia, x.fim) - instante(dia, x.inicio)) / 60_000, 0);
  const hoje = periodosDoDia(dados.picagens, dia, agora);
  const dias = Array.from({ length: 13 }, (_, i) => somarDias(dia, -1 - i)).filter((d) => periodosDoDia(dados.picagens, d, agora).length);

  const marcar = (posicao: PosicaoLida | null) => { setSemPosicao(null); void picar.mutateAsync({ sentido, posicao }).then(() => montado.current && setOutraHora(false), () => undefined); };
  async function tocar() {
    if (ocupado) return;
    setALer(true); setSemPosicao(null);
    const r = await lerPosicao();
    // quem mudou de ecrã enquanto se lia a posição já tinha tocado no botão: marca-se na mesma, ou diz-se que não ficou
    if (montado.current) setALer(false);
    if ("ok" in r) marcar(r.ok);
    else if (montado.current) setSemPosicao(r.erro);
    else toast({ title: "O ponto não ficou marcado", description: `${PORQUE[r.erro]} Volta ao Ponto para o marcar.`, variant: "destructive" });
  }

  return (
    <section aria-label="O meu ponto" className={cn(CARTAO, "bms-entra space-y-5 p-5 sm:p-6")}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <Etiqueta>{dados.pessoa.empresa_nome}</Etiqueta>
          <h2 className="break-words text-xl font-semibold">{dados.pessoa.nome}</h2>
        </div>
        <Chip tom={dentro ? "ok" : "neutro"}>{dentro ? "A trabalhar" : "Fora do serviço"}</Chip>
      </div>

      <div className="text-center">
        <p className="text-6xl font-semibold leading-none tabular-nums" aria-label={`São ${horaLisboa(agora)}`}>{horaLisboa(agora)}</p>
        <p className="mt-2 text-[15px] text-muted-foreground">
          {dentro ? <>Desde as <b className="text-foreground">{horaLisboa(dentro.momento)}</b> · {textoSitio(dentro)}</>
            : dados.turnos.length ? `Horário de hoje: ${dados.turnos.map((x) => `${x.inicio} às ${x.fim}`).join(" e ")}` : "Hoje não tens horário marcado."}
        </p>
      </div>

      {velha ? <Esquecida entrada={velha} agora={agora} /> : null}

      <button
        type="button" onClick={() => void tocar()} disabled={ocupado} aria-busy={ocupado}
        className={cn("bms-mola flex h-20 w-full items-center justify-center gap-3 rounded-full text-xl font-bold text-white disabled:opacity-70", dentro ? "bg-primary" : "bg-[hsl(var(--bms-verde))]", !ocupado && !dentro && !velha && "bms-pulsa")}
      >
        {aLer ? <LocateFixed className="h-6 w-6 animate-pulse" aria-hidden="true" /> : dentro ? <LogOut className="h-6 w-6" aria-hidden="true" /> : <LogIn className="h-6 w-6" aria-hidden="true" />}
        {aLer ? "A ver onde estás…" : picar.isPending ? "A marcar…" : dentro ? "Marcar saída" : "Marcar entrada"}
      </button>

      {semPosicao ? (
        <div role="alert" className={cn("bms-entra space-y-3 rounded-3xl p-4", TOM.aviso)}>
          <p className="font-bold">{PORQUE[semPosicao]}</p>
          {semPosicao === "negada" ? <ul className="space-y-1 text-sm">{AJUDA_LOCALIZACAO.map((a) => <li key={a.onde}><b>{a.onde}:</b> {a.passos}</li>)}</ul> : null}
          <div className="flex flex-wrap gap-2">
            {semPosicao === "sem_suporte" ? null : <BotaoPrincipal type="button" onClick={() => void tocar()}>Tentar outra vez</BotaoPrincipal>}
            <BotaoSecundario type="button" onClick={() => marcar(null)}>Marcar sem localização</BotaoSecundario>
          </div>
        </div>
      ) : (
        <p className="flex items-center justify-center gap-2 text-center text-[13px] text-muted-foreground"><ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />A localização só é lida quando tocas no botão.</p>
      )}

      {dentro ? outraHora ? <Esquecida entrada={dentro} agora={agora} cancelar={() => setOutraHora(false)} /> : (
        <div className="flex justify-center"><BotaoLigeiro type="button" onClick={() => setOutraHora(true)}>Já saí, a outra hora</BotaoLigeiro></div>
      ) : null}

      {hoje.length || previstos ? (
        <div className="space-y-3 border-t border-border/60 pt-4">
          <div className="flex items-baseline justify-between gap-3">
            <h3 className="font-bold">Hoje</h3>
            <span className="text-sm tabular-nums text-muted-foreground"><b className="text-lg text-foreground">{duracaoTexto(minutos)}</b>{previstos ? ` de ${duracaoTexto(previstos)}` : ""}</span>
          </div>
          {previstos ? <span className="block h-2.5 overflow-hidden rounded-full bg-muted" aria-hidden="true"><span className="block h-full rounded-full bg-[hsl(var(--bms-verde))] transition-[width] duration-700" style={{ width: `${Math.min(100, (minutos / previstos) * 100)}%` }} /></span> : null}
          <Periodos l={hoje} />
        </div>
      ) : null}

      {dias.length ? (
        <DiasAntes>
          {dias.map((d) => (
            <li key={d} className="space-y-1.5">
              <p className="flex justify-between gap-3 text-sm font-bold"><span>{nomeDiaSemana(d)}, {diaPorExtenso(d)}</span><span className="shrink-0 tabular-nums">{duracaoTexto(minutosDoDia(dados.picagens, d, agora))}</span></p>
              <Periodos l={periodosDoDia(dados.picagens, d, agora)} />
            </li>
          ))}
        </DiasAntes>
      ) : null}
    </section>
  );
}

function DiasAntes({ children }: { children: React.ReactNode }) {
  const [aberto, setAberto] = useState(false);
  return <MaisDetalhes rotulo="Últimos dias" aberto={aberto} aoMudar={setAberto}><ul className="space-y-4">{children}</ul></MaisDetalhes>;
}

/** «09:00 às 13:00 · Sede Lisboa», um por linha. */
export function Periodos({ l }: { l: readonly Periodo[] }) {
  return (
    <ul className="space-y-1.5">
      {l.map((p) => (
        <li key={p.de.id} className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm">
          <span className="font-semibold tabular-nums">{horaLisboa(p.de.momento)} {p.ate ? `às ${horaLisboa(p.ate.momento)}` : "…"}</span>
          <span className="flex min-w-0 items-center gap-1 text-muted-foreground"><MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /><span className="break-words">{sitios(p)}</span></span>
        </li>
      ))}
    </ul>
  );
}
const sitios = (p: Periodo): string => { const a = textoSitio(p.de), b = p.ate ? textoSitio(p.ate) : a; return a === b ? a : `${a}, saída: ${b.charAt(0).toLowerCase() === b.charAt(0) || !p.ate?.sitio ? b.charAt(0).toLowerCase() + b.slice(1) : b}`; };

function Esquecida({ entrada, agora, cancelar }: { entrada: Picagem; agora: Date; cancelar?: () => void }) {
  const id = useId(), picar = usePicar(), [hora, setHora] = useState(""), momento = saidaIndicada(entrada, hora, agora), dia = diaLisboa(entrada.momento);
  return (
    <form
      className={cn("bms-entra space-y-3 rounded-3xl p-4", TOM.aviso)}
      onSubmit={(e) => { e.preventDefault(); if (momento && !picar.isPending) void picar.mutateAsync({ sentido: "saida", posicao: null, momento }).then(cancelar, () => undefined); }}
    >
      <label htmlFor={id} className="block font-bold">{cancelar ? "A que horas saíste?" : `Ficou por marcar a saída de ${nomeDiaSemana(dia).toLowerCase()}, ${diaPorExtenso(dia)}. A que horas saíste?`}</label>
      <p className="text-sm">Entraste às {horaLisboa(entrada.momento)}. A empresa vê que a hora foi indicada depois.</p>
      <div className="flex flex-wrap gap-2">
        <Input id={id} type="time" value={hora} onChange={(e) => setHora(e.target.value)} className="h-11 w-32 border-0 bg-card text-base font-bold text-foreground" />
        <BotaoPrincipal type="submit" disabled={!momento || picar.isPending}>{picar.isPending ? "A registar…" : "Registar saída"}</BotaoPrincipal>
        {cancelar ? <BotaoLigeiro type="button" onClick={cancelar}>Cancelar</BotaoLigeiro> : null}
      </div>
      {hora && !momento ? <p role="alert" className="text-sm font-semibold">Essa hora não pode ser: tem de ser depois da entrada e já ter passado.</p> : null}
    </form>
  );
}
