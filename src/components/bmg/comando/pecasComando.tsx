// BMG-Services (23/12): as peças do Comando: o cartão de cada decisão (proposta, porquê, ajustar, aprovar, ligação ao módulo),
// a carga antes e depois, o que já foi feito e o painel lateral que abre nas Equipas, na Agenda e na ficha do edifício.
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle, ArrowRight, CalendarClock, Check, ChevronDown, ClipboardCheck, ExternalLink, FileText, Gauge, HeartPulse, Inbox, ListChecks, Package, Receipt, RotateCcw, ShieldAlert, Siren, Sparkles,
  SprayCan, Timer, UserX, X, type LucideIcon,
} from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useAprovar, type useDispensadas } from "@/hooks/bmg/useComando";
import { Avatar } from "../pecasVisuais";
import { IconeTipo } from "../equipas/pecasServico";
import { cargaPct, contar, depoisDe, planoSemana, primeiro, pronto, type DadosComando, type Decisao, type Escolhas, type ItemDecisao, type TipoDecisao } from "./regrasComando";
import "./comando.css";

const ICONE: Record<TipoDecisao, LucideIcon> = {
  falta: UserX, ocorrencias: Siren, inspecao: ShieldAlert, avarias: HeartPulse, atraso: AlertTriangle, vagos: CalendarClock, livres: Inbox, carga: Gauge, semana: Sparkles,
  validar: ListChecks, sla: Timer, contratos: FileText, fm: ClipboardCheck, consumiveis: SprayCan, portaria: Package, estimativas: Receipt,
};
export type MudarEscolhas = (f: (e: Escolhas) => Escolhas) => void;
export type Aprovar = ReturnType<typeof useAprovar>;

function LinhaItem({ d, i, mudar }: { d: DadosComando; i: ItemDecisao; mudar: (id: string, e: Escolhas[string]) => void }) {
  const nome = (id: string | null) => primeiro(d.pessoas.find((p) => p.pessoa_id === id)?.nome);
  return (
    <li className="cmd-item" data-fora={!i.ativo || undefined}>
      <label className="cmd-visto"><input type="checkbox" checked={i.ativo} onChange={(e) => mudar(i.id, { fora: !e.target.checked })} /><span className="sr-only">Incluir {i.titulo}, {i.edificio}</span></label>
      <IconeTipo tipo={i.tipo} tamanho={28} />
      <div className="min-w-0 flex-1">
        {i.para ? <Link to={i.para} className="cmd-item-t">{i.titulo}</Link> : <b className="cmd-item-t">{i.titulo}</b>}
        <p className="cmd-sub">{i.edificio} · {i.quando}</p>
        <div className="cmd-troca">
          {i.op === "dia" || i.op === "atribuir" ? (
            <>
              {i.de ? <s>{nome(i.de)}</s> : <span className="cmd-sub">ninguém</span>}
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              <select aria-label={`Quem faz: ${i.titulo}, ${i.edificio}`} value={i.pessoa ?? ""} onChange={(e) => mudar(i.id, { pessoa: e.target.value || undefined })}>
                {i.pessoa ? null : <option value="">Escolher pessoa…</option>}
                {i.candidatos.map((c) => <option key={c.id} value={c.id}>{c.nome}{c.ok ? "" : ` (${c.porque})`}</option>)}
              </select>
            </>
          ) : (
            <>
              <span>{i.de ? nome(i.de) : "sem pessoa"}</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              <input type="date" aria-label={`Novo dia: ${i.titulo}, ${i.edificio}`} value={i.novoDia ?? ""} min={i.minimo ?? undefined} onChange={(e) => { if (e.target.value) mudar(i.id, { dia: e.target.value }); }} />
            </>
          )}
        </div>
        {i.falha ? <p className="cmd-mau">{i.falha}{i.candidatos.length ? " Pode escolher à mão." : ""}</p> : <p className="cmd-sub">{i.porque}</p>}
        {i.aviso ? <p className="cmd-aviso"><AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />{i.aviso}</p> : null}
      </div>
    </li>
  );
}

