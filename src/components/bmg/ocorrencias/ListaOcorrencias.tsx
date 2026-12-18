// BMG-Services (fase 1): a tabela das ocorrências, no visual do protótipo (vOcorrencias / vOcorr). Duas formas:
//  - página Ocorrências (comEdificio): ocorrência com espaço · data, ligação ao edifício, chip da empresa, selo de prioridade,
//    estado (em linha com `estadoEmLinha`), selo de SLA, avatar com as iniciais do responsável, origem e o botão de abrir;
//  - separador da ficha do edifício (comEdificio=false): título, espaço, empresa, prioridade, estado, SLA, registada,
//    responsável, material e o botão de abrir.
// As de outras empresas levam o selo «só leitura». A linha abre a ocorrência com o rato; com o teclado, o botão de abrir.
import type { CSSProperties, MouseEvent, ReactNode } from "react";
import { Link } from "react-router-dom";
import { Eye, Pencil, TriangleAlert } from "lucide-react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ROTULO_ORIGEM, ROTULO_TIPO_OCORRENCIA, type OcorrenciaResumo } from "@/hooks/bmg/tipos";
import { Avatar, ChipEmpresa, SeloPrioridade, SeloSla, SeloSoLeitura, Tabela, Vazio, fDataHora, fEur } from "../pecas";
import { EstadoEmLinha, SeloEstadoOc } from "./EstadoEmLinha";
import { soLeitura } from "./regras";
import { SeloEmVerificacao, emVerificacao } from "../validacao/SeloValidacao";

const extra = (o: OcorrenciaResumo) => (o.fora_contrato ? `extra ${o.orcamento_extra ? fEur(o.orcamento_extra) : "por orçamentar"}` : null);

/** Cliques em ligações, botões e seletores dentro da linha não a abrem. */
const deControlo = (e: MouseEvent) => !!(e.target as HTMLElement).closest?.("a,button,select,input,label");

function Responsavel({ o }: { o: OcorrenciaResumo }) {
  if (!o.responsavel_nome) return <span className="text-muted-foreground">Por atribuir</span>;
  return (
    <span className="inline-flex items-center gap-2 whitespace-nowrap">
      <Avatar nome={o.responsavel_nome} empresa={o.empresa} tamanho={28} />
      {o.responsavel_nome}
    </span>
  );
}

function Abrir({ o, aoAbrir }: { o: OcorrenciaResumo; aoAbrir: (id: string) => void }) {
  const ver = soLeitura(o);
  const I = ver ? Eye : Pencil;
  return (
    <button type="button" onClick={() => aoAbrir(o.id)}
      className="inline-grid h-9 w-9 place-items-center rounded-full border border-border bg-card text-foreground transition-colors hover:bg-muted"
      aria-label={`${ver ? "Ver" : "Abrir"} ocorrência ${o.numero ? `${o.numero} ` : ""}${o.titulo}`}>
      <I className="h-4 w-4" aria-hidden="true" />
    </button>
  );
}

function Estado({ o, emLinha }: { o: OcorrenciaResumo; emLinha: boolean }) {
  const estado = emLinha ? <EstadoEmLinha o={o} /> : <SeloEstadoOc e={o.estado} />;
  // 18/12: resolvida pelo técnico e à espera de validação
  return emVerificacao(o) ? <span className="flex flex-wrap items-center gap-1.5">{estado}<SeloEmVerificacao /></span> : estado;
}

