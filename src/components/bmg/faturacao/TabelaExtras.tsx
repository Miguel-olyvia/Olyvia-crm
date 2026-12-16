// BMG-Services (fase 3): a tabela «Extras fora de contrato» da Faturação (bmg_ler_faturacao.extras): as ocorrências fora do contrato
// com orçamento, por faturar (todas) e faturadas nos últimos 90 dias. «Faturado» vem do registo da fatura (data e número); por
// faturar, quem pode editar vê «Faturar extra» (abre o registo da fatura com este extra). O critério de «Por faturar» é o do KPI.
import type { CSSProperties, ReactNode } from "react";
import { Link } from "react-router-dom";
import { ReceiptText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { ExtraFaturacao } from "@/hooks/bmg/tiposF3";
import { ChipEmpresa, Selo, Tabela, VazioIlustrado, fData, fEur } from "../pecas";
import { SeloEstadoOc } from "../ocorrencias/EstadoEmLinha";
import { ehExtraPorFaturar } from "./regrasFaturacao";

export const COLUNAS_EXTRAS = ["Ocorrência", "Edifício", "Empresa", "Estado", "Orçamento", "Faturado"] as const;
const ROTULO = "Extras fora de contrato";

const ligacao = "font-medium text-primary underline-offset-2 hover:underline";

function Corpo({ children, comAcoes }: { children: ReactNode; comAcoes: boolean }) {
  return (
    <Tabela>
      <Table aria-label={ROTULO}>
        <TableHeader>
          <TableRow>
            {COLUNAS_EXTRAS.map((c) => <TableHead key={c} className={c === "Orçamento" ? "text-right" : undefined}>{c}</TableHead>)}
            {comAcoes ? <TableHead><span className="sr-only">Ações</span></TableHead> : null}
          </TableRow>
        </TableHeader>
        <TableBody>{children}</TableBody>
      </Table>
    </Tabela>
  );
}

export function TabelaExtras({ extras, vazio, verOcorrencias, aoFaturar }: {
  extras: readonly ExtraFaturacao[];
  vazio: { titulo: string; texto?: ReactNode };
  /** Liga à ocorrência só a quem vê ocorrências. */
  verOcorrencias: boolean;
  /** «Faturar extra» (só nas linhas com pode_editar). */
  aoFaturar?: (x: ExtraFaturacao) => void;
}) {
  const comAcoes = !!aoFaturar && extras.some((x) => x.pode_editar && ehExtraPorFaturar(x));
  if (!extras.length) {
    return (
      <Corpo comAcoes={false}>
        <TableRow className="hover:bg-transparent">
          <TableCell colSpan={COLUNAS_EXTRAS.length} className="p-0">
            <VazioIlustrado titulo={vazio.titulo} texto={vazio.texto} className="border-0 shadow-none" />
          </TableCell>
        </TableRow>
      </Corpo>
    );
  }
  return (
    <Corpo comAcoes={comAcoes}>
      {extras.map((x, i) => {
        const titulo = <>{x.numero ? <span className="font-mono text-xs text-muted-foreground">{x.numero}</span> : null}<span className="font-semibold">{x.titulo}</span></>;
        const porFaturar = ehExtraPorFaturar(x);
        return (
          <TableRow key={x.ocorrencia_id} data-testid="bmg-linha-extra" className="bmg-cascata" style={{ "--i": Math.min(i, 12) } as CSSProperties}>
            <TableCell className="min-w-[220px]">
              {verOcorrencias
                ? <Link to={`/edificios/ocorrencias?ocorrencia=${encodeURIComponent(x.ocorrencia_id)}`} className={`${ligacao} inline-flex flex-wrap items-center gap-1.5`}>{titulo}</Link>
                : <span className="inline-flex flex-wrap items-center gap-1.5">{titulo}</span>}
            </TableCell>
            <TableCell>{x.edificio_nome ? <Link to={`/edificios/${x.edificio_id}`} className={ligacao}>{x.edificio_nome}</Link> : "—"}</TableCell>
            <TableCell><ChipEmpresa nome={x.empresa} /></TableCell>
            <TableCell><SeloEstadoOc e={x.estado} /></TableCell>
            <TableCell className="whitespace-nowrap text-right tabular-nums">{fEur(x.orcamento)}</TableCell>
            <TableCell className="whitespace-nowrap">
              {porFaturar ? <Selo tom="warn">Por faturar</Selo> : (
                <Selo tom="ok">Faturado {fData(x.faturado_em)}{x.fatura_numero ? ` · ${x.fatura_numero}` : ""}</Selo>
              )}
              {!porFaturar && x.faturado_valor != null && Number(x.faturado_valor) !== Number(x.orcamento)
                ? <span className="block text-xs text-muted-foreground">faturado {fEur(x.faturado_valor)}</span> : null}
            </TableCell>
            {comAcoes ? (
              <TableCell className="text-right">
                {porFaturar && x.pode_editar && aoFaturar ? (
                  <Button type="button" size="sm" variant="outline" className="gap-1.5" onClick={() => aoFaturar(x)} aria-label={`Faturar o extra ${x.numero ?? x.titulo}`}>
                    <ReceiptText className="h-4 w-4" aria-hidden="true" />Faturar extra
                  </Button>
                ) : null}
              </TableCell>
            ) : null}
          </TableRow>
        );
      })}
    </Corpo>
  );
}
