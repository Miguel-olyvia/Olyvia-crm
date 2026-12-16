// BMLar Beta: Técnicos (especificação, secções 4.2, 4.3 e 12.2). Na BMG Services: os técnicos das três subempresas, por empresa, só
// de leitura (é daqui que se escolhe quem faz cada serviço). Numa subempresa: os seus colaboradores, que se editam no RH dela.
// Também a lista «Edifícios onde trabalham» das subempresas (secção 4.3), só de leitura.
import { useMemo } from "react";
import { Link } from "react-router-dom";
import { Building2, ChevronRight, Mail, Phone } from "lucide-react";
import { useCompany } from "@/contexts/CompanyContext";
import { useOrgContexto } from "@/hooks/useOrgContexto";
import { useEdificios, useOrgAtivaBms, usePessoasDe, useSubempresas } from "@/hooks/bms/useBms";
import { Cabecalho, Carregando, Chip, ErroLeitura, Etiqueta, Vazio } from "./pecas";

const SERVICO_DO_TIPO: Record<string, string> = { limpeza: "Limpeza", manutencao: "Manutenção de equipamentos", concierge: "Front desk" };

export function Tecnicos() {
  const org = useOrgAtivaBms();
  const ehMae = useOrgContexto(org).tipoNegocio === "gestao_fm";
  const { data: empresas, isLoading: aCarregarEmpresas } = useSubempresas();
  const ids = useMemo(() => (empresas ?? []).map((e) => e.id), [empresas]);
  const { data: pessoas, isLoading, error } = usePessoasDe(ids);

  return (
    <div className="space-y-8">
      <Cabecalho
        etiqueta={ehMae ? "Técnicos · das três empresas" : "Técnicos"}
        titulo="Técnicos"
        descricao={
          ehMae
            ? "Os técnicos da BMClean, da BM24 e da BMConcierge. Só de leitura: cada empresa edita os seus colaboradores no seu RH. É daqui que a BMG Services escolhe quem faz cada serviço."
            : "Os colaboradores desta empresa. Editam-se em Recursos humanos › Pessoas."
        }
      />
      {aCarregarEmpresas || isLoading ? <Carregando /> : error ? <ErroLeitura erro={error} /> : (
        <div className="space-y-10">
          {(empresas ?? []).map((e) => {
            const lista = (pessoas ?? []).filter((p) => p.organization_id === e.id);
            return (
              <section key={e.id} aria-labelledby={`emp-${e.id}`} className="space-y-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-foreground pb-2">
                  <h2 id={`emp-${e.id}`} className="text-2xl font-semibold">{e.nome}</h2>
                  <Etiqueta>{[e.tipoNegocio ? SERVICO_DO_TIPO[e.tipoNegocio] : null, `${lista.length} pessoa${lista.length === 1 ? "" : "s"}`].filter(Boolean).join(" · ")}</Etiqueta>
                </div>
                {lista.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    Ainda não há colaboradores nesta empresa.{" "}
                    {!ehMae ? <Link to="/rh-exemplo/pessoas" className="font-semibold text-primary underline underline-offset-4">Juntar em Pessoas</Link> : null}
                  </p>
                ) : (
                  <ul className="grid gap-px border border-border bg-border sm:grid-cols-2 xl:grid-cols-3">
                    {lista.map((p) => (
                      <li key={p.id} className="bg-background p-4">
                        <p className="break-words font-semibold">{p.nome_completo}</p>
                        <p className="text-sm text-muted-foreground">{[p.cargo, p.local_trabalho].filter(Boolean).join(" · ") || "Sem função definida"}</p>
                        <div className="mt-2 flex flex-wrap gap-x-4 text-sm">
                          {p.telefone_trabalho ? (
                            <a href={`tel:${p.telefone_trabalho}`} className="inline-flex min-h-11 items-center gap-1 text-primary"><Phone className="h-4 w-4" aria-hidden="true" />{p.telefone_trabalho}</a>
                          ) : null}
                          {p.email_trabalho ? (
                            <a href={`mailto:${p.email_trabalho}`} className="inline-flex min-h-11 min-w-0 items-center gap-1 break-all text-primary"><Mail className="h-4 w-4 shrink-0" aria-hidden="true" />{p.email_trabalho}</a>
                          ) : null}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            );
          })}
          {(empresas ?? []).length === 0 ? <Vazio titulo="Sem empresas." texto="Esta empresa não tem subempresas ligadas." /> : null}
        </div>
      )}
    </div>
  );
}

export function EdificiosOndeTrabalham() {
  const { activeCompany } = useCompany();
  const { data: edificios, isLoading, error } = useEdificios();
  return (
    <div className="space-y-8">
      <Cabecalho
        etiqueta="Edifícios onde trabalham"
        titulo="Edifícios"
        descricao={`Os edifícios onde a ${activeCompany?.name?.replace(/\s*Beta$/, "") ?? "empresa"} é responsável por algum ativo. Só de leitura.`}
      />
      {isLoading ? <Carregando /> : error ? <ErroLeitura erro={error} /> : (edificios ?? []).length === 0 ? (
        <Vazio titulo="Ainda não há edifícios." texto="Aparecem aqui quando a BMG Services puser esta empresa como responsável de um ativo." />
      ) : (
        <ul className="border-t border-border">
          {(edificios ?? []).map((e) => (
            <li key={e.id} className="border-b border-border">
              <Link to={`/bmg/edificios/${e.id}`} className="flex min-h-16 items-center gap-4 py-4 hover:bg-card sm:px-2">
                <Building2 className="h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <p className="break-words text-lg font-semibold">{e.nome}</p>
                  {e.morada ? <p className="text-sm text-muted-foreground">{e.morada}</p> : null}
                </div>
                <Chip>{e.sigla}</Chip>
                <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
