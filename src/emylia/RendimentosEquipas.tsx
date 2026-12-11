// 11/12 (análise da gestora de obra ao plano da 1048: «propor um levantamento com os Supervisores do rendimento médio atual das equipas,
// tarefa a tarefa»; «o rendimento depende de quem executa»). O ecrã do levantamento: os supervisores dizem o rendimento da empresa e, se
// quiserem, o de cada técnico ou equipa. O plano gerado usa-os (rendimentos.ts); sem valor, fica o da gestora, a confirmar.
// Abre em /tecnicos (botão «Rendimentos das equipas», ou ?rendimentos=1).
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { Check, Gauge, Plus, Trash2 } from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { TECS } from "./motor";
import { useEquipasObra } from "./equipa/equipasObra";
import {
  A_CONFIRMAR, ORIGEM_GESTORA, RENDIMENTOS, UNIDADE, ouvirRendimentos, rendimentosGuardados, rendimentosNaBase, textoValor, versaoRendimentos,
  type AlvoRendimento, type DefRendimento, type ValorRendimento,
} from "./rendimentos";
import { gravarRendimentos, relerRendimentos, type MudancaRendimento } from "./real/rendimentosBase";

const nfmt = (n: number) => n.toLocaleString("pt-PT", { maximumFractionDigits: 2 });
/** «1,5» ou «1.5» → 1.5; vazio → null; inválido → NaN. */
const lerNumero = (s: string): number | null => { const t = s.trim().replace(",", "."); return t ? Number(t) : null; };
const chave = (tipo: string, alvo: string) => `${tipo}|${alvo}`;

