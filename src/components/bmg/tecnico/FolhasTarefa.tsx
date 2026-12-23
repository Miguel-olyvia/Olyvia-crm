// BMG-Services (18/12): as folhas (Sheet do fundo, como no Hoje do técnico de obra) das ações da área do técnico:
//  - «Feita» de uma limpeza (nota e fotografias opcionais) e de uma revisão/inspeção (resultado OK/Anomalia com título, nota,
//    fotografias e, na inspeção, a validade nova);
//  - «Concluir» uma ocorrência (nota, fotografias e o material usado, com as peças da ficha da ocorrência) ou guardar sem concluir;
//  - «Anular» um registo feito (com motivo).
// Ao gravar, a folha fecha logo e o cartão muda (otimista); se o servidor recusar, o cartão volta atrás e o toast diz porquê.
import { useId, useState, type ReactNode } from "react";
import { AlertTriangle, Check, CheckCircle2, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import {
  useAnularTarefaTecnico, useEstadoOcorrenciaTecnico, useLimpezaFeitaTecnico, useManutencaoFeitaTecnico, useNotaOcorrenciaTecnico,
} from "@/hooks/bmg/useAreaTecnico";
import { useOcorrencia } from "@/hooks/bmg/useOcorrencias";
import type { PessoaAreaTecnico, TarefaTecnico } from "@/hooks/bmg/tiposAreaTecnico";
import { MaterialOcorrencia } from "../ocorrencias/MaterialOcorrencia";
import { JuntarFotos } from "./JuntarFotos";
import { ROTULO_TIPO_TAREFA } from "./regrasAreaTecnico";
import { CampoTempoReal, erroTempoReal, tempoInicial } from "./TempoDaTarefa";

const RAPIDAS: Record<string, string[]> = {
  limpeza: ["Tudo limpo.", "Faltam consumíveis.", "Lixo recolhido."],
  revisao: ["Sem anomalias.", "Equipamento a funcionar."],
  inspecao: ["Inspeção sem reservas.", "Certificado afixado."],
  ocorrencia: ["Reparado.", "Peça substituída.", "Precisa de nova visita."],
};

export function Folha({ aberta, aoFechar, titulo, descricao, children }: { aberta: boolean; aoFechar: () => void; titulo: ReactNode; descricao?: ReactNode; children: ReactNode }) {
  return (
    <Sheet open={aberta} onOpenChange={(o) => { if (!o) aoFechar(); }}>
      <SheetContent side="bottom" className="mx-auto flex max-h-[92dvh] w-full flex-col gap-0 rounded-t-3xl p-0 sm:max-w-xl" onOpenAutoFocus={(e) => e.preventDefault()}>
        <div className="mx-auto mt-2 h-1.5 w-10 shrink-0 rounded-full bg-muted-foreground/30" aria-hidden="true" />
        <div className="shrink-0 px-4 pb-2 pt-3">
          <SheetTitle className="text-xl font-semibold tracking-tight">{titulo}</SheetTitle>
          {descricao ? <SheetDescription className="text-[15px] text-muted-foreground">{descricao}</SheetDescription> : <SheetDescription className="sr-only">Registo da tarefa</SheetDescription>}
        </div>
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-2">{children}</div>
      </SheetContent>
    </Sheet>
  );
}

function Nota({ tipo, valor, aoMudar, rotulo = "Nota", placeholder }: { tipo: string; valor: string; aoMudar: (v: string) => void; rotulo?: string; placeholder?: string }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="text-sm font-medium text-muted-foreground">{rotulo} <span className="font-normal">(opcional)</span></label>
      <div className="mt-1.5 flex flex-wrap gap-1.5">
        {(RAPIDAS[tipo] ?? []).map((r) => (
          <button key={r} type="button" onClick={() => aoMudar((valor.trim() ? valor.trim() + " " : "") + r)}
            className="min-h-11 rounded-full border border-transparent bg-botao-suave px-3 text-sm hover:bg-botao-suave-hover">{r}</button>
        ))}
      </div>
      <Textarea id={id} value={valor} onChange={(e) => aoMudar(e.target.value)} rows={3} maxLength={2000} placeholder={placeholder ?? "O que fez, o que encontrou."}
        className="mt-2 rounded-xl text-[15px]" />
    </div>
  );
}

/** O tempo real na folha: abre com o que a app contou e só vai para o servidor se a pessoa o corrigir. */
function useTempoReal(t: TarefaTecnico) {
  const [valor, setValor] = useState(() => tempoInicial(t));
  const [mudou, setMudou] = useState(false);
  return { valor, aoMudar: (m: number | null) => { setValor(m); setMudou(true); }, erro: mudou ? erroTempoReal(valor) : undefined, corrigido: mudou ? valor : null };
}

