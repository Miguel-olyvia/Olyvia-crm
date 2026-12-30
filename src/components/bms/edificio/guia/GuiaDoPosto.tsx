// O guia do posto, no telemóvel de quem está na portaria (30/12/2026): a quem ligar agora, o que fazer em cada situação, o dia do posto
// e as regras dos espaços. O que se vigia (rotinas, contrato, documentos) continua no separador «Serviço».
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ArrowUpDown, BellRing, BookOpen, Car, ChevronRight, CircleAlert, CircleHelp, Clock, DoorOpen, Droplets, Flame, HeartPulse, KeyRound, Package, Pencil, Plus, ShieldAlert, Siren, Sunrise, Zap, type LucideIcon } from "lucide-react";
import { useGravarGuia, useGuiaDoPosto } from "@/hooks/bms/useGuiaBms";
import type { Ativo } from "@/lib/bms/tipos";
import { cn } from "@/lib/utils";
import { BotaoLigeiro, BotaoPrincipal, BotaoSecundario, CARTAO, Carregando, Chip, ErroLeitura, Pastilhas, TOM, Vazio, ordem } from "../../pecas";
import { Miniaturas } from "../../passos/Fotos";
import { FotosPorCarregar } from "../../passos/FotosPorCarregar";
import { Contacto } from "./Contacto";
import { JanelaEditar, JanelaEscala, JanelaPlantas, JanelaSituacao, type AEditar } from "./JanelasGuia";
import { ESCALA, aQuemLigar, descreverFaixa, estadoDoEspaco, faixaDeAgora, guiaDePartida, guiaVazio, horaCurta, instante, momentoDoDia, temGuia, type Guia, type Instante, type SeccaoGuia, type SituacaoGuia } from "./regrasGuia";

type Parte = "agora" | "dia" | "espacos" | "contactos";
const PARTES: readonly { id: Parte; nome: string }[] = [{ id: "agora", nome: "Agora" }, { id: "dia", nome: "O dia" }, { id: "espacos", nome: "Espaços" }, { id: "contactos", nome: "Contactos" }];
const A_VISTA = 3;
/** O desenho que ajuda a encontrar a situação sem a ler. */
const DESENHOS: readonly [RegExp, LucideIcon][] = [[/inc[eê]ndio|fogo/i, Flame], [/elevador/i, ArrowUpDown], [/m[eé]dica|sente mal/i, HeartPulse], [/[aá]gua|rotura|inunda|infiltra/i, Droplets], [/energia|\bluz\b|ups|quadro/i, Zap], [/alarme/i, BellRing], [/port[aã]o/i, Car], [/cart[oõ]es|acesso|fechar/i, DoorOpen], [/suspeita|intrus/i, ShieldAlert], [/sei se/i, CircleHelp], [/encomenda/i, Package], [/chave/i, KeyRound]];
const desenhoDe = (s: SituacaoGuia): LucideIcon => DESENHOS.find(([r]) => r.test(s.titulo))?.[1] ?? (s.tipo === "emergencia" ? Siren : BookOpen);

/** O instante, que anda sozinho: às 17h00 o piquete aparece sem ninguém tocar no ecrã. */
function useInstante(): Instante {
  const [t, setT] = useState(() => instante(new Date()));
  useEffect(() => { const i = window.setInterval(() => setT((a) => { const b = instante(new Date()); return a.hora === b.hora && a.dia === b.dia ? a : b; }), 15_000); return () => window.clearInterval(i); }, []);
  return t;
}

