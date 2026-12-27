// Todos os edifícios numa tabela: onde é, de quem é e o que lá temos registado.
import { Link } from "react-router-dom";
import { ChevronRight } from "lucide-react";
import type { Edificio } from "@/lib/bms/tipos";
import { cn } from "@/lib/utils";
import { CARTAO, Chip } from "../pecas";

export function TabelaEdificios({ linhas, nomeCliente, contagem }: { linhas: readonly Edificio[]; nomeCliente: (id: string) => string; contagem: ReadonlyMap<string, { total: number; comProblema: number }> | undefined }) {
  const ativos = (id: string) => { const n = contagem?.get(id)?.total ?? 0; return !contagem ? "" : n ? `${n} ${n === 1 ? "ativo" : "ativos"}` : "Sem ativos"; };
  const problema = (id: string) => { const n = contagem?.get(id)?.comProblema ?? 0; return n ? <Chip tom="alerta">{n} {n === 1 ? "problema" : "problemas"}</Chip> : null; };
  return (
    <>
      <div className={cn(CARTAO, "hidden overflow-hidden px-2 py-2 lg:block")}>
        <table className="w-full table-fixed text-[15px]">
          <colgroup><col className="w-[34%]" /><col /><col className="w-[27%]" /><col className="w-[8.5rem]" /><col className="w-10" /></colgroup>
          <thead><tr>{["Edifício", "Morada", "Cliente", "Ativos"].map((t) => <th key={t} scope="col" className="px-3 py-3 text-left text-sm font-semibold text-muted-foreground">{t}</th>)}<th scope="col"><span className="sr-only">Abrir</span></th></tr></thead>
          <tbody>
            {linhas.map((e) => (
              <tr key={e.id} className="group relative align-top transition-colors hover:bg-muted/60 [&>td:first-child]:rounded-l-2xl [&>td:last-child]:rounded-r-2xl">
                <td className="px-3 py-3"><Link to={`/bmg/edificios/${e.id}`} title={e.nome} className="block truncate font-bold after:absolute after:inset-0 after:rounded-2xl">{e.nome}</Link></td>
                <td className="truncate px-3 py-3 text-muted-foreground" title={e.morada ?? undefined}>{e.morada ?? "Falta a morada"}</td>
                <td className="px-3 py-3"><Link to={`/bmg/clientes/${e.cliente_id}`} title={nomeCliente(e.cliente_id)} className="relative z-10 block truncate font-semibold text-primary hover:underline">{nomeCliente(e.cliente_id)}</Link></td>
                <td className="px-3 py-3"><span className="block">{ativos(e.id)}</span>{problema(e.id)}</td>
                <td className="py-3 pr-2"><ChevronRight className="h-5 w-5 text-muted-foreground transition-transform group-hover:translate-x-0.5" aria-hidden="true" /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className={cn(CARTAO, "p-1.5 lg:hidden")}>
        {linhas.map((e) => (
          <li key={e.id}>
            <Link to={`/bmg/edificios/${e.id}`} className="flex min-h-14 items-center gap-3 rounded-3xl px-3 py-2.5 active:bg-muted">
              <span className="min-w-0 flex-1"><span className="line-clamp-2 break-words font-bold leading-snug">{e.nome}</span><span className="mt-0.5 line-clamp-1 text-sm text-muted-foreground">{e.morada ?? nomeCliente(e.cliente_id)}</span><span className="mt-0.5 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">{ativos(e.id)}{problema(e.id)}</span></span>
              <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
