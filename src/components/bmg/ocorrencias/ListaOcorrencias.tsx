// BMG-Services (fase 1): a tabela das ocorrências (página Ocorrências e separador da ficha). Cada linha abre a ocorrência; as de
// outras empresas levam o selo «só leitura». Colunas do contrato (secção 3): número/título, edifício, espaço, empresa, tipo,
// prioridade, estado, SLA, registada, responsável, material e extra.
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { LinhaClicavel } from "@/components/frota/pecas";
import { ROTULO_TIPO_OCORRENCIA, type OcorrenciaResumo } from "@/hooks/bmg/tipos";
import { ChipEmpresa, SeloEstadoOcorrencia, SeloPrioridade, SeloSoLeitura, Tabela, Vazio, fDataHora, fEur } from "../pecas";
import { AnelSla } from "./AnelSla";
import { soLeitura } from "./regras";
import { TriangleAlert } from "lucide-react";

export function ListaOcorrencias({ itens, comEdificio = true, aoAbrir, vazio }: {
  itens: readonly OcorrenciaResumo[];
  comEdificio?: boolean;
  aoAbrir: (id: string) => void;
  vazio?: [string, string];
}) {
  if (!itens.length) {
    return <Vazio titulo={vazio?.[0] ?? "Sem ocorrências"} texto={vazio?.[1] ?? "Nenhuma ocorrência neste filtro."} icone={TriangleAlert} />;
  }
  return (
    <Tabela>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Ocorrência</TableHead>
            {comEdificio ? <TableHead>Edifício</TableHead> : null}
            <TableHead>Empresa</TableHead>
            <TableHead>Prioridade</TableHead>
            <TableHead>Estado</TableHead>
            <TableHead>SLA</TableHead>
            <TableHead>Responsável</TableHead>
            <TableHead>Registada</TableHead>
            <TableHead className="text-right">Material</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {itens.map((o) => (
            <LinhaClicavel key={o.id} aoAbrir={() => aoAbrir(o.id)} rotulo={`Abrir ocorrência ${o.numero ?? ""} ${o.titulo}`}>
              <TableCell className="min-w-[220px]">
                <span className="flex flex-wrap items-center gap-1.5">
                  {o.numero ? <span className="font-mono text-xs text-muted-foreground">{o.numero}</span> : null}
                  <b className="font-semibold">{o.titulo}</b>
                  {soLeitura(o) ? <SeloSoLeitura empresa={o.empresa} /> : null}
                </span>
                <span className="block text-xs text-muted-foreground">
                  {o.espaco_nome ?? "Sem espaço"} · {ROTULO_TIPO_OCORRENCIA[o.tipo] ?? o.tipo}
                  {o.fora_contrato ? ` · extra ${o.orcamento_extra ? fEur(o.orcamento_extra) : "por orçamentar"}` : ""}
                </span>
              </TableCell>
              {comEdificio ? <TableCell>{o.edificio_nome ?? "—"}</TableCell> : null}
              <TableCell><ChipEmpresa nome={o.empresa} /></TableCell>
              <TableCell><SeloPrioridade p={o.prioridade} /></TableCell>
              <TableCell><SeloEstadoOcorrencia e={o.estado} /></TableCell>
              <TableCell><AnelSla o={o} tamanho={26} /></TableCell>
              <TableCell>{o.responsavel_nome ?? "Por atribuir"}</TableCell>
              <TableCell className="whitespace-nowrap text-xs text-muted-foreground">{fDataHora(o.criada_em)}</TableCell>
              <TableCell className="text-right tabular-nums">{o.material_n || "—"}</TableCell>
            </LinhaClicavel>
          ))}
        </TableBody>
      </Table>
    </Tabela>
  );
}
