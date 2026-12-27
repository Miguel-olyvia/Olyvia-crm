// Procurar em tudo o que há de todos os clientes: contratos, propostas, levantamentos. A base procura; aqui só se mostra uma página de cada vez.
import { useEffect } from "react";
import { useProcurarArquivo, POR_PAGINA } from "@/hooks/bms/useArquivoBms";
import { GRUPOS_DOCUMENTO, type GrupoDocumento } from "@/lib/bms/arquivo";
import { cn } from "@/lib/utils";
import { CARTAO, Carregando, ErroLeitura, Pastilhas, Vazio } from "../pecas";
import { Escolha } from "./Escolha";
import { LinhaDocumento } from "./LinhaDocumento";
import { Paginas } from "./Paginas";

export function ArquivoGeral({ texto, grupo, ano, empresa, pagina, anos, aoMudar }: {
  texto: string; grupo: GrupoDocumento; ano: number | null; empresa: string | null; pagina: number; /** Os anos que há, do mais recente para trás. */ anos: readonly number[]; aoMudar: (k: "tipo" | "ano" | "pag", v: string, omissao: string) => void;
}) {
  const q = useProcurarArquivo({ texto, grupo, empresa, ano, pagina }), total = q.data?.total ?? 0, ultima = Math.max(0, Math.ceil(total / POR_PAGINA) - 1), passou = !q.isPlaceholderData && total > 0 && pagina > ultima;
  // um endereço com uma página que já não existe vai para a última, em vez de dizer que não há nada
  useEffect(() => { if (passou) aoMudar("pag", String(ultima + 1), "1"); });
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <Pastilhas rotulo="Que documentos ver" valor={grupo} opcoes={GRUPOS_DOCUMENTO.map(({ id, nome }) => ({ id, nome }))} aoMudar={(v) => aoMudar("tipo", v, "tudo")} />
        <Escolha rotulo="De que ano" valor={ano ? String(ano) : "todos"} opcoes={[{ id: "todos", nome: "Todos os anos" }, ...(ano && !anos.includes(ano) ? [ano, ...anos] : anos).map((a) => ({ id: String(a), nome: String(a) }))]} aoMudar={(v) => aoMudar("ano", v, "todos")} />
        {q.data ? <p aria-live="polite" className="text-sm font-semibold tabular-nums text-muted-foreground">{q.data.total === 1 ? "1 documento" : `${new Intl.NumberFormat("pt-PT").format(q.data.total)} documentos`}</p> : null}
      </div>
      {q.error ? <ErroLeitura erro={q.error} /> : !q.data || passou ? <Carregando /> : !q.data.linhas.length ? <Vazio titulo="Nenhum documento assim" texto="Procura por outro nome ou número, ou vê todos os anos." /> : (
        <>
          <ul className={cn(CARTAO, "p-2 transition-opacity", q.isPlaceholderData && "opacity-60")}>{q.data.linhas.map((d) => <LinhaDocumento key={d.id} d={d} cliente={{ id: d.cliente_id, nome: d.cliente }} />)}</ul>
          <Paginas total={q.data.total} pagina={pagina} porPagina={POR_PAGINA} aoMudar={(p) => aoMudar("pag", String(p + 1), "1")} />
        </>
      )}
    </div>
  );
}