const descricaoDe = (t: TarefaTecnico) => [t.edificio_nome, t.espaco].filter(Boolean).join(" · ") || undefined;

/* ------------------------------------------------------------------ Feita: limpeza, revisão, inspeção ------------------------------------------------------------------ */

export function FolhaFeita({ t, dia, pessoa, aoFechar }: { t: TarefaTecnico; dia: string; pessoa: PessoaAreaTecnico; aoFechar: () => void }) {
  const limpeza = useLimpezaFeitaTecnico();
  const manut = useManutencaoFeitaTecnico();
  const ehManut = t.tipo === "revisao" || t.tipo === "inspecao";
  const [nota, setNota] = useState("");
  const [fotos, setFotos] = useState<File[]>([]);
  const [resultado, setResultado] = useState<"ok" | "anomalia">("ok");
  const [anomalia, setAnomalia] = useState("");
  const [validade, setValidade] = useState("");
  const [erro, setErro] = useState("");
  const [erroVal, setErroVal] = useState("");
  const tempo = useTempoReal(t);
  const idAnom = useId(), idVal = useId();

  const gravar = () => {
    if (ehManut && resultado === "anomalia" && !anomalia.trim()) { setErro("Diga numa frase qual é a anomalia."); return; }
    if (t.tipo === "inspecao" && validade && validade <= dia) { setErroVal("A nova validade tem de ser depois do dia da inspeção."); return; }
    if (tempo.erro) return;
    setErro(""); setErroVal("");
    if (ehManut) manut.mutate({ tarefa: t, dia, pessoa, resultado, anomaliaTitulo: anomalia, nota, validade: validade || null, ficheiros: fotos, tempoMin: tempo.corrigido });
    else limpeza.mutate({ tarefa: t, dia, pessoa, nota, ficheiros: fotos, tempoMin: tempo.corrigido });
    aoFechar();
  };

  return (
    <Folha aberta aoFechar={aoFechar} titulo={<>{ROTULO_TIPO_TAREFA[t.tipo]} feita · {t.titulo}</>} descricao={descricaoDe(t)}>
      {ehManut && (
        <fieldset>
          <legend className="text-sm font-medium text-muted-foreground">Resultado</legend>
          <div role="radiogroup" aria-label="Resultado" className="mt-1.5 grid grid-cols-2 gap-2">
            {([["ok", "Tudo OK", CheckCircle2], ["anomalia", "Anomalia", AlertTriangle]] as const).map(([v, r, I]) => (
              <button key={v} type="button" role="radio" aria-checked={resultado === v} onClick={() => setResultado(v)}
                className={cn("flex min-h-12 items-center justify-center gap-2 rounded-xl border-2 px-3 text-[15px] font-semibold transition-colors",
                  resultado === v
                    ? v === "ok" ? "border-success bg-success/10 text-success" : "border-amber-500 bg-amber-50 text-amber-900 dark:bg-amber-500/10 dark:text-amber-200"
                    : "border-input bg-card text-muted-foreground hover:border-foreground/30")}>
                <I className="h-4 w-4" aria-hidden="true" />{r}
              </button>
            ))}
          </div>
          {resultado === "anomalia" && (
            <div className="mt-3 rounded-xl border border-amber-300 bg-amber-50/70 p-3 dark:border-amber-500/40 dark:bg-amber-500/10">
              <label htmlFor={idAnom} className="text-sm font-medium">Qual é a anomalia?</label>
              <Input id={idAnom} value={anomalia} onChange={(e) => setAnomalia(e.target.value)} maxLength={200} placeholder="Ex.: porta do elevador não fecha"
                aria-invalid={!!erro} aria-describedby={erro ? `${idAnom}-e` : undefined} className="mt-1.5 min-h-11 rounded-xl text-[15px]" />
              <p className="mt-1.5 text-sm text-muted-foreground">Abre uma ocorrência para a equipa tratar.</p>
              {erro ? <p id={`${idAnom}-e`} role="alert" className="mt-1 text-sm font-medium text-destructive">{erro}</p> : null}
            </div>
          )}
        </fieldset>
      )}
      {t.tipo === "inspecao" && (
        <div>
          <label htmlFor={idVal} className="text-sm font-medium text-muted-foreground">Nova validade <span className="font-normal">(opcional, do certificado)</span></label>
          <Input id={idVal} type="date" value={validade} onChange={(e) => setValidade(e.target.value)} aria-invalid={!!erroVal} className="mt-1.5 min-h-11 w-full rounded-xl text-[15px] sm:w-56" />
          {erroVal ? <p role="alert" className="mt-1 text-sm font-medium text-destructive">{erroVal}</p> : null}
        </div>
      )}
      <CampoTempoReal t={t} valor={tempo.valor} aoMudar={tempo.aoMudar} erro={tempo.erro} />
      <Nota tipo={t.tipo} valor={nota} aoMudar={setNota} />
      <JuntarFotos titulo={t.titulo} ficheiros={fotos} aoMudar={setFotos} />
      <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
        <Button type="button" variant="ghost" size="lg" className="min-h-12" onClick={aoFechar}>Cancelar</Button>
        <Button type="button" size="lg" className="min-h-12" onClick={gravar}><Check className="mr-2 h-4 w-4" aria-hidden="true" />Marcar como feita</Button>
      </div>
    </Folha>
  );
}

