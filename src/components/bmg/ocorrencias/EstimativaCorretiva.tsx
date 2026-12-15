// BMG-Services (fase 1): o fluxo da corretiva na ficha da ocorrência: estimativa de custo → aprovação do cliente → execução.
// Mostra os passos, a última estimativa e as versões anteriores; deixa criar/alterar o rascunho e enviá-lo ao cliente
// (bmg_guardar_estimativa) e registar a decisão do cliente (bmg_aprovar_estimativa). Os botões dizem porque não podem (regras.ts);
// o servidor volta a verificar (BMG010–BMG013).
import { useId, useState, type FormEvent } from "react";
import { Check, CircleCheck, Send, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Campo } from "@/components/frota/campos";
import { cn } from "@/lib/utils";
import { useAprovarEstimativa, useGuardarEstimativa } from "@/hooks/bmg/useOcorrencias";
import { ROTULO_ESTADO_ESTIMATIVA, type EstadoEstimativa, type Estimativa, type OcorrenciaResumo } from "@/hooks/bmg/tipos";
import { Selo, fDataHora, fEur } from "../pecas";
import { PASSOS_CORRETIVA, passoCorretiva, podeDecidirEstimativa, podeEstimar, type Porta } from "./regras";

const TOM: Record<EstadoEstimativa, "neutral" | "info" | "ok" | "bad"> = { rascunho: "neutral", enviada: "info", aprovada: "ok", recusada: "bad", substituida: "neutral" };

/** Um botão que, sem poder, fica desativado (aria-disabled, focável) e diz porquê. */
export function BotaoPorta({ porta, aoClicar, children, variant = "outline", icone: I, className }: {
  porta: Porta; aoClicar: () => void; children: React.ReactNode; variant?: "outline" | "default" | "destructive" | "ghost"; icone?: typeof Check; className?: string;
}) {
  const id = useId();
  return (
    <>
      <Button type="button" size="sm" variant={variant} aria-disabled={!porta.ok || undefined} aria-describedby={!porta.ok ? id : undefined}
        title={!porta.ok ? porta.porque : undefined}
        className={cn("gap-1.5", !porta.ok && "cursor-not-allowed opacity-50 hover:shadow-none", className)}
        onClick={() => { if (porta.ok) aoClicar(); }}>
        {I ? <I className="h-4 w-4" aria-hidden="true" /> : null}{children}
      </Button>
      {!porta.ok ? <span id={id} className="sr-only">{porta.porque}</span> : null}
    </>
  );
}

