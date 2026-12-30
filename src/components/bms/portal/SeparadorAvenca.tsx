// Portal do cliente: os contratos com o valor da sua própria avença e a periodicidade, e as rotinas ativas (o quê, onde,
// frequência, hora). Sem custos, margens nem preços por hora (secção 13).
import { useMemo } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { ESTADOS_CONTRATO } from "@/lib/bms/tiposOperacao";
import { Carregando, Chip, ErroLeitura, Etiqueta, Vazio } from "../pecas";
import { descreverAvenca, descreverFrequencia, descreverPeriodo } from "../contratos/regrasContratos";
import { eUnica } from "../percurso/regrasPercurso";
import { nomeServicoPortal, type AtivoPortal, type ContratoPortal, type EdificioPortal, type RotinaPortal } from "./regrasPortal";

interface Leitura<T> {
  data?: T;
  isLoading: boolean;
  error: unknown;
}

/** As rotinas arrumadas por edifício: num contrato grande são mais de cem. */
function porEdificio(l: readonly RotinaPortal[]): [string, RotinaPortal[]][] {
  const m = new Map<string, RotinaPortal[]>();
  for (const r of l) m.set(r.edificio_id, [...(m.get(r.edificio_id) ?? []), r]);
  return [...m];
}
const FOCO = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary";
const TOM = { rascunho: "neutro", por_assinar: "aviso", assinado: "aviso", ativo: "ok", suspenso: "aviso", terminado: "neutro" } as const;

export function SeparadorAvenca({
  contratos, rotinas, edificios, ativos,
}: {
  contratos: Leitura<ContratoPortal[]>;
  rotinas: Leitura<RotinaPortal[]>;
  edificios: Leitura<EdificioPortal[]>;
  ativos: Leitura<AtivoPortal[]>;
}) {
  const nomeEdificio = useMemo(() => new Map((edificios.data ?? []).map((e) => [e.id, e.nome])), [edificios.data]);
  const nomeAtivo = useMemo(() => new Map((ativos.data ?? []).map((a) => [a.id, a.nome])), [ativos.data]);

  if (contratos.isLoading) return <Carregando texto="A carregar os contratos…" />;
  if (contratos.error) return <ErroLeitura erro={contratos.error} />;
  const lista = contratos.data ?? [];
  if (lista.length === 0) return <Vazio titulo="Ainda não há contratos." texto="Quando o contrato com a BMG Services estiver em vigor, aparece aqui com as rotinas." />;

  return (
    <div className="space-y-6">
      {edificios.error || ativos.error ? (
        <p role="alert" className="rounded-2xl bg-[hsl(var(--bms-sol))] text-[hsl(var(--bms-sol-t))] p-3 text-sm">
          Não foi possível ler {edificios.error ? "os edifícios" : "os ativos"}: alguns nomes podem faltar.
        </p>
      ) : null}
      {lista.map((c) => {
        const suas = (rotinas.data ?? []).filter((r) => r.contrato_id === c.id);
        return (
          <article key={c.id} className="rounded-3xl bg-card shadow-cartao" aria-labelledby={`portal-contrato-${c.id}`}>
            <div className="space-y-2 p-5 pb-3">
              <div className="flex flex-wrap items-center gap-2">
                <h2 id={`portal-contrato-${c.id}`} className="break-words text-lg font-semibold">{c.titulo}</h2>
                <Chip tom={TOM[c.estado]}>{ESTADOS_CONTRATO.find((e) => e.id === c.estado)?.nome ?? c.estado}</Chip>
              </div>
              <p className="text-sm text-muted-foreground">{descreverPeriodo(c)}</p>
              <p className="text-[15px] font-semibold">{descreverAvenca(c)}</p>
            </div>
            {eUnica(c.periodicidade_pagamento) ? <p className="px-5 pb-5 text-sm text-muted-foreground">{c.estado === "terminado" ? "Já está feito. Obrigado!" : "Um trabalho com dia marcado. Pode segui-lo no edifício."}</p> : <div className="space-y-2 p-4">
              <Etiqueta>Rotinas ativas</Etiqueta>
              {rotinas.isLoading ? (
                <Carregando texto="A carregar as rotinas…" />
              ) : rotinas.error ? (
                <ErroLeitura erro={rotinas.error} />
              ) : suas.length === 0 ? (
                <p className="text-sm text-muted-foreground">Este contrato ainda não tem rotinas ativas.</p>
              ) : (
                <div className="space-y-2">{porEdificio(suas).map(([edificioId, l]) => (
                <details key={edificioId} open={suas.length <= 6} className="group rounded-3xl bg-[hsl(var(--cartao-dentro))]">
                <summary className={cn("flex min-h-14 cursor-pointer list-none items-center gap-3 rounded-3xl px-5 py-3 [&::-webkit-details-marker]:hidden", FOCO)}>
                  <span className="min-w-0 flex-1"><span className="block break-words font-bold">{nomeEdificio.get(edificioId) ?? "Edifício"}</span><span className="block text-sm text-muted-foreground">{l.length === 1 ? "1 rotina" : `${l.length} rotinas`}</span></span>
                  <ChevronDown className="h-5 w-5 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none group-open:rotate-180" aria-hidden="true" />
                </summary>
                <ul className="space-y-2 px-3 pb-3">
                  {l.map((r) => {
                    const onde = r.ativo_id ? nomeAtivo.get(r.ativo_id) : null;
                    return (
                      <li key={r.id} className="space-y-1 rounded-2xl bg-card px-4 py-3">
                        <p className="flex flex-wrap items-center gap-2">
                          <span className="min-w-0 break-words font-semibold">{r.nome}</span>
                          {nomeServicoPortal(r.servico) ? <Chip>{nomeServicoPortal(r.servico)}</Chip> : null}
                        </p>
                        {onde ? <p className="break-words text-sm text-muted-foreground">{onde}</p> : null}
                        <p className="text-sm">{descreverFrequencia(r)}</p>
                      </li>
                    );
                  })}
                </ul>
                </details>
                ))}</div>
              )}
            </div>}
          </article>
        );
      })}
    </div>
  );
}