export function GuiaDoPosto({ edificioId, ativos, podeEditar, aoVerAtivo }: { edificioId: string; ativos: readonly Ativo[]; podeEditar: boolean; /** Sem ele, os avisos dos equipamentos não se abrem. */ aoVerAtivo?: (id: string) => void }) {
  const q = useGuiaDoPosto(edificioId), gravar = useGravarGuia(), t = useInstante();
  const [parte, setParte] = useState<Parte>("agora"), [tudo, setTudo] = useState(false), [mudar, setMudar] = useState(false), [ver, setVer] = useState<string | null>(null), [editar, setEditar] = useState<AEditar | null>(null), [escala, setEscala] = useState(false), [plantas, setPlantas] = useState(false);
  const guia = useMemo(() => q.data?.guia ?? guiaVazio(), [q.data]);
  if (q.isLoading) return <Carregando />;
  if (q.error) return <ErroLeitura erro={q.error} />;
  if (!q.data?.ligado) return <Vazio titulo="O guia ainda não está ligado" texto="Falta correr o SQL do guia do posto nesta base." />;
  if (q.data.ilegivel) return <Vazio titulo="Não foi possível ler este guia" texto="Está guardado num formato mais recente. Atualize a página." />;
  const guardar = (g: Guia) => gravar.mutateAsync({ edificioId, guia: g, versao: q.data.versao });
  if (!temGuia(guia) && !mudar) return (
    <Vazio titulo="Ainda não há guia do posto" texto={podeEditar ? "Junte a quem ligar, o que fazer numa emergência e as regras dos espaços. Quem está na portaria abre isto no telemóvel." : "Quando a BMG Services o escrever, aparece aqui."}
      acao={podeEditar ? <span className="flex flex-wrap justify-center gap-2"><BotaoPrincipal disabled={gravar.isPending} onClick={() => void guardar(guiaDePartida()).then(() => setMudar(true), () => undefined)}>Começar com um modelo</BotaoPrincipal><BotaoSecundario onClick={() => setMudar(true)}>Começar do zero</BotaoSecundario></span> : undefined} />
  );
  const situacao = guia.situacoes.find((s) => s.id === ver), abrir = (s: SituacaoGuia) => setVer(s.id);
  const emergencias = guia.situacoes.filter((s) => s.tipo === "emergencia"), tarefas = guia.situacoes.filter((s) => s.tipo === "tarefa");
  const porResolver = ativos.filter((a) => a.estado !== "ok"), juntar = (seccao: SeccaoGuia) => (mudar ? () => setEditar({ seccao, id: null }) : undefined);
  const lapis = (seccao: SeccaoGuia, id: string, nome: string) => (mudar ? <Lapis nome={nome} onClick={() => setEditar({ seccao, id })} /> : null);

  return (
    <div className="space-y-6">
      {podeEditar ? <FotosPorCarregar edificioId={edificioId} guia={guia} ativos={ativos} /> : null}
      <Pastilhas rotulo="Partes do guia" valor={parte} opcoes={PARTES} aoMudar={setParte} />
      {parte === "agora" ? (
        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)]">
          <Agora guia={guia} t={t} aoMudar={mudar ? () => setEscala(true) : undefined} />
          <div className="space-y-6 lg:row-span-2">
            {emergencias.length || mudar ? <Seccao titulo="O que se passa?" juntar={juntar("situacoes")}><Situacoes l={emergencias} abrir={abrir} emergencia /></Seccao> : null}
          </div>
          {porResolver.length ? (
            <Seccao titulo="Por resolver">
              <ul className={cn(CARTAO, "p-2")}>{(tudo ? porResolver : porResolver.slice(0, A_VISTA)).map((a) => (
                <li key={a.id}><button type="button" disabled={!aoVerAtivo} onClick={() => aoVerAtivo?.(a.id)} className="bms-mola flex min-h-14 w-full items-center gap-3 rounded-2xl px-3 py-2 text-left hover:bg-muted/60">
                  <span className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-full", TOM.alerta)}><CircleAlert className="h-5 w-5" aria-hidden="true" /></span>
                  <span className="min-w-0 flex-1"><span className="block break-words font-semibold">{a.nome}</span><span className="block text-sm text-muted-foreground">{a.estado === "reparacao" ? "Em reparação" : a.estado === "avaria" ? "Com avaria" : "Fora de serviço"}</span></span>
                  <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
                </button></li>
              ))}
                {!tudo && porResolver.length > A_VISTA ? <li><BotaoLigeiro className="w-full text-primary" onClick={() => setTudo(true)}>Ver mais {porResolver.length - A_VISTA}</BotaoLigeiro></li> : null}
              </ul>
            </Seccao>
          ) : null}
        </div>
      ) : null}
      {parte === "dia" ? (
        <div className="grid items-start gap-6 lg:grid-cols-2">
        {guia.dia.length || mudar ? (
          <Seccao titulo="O dia do posto" juntar={juntar("dia")}>
            {guia.dia.length ? <ol className={cn(CARTAO, "space-y-1 p-3")}>{guia.dia.map((m) => {
              const { agora } = momentoDoDia(guia.dia, t), ja = agora.some((x) => x.id === m.id);
              return (
                <li key={m.id} aria-current={ja || undefined} className={cn("flex items-start gap-3 rounded-2xl px-3 py-2.5", ja && TOM.menta)}>
                  <span className="w-24 shrink-0 pt-px text-[15px] font-bold tabular-nums">{horaCurta(m.hora)}{m.ate ? <span className="block text-sm font-medium opacity-80">até {horaCurta(m.ate)}</span> : null}</span>
                  <span className="min-w-0 flex-1"><span className="block break-words font-semibold">{m.titulo}</span>{m.texto ? <span className={cn("block whitespace-pre-line break-words text-[15px]", !ja && "text-muted-foreground")}>{m.texto}</span> : null}</span>
                  {lapis("dia", m.id, m.titulo)}
                </li>
              );
            })}</ol> : null}
          </Seccao>
        ) : null}
          {tarefas.length || mudar ? <Seccao titulo="Como se faz" juntar={mudar ? () => setEditar({ seccao: "situacoes", id: null, tipo: "tarefa" }) : undefined}><Situacoes l={tarefas} abrir={abrir} /></Seccao> : null}
        </div>
      ) : null}
      {parte === "espacos" && (guia.plantas.length || mudar) ? (
        <Seccao titulo="Plantas e pontos-chave" juntar={mudar ? () => setPlantas(true) : undefined}><Miniaturas grandes fotos={guia.plantas} /></Seccao>
      ) : null}
      {parte === "espacos" ? (guia.espacos.length || mudar ? (
          <Seccao titulo="Os espaços" juntar={juntar("espacos")}>
            <ul className="grid items-start gap-3 md:grid-cols-2 xl:grid-cols-3">{guia.espacos.map((e, i) => {
              const s = estadoDoEspaco(e, t);
              return (
                <li key={e.id} style={ordem(i)} className={cn(CARTAO, "bms-entra flex items-start gap-3 p-4")}>
                  <div className="min-w-0 flex-1 space-y-1">
                    <p className="flex flex-wrap items-center gap-2"><span className="break-words font-bold">{e.nome}</span>{s ? <Chip tom={s.aberto ? "ok" : "neutro"}>{s.texto}</Chip> : null}</p>
                    {e.das && e.ate ? <p className="text-[15px] font-semibold">Das {horaCurta(e.das)} às {horaCurta(e.ate)}</p> : null}
                    {e.texto ? <p className="whitespace-pre-line break-words text-[15px] text-muted-foreground">{e.texto}</p> : null}
                  </div>
                  {lapis("espacos", e.id, e.nome)}
                </li>
              );
            })}</ul>
          </Seccao>
        ) : guia.plantas.length ? null : <Vazio titulo="Ainda não há espaços" texto="Junte os horários e as regras em «Mudar o guia»." />) : null}
      {parte === "contactos" ? (guia.contactos.length || mudar ? (
        <Seccao titulo="Contactos" juntar={juntar("contactos")}>
          <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{guia.contactos.map((c, i) => <li key={c.id} style={ordem(i)} className={cn(CARTAO, "bms-entra p-3")}><Contacto c={c} lado={lapis("contactos", c.id, c.nome)} /></li>)}</ul>
        </Seccao>
      ) : <Vazio titulo="Ainda não há contactos" texto="Junte-os em «Mudar o guia»." />) : null}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="min-w-0 pl-1 text-sm text-muted-foreground">{guia.fonte ?? ""}</p>
        {podeEditar ? <BotaoSecundario onClick={() => setMudar(!mudar)}>{mudar ? "Acabei de mudar" : <><Pencil className="h-4 w-4" aria-hidden="true" />Mudar o guia</>}</BotaoSecundario> : null}
      </div>

      {situacao ? <JanelaSituacao s={situacao} guia={guia} t={t} fechar={() => setVer(null)} aoMudar={mudar ? () => setEditar({ seccao: "situacoes", id: situacao.id }) : undefined} /> : null}
      {editar ? <JanelaEditar key={`${editar.seccao}${editar.id}`} pedido={editar} guia={guia} edificioId={edificioId} gravar={guardar} fechar={() => setEditar(null)} voltar={situacao ? () => setEditar(null) : undefined} /> : null}
      {plantas ? <JanelaPlantas guia={guia} edificioId={edificioId} gravar={guardar} fechar={() => setPlantas(false)} /> : null}
      {escala ? <JanelaEscala guia={guia} gravar={guardar} fechar={() => setEscala(false)} /> : null}
    </div>
  );
}

