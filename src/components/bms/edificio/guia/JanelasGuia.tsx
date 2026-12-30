// As janelas do guia do posto: seguir uma situação passo a passo e, para quem pode, mudar cada parte.
import { useRef, useState } from "react";
import { Ban, Pencil, Trash2, TriangleAlert } from "lucide-react";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { JanelaForm } from "../../contratos/JanelaForm";
import { useGravarJanela } from "../../fornecedores/pecasFornecedor";
import { BotaoLigeiro, BotaoSecundario, Campo, Pastilhas, TOM } from "../../pecas";
import { EditorPassos } from "../../passos/EditorPassos";
import { EditarFotos } from "../../passos/Fotos";
import { ListaPassos } from "../../passos/ListaPassos";
import { erroPassos, novoPasso, type FotoBms, type Passo } from "../../passos/regrasPassos";
import { Contacto } from "./Contacto";
import { DIAS_FAIXA, ESCALA, aQuemLigar, comItem, horaValida, lerGuia, linhas, notaDaEscala, novoId, semItem, type ContactoGuia, type DiasFaixa, type EspacoGuia, type FaixaGuia, type Guia, type Instante, type MomentoGuia, type SeccaoGuia, type SituacaoGuia, type TipoSituacao } from "./regrasGuia";

export function JanelaSituacao({ s, guia, t, fechar, aoMudar }: { s: SituacaoGuia; guia: Guia; t: Instante; fechar: () => void; aoMudar?: () => void }) {
  const ligar = aQuemLigar(guia, s.ligar, t), nota = notaDaEscala(guia, s.ligar, t);
  return (
    <JanelaForm semGravar larga titulo={s.titulo} etiqueta={s.tipo === "emergencia" ? "O que fazer" : "Como se faz"} erro={null} aGravar={false} aoSubmeter={fechar} fechar={fechar} voltar={fechar}
      acaoExtra={aoMudar ? <BotaoLigeiro type="button" onClick={aoMudar}><Pencil className="h-4 w-4" aria-hidden="true" />Mudar</BotaoLigeiro> : undefined}>
      {s.aviso ? <Aviso tom="aviso">{s.aviso}</Aviso> : null}
      {s.passos.length ? <ListaPassos passos={s.passos} /> : null}
      {s.nunca ? <p className={cn("flex items-start gap-3 rounded-2xl px-4 py-3 text-base", TOM.alerta)}><Ban className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" /><span className="min-w-0 break-words"><strong>Nunca:</strong> {s.nunca.charAt(0).toLowerCase() + s.nunca.slice(1)}</span></p> : null}
      {ligar.length || nota ? (
        <section aria-label="A quem ligar" className="space-y-3">
          <h3 className="pl-1 text-lg font-semibold">{ligar.length > 1 ? "A quem ligar, por esta ordem" : "A quem ligar"}</h3>
          {nota ? <Aviso tom="aviso">{nota}</Aviso> : null}
          <ol className="space-y-3">{ligar.map(({ contacto, deServico }, i) => <li key={contacto.id} className="rounded-3xl bg-[hsl(var(--cartao-dentro))] p-3"><Contacto c={contacto} forte={i === 0} deServico={deServico} /></li>)}</ol>
        </section>
      ) : null}
      {s.porConfirmar ? <p className="pl-1 text-sm text-muted-foreground"><strong>Por confirmar:</strong> {s.porConfirmar}</p> : null}
    </JanelaForm>
  );
}
const Aviso = ({ tom, children }: { tom: "aviso"; children: string }) => <p className={cn("flex items-start gap-3 rounded-2xl px-4 py-3 text-base", TOM[tom])}><TriangleAlert className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" /><span className="min-w-0 break-words">{children}</span></p>;

const ESPERE = "Espere que a foto acabe de carregar.";
export interface AEditar { seccao: SeccaoGuia; id: string | null; tipo?: TipoSituacao }
interface PropsEditar { pedido: AEditar; guia: Guia; edificioId: string; gravar: (g: Guia) => Promise<unknown>; fechar: () => void; /** Abriu-se a partir de outra janela. */ voltar?: () => void }
const TITULOS: Record<SeccaoGuia, [string, string]> = { contactos: ["Novo contacto", "Mudar o contacto"], situacoes: ["Nova situação", "Mudar a situação"], dia: ["Novo momento do dia", "Mudar o momento"], espacos: ["Novo espaço", "Mudar o espaço"] };
const TIPOS: readonly { id: TipoSituacao; nome: string }[] = [{ id: "emergencia", nome: "Emergência" }, { id: "tarefa", nome: "Tarefa do posto" }];

/** Os campos de todas as partes num só formulário: cada parte mostra os seus. */
interface Form { nome: string; papel: string; telefones: string; nota: string; tipo: TipoSituacao; aviso: string; passos: Passo[]; nunca: string; ligar: string[]; porConfirmar: string; das: string; ate: string }
function formDe({ seccao, id, tipo }: AEditar, g: Guia): Form {
  const f: Form = { nome: "", papel: "", telefones: "", nota: "", tipo: tipo ?? "emergencia", aviso: "", passos: [novoPasso([])], nunca: "", ligar: [], porConfirmar: "", das: "", ate: "" };
  const x = id ? (g[seccao] as (ContactoGuia | SituacaoGuia | MomentoGuia | EspacoGuia)[]).find((y) => y.id === id) : undefined;
  if (!x) return f;
  if (seccao === "contactos") { const c = x as ContactoGuia; return { ...f, nome: c.nome, papel: c.papel, telefones: c.telefones.join("\n"), nota: c.nota ?? "" }; }
  if (seccao === "situacoes") { const s = x as SituacaoGuia; return { ...f, nome: s.titulo, tipo: s.tipo, aviso: s.aviso ?? "", passos: s.passos, nunca: s.nunca ?? "", ligar: s.ligar, porConfirmar: s.porConfirmar ?? "" }; }
  if (seccao === "dia") { const m = x as MomentoGuia; return { ...f, nome: m.titulo, das: m.hora, ate: m.ate ?? "", nota: m.texto ?? "" }; }
  const e = x as EspacoGuia; return { ...f, nome: e.nome, das: e.das ?? "", ate: e.ate ?? "", nota: e.texto ?? "" };
}
function itemDe(s: SeccaoGuia, id: string, f: Form) {
  if (s === "contactos") return { id, nome: f.nome, papel: f.papel, telefones: linhas(f.telefones), nota: f.nota };
  if (s === "situacoes") return { id, tipo: f.tipo, titulo: f.nome, aviso: f.aviso, passos: f.passos, nunca: f.nunca, ligar: f.ligar, porConfirmar: f.porConfirmar };
  if (s === "dia") return { id, hora: f.das, titulo: f.nome, texto: f.nota, ...(f.ate ? { ate: f.ate } : {}) };
  return { id, nome: f.nome, texto: f.nota, ...(f.das && f.ate ? { das: f.das, ate: f.ate } : {}) };
}
function falta(s: SeccaoGuia, f: Form): string | null {
  if (!f.nome.trim()) return s === "contactos" || s === "espacos" ? "Falta o nome." : "Falta o título.";
  if (s === "situacoes") return f.passos.some((p) => p.texto.trim()) ? erroPassos(f.passos) : "Falta escrever os passos.";
  if (s === "dia" && !horaValida(f.das)) return "Falta a hora.";
  if (s === "espacos" && !!f.das !== !!f.ate) return "Falta uma das horas.";
  return null;
}

export function JanelaEditar({ pedido, guia, edificioId, gravar: aoGravar, fechar, voltar }: PropsEditar) {
  const { seccao: s, id } = pedido, [f, setF] = useState(() => formDe(pedido, guia)), { erro, aGravar, gravar } = useGravarJanela(fechar), [tirar, setTirar] = useState(false), aCaminho = useRef(0);
  const por = (k: keyof Form) => ({ id: `guia-${k}`, value: f[k] as string, onChange: (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value }) });
  const quem = [...(guia.escala ? [{ id: ESCALA, nome: `${guia.escala.nome} (conforme a hora)` }] : []), ...guia.contactos.map((c) => ({ id: c.id, nome: c.nome }))];
  return (
    <JanelaForm titulo={TITULOS[s][id ? 1 : 0]} erro={erro} aGravar={aGravar} fechar={fechar} voltar={voltar} larga={s === "situacoes"}
      aoSubmeter={() => gravar(aCaminho.current ? ESPERE : falta(s, f), () => aoGravar(comItem(guia, s, itemDe(s, id ?? novoId(guia, s), f) as never)))}
      acaoExtra={id ? <BotaoLigeiro type="button" className="text-destructive" onClick={() => (tirar ? void gravar(null, () => aoGravar(semItem(guia, s, id))) : setTirar(true))}><Trash2 className="h-4 w-4" aria-hidden="true" />{tirar ? "Tirar mesmo" : "Tirar"}</BotaoLigeiro> : undefined}>
      {s === "situacoes" ? <Pastilhas rotulo="Tipo" valor={f.tipo} opcoes={TIPOS} aoMudar={(tipo) => setF({ ...f, tipo })} /> : null}
      <Campo id="guia-nome" rotulo={s === "contactos" || s === "espacos" ? "Nome" : "Título"}><Input className="h-11" {...por("nome")} maxLength={80} /></Campo>
      {s === "contactos" ? <>
        <Campo id="guia-papel" rotulo="Para quê"><Input className="h-11" {...por("papel")} maxLength={120} placeholder="Assistência dos elevadores" /></Campo>
        <Campo id="guia-telefones" rotulo="Telefones" ajuda="Um por linha."><Textarea {...por("telefones")} rows={2} inputMode="tel" /></Campo>
      </> : null}
      {s === "dia" || s === "espacos" ? <div className="grid grid-cols-2 gap-3">
        <Campo id="guia-das" rotulo={s === "dia" ? "Hora" : "Abre"}><Input className="h-11" type="time" {...por("das")} /></Campo>
        <Campo id="guia-ate" rotulo={s === "dia" ? "Até (se durar)" : "Fecha"}><Input className="h-11" type="time" {...por("ate")} /></Campo>
      </div> : null}
      {s === "situacoes" ? <>
        <Campo id="guia-aviso" rotulo="Antes de tudo" ajuda="O aviso que se lê primeiro, se houver."><Textarea {...por("aviso")} rows={2} maxLength={400} /></Campo>
        <section aria-label="Passos" className="space-y-2"><p className="pl-1 text-sm font-semibold">Passos</p><EditorPassos passos={f.passos} edificioId={edificioId} aoOcupar={(d) => { aCaminho.current += d; }} mudar={(m) => setF((a) => ({ ...a, passos: m(a.passos) }))} /></section>
        <Campo id="guia-nunca" rotulo="O que nunca se faz"><Input className="h-11" {...por("nunca")} maxLength={400} /></Campo>
        <fieldset className="space-y-2"><legend className="pl-1 text-sm font-semibold">A quem ligar, pela ordem em que toca</legend>
          <div className="flex flex-wrap gap-2">{quem.map((q) => { const n = f.ligar.indexOf(q.id); return <button key={q.id} type="button" aria-pressed={n >= 0} onClick={() => setF({ ...f, ligar: n >= 0 ? f.ligar.filter((x) => x !== q.id) : [...f.ligar, q.id] })} className={cn("bms-mola inline-flex min-h-11 items-center gap-2 rounded-full px-4 text-left text-[15px] font-semibold", n >= 0 ? "bg-primary text-primary-foreground" : "bg-muted")}>{n >= 0 ? <span className="tabular-nums">{n + 1}.</span> : null}{q.nome}</button>; })}</div>
        </fieldset>
        <Campo id="guia-porConfirmar" rotulo="Por confirmar"><Input className="h-11" {...por("porConfirmar")} maxLength={300} /></Campo>
      </> : <Campo id="guia-nota" rotulo={s === "espacos" ? "Regras" : "Notas"}><Textarea {...por("nota")} rows={s === "contactos" ? 2 : 4} maxLength={s === "contactos" ? 300 : 600} /></Campo>}
    </JanelaForm>
  );
}

