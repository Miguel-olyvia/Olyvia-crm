// BMG-Services (fase 3): as vistas dos contratos — a tabela (linhasContratos do protótipo), os cartões (cartoesContratos: valor,
// barra do ciclo, SLA, início, renovação, atualização), «Renovações a tratar» e os prazos sem valores (o que o gestor FM vê dos
// contratos das outras empresas: renovação, denúncia e fim, nunca o valor).
import type { CSSProperties, ReactNode } from "react";
import { Link } from "react-router-dom";
import { ChevronRight, Clock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { Contrato, PrazoContrato, RenovacaoATratar } from "@/hooks/bmg/tiposF3";
import { ChipEmpresa, Selo, Tabela, fData, fEur } from "../pecas";
import {
  ROTULO_ESTADO_CONTRATO, ROTULO_PERIODICIDADE, TOM_ESTADO_CONTRATO, decorridoCiclo, fAtualizacao, fPct, fSla, relDias, renovacaoProxima,
} from "./regrasContratos";

export const COLUNAS_CONTRATOS = [
  "Edifício", "Empresa", "Serviço", "Valor mensal", "Periodicidade", "SLA (urgente / normal)", "Início", "Renovação", "Atualização", "Estado",
] as const;

const ligacao = "font-medium text-primary underline-offset-2 hover:underline";

export const SeloContrato = ({ c }: { c: Pick<Contrato, "estado_vista"> }) => (
  <Selo tom={TOM_ESTADO_CONTRATO[c.estado_vista] ?? "neutral"}>{ROTULO_ESTADO_CONTRATO[c.estado_vista] ?? c.estado_vista}</Selo>
);

function Renovacao({ c }: { c: Pick<Contrato, "renovacao" | "dias_para_renovacao" | "estado"> }) {
  const quente = c.estado === "ativo" && renovacaoProxima(c.dias_para_renovacao);
  return (
    <>
      {fData(c.renovacao)}
      {c.estado === "ativo" || c.estado === "proposta"
        ? <span className={quente ? "block text-xs font-medium text-amber-700 dark:text-warning" : "block text-xs text-muted-foreground"}>{relDias(c.dias_para_renovacao)}</span>
        : null}
    </>
  );
}

const BotaoAbrir = ({ c, aoAbrir }: { c: Pick<Contrato, "numero" | "id">; aoAbrir: (id: string) => void }) => (
  <Button type="button" size="sm" variant="ghost" className="gap-1" onClick={() => aoAbrir(c.id)} aria-label={`Abrir o contrato ${c.numero}`}>
    Abrir<ChevronRight className="h-4 w-4" aria-hidden="true" />
  </Button>
);

export function TabelaContratos({ contratos, aoAbrir }: { contratos: readonly Contrato[]; aoAbrir: (id: string) => void }) {
  return (
    <Tabela>
      <Table aria-label="Contratos (avenças)">
        <TableHeader>
          <TableRow>
            {COLUNAS_CONTRATOS.map((c) => <TableHead key={c} className={c === "Valor mensal" ? "text-right" : undefined}>{c}</TableHead>)}
            <TableHead><span className="sr-only">Ações</span></TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {contratos.map((c, i) => (
            <TableRow key={c.id} data-testid="bmg-linha-contrato" className="bmg-cascata" style={{ "--i": Math.min(i, 12) } as CSSProperties}>
              <TableCell className="min-w-[180px]">
                <Link to={`/edificios/${c.edificio_id}`} className={ligacao}>{c.edificio_nome ?? "—"}</Link>
                <span className="block font-mono text-xs text-muted-foreground">{c.numero}</span>
              </TableCell>
              <TableCell><ChipEmpresa nome={c.empresa} /></TableCell>
              <TableCell>{c.servico_nome}</TableCell>
              <TableCell className="whitespace-nowrap text-right font-semibold tabular-nums">{fEur(c.valor_mensal)}</TableCell>
              <TableCell>{ROTULO_PERIODICIDADE[c.periodicidade] ?? c.periodicidade}</TableCell>
              <TableCell className="whitespace-nowrap">{fSla(c)}</TableCell>
              <TableCell className="whitespace-nowrap">{fData(c.inicio)}</TableCell>
              <TableCell className="whitespace-nowrap"><Renovacao c={c} /></TableCell>
              <TableCell className="whitespace-nowrap">{fAtualizacao(c)}</TableCell>
              <TableCell><SeloContrato c={c} /></TableCell>
              <TableCell className="text-right"><BotaoAbrir c={c} aoAbrir={aoAbrir} /></TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Tabela>
  );
}

function Dl({ itens }: { itens: readonly [string, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
      {itens.map(([t, d]) => <div key={t} className="min-w-0"><dt className="text-xs text-muted-foreground">{t}</dt><dd className="break-words">{d}</dd></div>)}
    </dl>
  );
}

/** Os cartões do protótipo (também servem, mais tarde, ao separador Contratos da ficha do edifício). */
export function CartoesContratos({ contratos, aoAbrir, comEdificio = true }: { contratos: readonly Contrato[]; aoAbrir: (id: string) => void; comEdificio?: boolean }) {
  return (
    <div className="grid gap-4 [grid-template-columns:repeat(auto-fill,minmax(min(100%,290px),1fr))]">
      {contratos.map((c, i) => {
        const dec = c.estado === "ativo" || c.estado === "denunciado" ? decorridoCiclo(c) : 0;
        return (
          <article key={c.id} data-testid="bmg-cartao-contrato" className="bmg-cascata flex flex-col gap-3 rounded-2xl border bg-card p-4 shadow-sm"
            style={{ "--i": Math.min(i, 12) } as CSSProperties}>
            <header className="flex flex-wrap items-center gap-2">
              <ChipEmpresa nome={c.empresa} />
              <SeloContrato c={c} />
              <span className="ml-auto"><BotaoAbrir c={c} aoAbrir={aoAbrir} /></span>
            </header>
            <div>
              <h3 className="text-base font-semibold leading-tight">{c.servico_nome}</h3>
              {comEdificio ? <Link to={`/edificios/${c.edificio_id}`} className={`${ligacao} text-sm`}>{c.edificio_nome}</Link> : null}
            </div>
            <p className="flex items-baseline gap-2">
              <strong className="text-xl tabular-nums">{fEur(c.valor_mensal)}</strong>
              <span className="text-sm text-muted-foreground">por mês · {ROTULO_PERIODICIDADE[c.periodicidade] ?? c.periodicidade}</span>
            </p>
            <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
              <i className="block h-full rounded-full bg-[color:var(--bmg-a-t,hsl(var(--primary)))]" style={{ width: `${dec.toFixed(0)}%` }} />
            </div>
            <Dl itens={[
              ["SLA (urgente / normal)", fSla(c)],
              ["Início", fData(c.inicio)],
              ["Renovação", <Renovacao key="r" c={c} />],
              ["Atualização", fAtualizacao(c)],
            ]} />
          </article>
        );
      })}
    </div>
  );
}

export function RenovacoesATratar({ renovacoes, aoAbrir }: { renovacoes: readonly RenovacaoATratar[]; aoAbrir: (id: string) => void }) {
  return (
    <ul className="space-y-2" aria-label="Renovações a tratar">
      {renovacoes.map((r) => (
        <li key={r.id} data-testid="bmg-renovacao" className="flex flex-wrap items-center gap-3 rounded-xl border bg-card px-4 py-3 shadow-sm">
          <Clock className="h-4 w-4 shrink-0 text-amber-700 dark:text-warning" aria-hidden="true" />
          <span className="min-w-0 flex-1 text-sm">
            <strong className="block">{r.edificio_nome ?? "—"} · {r.empresa ?? "—"} · {r.servico_nome}</strong>
            <span className="text-muted-foreground">
              Renova a {fData(r.renovacao)} ({relDias(r.dias)}) · {fEur(r.valor_mensal)}/mês
              {r.atualizacao_pct_prevista != null ? ` · atualização de ${fPct(r.atualizacao_pct_prevista)} = ${fEur(r.valor_atualizado)}/mês` : ""}
              {r.denuncia_ate ? ` · denúncia até ${fData(r.denuncia_ate)}` : ""}
            </span>
          </span>
          <Button type="button" size="sm" variant="outline" onClick={() => aoAbrir(r.id)} aria-label={`Abrir o contrato de ${r.edificio_nome ?? ""} · ${r.servico_nome}`}>Abrir</Button>
        </li>
      ))}
    </ul>
  );
}

export const COLUNAS_PRAZOS = ["Edifício", "Empresa", "Serviço", "Estado", "Renovação", "Denúncia até", "Fim"] as const;

/** Prazos sem valores: só datas, por construção (PrazoContrato não tem valores). */
export function TabelaPrazos({ prazos }: { prazos: readonly PrazoContrato[] }) {
  return (
    <Tabela>
      <Table aria-label="Prazos dos contratos das outras empresas">
        <TableHeader><TableRow>{COLUNAS_PRAZOS.map((c) => <TableHead key={c}>{c}</TableHead>)}</TableRow></TableHeader>
        <TableBody>
          {prazos.map((p) => (
            <TableRow key={p.id} data-testid="bmg-linha-prazo">
              <TableCell><Link to={`/edificios/${p.edificio_id}`} className={ligacao}>{p.edificio_nome ?? "—"}</Link></TableCell>
              <TableCell><ChipEmpresa nome={p.empresa} /></TableCell>
              <TableCell>{p.servico_nome}</TableCell>
              <TableCell><SeloContrato c={p} /></TableCell>
              <TableCell className="whitespace-nowrap"><Renovacao c={{ renovacao: p.renovacao, dias_para_renovacao: p.dias_para_renovacao, estado: p.estado }} /></TableCell>
              <TableCell className="whitespace-nowrap">
                {p.denuncia_ate ? <>{fData(p.denuncia_ate)}<span className="block text-xs text-muted-foreground">{relDias(p.dias_para_denuncia)}</span></> : "—"}
              </TableCell>
              <TableCell className="whitespace-nowrap">{fData(p.fim_em)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Tabela>
  );
}
