// Os clientes numa tabela (27/12/2026: «a grid é muito complicada quando temos centenas»). Uma linha por cliente, tudo à vista, e as colunas
// ordenam. No telemóvel cada linha encolhe para o nome, em que pé está e quanto paga.
import { ArrowDown, ChevronRight } from "lucide-react";
import { Link } from "react-router-dom";
import { anosDe, type ResumoArquivo } from "@/lib/bms/arquivo";
import type { Cliente, Edificio } from "@/lib/bms/tipos";
import { cn } from "@/lib/utils";
import { CARTAO, Chip, ChipServico } from "../pecas";
import { NOME_SITUACAO, quando, ritmo, situacaoDoCliente, type OrdemLista, type ResumoCliente } from "./regrasLista";

export interface LinhaTabela { c: Cliente; edificios: readonly Edificio[]; r: ResumoCliente | undefined; arquivo: ResumoArquivo | undefined; /** «BMClean 206». */ empresas: readonly string[] }

function Titulo({ ordem, atual, aoOrdenar, children, className }: { ordem?: OrdemLista; atual: OrdemLista; aoOrdenar: (o: OrdemLista) => void; children: string; className?: string }) {
  const activo = !!ordem && ordem === atual;
  return (
    <th scope="col" aria-sort={activo ? (ordem === "nome" || ordem === "proximo" ? "ascending" : "descending") : undefined} className={cn("px-3 py-1 text-left text-sm font-semibold text-muted-foreground", className)}>
      {ordem ? <button type="button" onClick={() => aoOrdenar(ordem)} className={cn("-mx-2 inline-flex min-h-11 items-center gap-1 rounded-full px-2 hover:text-foreground", activo && "text-foreground")}>{children}<ArrowDown className={cn("h-3.5 w-3.5 transition-opacity", activo ? "opacity-100" : "opacity-0")} aria-hidden="true" /></button> : children}
    </th>
  );
}

const nada = <span className="text-muted-foreground/70" aria-label="nada">–</span>;