export function RendimentosEquipas({ aberto, onFechar, soLer = false }: { aberto: boolean; onFechar: () => void; soLer?: boolean }) {
  useSyncExternalStore(ouvirRendimentos, versaoRendimentos, versaoRendimentos);
  const equipas = useEquipasObra().filter((e) => e.ativa && e.membros.length);
  const guardados = rendimentosGuardados();
  const porChave = useMemo(() => new Map(guardados.map((x) => [chave(x.tipo, x.alvo), x])), [guardados.map((x) => chave(x.tipo, x.alvo) + x.valor).join(";")]); // eslint-disable-line react-hooks/exhaustive-deps
  // o que se escreveu e ainda não se gravou (texto, como está no campo)
  const [rascunho, setRascunho] = useState<Record<string, string>>({});
  // as linhas por pessoa ou equipa acrescentadas agora (ainda sem valor gravado)
  const [novas, setNovas] = useState<Record<string, AlvoRendimento[]>>({});
  const [estado, setEstado] = useState<{ k: "livre" } | { k: "a-gravar" } | { k: "gravado" } | { k: "erro"; t: string }>({ k: "livre" });
  useEffect(() => { if (aberto) void relerRendimentos(); }, [aberto]);

  const nomeDoAlvo = (a: AlvoRendimento): string => {
    if (a === "empresa") return "Empresa";
    if (a.startsWith("tec:")) return TECS.find((x) => x.id === a.slice(4))?.n ?? a.slice(4);
    return `Equipa ${equipas.find((e) => e.id === a.slice(7))?.nome ?? a.slice(7)}`;
  };
  const texto = (tipo: string, alvo: string): string => {
    const k = chave(tipo, alvo);
    if (k in rascunho) return rascunho[k];
    const g = porChave.get(k);
    return g ? String(g.valor).replace(".", ",") : "";
  };
  const mudar = (tipo: string, alvo: string, v: string) => { setRascunho((r) => ({ ...r, [chave(tipo, alvo)]: v })); setEstado({ k: "livre" }); };

  const mudancas = (): { L: MudancaRendimento[]; erro: string | null } => {
    const L: MudancaRendimento[] = [];
    for (const [k, v] of Object.entries(rascunho)) {
      const [tipo, alvo] = k.split("|") as [ValorRendimento["tipo"], AlvoRendimento];
      const n = lerNumero(v), antes = porChave.get(k);
      if (n != null && !(n > 0 && n < 1000)) return { L: [], erro: `«${v}» não é um rendimento válido (um número maior que 0).` };
      if (n == null ? !antes : antes && antes.valor === n && antes.confirmado) continue;
      L.push({ tipo, alvo, valor: n ?? 0, origem: "supervisor", confirmado: true });
    }
    return { L, erro: null };
  };
  const { L: porGravar, erro: erroNumero } = mudancas();

  const gravar = async () => {
    if (erroNumero) { setEstado({ k: "erro", t: erroNumero }); return; }
    if (!porGravar.length) return;
    setEstado({ k: "a-gravar" });
    const r = await gravarRendimentos(porGravar);
    if ("erro" in r) setEstado({ k: "erro", t: r.erro }); else { setRascunho({}); setNovas({}); setEstado({ k: "gravado" }); }
  };

  const fechar = () => { setRascunho({}); setNovas({}); setEstado({ k: "livre" }); onFechar(); };

  return (
    <Sheet open={aberto} onOpenChange={(o) => { if (!o) fechar(); }}>
      <SheetContent side="right" className="flex w-full flex-col gap-0 p-0 sm:max-w-2xl" onOpenAutoFocus={(e) => e.preventDefault()}>
        <div className="border-b border-border px-4 pb-3 pt-5 sm:px-6">
          <SheetTitle className="flex items-center gap-2 pr-8 text-xl"><Gauge className="h-5 w-5 shrink-0 text-primary" aria-hidden="true" />Rendimentos das equipas</SheetTitle>
          <SheetDescription className="mt-1 text-[15px]">
            O plano da obra calcula as horas pela medida da divisão e pelo rendimento de quem faz. Diga o rendimento médio de hoje da empresa e,
            se quiser, o de cada técnico ou equipa. Sem valor, o plano usa o da gestora de obra ({ORIGEM_GESTORA}), {A_CONFIRMAR}.
          </SheetDescription>
          {!rendimentosNaBase() && <p className="mt-2 text-sm text-muted-foreground">Os valores ainda não vieram da base: o que gravar fica nesta sessão até a base estar pronta.</p>}
        </div>
        <ul className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-4 sm:px-6">
          {RENDIMENTOS.map((def) => (
            <CartaoRendimento key={def.tipo} def={def} soLer={soLer} texto={texto} mudar={mudar} porChave={porChave} nomeDoAlvo={nomeDoAlvo}
              alvosExtra={novas[def.tipo] ?? []} juntar={(a) => setNovas((n) => ({ ...n, [def.tipo]: [...(n[def.tipo] ?? []), a] }))}
              opcoes={[...equipas.map((e) => ({ alvo: `equipa:${e.id}` as AlvoRendimento, n: `Equipa ${e.nome}` })), ...TECS.map((x) => ({ alvo: `tec:${x.id}` as AlvoRendimento, n: x.n }))]} />
          ))}
        </ul>
        {!soLer && (
          <div className="flex flex-wrap items-center gap-3 border-t border-border px-4 py-3 sm:px-6">
            <span role="status" aria-live="polite" className="min-w-0 flex-1 text-sm">
              {estado.k === "a-gravar" && <span className="text-muted-foreground">A gravar…</span>}
              {estado.k === "gravado" && <span className="text-success">Gravado. Os planos novos já usam estes valores.</span>}
              {estado.k === "erro" && <span className="text-destructive">{estado.t}</span>}
              {estado.k === "livre" && (erroNumero ? <span className="text-destructive">{erroNumero}</span>
                : porGravar.length ? <span className="text-muted-foreground">{porGravar.length} {porGravar.length === 1 ? "valor por gravar" : "valores por gravar"}</span> : null)}
            </span>
            <button type="button" onClick={fechar} className="min-h-11 rounded-lg border border-input bg-card px-4 text-[15px] font-medium hover:bg-muted">Fechar</button>
            <button type="button" onClick={() => void gravar()} disabled={!porGravar.length || estado.k === "a-gravar"}
              className="min-h-11 rounded-lg bg-primary px-4 text-[15px] font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50">Gravar</button>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}

function CartaoRendimento({ def, soLer, texto, mudar, porChave, nomeDoAlvo, alvosExtra, juntar, opcoes }: {
  def: DefRendimento; soLer: boolean; texto: (tipo: string, alvo: string) => string; mudar: (tipo: string, alvo: string, v: string) => void;
  porChave: Map<string, ValorRendimento>; nomeDoAlvo: (a: AlvoRendimento) => string; alvosExtra: AlvoRendimento[]; juntar: (a: AlvoRendimento) => void;
  opcoes: { alvo: AlvoRendimento; n: string }[];
}) {
  const emp = porChave.get(chave(def.tipo, "empresa"));
  const pessoas = [...new Set([...[...porChave.values()].filter((x) => x.tipo === def.tipo && x.alvo !== "empresa").map((x) => x.alvo), ...alvosExtra])];
  const livres = opcoes.filter((o) => !pessoas.includes(o.alvo));
  const idBase = `rend-${def.tipo}`;
  return (
    <li className="rounded-xl border border-border bg-card p-3 sm:p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <h3 id={`${idBase}-t`} className="text-[15px] font-semibold">{def.nome}</h3>
          <p className="text-sm text-muted-foreground">{def.pergunta}</p>
        </div>
        {emp?.confirmado
          ? <span className="inline-flex items-center gap-1 rounded-full bg-success/10 px-2 py-0.5 text-xs font-semibold text-success"><Check className="h-3.5 w-3.5" aria-hidden="true" />Confirmado</span>
          : <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">A confirmar</span>}
      </div>
      <LinhaValor id={`${idBase}-empresa`} rotulo="Empresa (média das equipas)" unidade={UNIDADE[def.unidade]} soLer={soLer} valor={texto(def.tipo, "empresa")}
        mudar={(v) => mudar(def.tipo, "empresa", v)} sugestao={emp ? null : def.gestora} />
      <p className="mt-1 text-xs text-muted-foreground">Gestora: {textoValor(def.gestora, def.unidade)} ({def.conta}).</p>
      {pessoas.length > 0 && (
        <div className="mt-3 space-y-2 border-t border-border pt-3">
          {pessoas.map((a) => (
            <LinhaValor key={a} id={`${idBase}-${a}`} rotulo={nomeDoAlvo(a)} unidade={UNIDADE[def.unidade]} soLer={soLer} valor={texto(def.tipo, a)}
              mudar={(v) => mudar(def.tipo, a, v)} tirar={soLer ? undefined : () => mudar(def.tipo, a, "")} />
          ))}
        </div>
      )}
      {!soLer && livres.length > 0 && (
        <label className="mt-3 flex flex-wrap items-center gap-2 text-sm">
          <Plus className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
          <span className="text-muted-foreground">Por pessoa ou equipa:</span>
          <select value="" onChange={(e) => { if (e.target.value) juntar(e.target.value as AlvoRendimento); }}
            className="min-h-11 min-w-0 flex-1 rounded-lg border border-input bg-card px-2 text-[15px] sm:max-w-xs" aria-label={`Juntar um técnico ou uma equipa a ${def.nome}`}>
            <option value="">Escolher…</option>
            {livres.map((o) => <option key={o.alvo} value={o.alvo}>{o.n}</option>)}
          </select>
        </label>
      )}
    </li>
  );
}

function LinhaValor({ id, rotulo, unidade, valor, mudar, soLer, sugestao, tirar }: {
  id: string; rotulo: string; unidade: string; valor: string; mudar: (v: string) => void; soLer: boolean; sugestao?: number | null; tirar?: () => void;
}) {
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2">
      <label htmlFor={id} className="min-w-0 flex-1 basis-40 text-[15px]">{rotulo}</label>
      <span className="flex items-center gap-2">
        <input id={id} inputMode="decimal" value={valor} readOnly={soLer} onChange={(e) => mudar(e.target.value)}
          placeholder={sugestao != null ? nfmt(sugestao) : ""}
          className={cn("min-h-11 w-24 rounded-lg border border-input bg-background px-2 text-right text-[15px] tabular-nums", soLer && "bg-muted")} />
        <span className="w-28 text-sm text-muted-foreground">{unidade}</span>
      </span>
      {sugestao != null && !valor && !soLer && (
        <button type="button" onClick={() => mudar(String(sugestao).replace(".", ","))} className="min-h-11 rounded-lg border border-input px-3 text-sm hover:bg-muted">
          Confirmar {nfmt(sugestao)}
        </button>
      )}
      {tirar && (
        <button type="button" onClick={tirar} aria-label={`Tirar o valor de ${rotulo}`} className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-destructive">
          <Trash2 className="h-4 w-4" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
