// BMLar Beta (18/12/2026, especificação 20.2): a lista dos pedidos do cliente para juntar ou tirar um equipamento, para a equipa da
// BMG decidir. Só apresentação: recebe os pedidos e devolve as decisões (quem lê e grava é jogo/PedidosEquipamento.tsx).
//  - os pendentes em cima, com «Aceitar» e «Recusar»; recusar pede o motivo num campo por baixo (nunca numa janela do navegador);
//  - os decididos recentes numa lista recolhida;
//  - tocar num pedido mostra o sítio no 3D (quem usa a lista decide como);
//  - sem pedidos pendentes, sem histórico e sem avisos, não ocupa espaço.
import { useEffect, useId, useRef, useState } from "react";
import { ChevronDown, PackageMinus, PackagePlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { resumoDoPedido, type AlteracaoAtivo } from "../jogo/regrasAlteracoes";
import { BotaoPrincipal, Chip } from "../pecas";
import { dataPorExtenso } from "./regrasPlanta";

export interface ListaPedidosProps {
  lista: readonly AlteracaoAtivo[];
  /** O nome de cada ativo, pelo id (para «Tirar Extintor 3»). */
  nomes: Readonly<Record<string, string | undefined>>;
  /** Pedidos que a aplicação não consegue ler (existem, mas não aparecem na lista). */
  ilegiveis?: number;
  /** Só vieram os mais recentes: pode haver pedidos mais antigos. */
  haMais?: boolean;
  /** O pedido que está a ser gravado (os botões ficam parados até acabar). */
  aDecidirId?: string | null;
  aoDecidir: (pedido: AlteracaoAtivo, aceitar: boolean, motivo?: string) => void;
  /** Tocar num pedido: mostrar o sítio dele no 3D. */
  aoMostrar?: (pedido: AlteracaoAtivo) => void;
  /** O pedido que está à vista no 3D. */
  emFocoId?: string | null;
}

const MAX_DECIDIDOS = 12;

export function ListaPedidos({ lista, nomes, ilegiveis = 0, haMais = false, aDecidirId = null, aoDecidir, aoMostrar, emFocoId = null }: ListaPedidosProps) {
  const [aRecusar, setARecusar] = useState<string | null>(null);
  const [motivo, setMotivo] = useState("");
  const [verDecididos, setVerDecididos] = useState(false);
  const campo = useRef<HTMLTextAreaElement>(null);
  const idMotivo = useId(), idDecididos = useId(), idTitulo = useId(), idErroMotivo = useId();
  /** Tentou confirmar a recusa sem motivo: o campo fica marcado e diz-se o que falta. */
  const [semMotivo, setSemMotivo] = useState(false);
  /** Os botões «Recusar», por pedido: «Cancelar» devolve o foco ao do pedido que se estava a recusar. */
  const botoesRecusar = useRef(new Map<string, HTMLButtonElement>());
  const devolverFocoA = useRef<string | null>(null);
  const pendentes = lista.filter((p) => p.estado === "pendente");
  const decididos = lista.filter((p) => p.estado !== "pendente");

  // o pedido que se estava a recusar já foi decidido (por mim ou por outra pessoa): o campo fecha-se
  const aindaPendente = aRecusar != null && pendentes.some((p) => p.id === aRecusar);
  useEffect(() => {
    if (aRecusar != null && !aindaPendente) { setARecusar(null); setMotivo(""); }
  }, [aRecusar, aindaPendente]);
  useEffect(() => {
    if (aRecusar) { campo.current?.focus(); return; }
    // o formulário fechou no «Cancelar»: o botão «Recusar» desse pedido voltou a aparecer e fica com o foco
    const id = devolverFocoA.current;
    devolverFocoA.current = null;
    if (id) botoesRecusar.current.get(id)?.focus();
  }, [aRecusar]);

  if (pendentes.length === 0 && decididos.length === 0 && ilegiveis <= 0) return null;
  const ocupado = aDecidirId != null;
  const nomeDe = (p: AlteracaoAtivo) => resumoDoPedido(p, p.ativoId ? nomes[p.ativoId] ?? null : null);

  return (
    <section aria-labelledby={idTitulo} className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <h3 id={idTitulo} className="text-[11px] font-semibold uppercase tracking-[0.22em] text-foreground">Pedidos de equipamentos</h3>
        {pendentes.length ? <Chip tom="aviso">{pendentes.length === 1 ? "1 por decidir" : `${pendentes.length} por decidir`}</Chip> : null}
      </div>
      {pendentes.length ? (
        <p className="text-sm text-muted-foreground">O cliente pediu estas mudanças. O equipamento só entra ou sai depois de decidir.</p>
      ) : null}

      {pendentes.length ? (
        <ul className="border-t border-border">
          {pendentes.map((p) => {
            const Icone = p.acao === "juntar" ? PackagePlus : PackageMinus;
            const ilegivel = p.acao === "juntar" && !p.juntar;
            const esteARecusar = aRecusar === p.id;
            const esteAGravar = aDecidirId === p.id;
            const texto = (
              <>
                <Icone className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className="block break-words font-semibold">{nomeDe(p)}</span>
                  <span className="block text-xs text-muted-foreground">
                    Pedido a {dataPorExtenso(p.criadoEm) || "data desconhecida"}
                    {p.preVisualizacao ? " · pré-visualização" : ""}
                  </span>
                  {p.nota ? <span className="mt-1 block break-words text-sm">«{p.nota}»</span> : null}
                </span>
              </>
            );
            return (
              <li key={p.id} className={cn("border-b border-border py-2", emFocoId === p.id && "bg-accent/40")}>
                <div className="flex flex-col gap-2 sm:flex-row sm:items-start">
                  {aoMostrar ? (
                    <button
                      type="button"
                      aria-label={`${nomeDe(p)}: ver no 3D`}
                      aria-pressed={emFocoId === p.id}
                      onClick={() => aoMostrar(p)}
                      className="flex min-h-11 min-w-0 flex-1 items-start gap-3 px-1 py-1 text-left text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {texto}
                    </button>
                  ) : (
                    <div className="flex min-h-11 min-w-0 flex-1 items-start gap-3 px-1 py-1 text-sm">{texto}</div>
                  )}
                  {esteARecusar ? null : (
                    <div className="flex shrink-0 flex-wrap gap-2 px-1">
                      {ilegivel ? null : (
                        <Button
                          type="button"
                          className="min-h-11 rounded-none text-xs font-semibold uppercase tracking-[0.14em]"
                          disabled={ocupado}
                          onClick={() => aoDecidir(p, true)}
                        >
                          {esteAGravar ? "A gravar…" : "Aceitar"}
                        </Button>
                      )}
                      <Button
                        ref={(el) => { if (el) botoesRecusar.current.set(p.id, el); else botoesRecusar.current.delete(p.id); }}
                        type="button"
                        variant="outline"
                        className="min-h-11 rounded-none text-xs font-semibold uppercase tracking-[0.14em]"
                        disabled={ocupado}
                        onClick={() => { setARecusar(p.id); setMotivo(""); setSemMotivo(false); }}
                      >
                        Recusar
                      </Button>
                    </div>
                  )}
                </div>
                {ilegivel && !esteARecusar ? (
                  <p className="px-1 pt-1 text-xs text-muted-foreground">Os dados deste pedido não se conseguem ler: só pode ser recusado. Se fizer sentido, crie o equipamento na ficha.</p>
                ) : null}
                {esteARecusar ? (
                  <form
                    noValidate
                    className="space-y-2 px-1 pb-1 pt-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (ocupado) return;
                      if (!motivo.trim()) { setSemMotivo(true); campo.current?.focus(); return; }
                      aoDecidir(p, false, motivo.trim());
                    }}
                  >
                    <label htmlFor={idMotivo} className="block text-[11px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">Motivo da recusa</label>
                    <Textarea
                      ref={campo}
                      id={idMotivo}
                      value={motivo}
                      maxLength={500}
                      rows={2}
                      required
                      aria-invalid={(semMotivo && !motivo.trim()) || undefined}
                      aria-describedby={semMotivo && !motivo.trim() ? idErroMotivo : undefined}
                      placeholder="Porque não se pode fazer esta mudança"
                      onChange={(e) => setMotivo(e.target.value)}
                      className={cn("min-h-[72px] rounded-none", semMotivo && !motivo.trim() && "border-2 border-destructive")}
                    />
                    {semMotivo && !motivo.trim() ? <p id={idErroMotivo} role="alert" className="text-xs font-semibold text-destructive">Escreva o motivo da recusa.</p> : null}
                    <div className="flex flex-wrap gap-2">
                      {/* desligado continua a receber o foco (aria-disabled): sem motivo, diz o que falta em vez de não fazer nada */}
                      <BotaoPrincipal type="submit" seta={false} aria-disabled={!motivo.trim() || ocupado || undefined} className={cn((!motivo.trim() || ocupado) && "opacity-50")}>{esteAGravar ? "A gravar…" : "Confirmar recusa"}</BotaoPrincipal>
                      <Button type="button" variant="ghost" className="min-h-11 rounded-none" disabled={ocupado} onClick={() => { devolverFocoA.current = p.id; setARecusar(null); setMotivo(""); setSemMotivo(false); }}>Cancelar</Button>
                    </div>
                  </form>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}

      {ilegiveis > 0 ? (
        <p role="status" className="text-xs text-muted-foreground">{ilegiveis === 1 ? "Há 1 pedido que não se consegue ler." : `Há ${ilegiveis} pedidos que não se conseguem ler.`}</p>
      ) : null}
      {haMais ? <p className="text-xs text-muted-foreground">Só aparecem os 100 mais recentes.</p> : null}

      {decididos.length ? (
        <div>
          <button
            type="button"
            aria-expanded={verDecididos}
            aria-controls={idDecididos}
            onClick={() => setVerDecididos((v) => !v)}
            className="inline-flex min-h-11 items-center gap-2 text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ChevronDown className={cn("h-4 w-4 motion-safe:transition-transform", verDecididos && "rotate-180")} aria-hidden="true" />
            Decididos recentemente ({decididos.length})
          </button>
          {verDecididos ? (
            <ul id={idDecididos} className="border-t border-border">
              {decididos.slice(0, MAX_DECIDIDOS).map((p) => (
                <li key={p.id} className="flex flex-col gap-1 border-b border-border px-1 py-2 text-sm sm:flex-row sm:items-start sm:justify-between sm:gap-4">
                  <span className="min-w-0">
                    <span className="block break-words font-semibold">{nomeDe(p)}</span>
                    <span className="block text-xs text-muted-foreground">
                      {p.decididoEm && dataPorExtenso(p.decididoEm) ? `Decidido a ${dataPorExtenso(p.decididoEm)}` : `Pedido a ${dataPorExtenso(p.criadoEm) || "data desconhecida"}`}
                    </span>
                    {p.estado === "recusada" && p.motivoRecusa ? <span className="mt-1 block break-words">Motivo: {p.motivoRecusa}</span> : null}
                  </span>
                  <span className="shrink-0"><Chip tom={p.estado === "aceite" ? "ok" : "alerta"}>{p.estado === "aceite" ? "Aceite" : "Recusado"}</Chip></span>
                </li>
              ))}
              {decididos.length > MAX_DECIDIDOS ? <li className="px-1 py-2 text-xs text-muted-foreground">E mais {decididos.length - MAX_DECIDIDOS} antes destes.</li> : null}
            </ul>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