function Agora({ guia, t, aoMudar }: { guia: Guia; t: Instante; aoMudar?: () => void }) {
  const f = faixaDeAgora(guia.escala, t), ligar = aQuemLigar(guia, [ESCALA], t), { agora, aSeguir } = momentoDoDia(guia.dia, t);
  if (!guia.escala && !guia.dia.length && !aoMudar) return null;
  return (
    <section aria-label="Agora" className={cn(CARTAO, "bms-entra space-y-4 p-4 sm:p-5")}>
      <p className="flex items-baseline justify-between gap-3"><span className="text-lg font-semibold">Agora</span><span className="text-2xl font-bold tabular-nums">{horaCurta(t.hora)}</span></p>
      {guia.escala ? (
        <div className="space-y-2">
          <p className="text-[15px] font-semibold">{guia.escala.nome}{f ? <span className="block text-sm font-normal text-muted-foreground">{descreverFaixa(f)}</span> : null}</p>
          {ligar.length ? <ul className="space-y-2">{ligar.map(({ contacto }) => <li key={contacto.id}><Contacto c={contacto} forte /></li>)}</ul> : null}
          {f?.nota ? <p className={cn("rounded-2xl px-4 py-3 text-[15px]", TOM.aviso)}>{f.nota}</p> : !f ? <p className={cn("rounded-2xl px-4 py-3 text-[15px]", TOM.aviso)}>Ninguém marcado para esta hora.</p> : null}
        </div>
      ) : null}
      {agora.length || aSeguir ? (
        <ul className="space-y-1">
          {agora.map((m) => <li key={m.id} className="flex items-start gap-3 rounded-2xl px-1 py-1"><Clock className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden="true" /><span className="min-w-0"><span className="block break-words font-semibold">{m.titulo}</span><span className="block text-sm text-muted-foreground">Até às {horaCurta(m.ate!)}</span></span></li>)}
          {aSeguir ? <li className="flex items-start gap-3 rounded-2xl px-1 py-1"><Sunrise className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" /><span className="min-w-0"><span className="block break-words font-semibold">{aSeguir.titulo}</span><span className="block text-sm text-muted-foreground">A seguir, às {horaCurta(aSeguir.hora)}</span></span></li> : null}
        </ul>
      ) : null}
      {aoMudar ? <BotaoSecundario className="w-full" onClick={aoMudar}><Pencil className="h-4 w-4" aria-hidden="true" />{guia.escala ? "Mudar quem atende a cada hora" : "Marcar quem atende a cada hora"}</BotaoSecundario> : null}
    </section>
  );
}

function Situacoes({ l, abrir, emergencia }: { l: readonly SituacaoGuia[]; abrir: (s: SituacaoGuia) => void; emergencia?: boolean }) {
  return (
    <ul className="grid grid-cols-2 gap-3 max-[339px]:grid-cols-1 xl:grid-cols-3">{l.map((s, i) => { const Icone = desenhoDe(s); return (
      <li key={s.id} style={ordem(i)} className="bms-entra">
        <button type="button" onClick={() => abrir(s)} className={cn(CARTAO, "bms-mola bms-levanta flex h-full min-h-20 w-full flex-col items-start gap-2 p-3.5 text-left sm:flex-row sm:items-center sm:gap-3")}>
          <span className={cn("grid h-9 w-9 shrink-0 place-items-center rounded-full", emergencia ? TOM.alerta : TOM.lilas)}><Icone className="h-[18px] w-[18px]" aria-hidden="true" /></span>
          <span className="w-full min-w-0 break-words font-bold leading-tight">{s.titulo}</span>
        </button>
      </li>
    ); })}</ul>
  );
}

const Lapis = ({ nome, onClick }: { nome: string; onClick: () => void }) => <button type="button" onClick={onClick} aria-label={`Mudar ${nome}`} className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-primary hover:bg-muted"><Pencil className="h-4 w-4" aria-hidden="true" /></button>;
function Seccao({ titulo, juntar, children }: { titulo: string; juntar?: () => void; children: ReactNode }) {
  return (
    <section aria-label={titulo} className="space-y-3">
      <div className="flex min-h-11 items-center justify-between gap-3"><h2 className="pl-1 text-lg font-semibold">{titulo}</h2>{juntar ? <button type="button" onClick={juntar} aria-label={`Juntar em ${titulo}`} className="bms-mola inline-flex min-h-11 items-center gap-1 rounded-full px-3 text-[15px] font-bold text-primary hover:bg-muted"><Plus className="h-4 w-4" aria-hidden="true" />Juntar</button> : null}</div>
      {children}
    </section>
  );
}
