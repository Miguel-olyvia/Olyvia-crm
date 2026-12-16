// BMG-Services (fase 3, pendente na ficha): o separador Contratos do edifício (vContratosEd do protótipo): os contratos-avença deste
// edifício em cartões (CartoesContratos, sem o nome do edifício), o valor mensal em vigor e, dos contratos das outras empresas que
// a sessão só vê sem valores (gestor FM), os prazos. Clique = ficha do contrato (?contrato=) com as ações que o servidor permite.
// «Novo contrato» só com pode_criar (bmg.contratos.editar na dona do edifício).
import { Plus } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useContratos, usePrazosContratos } from "@/hooks/bmg/useContratos";
import type { FichaEdificio } from "@/hooks/bmg/tipos";
import { Carregando, EmPreparacao, ErroLeitura, Seccao, Vazio, fEur } from "../pecas";
import { FichaContrato } from "../contratos/FichaContrato";
import { FormContrato } from "../contratos/FormContrato";
import { CartoesContratos, TabelaPrazos } from "../contratos/ListaContratos";
import { prazosSoDePrazo } from "../contratos/regrasContratos";

export function SeparadorContratos({ ficha, verPrazos }: { ficha: FichaEdificio; verPrazos: boolean }) {
  const id = ficha.edificio.id;
  const lista = useContratos({ edificio_id: id });
  const prazos = usePrazosContratos({ edificio: id, ativo: verPrazos && !lista.emPreparacao });
  const [params, setParams] = useSearchParams();
  const [novo, setNovo] = useState(false);
  const aberto = params.get("contrato");
  const abrir = (c: string | null) => setParams((p) => { const n = new URLSearchParams(p); if (c) n.set("contrato", c); else n.delete("contrato"); return n; }, { replace: true });

  if (lista.emPreparacao) return <EmPreparacao texto="Os contratos ainda não estão ligados à base de dados desta empresa." />;
  if (lista.erro) return <ErroLeitura erro={lista.erro} aoTentar={() => lista.recarregar()} />;
  if (lista.carregando) return <Carregando texto="A carregar os contratos…" />;

  const contratos = lista.contratos.filter((c) => c.edificio_id === id);
  const mensal = contratos.filter((c) => c.estado === "ativo" || c.estado === "denunciado").reduce((a, c) => a + (Number(c.valor_mensal) || 0), 0);
  const soPrazos = prazosSoDePrazo(prazos.prazos.filter((p) => p.edificio_id === id), contratos);

  return (
    <div className="space-y-8" data-testid="bmg-sep-contratos">
      <Seccao titulo="Contratos (avenças)" texto={contratos.length ? `Um contrato por serviço · ${fEur(mensal)} por mês em vigor` : "Um contrato por serviço e por edifício."}
        acoes={lista.podeCriar ? <Button type="button" size="sm" className="gap-1.5" onClick={() => setNovo(true)}><Plus className="h-4 w-4" aria-hidden="true" />Novo contrato</Button> : null}>
        {contratos.length ? <CartoesContratos contratos={contratos} aoAbrir={abrir} comEdificio={false} />
          : !soPrazos.length ? <Vazio titulo="Sem contratos para este edifício" /> : null}
      </Seccao>
      {soPrazos.length ? (
        <Seccao titulo="Prazos dos contratos das outras empresas" texto="Só os prazos (renovação, denúncia e fim), sem valores.">
          <TabelaPrazos prazos={soPrazos} />
        </Seccao>
      ) : null}
      {aberto ? <FichaContrato key={aberto} id={aberto} aoFechar={() => abrir(null)} /> : null}
      {novo ? <FormContrato aoFechar={() => setNovo(false)} aoCriar={(c) => abrir(c)} /> : null}
    </div>
  );
}