export function ListaOcorrencias({ itens, comEdificio = true, aoAbrir, vazio, estadoEmLinha = false }: {
  itens: readonly OcorrenciaResumo[];
  comEdificio?: boolean;
  aoAbrir: (id: string) => void;
  vazio?: [string, string];
  /** Mudar o estado na própria linha (só as passagens permitidas). */
  estadoEmLinha?: boolean;
}) {
  if (!itens.length) {
    return <Vazio titulo={vazio?.[0] ?? "Sem ocorrências"} texto={vazio?.[1] ?? "Nenhuma ocorrência neste filtro."} icone={TriangleAlert} />;
  }
  const linha = (o: OcorrenciaResumo, i: number, celulas: ReactNode) => (
    <TableRow key={o.id} data-testid="bmg-linha-ocorrencia" className="bmg-cascata cursor-pointer" style={{ "--i": Math.min(i, 12) } as CSSProperties}
      onClick={(e) => { if (!deControlo(e)) aoAbrir(o.id); }}>
      {celulas}
    </TableRow>
  );
  const titulo = (o: OcorrenciaResumo) => (
    <span className="flex flex-wrap items-center gap-1.5">
      {o.numero ? <span className="font-mono text-xs text-muted-foreground">{o.numero}</span> : null}
      <strong className="font-semibold">{o.titulo}</strong>
      {soLeitura(o) ? <SeloSoLeitura empresa={o.empresa} /> : null}
    </span>
  );

  if (!comEdificio) {
    return (
      <Tabela>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Título</TableHead><TableHead>Espaço</TableHead><TableHead>Empresa</TableHead><TableHead>Prioridade</TableHead>
              <TableHead>Estado</TableHead><TableHead>SLA</TableHead><TableHead>Registada</TableHead><TableHead>Responsável</TableHead>
              <TableHead className="text-right">Material</TableHead><TableHead><span className="sr-only">Abrir</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {itens.map((o, i) => linha(o, i, (
              <>
                <TableCell className="min-w-[200px]">
                  {titulo(o)}
                  <span className="block text-xs text-muted-foreground">{[ROTULO_TIPO_OCORRENCIA[o.tipo] ?? o.tipo, extra(o)].filter(Boolean).join(" · ")}</span>
                </TableCell>
                <TableCell>{o.espaco_nome ?? "Sem espaço"}</TableCell>
                <TableCell><ChipEmpresa nome={o.empresa} /></TableCell>
                <TableCell><SeloPrioridade p={o.prioridade} /></TableCell>
                <TableCell><Estado o={o} emLinha={estadoEmLinha} /></TableCell>
                <TableCell><SeloSla o={o} /></TableCell>
                <TableCell className="whitespace-nowrap text-xs text-muted-foreground">{fDataHora(o.criada_em)}</TableCell>
                <TableCell><Responsavel o={o} /></TableCell>
                <TableCell className="text-right tabular-nums">{o.material_n || "—"}</TableCell>
                <TableCell className="text-right"><Abrir o={o} aoAbrir={aoAbrir} /></TableCell>
              </>
            )))}
          </TableBody>
        </Table>
      </Tabela>
    );
  }

  return (
    <Tabela>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Ocorrência</TableHead><TableHead>Edifício</TableHead><TableHead>Empresa</TableHead><TableHead>Prioridade</TableHead>
            <TableHead>Estado</TableHead><TableHead>SLA</TableHead><TableHead>Responsável</TableHead><TableHead>Origem</TableHead>
            <TableHead><span className="sr-only">Abrir</span></TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {itens.map((o, i) => linha(o, i, (
            <>
              <TableCell className="min-w-[220px]">
                {titulo(o)}
                <span className="block text-xs text-muted-foreground">
                  {[o.espaco_nome ?? "Sem espaço", fDataHora(o.criada_em), ROTULO_TIPO_OCORRENCIA[o.tipo] ?? o.tipo, extra(o), o.material_n ? `${o.material_n} material` : null]
                    .filter(Boolean).join(" · ")}
                </span>
              </TableCell>
              <TableCell>
                {o.edificio_nome
                  ? <Link to={`/edificios/${o.edificio_id}`} className="font-medium text-primary underline-offset-2 hover:underline">{o.edificio_nome}</Link>
                  : "—"}
              </TableCell>
              <TableCell><ChipEmpresa nome={o.empresa} /></TableCell>
              <TableCell><SeloPrioridade p={o.prioridade} /></TableCell>
              <TableCell><Estado o={o} emLinha={estadoEmLinha} /></TableCell>
              <TableCell><SeloSla o={o} /></TableCell>
              <TableCell><Responsavel o={o} /></TableCell>
              <TableCell className="text-sm">{o.origem ? ROTULO_ORIGEM[o.origem] ?? o.origem : "—"}</TableCell>
              <TableCell className="text-right"><Abrir o={o} aoAbrir={aoAbrir} /></TableCell>
            </>
          )))}
        </TableBody>
      </Table>
    </Tabela>
  );
}
