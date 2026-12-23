// BMG-Services (23/12): o detalhe de uma tarefa no painel da Agenda (bmg_ler_bloco). Só aparece o que a tarefa tem preenchido; o que a
// pessoa não pode ver não vem do servidor (ex.: a estimativa do FM). Se a leitura falhar, o resto do painel continua a servir.
import type { ReactNode } from "react";
import { MapPin } from "lucide-react";
import { useDetalheBloco } from "@/hooks/bmg/useEquipas";
import type { BlocoAgendaF4, DetalheBloco } from "@/hooks/bmg/tiposF4";
import { ROTULO_ESTADO_BACKLOG, ROTULO_HORIZONTE } from "@/hooks/bmg/tiposF4";
import { ROTULO_CATEGORIA, ROTULO_ESTADO_EQUIPAMENTO, ROTULO_ESTADO_OCORRENCIA, ROTULO_ORIGEM, ROTULO_PRIORIDADE } from "@/hooks/bmg/tipos";
import { VisualizadorFotos } from "../validacao/VisualizadorFotos";
import { frequenciaCurta } from "../equipas/regrasDistribuicao";
import { ROTULO_TIPO_BLOCO } from "../equipas/regrasEquipas";
import { diaCurto } from "./regrasAgenda";

const rotulo = (m: Record<string, string>, v: string | null | undefined): string | null => (v ? m[v] ?? v : null);
const dataHora = (v: string | null | undefined): string | null => {
  const d = v ? new Date(v) : null;
  return d && !Number.isNaN(d.getTime()) ? d.toLocaleString("pt-PT", { timeZone: "Europe/Lisbon", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }) : null;
};
const euros = (v: number) => v.toLocaleString("pt-PT", { style: "currency", currency: "EUR" });

/** As linhas do detalhe, já em texto, pela ordem em que interessam a quem vai fazer a tarefa. */
export function linhasDetalhe(b: Pick<BlocoAgendaF4, "tipo">, d: DetalheBloco): [string, string][] {
  const l: [string, string | null | undefined][] = [
    ["Zona", d.espaco],
    ["Prioridade", rotulo(ROTULO_PRIORIDADE, d.prioridade)],
    ["Estado", b.tipo === "ocorrencia" ? rotulo(ROTULO_ESTADO_OCORRENCIA, d.estado) : b.tipo === "backlog" ? rotulo(ROTULO_ESTADO_BACKLOG, d.estado) : null],
    ["Responder até", dataHora(d.sla_limite)],
    ["Categoria", rotulo(ROTULO_CATEGORIA, d.categoria)],
    ["Origem", rotulo(ROTULO_ORIGEM, d.origem)],
    ["Registada", dataHora(d.criada_em)],
    ["Acesso", d.acesso_notas],
    ["Frequência", frequenciaCurta(d.frequencia_dias)],
    ["Equipamento", d.equipamento],
    ["Marca", d.marca],
    ["Estado atual", rotulo(ROTULO_ESTADO_EQUIPAMENTO, d.equipamento_estado)],
    [b.tipo === "inspecao" ? "Validade" : "Próxima revisão", d.validade ? diaCurto(d.validade.slice(0, 10)) : null],
    ["Entidade", d.entidade],
    ["Subcontratado", d.subcontratado],
    ["Horizonte", rotulo(ROTULO_HORIZONTE, d.horizonte)],
    ["Estimativa", d.estimativa != null ? euros(Number(d.estimativa)) : null],
    ["Última vez", d.ultima_em ? `${diaCurto(d.ultima_em.slice(0, 10))}${d.ultima_por ? `, por ${d.ultima_por}` : ""}` : null],
    ["O que ficou escrito", d.ultima_nota],
  ];
  return l.filter((x): x is [string, string] => typeof x[1] === "string" && x[1].trim() !== "");
}

const Linha = ({ rotulo: r, children }: { rotulo: string; children: ReactNode }) => (
  <><dt className="text-muted-foreground">{r}</dt><dd className="min-w-0 break-words">{children}</dd></>
);

export function DetalheTarefa({ b }: { b: BlocoAgendaF4 }) {
  const comDetalhe = b.tipo !== "prazo_fm" && b.tipo !== "contrato";
  const { dados: d, carregando } = useDetalheBloco(b.tipo, b.ref_id, comDetalhe);
  if (!comDetalhe) return null;
  if (!d) {
    return carregando ? (
      <div className="space-y-2" role="status" aria-label="A carregar o detalhe">
        {[70, 90, 55].map((w) => <span key={w} className="block h-4 animate-pulse rounded bg-muted" style={{ width: `${w}%` }} />)}
      </div>
    ) : null;
  }
  const linhas = linhasDetalhe(b, d);
  return (
    <section aria-label="Detalhe da tarefa" className="space-y-3" data-testid="agenda-detalhe">
      {d.morada ? (
        <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(d.morada)}`} target="_blank" rel="noreferrer"
          className="flex items-start gap-2 text-sm underline-offset-2 hover:underline">
          <MapPin className="mt-0.5 h-4 w-4 flex-none text-[color:var(--bmg-a-t)]" aria-hidden="true" />{d.morada}<span className="sr-only"> (abre o mapa)</span>
        </a>
      ) : null}
      {d.notas ? <p className="whitespace-pre-line rounded-xl bg-muted/60 p-3 text-sm">{d.notas}</p> : null}
      {d.fotos?.length ? <VisualizadorFotos caminhos={d.fotos} titulo={b.titulo} descricao={ROTULO_TIPO_BLOCO[b.tipo]} /> : null}
      {linhas.length ? (
        <dl className="grid grid-cols-[110px_1fr] gap-x-3 gap-y-2 text-sm">{linhas.map(([r, v]) => <Linha key={r} rotulo={r}>{v}</Linha>)}</dl>
      ) : null}
    </section>
  );
}
