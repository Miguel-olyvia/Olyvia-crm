// BMG-Services (fase 1): o separador Ocorrências da ficha (vOcorr do protótipo): cabeçalho «N por resolver · prazo de resposta pelo
// SLA», a linha do tempo das por resolver (anel do SLA, prioridade, empresa, espaço · estado · responsável) e a tabela de todas.
// «Nova ocorrência» só com permissoes.criar_ocorrencia (como antes, no topo da ficha).
import type { CSSProperties } from "react";
import { Link } from "react-router-dom";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ROTULO_ESTADO_OCORRENCIA, type FichaEdificio, type OcorrenciaResumo } from "@/hooks/bmg/tipos";
import { AnelSla } from "../ocorrencias/AnelSla";
import { ListaOcorrencias } from "../ocorrencias/ListaOcorrencias";
import { ChipEmpresa, Seccao, SeloPrioridade, SeloSla, fDataHora, fEur } from "../pecas";
import { ordemOcorrencias, porResolver } from "./regrasFicha";
import "./ficha.css";

/** A linha do tempo das ocorrências por resolver (linhaTempoOc). */
export function LinhaTempoOcorrencias({ itens, aoAbrir }: { itens: readonly OcorrenciaResumo[]; aoAbrir: (id: string) => void }) {
  const ab = porResolver(itens);
  if (!ab.length) return null;
  return (
    <ol className="bmg-tl" aria-label="Ocorrências por resolver, por ordem de prioridade">
      {ab.map((o, i) => (
        <li key={o.id} className={`bmg-tl-it p-${o.prioridade} bmg-cascata`} style={{ "--i": i } as CSSProperties}>
          <span className="bmg-tl-no" aria-hidden="true" />
          <button type="button" className="bmg-tl-cartao" onClick={() => aoAbrir(o.id)}>
            <AnelSla o={o} tamanho={54} comTexto={false} />
            <span className="bmg-tl-t">
              <span className="bmg-tl-l1"><SeloPrioridade p={o.prioridade} /><ChipEmpresa nome={o.empresa} /><span className="sub">{fDataHora(o.criada_em)}</span></span>
              <strong>{o.numero ? <span className="mr-1.5 font-mono text-xs font-normal text-muted-foreground">{o.numero}</span> : null}{o.titulo}</strong>
              <span className="sub">
                {o.espaco_nome ?? "Sem espaço"} · {ROTULO_ESTADO_OCORRENCIA[o.estado] ?? o.estado} · {o.responsavel_nome ?? "Por atribuir"}
                {o.fora_contrato ? ` · extra ${o.orcamento_extra ? fEur(o.orcamento_extra) : "fora de contrato"}` : ""}
              </span>
            </span>
            <span><SeloSla o={o} /></span>
          </button>
        </li>
      ))}
    </ol>
  );
}

export function SeparadorOcorrencias({ ficha, aoAbrir, aoNova }: { ficha: FichaEdificio; aoAbrir: (id: string) => void; aoNova?: () => void }) {
  const todas = ordemOcorrencias(ficha.ocorrencias ?? []);
  const n = todas.filter((o) => o.estado !== "resolvida").length;
  return (
    <Seccao titulo="Ocorrências" texto={`${n} por resolver · prazo de resposta pelo SLA do contrato`}
      acoes={aoNova ? <Button type="button" className="gap-1.5" onClick={aoNova}><Plus className="h-4 w-4" aria-hidden="true" />Nova ocorrência</Button> : null}>
      <LinhaTempoOcorrencias itens={todas} aoAbrir={aoAbrir} />
      <ListaOcorrencias itens={todas} comEdificio={false} aoAbrir={aoAbrir} vazio={["Sem ocorrências", "Este edifício ainda não tem ocorrências registadas."]} />
      {ficha.ocorrencias_total > (ficha.ocorrencias?.length ?? 0) ? (
        <p className="text-sm text-muted-foreground">
          A mostrar as {ficha.ocorrencias.length} mais recentes de {ficha.ocorrencias_total}.{" "}
          <Link to={`/edificios/ocorrencias?edificio=${ficha.edificio.id}`} className="text-primary underline underline-offset-2">Ver todas em Ocorrências</Link>
        </p>
      ) : null}
    </Seccao>
  );
}
