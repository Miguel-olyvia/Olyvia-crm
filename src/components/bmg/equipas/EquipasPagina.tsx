// BMG-Services (16/12): Equipas (/edificios/equipas), com a estrutura do protótipo (vEquipas): cabeçalho, a nota «fichas geridas no
// RH», e uma secção por empresa com o cartão de cada pessoa. Só leitura. O que já há: as pessoas ativas do RH de cada empresa
// (bmg_pessoas_resumo: nome e cargo; só para quem atribui trabalho) e as ocorrências abertas de cada uma (para quem vê
// ocorrências). Horário, edifícios atribuídos, telefone e carga semanal chegam na fase 4 (ficam a «—»).
// Empresas: na gestora (BMGest) a própria e as ligadas aos edifícios da carteira; na BM24/BMClean só a própria.
// «Abrir ficha no RH» só nas pessoas da empresa ativa e com hr.pessoas.view (a ficha do RH abre na empresa ativa).
import { useEffect, useMemo, type CSSProperties, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useCompany } from "@/contexts/CompanyContext";
import { useOrgContextoAtivo } from "@/hooks/useOrgContexto";
import { useCarteira } from "@/hooks/bmg/useEdificios";
import { usePessoasResumo } from "@/hooks/bmg/useOcorrencias";
import type { OcorrenciaResumo } from "@/hooks/bmg/tipos";
import { Avatar, Carregando, Cabecalho, ChipEmpresa, PERM_BMG, VazioIlustrado, useTemBmg } from "../pecas";
import { FASE, NotaApoio } from "../contratos/pecasSemDados";
import { useOcorrenciasPorResolver } from "../agenda/useOcorrenciasPorResolver";

interface EmpresaEquipa { id: string; nome: string }

/** As empresas a mostrar: a ativa primeiro; na gestora, também as ligadas aos edifícios (sem repetir). */
export function empresasDasEquipas(ativa: EmpresaEquipa | null, gestora: boolean, ligadas: readonly { org_id: string; nome_curto: string }[]): EmpresaEquipa[] {
  const m = new Map<string, EmpresaEquipa>();
  if (ativa) m.set(ativa.id, ativa);
  if (gestora) for (const e of ligadas) if (!m.has(e.org_id)) m.set(e.org_id, { id: e.org_id, nome: e.nome_curto });
  return [...m.values()];
}

function Kv({ rotulo, children }: { rotulo: string; children: ReactNode }) {
  return <div className="flex justify-between gap-3 text-sm"><b className="font-medium text-muted-foreground">{rotulo}</b><span className="text-right">{children}</span></div>;
}

function SeccaoEmpresa({ empresa, ativa, abertasDe, verOcorrencias, podeAbrirRh }: {
  empresa: EmpresaEquipa;
  ativa: boolean;
  abertasDe: (pessoa: string) => number;
  verOcorrencias: boolean;
  podeAbrirRh: boolean;
}) {
  const { pessoas, carregando } = usePessoasResumo(empresa.id);
  return (
    <section aria-label={`Equipa ${empresa.nome}`} className="space-y-3">
      <h2 className="flex items-center gap-2 text-lg font-semibold"><ChipEmpresa nome={empresa.nome} /> {carregando ? "" : `${pessoas.length} ${pessoas.length === 1 ? "pessoa" : "pessoas"}`}</h2>
      {carregando ? <Carregando /> : pessoas.length === 0 ? (
        <VazioIlustrado titulo="Sem pessoas para mostrar nesta empresa."
          texto="A lista vem do RH da Olyvia e só aparece a quem atribui trabalho (criar ou editar ocorrências, editar edifícios ou manutenção)." />
      ) : (
        <div className="bmg-grade grid gap-4 [grid-template-columns:repeat(auto-fill,minmax(min(100%,280px),1fr))]">
          {pessoas.map((p, i) => {
            const n = abertasDe(p.id);
            return (
              <article key={p.id} className="bmg-cartao bmg-cascata flex flex-col gap-3 p-4" style={{ "--i": i } as CSSProperties}>
                <div className="flex items-center gap-3">
                  <Avatar nome={p.nome} empresa={empresa.nome} tamanho={44} />
                  <div className="min-w-0"><h3 className="truncate font-semibold">{p.nome}</h3><p className="truncate text-sm text-muted-foreground">{p.cargo ?? "—"}</p></div>
                </div>
                {verOcorrencias ? <p className="text-sm">{n ? `${n} ${n === 1 ? "ocorrência aberta" : "ocorrências abertas"}` : "Sem ocorrências abertas"}</p> : null}
                <div className="space-y-1">
                  <Kv rotulo="Horário">—</Kv>
                  <Kv rotulo="Edifícios atribuídos">—</Kv>
                  <Kv rotulo="Telefone">—</Kv>
                </div>
                {ativa && podeAbrirRh ? (
                  <Button asChild variant="outline" size="sm" className="mt-auto self-start"><Link to={`/rh-exemplo/pessoas/${encodeURIComponent(p.id)}`}>Abrir ficha no RH</Link></Button>
                ) : null}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}

export function EquipasPagina() {
  const tem = useTemBmg();
  const { activeCompany } = useCompany();
  const { tipoNegocio } = useOrgContextoAtivo();
  const gestora = tipoNegocio === "gestao_fm";
  const verOcorrencias = tem(PERM_BMG.ocorrenciasVer);
  const { edificios, carregando } = useCarteira();
  const { ocorrencias } = useOcorrenciasPorResolver(verOcorrencias);

  useEffect(() => { const antes = document.title; document.title = "Olyvia · Equipas"; return () => { document.title = antes; }; }, []);

  const empresas = useMemo(() => empresasDasEquipas(
    activeCompany ? { id: activeCompany.id, nome: activeCompany.name } : null, gestora, edificios.flatMap((b) => b.empresas ?? []),
  ), [activeCompany, gestora, edificios]);
  const abertas = useMemo(() => {
    const m = new Map<string, number>();
    for (const o of ocorrencias as OcorrenciaResumo[]) if (o.responsavel_pessoa_id && o.estado !== "resolvida") m.set(o.responsavel_pessoa_id, (m.get(o.responsavel_pessoa_id) ?? 0) + 1);
    return m;
  }, [ocorrencias]);

  return (
    <div className="space-y-6" data-testid="bmg-equipas">
      <Cabecalho
        migalha="Pessoas do RH da Olyvia"
        titulo="Equipas"
        texto="Quem trabalha em cada empresa, em que edifícios e com que carga esta semana."
      />
      <NotaApoio icone={Users}>
        Fichas geridas no módulo RH da Olyvia. Aqui só se consulta; as atribuições fazem-se nas ocorrências, limpezas, turnos e revisões.
        {" "}Horários, edifícios atribuídos e carga semanal chegam na fase {FASE.equipas}.
      </NotaApoio>
      {gestora && carregando ? <Carregando /> : null}
      {empresas.length === 0 ? <VazioIlustrado titulo="Sem empresa ativa." /> : empresas.map((e) => (
        <SeccaoEmpresa key={e.id} empresa={e} ativa={e.id === activeCompany?.id} abertasDe={(id) => abertas.get(id) ?? 0}
          verOcorrencias={verOcorrencias} podeAbrirRh={tem("hr.pessoas.view")} />
      ))}
    </div>
  );
}

export default EquipasPagina;