/* ------------------------------------------------------------------ Concluir uma ocorrência ------------------------------------------------------------------ */

export function FolhaConcluirOcorrencia({ t, aoFechar }: { t: TarefaTecnico; aoFechar: () => void }) {
  const estado = useEstadoOcorrenciaTecnico();
  const notaOc = useNotaOcorrenciaTecnico();
  const [nota, setNota] = useState("");
  const [fotos, setFotos] = useState<File[]>([]);
  // o material com as peças da ficha da ocorrência (armazéns da empresa, stock livre, saída OC- no Inventário). Se a leitura não
  // estiver disponível para esta conta, a secção não aparece (o material regista-se na ficha da ocorrência).
  const det = useOcorrencia(t.ref_id);
  const o = det.detalhe?.ocorrencia;
  const tempo = useTempoReal(t);

  return (
    <Folha aberta aoFechar={aoFechar} titulo={<>Concluir · {t.titulo}</>} descricao={descricaoDe(t)}>
      <CampoTempoReal t={t} valor={tempo.valor} aoMudar={tempo.aoMudar} erro={tempo.erro} />
      <Nota tipo="ocorrencia" valor={nota} aoMudar={setNota} rotulo="O que foi feito" placeholder="Ex.: substituí o disjuntor do quadro do piso 2." />
      <JuntarFotos titulo={t.titulo} ficheiros={fotos} aoMudar={setFotos} />
      {o ? (
        <section aria-label="Material usado" className="space-y-2">
          <p className="text-sm font-medium text-muted-foreground">Material usado</p>
          <MaterialOcorrencia o={o} material={det.detalhe?.material ?? []} verCustos={false} />
        </section>
      ) : null}
      <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
        <Button type="button" variant="outline" size="lg" className="min-h-12" disabled={!nota.trim() && !fotos.length}
          onClick={() => { notaOc.mutate({ tarefa: t, nota, ficheiros: fotos }); aoFechar(); }}>Guardar sem concluir</Button>
        <Button type="button" size="lg" className="min-h-12"
          onClick={() => { if (tempo.erro) return; estado.mutate({ tarefa: t, estado: "resolvida", nota, ficheiros: fotos, tempoMin: tempo.corrigido }); aoFechar(); }}>
          <Check className="mr-2 h-4 w-4" aria-hidden="true" />Concluir a ocorrência
        </Button>
      </div>
    </Folha>
  );
}

/* ------------------------------------------------------------------ Anular ------------------------------------------------------------------ */

export function FolhaAnular({ t, aoFechar }: { t: TarefaTecnico; aoFechar: () => void }) {
  const anular = useAnularTarefaTecnico();
  const [motivo, setMotivo] = useState("");
  const id = useId();
  return (
    <Folha aberta aoFechar={aoFechar} titulo={<>Anular · {t.titulo}</>} descricao="O registo fica no histórico, riscado, e a tarefa volta a estar por fazer.">
      <div>
        <label htmlFor={id} className="text-sm font-medium">Porque anula?</label>
        <Textarea id={id} value={motivo} onChange={(e) => setMotivo(e.target.value)} rows={2} maxLength={500} placeholder="Ex.: marquei a tarefa errada."
          className="mt-1.5 rounded-xl text-[15px]" />
      </div>
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button type="button" variant="ghost" size="lg" className="min-h-12" onClick={aoFechar}>Cancelar</Button>
        <Button type="button" variant="destructive" size="lg" className="min-h-12" disabled={!motivo.trim()}
          onClick={() => { anular.mutate({ tarefa: t, motivo }); aoFechar(); }}>
          <Undo2 className="mr-2 h-4 w-4" aria-hidden="true" />Anular o registo
        </Button>
      </div>
    </Folha>
  );
}