/** As plantas e as fotos que ajudam a encontrar as coisas no edifício. */
export function JanelaPlantas({ guia, edificioId, gravar: aoGravar, fechar }: { guia: Guia; edificioId: string; gravar: (g: Guia) => Promise<unknown>; fechar: () => void }) {
  const [l, setL] = useState<FotoBms[]>(guia.plantas), aCaminho = useRef(0), { erro, aGravar, gravar } = useGravarJanela(fechar);
  return (
    <JanelaForm larga titulo="Plantas e pontos-chave" descricao="Sem códigos, chaves identificadas, caras nem nomes de residentes." erro={erro} aGravar={aGravar} fechar={fechar} aoSubmeter={() => gravar(aCaminho.current ? ESPERE : null, () => aoGravar({ ...guia, plantas: l }))}>
      <EditarFotos id="plantas" fotos={l} edificioId={edificioId} mudar={setL} aoOcupar={(d) => { aCaminho.current += d; }} />
    </JanelaForm>
  );
}

const FAIXA: FaixaGuia = { dias: "todos", das: "08:00", ate: "20:00", ligar: [] };
/** Quem atende a cada hora: o que muda de noite, ao fim de semana e nos feriados. */
export function JanelaEscala({ guia, gravar: aoGravar, fechar }: { guia: Guia; gravar: (g: Guia) => Promise<unknown>; fechar: () => void }) {
  const [nome, setNome] = useState(guia.escala?.nome ?? "Assistência técnica"), [l, setL] = useState<FaixaGuia[]>(() => guia.escala?.faixas ?? [FAIXA]), { erro, aGravar, gravar } = useGravarJanela(fechar);
  const troca = (i: number, x: Partial<FaixaGuia>) => setL(l.map((f, j) => (j === i ? { ...f, ...x } : f)));
  return (
    <JanelaForm larga titulo="Quem atende a cada hora" descricao="Quem está na portaria só vê o contacto certo para a hora em que abre o guia." erro={erro} aGravar={aGravar} fechar={fechar}
      aoSubmeter={() => gravar(l.some((f) => !horaValida(f.das) || !horaValida(f.ate)) ? "Há uma hora por preencher." : l.some((f) => !f.ligar.length && !f.nota?.trim()) ? "Em cada hora, escolha quem atende ou escreva o que fazer." : null, () => aoGravar(lerGuia({ ...guia, escala: l.length ? { nome, faixas: l } : null })!))}>
      <Campo id="escala-nome" rotulo="Quem é"><Input className="h-11" id="escala-nome" value={nome} maxLength={60} onChange={(e) => setNome(e.target.value)} /></Campo>
      {l.map((f, i) => (
        <fieldset key={i} className="space-y-3 rounded-3xl bg-[hsl(var(--cartao-dentro))] p-4">
          <legend className="sr-only">Horário {i + 1}</legend>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-[1.4fr_1fr_1fr]">
            <Campo id={`dias-${i}`} rotulo="Dias" className="col-span-2 sm:col-span-1"><NativeSelect id={`dias-${i}`} value={f.dias} onValueChange={(v) => troca(i, { dias: v as DiasFaixa })} options={DIAS_FAIXA.map((d) => ({ value: d.id, label: d.nome }))} className="h-11" /></Campo>
            <Campo id={`das-${i}`} rotulo="Das"><Input className="h-11" id={`das-${i}`} type="time" value={f.das} onChange={(e) => troca(i, { das: e.target.value })} /></Campo>
            <Campo id={`ate-${i}`} rotulo="Às"><Input className="h-11" id={`ate-${i}`} type="time" value={f.ate === "24:00" ? "00:00" : f.ate} onChange={(e) => troca(i, { ate: e.target.value })} /></Campo>
          </div>
          <div role="group" aria-label={`Quem atende no horário ${i + 1}`} className="flex flex-wrap gap-2">{guia.contactos.map((c) => { const sim = f.ligar.includes(c.id); return <button key={c.id} type="button" aria-pressed={sim} onClick={() => troca(i, { ligar: sim ? f.ligar.filter((x) => x !== c.id) : [...f.ligar, c.id] })} className={cn("bms-mola min-h-11 rounded-full px-4 text-[15px] font-semibold", sim ? "bg-primary text-primary-foreground" : "bg-muted")}>{c.nome}</button>; })}</div>
          <Campo id={`nota-${i}`} rotulo="O que fazer nesta hora"><Input className="h-11" id={`nota-${i}`} value={f.nota ?? ""} maxLength={300} onChange={(e) => troca(i, { nota: e.target.value })} /></Campo>
          <BotaoLigeiro type="button" onClick={() => setL(l.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" aria-hidden="true" />Tirar este horário</BotaoLigeiro>
        </fieldset>
      ))}
      <BotaoSecundario type="button" onClick={() => setL([...l, FAIXA])}>Juntar um horário</BotaoSecundario>
    </JanelaForm>
  );
}