export function TabelaClientes({ linhas, lido, comArquivo, hoje, ordem, aoOrdenar, dinheiro, curta }: {
  linhas: readonly LinhaTabela[]; /** Já se leu o que decorre. */ lido: boolean; comArquivo: boolean; hoje: string; ordem: OrdemLista; aoOrdenar: (o: OrdemLista) => void; dinheiro: (n: number) => string; curta: (d: string) => string;
}) {
  const estado = (l: LinhaTabela) => { const s = NOME_SITUACAO[situacaoDoCliente(l.r, l.arquivo)]; return lido ? <Chip tom={s.tom}>{s.nome}</Chip> : null; };
  const valor = (r: ResumoCliente | undefined) => r?.porMes ?? r?.porMesFuturo ?? null;
  const onde = (l: LinhaTabela) => [l.c.codigo ? `n.º ${l.c.codigo}` : null, l.edificios.length > 1 ? `${l.edificios.length} edifícios` : l.edificios[0]?.morada ?? (l.edificios[0] && l.edificios[0].nome !== l.c.nome ? l.edificios[0].nome : null)].filter(Boolean).join(" · ");
  return (
    <>
      <div className={cn(CARTAO, "hidden overflow-hidden px-2 py-2 lg:block")}>
        <table className="w-full table-fixed text-[15px]">
          <colgroup><col /><col className="w-[8.5rem]" /><col className="hidden w-[9.5rem] min-[1700px]:table-column" /><col className="w-[8.5rem]" /><col className="hidden w-[11rem] xl:table-column" />{comArquivo ? <col className="hidden w-[8.5rem] 2xl:table-column" /> : null}<col className="w-10" /></colgroup>
          <thead><tr>
            <Titulo ordem="nome" atual={ordem} aoOrdenar={aoOrdenar}>Cliente</Titulo>
            <Titulo ordem="urgentes" atual={ordem} aoOrdenar={aoOrdenar}>Situação</Titulo>
            <Titulo atual={ordem} aoOrdenar={aoOrdenar} className="hidden min-[1700px]:table-cell">Quem trabalha lá</Titulo>
            <Titulo ordem="valor" atual={ordem} aoOrdenar={aoOrdenar}>Contrato</Titulo>
            <Titulo ordem="proximo" atual={ordem} aoOrdenar={aoOrdenar} className="hidden xl:table-cell">A seguir</Titulo>
            {comArquivo ? <Titulo ordem="arquivo" atual={ordem} aoOrdenar={aoOrdenar} className="hidden 2xl:table-cell">Arquivo</Titulo> : null}
            <th scope="col"><span className="sr-only">Abrir</span></th>
          </tr></thead>
          <tbody>
            {linhas.map((l) => {
              const { c, r, arquivo: a } = l, v = valor(r), seguinte = r?.agora[0] ?? r?.seguintes[0];
              return (
                <tr key={c.id} className="group relative align-top transition-colors hover:bg-muted/60 [&>td:first-child]:rounded-l-2xl [&>td:last-child]:rounded-r-2xl">
                  <td className="px-3 py-3">
                    <Link to={`/bmg/clientes/${c.id}`} className="line-clamp-2 break-words font-bold leading-snug after:absolute after:inset-0 after:rounded-2xl" title={c.nome}>{c.nome}</Link>
                    <span className="block truncate text-sm text-muted-foreground">{onde(l) || " "}{a?.n ? <span className="2xl:hidden">{onde(l) ? " · " : ""}{a.n} {a.n === 1 ? "ficheiro" : "ficheiros"}</span> : null}</span>
                  </td>
                  <td className="px-3 py-3">{estado(l)}{r?.avisos[0] ? <span className="mt-1 block text-[13px] font-semibold leading-tight text-[hsl(var(--bms-rosa-t))]">{r.avisos[0].texto}</span> : null}</td>
                  <td className="hidden px-3 py-3 min-[1700px]:table-cell"><span className="flex flex-wrap gap-1">{r?.servicos.map((s) => <ChipServico key={s} servico={s} curto />)}</span>{l.empresas.length ? <span className="mt-0.5 block truncate text-sm text-muted-foreground" title={l.empresas.join(", ")}>{l.empresas.join(", ")}</span> : r?.servicos.length ? null : nada}</td>
                  <td className="px-3 py-3">{v ? <b className="block tabular-nums">{dinheiro(v)}<span className="font-normal text-muted-foreground"> /mês</span></b> : r?.contratos.length || r?.futuros.length ? <span className="block">Sem valor</span> : nada}{r?.contratos.length ? r.acaba ? <span className="block text-sm text-muted-foreground">até {curta(r.acaba)}</span> : null : r?.comeca ? <span className="block text-sm text-muted-foreground">desde {curta(r.comeca)}</span> : null}</td>
                  <td className="hidden px-3 py-3 xl:table-cell">{seguinte ? <><span className="block font-semibold">{r?.agora.length ? "Agora" : quando(seguinte.inicio_previsto, hoje)}</span><span className="block truncate text-sm text-muted-foreground" title={seguinte.titulo}>{seguinte.titulo}</span></> : r?.rotinas.length ? <span className="block text-sm">{ritmo(r.rotinas)}</span> : nada}</td>
                  {comArquivo ? <td className="hidden px-3 py-3 2xl:table-cell">{a?.n ? <><span className="block tabular-nums">{a.n} {a.n === 1 ? "ficheiro" : "ficheiros"}</span><span className="block text-sm text-muted-foreground">{anosDe(a)}</span></> : nada}</td> : null}
                  <td className="py-3 pr-2"><ChevronRight className="mt-0.5 h-5 w-5 text-muted-foreground transition-transform group-hover:translate-x-0.5" aria-hidden="true" /></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <ul className={cn(CARTAO, "p-1.5 lg:hidden")}>
        {linhas.map((l) => {
          const v = valor(l.r);
          return (
            <li key={l.c.id}>
              <Link to={`/bmg/clientes/${l.c.id}`} className="flex min-h-14 items-center gap-3 rounded-3xl px-3 py-2.5 active:bg-muted">
                <span className="min-w-0 flex-1">
                  <span className="line-clamp-2 break-words font-bold leading-snug">{l.c.nome}</span>
                  <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">{estado(l)}{v ? <b className="tabular-nums text-foreground">{dinheiro(v)}/mês</b> : null}{l.arquivo?.n ? <span>{l.arquivo.n} {l.arquivo.n === 1 ? "ficheiro" : "ficheiros"}</span> : null}</span>
                  {l.r?.avisos[0] ? <span className="mt-0.5 block text-[13px] font-semibold text-[hsl(var(--bms-rosa-t))]">{l.r.avisos[0].texto}</span> : null}
                </span>
                <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
              </Link>
            </li>
          );
        })}
      </ul>
    </>
  );
}