export function EstimativaCorretiva({ o, estimativas }: { o: OcorrenciaResumo; estimativas: readonly Estimativa[] }) {
  const ultima = estimativas.length ? [...estimativas].sort((a, b) => b.versao - a.versao)[0]! : null;
  const passo = passoCorretiva(o);
  const pEstimar = podeEstimar(o);
  const pDecidir = podeDecidirEstimativa(o);
  const rascunho = ultima?.estado === "rascunho" ? ultima : null;
  const [form, setForm] = useState<{ valor: string; descricao: string } | null>(null);
  const [erro, setErro] = useState("");
  const [nota, setNota] = useState("");
  const guardar = useGuardarEstimativa();
  const aprovar = useAprovarEstimativa();

  const abrirForm = () => {
    setErro("");
    setForm({ valor: rascunho ? String(rascunho.valor) : "", descricao: rascunho?.descricao ?? "" });
  };
  const gravar = async (enviar: boolean, ev?: FormEvent) => {
    ev?.preventDefault();
    if (!form) return;
    const valor = Number(form.valor.replace(",", "."));
    if (!form.valor.trim() || !Number.isFinite(valor) || valor < 0) { setErro("Indique um valor igual ou maior que zero."); return; }
    try {
      await guardar.mutateAsync(rascunho
        ? { id: rascunho.id, valor, descricao: form.descricao.trim() || null, enviar }
        : { ocorrencia_id: o.id, valor, descricao: form.descricao.trim() || null, enviar });
      setForm(null);
    } catch { /* toast */ }
  };
  const decidir = async (aprovada: boolean) => {
    if (!ultima) return;
    try { await aprovar.mutateAsync({ id: ultima.id, aprovada, nota: nota.trim() || null }); setNota(""); } catch { /* toast */ }
  };

  return (
    <div className="space-y-3">
      <ol className="flex flex-wrap gap-1.5" aria-label="Passos da corretiva">
        {PASSOS_CORRETIVA.map((p, i) => (
          <li key={p} aria-current={i === passo ? "step" : undefined}
            className={cn("inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium",
              i < passo ? "border-success/40 bg-success/10 text-green-800 dark:text-success" : i === passo ? "border-primary bg-primary/10 text-primary" : "text-muted-foreground")}>
            {i < passo ? <CircleCheck className="h-3.5 w-3.5" aria-hidden="true" /> : <span aria-hidden="true">{i + 1}.</span>}
            {p}{i < passo ? <span className="sr-only"> (feito)</span> : null}
          </li>
        ))}
      </ol>
      {ultima ? (
        <div className="rounded-md border bg-card p-3 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <b>Estimativa v{ultima.versao}: {fEur(ultima.valor)}</b>
            <Selo tom={TOM[ultima.estado]}>{ROTULO_ESTADO_ESTIMATIVA[ultima.estado]}</Selo>
          </div>
          {ultima.descricao ? <p className="mt-1 whitespace-pre-line text-muted-foreground">{ultima.descricao}</p> : null}
          <p className="mt-1 text-xs text-muted-foreground">
            {ultima.enviada_em ? `Enviada a ${fDataHora(ultima.enviada_em)}` : "Ainda não enviada"}
            {ultima.decidida_em ? ` · decidida a ${fDataHora(ultima.decidida_em)}${ultima.decidida_por_nome ? ` por ${ultima.decidida_por_nome}` : ""}` : ""}
            {ultima.nota_decisao ? ` · «${ultima.nota_decisao}»` : ""}
          </p>
        </div>
      ) : <p className="text-sm text-muted-foreground">Ainda não há estimativa de custo.</p>}

      {form ? (
        <form onSubmit={(e) => gravar(true, e)} noValidate className="grid gap-3 rounded-md border p-3 sm:grid-cols-2">
          <Campo rotulo="Valor da estimativa (€)" erro={erro}>
            {(p) => <Input {...p} inputMode="decimal" autoFocus value={form.valor} onChange={(e) => setForm({ ...form, valor: e.target.value })} />}
          </Campo>
          <Campo rotulo="O que inclui" largo>
            {(p) => <Textarea {...p} rows={2} value={form.descricao} onChange={(e) => setForm({ ...form, descricao: e.target.value })} />}
          </Campo>
          <div className="flex flex-wrap gap-2 sm:col-span-2">
            <Button type="submit" size="sm" className="gap-1.5" disabled={guardar.isPending}><Send className="h-4 w-4" aria-hidden="true" />Enviar ao cliente</Button>
            <Button type="button" size="sm" variant="outline" disabled={guardar.isPending} onClick={() => gravar(false)}>Guardar rascunho</Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setForm(null)}>Cancelar</Button>
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <BotaoPorta porta={pEstimar} aoClicar={abrirForm}>
            {rascunho ? "Alterar e enviar o rascunho" : ultima && ultima.estado !== "substituida" ? "Nova versão da estimativa" : "Criar estimativa"}
          </BotaoPorta>
          {ultima?.estado === "enviada" ? (
            <>
              <BotaoPorta porta={pDecidir} variant="default" icone={Check} aoClicar={() => decidir(true)}>Cliente aprovou</BotaoPorta>
              <BotaoPorta porta={pDecidir} icone={X} aoClicar={() => decidir(false)}>Cliente recusou</BotaoPorta>
            </>
          ) : null}
        </div>
      )}
      {ultima?.estado === "enviada" && pDecidir.ok ? (
        <Campo rotulo="Nota da decisão (opcional)">
          {(p) => <Input {...p} value={nota} onChange={(e) => setNota(e.target.value)} placeholder="Ex.: aprovado por email da administração" />}
        </Campo>
      ) : null}
      {estimativas.length > 1 ? (
        <details className="text-sm">
          <summary className="cursor-pointer text-muted-foreground">Versões anteriores ({estimativas.length - 1})</summary>
          <ul className="mt-2 space-y-1">
            {[...estimativas].sort((a, b) => b.versao - a.versao).slice(1).map((e) => (
              <li key={e.id} className="flex flex-wrap items-center gap-2">v{e.versao} · {fEur(e.valor)} <Selo tom={TOM[e.estado]}>{ROTULO_ESTADO_ESTIMATIVA[e.estado]}</Selo></li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}
