// O separador «Histórico» da ficha: tudo o que há deste cliente, por anos, com os contratos em cima.
import { useMemo, useState } from "react";
import { useDocumentosDoCliente } from "@/hooks/bms/useArquivoBms";
import { GRUPOS_DOCUMENTO, doGrupo, porAnos, type GrupoDocumento } from "@/lib/bms/arquivo";
import { cn } from "@/lib/utils";
import { CARTAO, Carregando, ErroLeitura, Pastilhas, Vazio } from "../pecas";
import { LinhaDocumento } from "./LinhaDocumento";

const PRIMEIROS = 12;
export function HistoricoDoCliente({ clienteId }: { clienteId: string }) {
  const q = useDocumentosDoCliente(clienteId), [grupo, setGrupo] = useState<GrupoDocumento>("tudo"), [abertos, setAbertos] = useState<ReadonlySet<string>>(new Set());
  const todos = useMemo(() => q.data ?? [], [q.data]), grupos = GRUPOS_DOCUMENTO.map((g) => ({ id: g.id, nome: g.nome, n: todos.filter((d) => doGrupo(d.tipo, g.id)).length })).filter((g) => g.id === "tudo" || g.n);
  const anos = useMemo(() => porAnos(todos.filter((d) => doGrupo(d.tipo, grupo))), [todos, grupo]);
  if (q.error) return <ErroLeitura erro={q.error} />;
  if (!q.data) return <Carregando />;
  if (!todos.length) return <Vazio titulo="Ainda não há histórico" texto="Os contratos, as propostas e os levantamentos deste cliente aparecem aqui." />;
  return (
    <div className="space-y-5">
      {grupos.length > 2 ? <Pastilhas rotulo="Que documentos ver" valor={grupo} opcoes={grupos} aoMudar={setGrupo} /> : null}
      {anos.map(({ ano, documentos }) => {
        const tudo = abertos.has(ano), vistos = tudo ? documentos : documentos.slice(0, PRIMEIROS);
        return (
          <section key={ano} aria-label={ano} className="grid gap-x-6 gap-y-2 md:grid-cols-[6rem_minmax(0,1fr)]">
            <h2 className="bms-titulo pt-3 text-2xl font-semibold tabular-nums md:text-right">{ano}</h2>
            <div className={cn(CARTAO, "p-2")}>
              <ul>{vistos.map((d) => <LinhaDocumento key={d.id} d={d} />)}</ul>
              {documentos.length > vistos.length ? <button type="button" onClick={() => setAbertos((a) => new Set(a).add(ano))} className="min-h-11 w-full rounded-2xl text-[15px] font-bold text-primary hover:bg-muted">Ver mais {documentos.length - vistos.length}</button> : null}
            </div>
          </section>
        );
      })}
    </div>
  );
}