function Cargas({ d, itens }: { d: DadosComando; itens: ItemDecisao[] }) {
  const ids = [...new Set(itens.filter((i) => pronto(i) && (i.op === "dia" || i.op === "atribuir")).flatMap((i) => [i.de, i.pessoa]).filter((x): x is string => !!x))].slice(0, 8);
  if (!ids.length) return null;
  const depois = depoisDe(d, itens);
  return (
    <div className="cmd-cargas">
      <p>Carga da semana, antes e depois</p>
      {ids.map((id) => {
        const a = cargaPct(d, id), b = cargaPct(depois, id);
        return (
          <div key={id} className="cmd-carga">
            <span className="truncate">{primeiro(d.pessoas.find((p) => p.pessoa_id === id)?.nome)}</span>
            <span className="cmd-barra" aria-hidden="true"><i style={{ width: `${a}%` }} /><b style={{ width: `${b}%` }} data-alto={b >= 90 || undefined} /></span>
            <em>{a}% → {b}%</em>
          </div>
        );
      })}
    </div>
  );
}

export function CartaoDecisao({ d, dc, esc, setEsc, ap, aberta: inicial = false, aoAprovar, aoDispensar }: {
  d: DadosComando; dc: Decisao; esc: Escolhas; setEsc: MudarEscolhas; ap: Aprovar; aberta?: boolean; aoAprovar?: () => void; aoDispensar?: () => void;
}) {
  const [aberta, setAberta] = useState(inicial), [porque, setPorque] = useState(false);
  const I = ICONE[dc.tipo], p = d.pessoas.find((x) => x.pessoa_id === dc.pessoa_id);
  const bons = dc.itens.filter(pronto), maus = dc.itens.filter((i) => i.ativo && i.falha).length, mexida = dc.itens.some((i) => esc[i.id]);
  const mudar = (id: string, e: Escolhas[string]) => setEsc((x) => ({ ...x, [id]: { ...x[id], ...e } }));
  const n = dc.itens.length || dc.ligacoes.length;
  return (
    <article className="cmd-cartao" data-tom={dc.tom} data-testid={`decisao-${dc.tipo}`} data-pessoa={dc.pessoa_id ?? undefined}>
      <header>
        {p ? <Avatar nome={p.nome} empresa={p.empresa} tamanho={42} /> : <span className="cmd-ic"><I className="h-5 w-5" aria-hidden="true" /></span>}
        <div className="min-w-0 flex-1"><h3>{dc.titulo}</h3><p className="cmd-sub">{dc.resumo}</p></div>
        {aoDispensar ? <button type="button" className="cmd-btn so" title="Pôr de lado" aria-label={`Pôr de lado: ${dc.titulo}`} onClick={aoDispensar}><X className="h-4 w-4" aria-hidden="true" /></button> : null}
      </header>
      {dc.itens.length ? (
        <p className="cmd-estado">
          {bons.length ? <span className="ok"><Check className="h-4 w-4" aria-hidden="true" />{contar(bons.length, "proposta pronta", "propostas prontas")}</span> : null}
          {maus ? <span className="mau">{contar(maus, "precisa", "precisam")} de si</span> : null}
        </p>
      ) : null}
      {aberta && dc.itens.length ? <><ul className="cmd-itens">{dc.itens.map((i) => <LinhaItem key={i.id} d={d} i={i} mudar={mudar} />)}</ul><Cargas d={d} itens={dc.itens} /></> : null}
      {dc.ligacoes.length ? (
        <ul className="cmd-ligacoes">
          {(aberta ? dc.ligacoes : dc.ligacoes.slice(0, 3)).map((l, k) => <li key={`${l.para}-${k}`}><Link to={l.para}><span className="min-w-0"><b>{l.texto}</b>{l.sub ? <small>{l.sub}</small> : null}</span><ArrowRight className="h-4 w-4 flex-none" aria-hidden="true" /></Link></li>)}
        </ul>
      ) : null}
      {porque ? <ul className="cmd-razoes">{dc.porque.map((x) => <li key={x}>{x}</li>)}</ul> : null}
      <footer>
        {dc.itens.length ? (
          <button type="button" className="cmd-btn pri" disabled={!bons.length || ap.ocupado} onClick={() => { void ap.aprovar(dc.titulo, bons).then((r) => { if (r) aoAprovar?.(); }); }}>
            <Check className="h-4 w-4" aria-hidden="true" />{ap.ocupado ? "A aplicar…" : bons.length > 1 ? `Aprovar ${bons.length === dc.itens.length ? "tudo" : bons.length}` : "Aprovar"}
          </button>
        ) : null}
        {dc.itens.length || n > 3 ? (
          <button type="button" className="cmd-btn" aria-expanded={aberta} onClick={() => setAberta(!aberta)}>
            <ChevronDown className="h-4 w-4 cmd-seta" aria-hidden="true" />{aberta ? "Fechar" : dc.itens.length ? "Ver e ajustar" : `Ver ${n}`}
          </button>
        ) : null}
        <button type="button" className="cmd-btn" aria-expanded={porque} onClick={() => setPorque(!porque)}>Porquê?</button>
        {mexida ? <button type="button" className="cmd-btn" onClick={() => setEsc((x) => Object.fromEntries(Object.entries(x).filter(([k]) => !dc.itens.some((i) => i.id === k))))}><RotateCcw className="h-4 w-4" aria-hidden="true" />Repor proposta</button> : null}
        {dc.tipo === "validar" ? null : <Link to={dc.modulo.para} className="cmd-btn so cmd-modulo">{dc.modulo.rotulo}<ExternalLink className="h-3.5 w-3.5" aria-hidden="true" /></Link>}
      </footer>
    </article>
  );
}

