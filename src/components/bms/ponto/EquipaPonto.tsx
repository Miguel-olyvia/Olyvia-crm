// O ponto da equipa: quem está a trabalhar agora e onde, quem se atrasou e quem não marcou a saída, nas quatro empresas.
import { useId, useMemo, useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, Clock3, KeyRound, Phone, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { useAcertarPonto, useAcessosPonto } from "@/hooks/bms/usePontoBms";
import { cn } from "@/lib/utils";
import { JanelaForm } from "../contratos/JanelaForm";
import { BotaoLigeiro, BotaoSecundario, CARTAO, Campo, Chip, Etiqueta, Pastilhas, TOM, Vazio, ordem } from "../pecas";
import { diaLisboa, diaPorExtenso, duracaoTexto, horaLisboa, nomeDiaSemana, normalizar, somarDias, tituloDia } from "../tarefas/regrasTarefas";
import { JanelaAcesso } from "./colaborador/JanelaAcesso";
import { ESTADO_ACESSO, type AcessoPonto } from "./colaborador/regrasAcesso";
import { Periodos } from "./MeuPonto";
import { ASPETO_PONTO, TRATAR, estaFora, instante, passaNoFiltro, periodosDoDia, saidaIndicada, situacaoPonto, textoSitio, type FiltroPonto, type PessoaPonto, type SituacaoPonto } from "./regrasPonto";

interface Linha { p: PessoaPonto; s: SituacaoPonto; /** Só para quem pode dar acessos. */ a: AcessoPonto | null }
type Filtro = FiltroPonto | "sem_acesso";

export function EquipaPonto({ pessoas, dia, agora, mudarDia }: { pessoas: readonly PessoaPonto[]; dia: string; agora: Date; mudarDia: (dia: string) => void }) {
  const hoje = diaLisboa(agora), [filtro, setFiltro] = useState<Filtro>("todos"), [procura, setProcura] = useState(""), [aberta, setAberta] = useState<string | null>(null), [acertar, setAcertar] = useState<Linha | null>(null), [acesso, setAcesso] = useState<string | null>(null);
  const acessos = useAcessosPonto(), porPessoa = useMemo(() => new Map(acessos.data?.pode ? acessos.data.pessoas.map((x) => [x.pessoa_id, x]) : []), [acessos.data]);
  const linhas = useMemo((): Linha[] => pessoas.map((p) => ({ p, s: situacaoPonto(p, dia, agora), a: porPessoa.get(p.pessoa_id) ?? null })), [pessoas, dia, agora, porPessoa]);
  const conta = (f: Filtro) => linhas.filter((l) => passa(f, l)).length, aDar = acesso ? linhas.find((l) => l.p.pessoa_id === acesso) : undefined;
  const opcoes = ([["todos", "Todos"], ["agora", "A trabalhar"], ["tratar", "A tratar"], ["fora", "Longe do sítio"], ["sem_acesso", "Sem acesso"]] as const).map(([id, nome]) => ({ id, nome, n: conta(id) })).filter((o) => o.id === "todos" || (o.n > 0 && (dia === hoje || o.id === "tratar" || o.id === "sem_acesso")));
  const visto = opcoes.some((o) => o.id === filtro) ? filtro : "todos", termo = normalizar(procura.trim());
  const grupos = useMemo(() => {
    const g = new Map<string, Linha[]>();
    for (const l of linhas) if (passa(visto, l) && (!termo || normalizar(`${l.p.nome} ${l.p.cargo ?? ""}`).includes(termo))) g.set(l.p.empresa_nome, [...(g.get(l.p.empresa_nome) ?? []), l]);
    for (const v of g.values()) v.sort((a, b) => ASPETO_PONTO[a.s.estado].ordem - ASPETO_PONTO[b.s.estado].ordem || a.p.nome.localeCompare(b.p.nome, "pt"));
    return [...g.entries()];
  }, [linhas, visto, termo]);

  return (
    <section aria-label="Equipa" className="min-w-0 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1">
          <BotaoLigeiro type="button" aria-label="Dia anterior" onClick={() => mudarDia(somarDias(dia, -1))} className="w-11 px-0"><ChevronLeft className="h-5 w-5" aria-hidden="true" /></BotaoLigeiro>
          <h2 className="min-w-0 text-center text-lg font-semibold" aria-live="polite">{tituloDia(dia, hoje)}</h2>
          <BotaoLigeiro type="button" aria-label="Dia seguinte" disabled={dia >= hoje} onClick={() => mudarDia(somarDias(dia, 1))} className="w-11 px-0"><ChevronRight className="h-5 w-5" aria-hidden="true" /></BotaoLigeiro>
          {dia !== hoje ? <BotaoLigeiro type="button" onClick={() => mudarDia(hoje)}>Voltar a hoje</BotaoLigeiro> : null}
        </div>
        {pessoas.length > 8 ? (
          <div className="relative w-full sm:w-56">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input value={procura} onChange={(e) => setProcura(e.target.value)} aria-label="Procurar uma pessoa" placeholder="Procurar" className="h-11 rounded-full border-0 bg-card pl-10 shadow-cartao" />
          </div>
        ) : null}
      </div>
      {opcoes.length > 1 ? <Pastilhas rotulo="Quem mostrar" valor={visto} aoMudar={setFiltro} opcoes={opcoes} /> : null}
      {grupos.length === 0 ? <Vazio titulo={pessoas.length ? "Ninguém com esse nome" : "Ainda não há colaboradores"} texto={pessoas.length ? undefined : "Regista as pessoas em Recursos humanos e liga cada uma à sua conta. Aparecem aqui."} /> : grupos.map(([empresa, l]) => (
        <section key={empresa} aria-label={empresa} className="space-y-2">
          <div className="flex items-baseline justify-between gap-3 px-1">
            <h3 className="text-lg font-semibold">{empresa}</h3>
            {dia === hoje ? <Etiqueta>{`${l.filter((x) => x.s.estado === "a_trabalhar").length} a trabalhar`}</Etiqueta> : null}
          </div>
          <ul className={cn(CARTAO, "divide-y divide-border/50 overflow-hidden")}>
            {l.map((x, i) => <Pessoa key={x.p.pessoa_id} l={x} i={i} dia={dia} agora={agora} aberta={aberta === x.p.pessoa_id} tocar={() => setAberta((a) => (a === x.p.pessoa_id ? null : x.p.pessoa_id))} acertar={() => setAcertar(x)} darAcesso={x.a ? () => setAcesso(x.p.pessoa_id) : null} />)}
          </ul>
        </section>
      ))}
      {acertar ? <JanelaAcertar l={acertar} dia={dia} agora={agora} fechar={() => setAcertar(null)} /> : null}
      {aDar?.a ? <JanelaAcesso pessoa={aDar.p} acesso={aDar.a} fechar={() => setAcesso(null)} /> : null}
    </section>
  );
}

const passa = (f: Filtro, l: Linha): boolean => (f === "sem_acesso" ? !!l.a && !l.p.tem_conta : passaNoFiltro(f, l.s));
const iniciais = (nome: string) => { const p = nome.trim().split(/\s+/); return `${p[0]?.[0] ?? ""}${p.length > 1 ? p[p.length - 1]![0] : ""}`.toUpperCase(); };

function frase({ p, s, a }: Linha, dia: string, agora: Date): string {
  const prev = s.previsto !== null ? horaLisboa(new Date(s.previsto)) : "";
  switch (s.estado) {
    case "a_trabalhar": return `Desde as ${horaLisboa(s.entrada!.momento)} · ${textoSitio(s.entrada!)}`;
    case "sem_saida": return `Entrou ${diaLisboa(s.entrada!.momento) === dia ? "" : `a ${diaPorExtenso(diaLisboa(s.entrada!.momento))} `}às ${horaLisboa(s.entrada!.momento)} e não marcou a saída`;
    case "atrasado": return `Entrava às ${prev}, há ${duracaoTexto((agora.getTime() - s.previsto!) / 60_000)}`;
    case "sem_entrada": return `Entrava às ${prev} e não marcou o ponto`;
    case "por_entrar": return `Entra às ${prev}`;
    case "saiu": return `Saiu às ${horaLisboa(s.ultima!.momento)} · ${textoSitio(s.ultima!)}`;
    case "ausente": return "Ausência aprovada";
    default: return p.tem_conta ? "Sem horário nem tarefas neste dia" : a && a.estado !== "sem" ? ESTADO_ACESSO[a.estado] : "Ainda não tem conta para marcar o ponto";
  }
}

function Pessoa({ l, i, dia, agora, aberta, tocar, acertar, darAcesso }: { l: Linha; i: number; dia: string; agora: Date; aberta: boolean; tocar: () => void; acertar: () => void; darAcesso: (() => void) | null }) {
  const { p, s } = l, a = ASPETO_PONTO[s.estado], id = useId(), doDia = periodosDoDia(p.picagens, dia, agora);
  return (
    <li style={ordem(i)} className="bms-entra">
      <button type="button" aria-expanded={aberta} aria-controls={id} onClick={tocar} className="flex w-full items-center gap-3 p-4 text-left transition-colors hover:bg-muted/50">
        <span aria-hidden="true" className={cn("relative grid h-11 w-11 shrink-0 place-items-center rounded-full text-sm font-bold", TOM[a.tom])}>
          {iniciais(p.nome)}
          {s.estado === "a_trabalhar" ? <span className="absolute -right-0.5 -top-0.5 h-3.5 w-3.5 rounded-full bg-[hsl(var(--bms-verde))] ring-[3px] ring-card" /> : null}
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1"><span className="break-words font-bold leading-snug">{p.nome}</span>{TRATAR.includes(s.estado) || estaFora(s) ? <Chip tom={estaFora(s) ? "aviso" : a.tom}>{estaFora(s) ? "Longe do sítio" : a.nome}</Chip> : null}</span>
          <span className="block break-words text-sm text-muted-foreground">{frase(l, dia, agora)}</span>
        </span>
        {s.minutos > 0 ? <span className="shrink-0 text-right text-sm font-bold tabular-nums">{duracaoTexto(s.minutos)}</span> : null}
        <ChevronDown className={cn("h-5 w-5 shrink-0 text-muted-foreground transition-transform duration-300", aberta && "rotate-180")} aria-hidden="true" />
      </button>
      <div id={id} hidden={!aberta} className="space-y-3 px-4 pb-4 sm:pl-[4.5rem]">
        <p className="text-sm text-muted-foreground">{[p.cargo, p.turnos.length ? `Horário: ${p.turnos.map((t) => `${t.inicio} às ${t.fim}`).join(" e ")}` : p.primeira_tarefa ? `Primeira tarefa às ${horaLisboa(p.primeira_tarefa)}` : null].filter(Boolean).join(" · ") || "Sem horário no RH."}</p>
        {doDia.length ? <Periodos l={doDia} /> : null}
        {!p.tem_conta && !darAcesso ? <p className="text-sm font-semibold">Sem conta ligada, não consegue marcar o ponto. Liga-a em Recursos humanos.</p> : null}
        <div className="flex flex-wrap gap-2">
          {darAcesso ? <BotaoSecundario type="button" onClick={darAcesso}><KeyRound className="h-4 w-4" aria-hidden="true" />{p.tem_conta ? "Acesso ao ponto" : l.a?.estado === "pendente" ? "Mandar outro link" : "Dar acesso ao ponto"}</BotaoSecundario> : null}
          {p.telefone ? <a href={`tel:${p.telefone.replace(/\s+/g, "")}`} className="bms-mola inline-flex h-11 items-center gap-2 rounded-full bg-secondary px-5 text-[15px] font-bold text-secondary-foreground"><Phone className="h-4 w-4" aria-hidden="true" />Ligar</a> : null}
          {p.pode_acertar ? <BotaoSecundario type="button" onClick={acertar}><Clock3 className="h-4 w-4" aria-hidden="true" />Marcar por esta pessoa</BotaoSecundario> : null}
        </div>
      </div>
    </li>
  );
}

function JanelaAcertar({ l: { p, s }, dia, agora, fechar }: { l: Linha; dia: string; agora: Date; fechar: () => void }) {
  const id = useId(), gravar = useAcertarPonto(), aberta = s.entrada, [sentido, setSentido] = useState<"entrada" | "saida">(aberta ? "saida" : "entrada"), [hora, setHora] = useState(""), [tentou, setTentou] = useState(false);
  const m = sentido === "saida" ? (aberta ? saidaIndicada(aberta, hora, agora) : null) : /^\d\d:\d\d$/.test(hora) && instante(dia, hora) <= agora.getTime() ? new Date(instante(dia, hora)).toISOString() : null;
  const erro = !tentou || m ? null : !hora ? "Falta a hora." : sentido === "saida" ? "Essa hora não pode ser: tem de ser depois da entrada e já ter passado." : "Essa hora ainda não passou.";
  return (
    <JanelaForm
      etiqueta={p.empresa_nome} titulo={p.nome} descricao="Fica registado que foi a empresa a marcar." erro={erro} aGravar={gravar.isPending} gravarRotulo={sentido === "saida" ? "Registar saída" : "Registar entrada"} fechar={fechar}
      aoSubmeter={() => { setTentou(true); if (m) return gravar.mutateAsync({ pessoa: p.pessoa_id, sentido, momento: m }).then(fechar, () => undefined); }}
    >
      {aberta ? <Pastilhas rotulo="O que marcar" valor={sentido} aoMudar={setSentido} opcoes={[{ id: "saida", nome: "Saída" }, { id: "entrada", nome: "Entrada" }]} /> : null}
      <Campo id={id} rotulo={sentido === "saida" ? "A que horas saiu" : `A que horas entrou, ${nomeDiaSemana(dia).toLowerCase()}, ${diaPorExtenso(dia)}`} ajuda={sentido === "saida" && aberta ? `Entrou às ${horaLisboa(aberta.momento)} de ${diaPorExtenso(diaLisboa(aberta.momento))}.` : undefined}>
        <Input id={id} type="time" value={hora} onChange={(e) => setHora(e.target.value)} className="h-12 w-40 text-lg font-bold" />
      </Campo>
    </JanelaForm>
  );
}
