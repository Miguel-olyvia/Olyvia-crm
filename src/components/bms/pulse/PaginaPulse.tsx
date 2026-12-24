// BMLar Beta (18/12/2026): a rota /bmg/pulse. O técnico é `?tec=<pessoaId>`; senão o técnico ligado à conta (sou_eu);
// senão (um gestor sem `tec`) um seletor simples dos técnicos que a empresa ativa vê.
import { useSearchParams } from "react-router-dom";
import { ArrowLeft, ChevronRight } from "lucide-react";
import { usePermissions } from "@/hooks/usePermissions";
import { useTecnicosBeta } from "@/hooks/bms/useOperacao";
import { Cabecalho, Carregando, ErroLeitura, Etiqueta, Vazio } from "../pecas";
import { FaixaPonto } from "../ponto/PontoNoSitio";
import { Pulse } from "./Pulse";

export function PaginaPulse() {
  const [params, setParams] = useSearchParams();
  // quem só marca o ponto vê o seu dia, e o de mais ninguém
  const { hasAnyPermission, isSystemAdmin } = usePermissions(), veOutros = isSystemAdmin || hasAnyPermission(["bmg.edificios.ver", "hr.pessoas.view", "pessoas.view"]);
  const tec = veOutros ? params.get("tec") : null;
  const { data: tecnicos, isLoading, error } = useTecnicosBeta();
  const eu = tecnicos?.find((t) => t.sou_eu) ?? null;
  const pessoaId = tec ?? eu?.pessoa_id ?? null;

  const escolher = (id: string | null) => {
    const p = new URLSearchParams();
    if (id) p.set("tec", id);
    setParams(p);
  };

  if (!tec && isLoading) return <div className="px-4"><Carregando /></div>;
  if (!tec && error) return <div className="px-4 py-6"><ErroLeitura erro={error} /></div>;

  if (pessoaId) {
    const outro = !!tec && tec !== eu?.pessoa_id;
    return (
      <div className="min-h-[100dvh] bg-background">
        {outro ? (
          <div className="mx-auto max-w-md px-4">
            <button type="button" onClick={() => escolher(null)} className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-primary">
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Escolher outro técnico
            </button>
          </div>
        ) : null}
        {/* aqui (com ?tec=) tudo funciona, para testes: a mãe com edição pode fazer check-in e check-out em nome do técnico */}
        {outro ? (
          <p role="note" className="mx-auto max-w-md rounded-2xl bg-secondary px-4 py-3 text-sm text-secondary-foreground">
            Está a ver o ecrã de {tecnicos?.find((t) => t.pessoa_id === tec)?.nome ?? "este técnico"}, tal como aparece no telemóvel. O que fizer aqui fica registado em nome de {tecnicos?.find((t) => t.pessoa_id === tec)?.nome ?? "este técnico"}.
          </p>
        ) : null}
        {!outro && !params.get("tarefa") ? <div className="mx-auto max-w-md px-4 pt-4"><FaixaPonto /></div> : null}
        <Pulse pessoaId={pessoaId} />
      </div>
    );
  }

  if (!veOutros) return <div className="mx-auto max-w-md px-4 py-4"><Vazio titulo="A tua conta ainda não está ligada a um técnico" texto="Pede a quem trata dos recursos humanos para ligar a tua conta à tua ficha, com uma função de técnico." /></div>;

  const grupos = new Map<string, NonNullable<typeof tecnicos>>();
  for (const t of tecnicos ?? []) grupos.set(t.empresa_nome, [...(grupos.get(t.empresa_nome) ?? []), t]);

  return (
    <div className="mx-auto max-w-md space-y-6 px-4 py-4">
      <Cabecalho etiqueta="Pulse" titulo="De que técnico?" descricao="Esta conta não está ligada a um técnico. Escolha o ecrã de quem quer ver." />
      {grupos.size === 0 ? (
        <Vazio titulo="Sem técnicos." texto="Não há técnicos com a função de técnico nas empresas que esta conta vê." />
      ) : (
        [...grupos.entries()].map(([empresa, lista]) => (
          <section key={empresa} className="space-y-1">
            <Etiqueta>{empresa}</Etiqueta>
            <ul className="space-y-2">
              {lista.map((t) => (
                <li key={t.pessoa_id}>
                  <button type="button" onClick={() => escolher(t.pessoa_id)} className="flex min-h-11 w-full items-center gap-3 rounded-2xl bg-card px-4 py-3 text-left shadow-cartao bms-mola bms-levanta">
                    <span className="min-w-0 flex-1">
                      <span className="block break-words font-medium">{t.nome}</span>
                      {t.oficios.length ? <span className="block break-words text-sm text-muted-foreground">{t.oficios.join(", ")}</span> : null}
                    </span>
                    <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
    </div>
  );
}