export function Feitos({ ap, titulo = "O que já foi feito" }: { ap: Aprovar; titulo?: string }) {
  if (!ap.feitos.length) return null;
  return (
    <section className="cmd-feitos" aria-label={titulo}>
      <h2>{titulo}</h2>
      <ul>{ap.feitos.slice(0, 6).map((x) => (
        <li key={x.em}><Check className="h-4 w-4" aria-hidden="true" /><span>{x.titulo}</span><em>{contar(x.n, "mudança", "mudanças")} · {new Date(x.em).toLocaleTimeString("pt-PT", { hour: "2-digit", minute: "2-digit" })}</em></li>
      ))}</ul>
      <button type="button" className="cmd-btn" disabled={ap.ocupado} onClick={() => void ap.anular()}><RotateCcw className="h-4 w-4" aria-hidden="true" />{ap.ocupado ? "A anular…" : "Anular a última"}</button>
    </section>
  );
}

/** Tudo o que tem proposta, numa só: vê-se, ajusta-se e aprova-se de uma vez. */
export function FolhaSemana({ d, esc, setEsc, ap, dispensados, aoFechar }: { d: DadosComando; esc: Escolhas; setEsc: MudarEscolhas; ap: Aprovar; dispensados: ReadonlySet<string>; aoFechar: () => void }) {
  const plano = useMemo(() => planoSemana(d, esc, dispensados), [d, esc, dispensados]);
  return (
    <Sheet open onOpenChange={(o) => { if (!o) aoFechar(); }}>
      <SheetContent side="right" className="w-full overflow-y-auto p-0 sm:max-w-3xl">
        <div className="bmg-mod cmd-folha">
          <SheetHeader><SheetTitle>Planear a semana</SheetTitle><SheetDescription>Troque quem quiser, tire o que não quiser e aprove de uma vez.</SheetDescription></SheetHeader>
          <CartaoDecisao d={d} dc={plano} esc={esc} setEsc={setEsc} ap={ap} aberta aoAprovar={aoFechar} />
        </div>
      </SheetContent>
    </Sheet>
  );
}

export function ListaDecisoes({ d, ds, esc, setEsc, ap, disp, foco }: { d: DadosComando; ds: Decisao[]; esc: Escolhas; setEsc: MudarEscolhas; ap: Aprovar; disp?: ReturnType<typeof useDispensadas>; /** A pessoa cuja falta abre logo. */ foco?: string | null }) {
  return <>{ds.map((x) => { const f = !!foco && x.tipo === "falta" && x.pessoa_id === foco; return <CartaoDecisao key={`${x.id}${f}`} d={d} dc={x} esc={esc} setEsc={setEsc} ap={ap} aberta={f} aoDispensar={disp ? () => disp.dispensar(x.id) : undefined} />; })}</>;
}
