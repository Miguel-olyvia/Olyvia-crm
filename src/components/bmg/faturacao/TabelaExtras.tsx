// BMG-Services (16/12): a tabela «Extras fora de contrato» da Faturação, só leitura. Linhas = as ocorrências que o servidor conta
// em «Extras por faturar» (fora do contrato e com orçamento > 0; regrasFaturacao.ts). Ocorrência e edifício ligam à ficha; empresa
// com o chip; estado com o selo das ocorrências; orçamento do extra (o mesmo valor que a lista e a ficha da ocorrência já mostram
// a quem vê ocorrências); «Faturado» fica «Por faturar» até ao registo da faturação (fase 3).
import type { CSSProperties, ReactNode } from "react";
import { Link } from "react-router-dom";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ROTULO_TIPO_OCORRENCIA, type OcorrenciaResumo } from "@/hooks/bmg/tipos";
import { ChipEmpresa, Selo, Tabela, VazioIlustrado, fDataHora, fEur } from "../pecas";
import { SeloEstadoOc } from "../ocorrencias/EstadoEmLinha";

export const COLUNAS_EXTRAS = ["Ocorrência", "Edifício", "Empresa", "Estado", "Orçamento", "Faturado"] as const;
const ROTULO = "Extras fora de contrato";

const ligacao = "font-medium text-primary underline-offset-2 hover:underline";

function Corpo({ children }: { children: ReactNode }) {
  return (
    <Tabela>
      <Table aria-label={ROTULO}>
        <TableHeader>
          <TableRow>
            {COLUNAS_EXTRAS.map((c) => <TableHead key={c} className={c === "Orçamento" ? "text-right" : undefined}>{c}</TableHead>)}
          </TableRow>
        </TableHeader>
        <TableBody>{children}</TableBody>
      </Table>
    </Tabela>
  );
}

export function TabelaExtras({ extras, vazio }: { extras: readonly OcorrenciaResumo[]; vazio: { titulo: string; texto?: ReactNode } }) {
  if (!extras.length) {
    return (
      <Corpo>
        <TableRow className="hover:bg-transparent">
          <TableCell colSpan={COLUNAS_EXTRAS.length} className="p-0">
            <VazioIlustrado titulo={vazio.titulo} texto={vazio.texto} className="border-0 shadow-none" />
          </TableCell>
        </TableRow>
      </Corpo>
    );
  }
  return (
    <Corpo>
      {extras.map((o, i) => (
        <TableRow key={o.id} data-testid="bmg-linha-extra" className="bmg-cascata" style={{ "--i": Math.min(i, 12) } as CSSProperties}>
          <TableCell className="min-w-[220px]">
            <Link to={`/edificios/ocorrencias?ocorrencia=${encodeURIComponent(o.id)}`} className={`${ligacao} inline-flex flex-wrap items-center gap-1.5`}>
              {o.numero ? <span className="font-mono text-xs text-muted-foreground">{o.numero}</span> : null}
              <span className="font-semibold">{o.titulo}</span>
            </Link>
            <span className="block text-xs text-muted-foreground">
              {[ROTULO_TIPO_OCORRENCIA[o.tipo] ?? o.tipo, fDataHora(o.criada_em)].filter(Boolean).join(" · ")}
            </span>
          </TableCell>
          <TableCell>
            {o.edificio_nome ? <Link to={`/edificios/${o.edificio_id}`} className={ligacao}>{o.edificio_nome}</Link> : "—"}
          </TableCell>
          <TableCell><ChipEmpresa nome={o.empresa} /></TableCell>
          <TableCell><SeloEstadoOc e={o.estado} /></TableCell>
          <TableCell className="whitespace-nowrap text-right tabular-nums">{fEur(o.orcamento_extra)}</TableCell>
          <TableCell><Selo tom="warn">Por faturar</Selo></TableCell>
        </TableRow>
      ))}
    </Corpo>
  );
}
