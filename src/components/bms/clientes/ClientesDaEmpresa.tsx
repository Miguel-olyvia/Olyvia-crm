// Os clientes de uma empresa de baixo (24/12/2026): só os dela, com o número que lá têm, o contacto e os edifícios. Só para ver.
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronRight, Mail, Phone, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { useCompany } from "@/contexts/CompanyContext";
import { useClientesDaEmpresa, type ClienteDaEmpresa } from "@/hooks/bms/useClientesEmpresasBms";
import { cn } from "@/lib/utils";
import { Predio } from "../Predio";
import { EdificiosOndeTrabalham } from "../Tecnicos";
import { BotaoSecundario, CARTAO, Cabecalho, Carregando, Chip, ErroLeitura, Vazio, ordem } from "../pecas";
import { MOSTRA, casaCom } from "./regrasClientes";

export function ClientesDaEmpresa() {
  const { activeCompany } = useCompany(), q = useClientesDaEmpresa(), [pesquisa, setPesquisa] = useState(""), [ate, setAte] = useState(MOSTRA);
  const lista = useMemo(() => (q.data ?? []).filter((c) => casaCom(pesquisa, [c.nome, c.codigo, ...c.edificios.flatMap((e) => [e.nome, e.morada])])), [q.data, pesquisa]);
  if (q.data === null) return <EdificiosOndeTrabalham />;
  const nome = activeCompany?.name?.replace(/\s*Beta$/, "") ?? "empresa", todos = q.data ?? [];
  return (
    <div className="space-y-6">
      <Cabecalho titulo="Clientes" descricao={todos.length ? `${todos.length === 1 ? "1 cliente" : `${todos.length} clientes`} da ${nome}` : undefined} />
      {q.error ? <ErroLeitura erro={q.error} /> : !q.data ? <Carregando /> : todos.length === 0 ? (
        <Vazio titulo="Ainda não há clientes" texto={`Aparecem aqui quando a BMG Services ligar um cliente à ${nome} ou lhe entregar um serviço.`} />
      ) : (
        <>
          <Procurar valor={pesquisa} aoMudar={(v) => { setPesquisa(v); setAte(MOSTRA); }} />
          {lista.length === 0 ? <Vazio titulo="Nenhum cliente com esse nome" /> : null}
          <ul className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
            {lista.slice(0, ate).map((c, i) => (
              <li key={c.id} className={cn(CARTAO, "bms-entra flex flex-col gap-3 p-5")} style={ordem(i % MOSTRA)}>
                <div className="flex items-start justify-between gap-3">
                  <h2 className="min-w-0 break-words text-xl font-semibold leading-tight">{c.nome}</h2>
                  {c.codigo ? <span className="shrink-0 whitespace-nowrap"><Chip>N.º {c.codigo}</Chip></span> : null}
                </div>
                {c.contacto_nome || c.contacto_telefone || c.contacto_email ? (
                  <div className="text-sm text-muted-foreground">
                    {c.contacto_nome ? <p>{c.contacto_nome}</p> : null}
                    <div className="flex flex-wrap gap-x-4">
                      {c.contacto_telefone ? <a href={`tel:${c.contacto_telefone.replace(/[^\d+]/g, "")}`} className="inline-flex min-h-11 items-center gap-2 font-semibold text-primary hover:underline"><Phone className="h-4 w-4" aria-hidden="true" />{c.contacto_telefone}</a> : null}
                      {c.contacto_email ? <a href={`mailto:${c.contacto_email}`} className="inline-flex min-h-11 min-w-0 items-center gap-2 font-semibold text-primary hover:underline"><Mail className="h-4 w-4 shrink-0" aria-hidden="true" /><span className="min-w-0 break-all">{c.contacto_email}</span></a> : null}
                    </div>
                  </div>
                ) : null}
                {c.edificios.length ? (
                  <ul className="mt-auto space-y-1">
                    {c.edificios.map((e) => (
                      <li key={e.id}>
                        {e.abre ? (
                          <Link to={`/bmg/edificios/${e.id}`} className="bms-mola flex min-h-14 items-center gap-3 rounded-2xl bg-muted/60 px-3 py-2 hover:bg-muted">
                            <Casa e={e} /><ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
                          </Link>
                        ) : <div className="flex min-h-14 items-center gap-3 px-3 py-2"><Casa e={e} /></div>}
                      </li>
                    ))}
                  </ul>
                ) : <p className="mt-auto text-sm text-muted-foreground">Ainda sem edifícios.</p>}
              </li>
            ))}
          </ul>
          <MostrarMais total={lista.length} ate={ate} aoMostrar={() => setAte((n) => n + MOSTRA)} />
        </>
      )}
    </div>
  );
}

function Casa({ e }: { e: ClienteDaEmpresa["edificios"][number] }) {
  return (
    <>
      <Predio semente={e.id} humor="feliz" className="h-9" />
      <span className="min-w-0 flex-1"><span className="block break-words font-semibold">{e.nome}</span>{e.morada ? <span className="block break-words text-sm text-muted-foreground">{e.morada}</span> : null}</span>
    </>
  );
}

export function Procurar({ valor, aoMudar }: { valor: string; aoMudar: (v: string) => void }) {
  return (
    <div className="relative max-w-md">
      <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
      <Input aria-label="Pesquisar clientes" placeholder="Procurar nome, número ou edifício" value={valor} onChange={(e) => aoMudar(e.target.value)} className="h-12 rounded-full border-0 bg-card pl-12 shadow-cartao" />
    </div>
  );
}
export function MostrarMais({ total, ate, aoMostrar }: { total: number; ate: number; aoMostrar: () => void }) {
  if (total <= ate) return null;
  return <div className="flex flex-col items-center gap-2"><p className="text-sm text-muted-foreground">{ate} de {total}</p><BotaoSecundario type="button" onClick={aoMostrar}>Mostrar mais</BotaoSecundario></div>;
}
