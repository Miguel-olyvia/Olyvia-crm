// 4/12/2026 (Rúben: «aqui precisamos de ter possibilidade de editar info do técnico e gerir acessos»). A ficha do técnico (nome, apelido e
// ofícios, gravados no RH) aberta fora do Estúdio da obra: na página Equipas de obra e na área dos acessos (Utilizadores e perfis).
// É a mesma janela do separador Equipa do Estúdio (EditarFuncoesTecnico), carregada só quando se abre.
import { lazy, Suspense, useMemo } from "react";
import { TECS } from "@/emylia/motor";
import { useCatalogoDoEstudio } from "@/pages/prototipo-estudio/catalogoDoEstudio";
import { usarTecnicos, type FichaTecnico } from "./tecnicos";

const EditarFuncoes = lazy(() => import("../estudioObra/NovaPessoaNaObra").then((m) => ({ default: m.EditarFuncoesTecnico })));

export function EditarTecnico({ id, fechar, aoMudar }: { id: string; fechar: () => void; aoMudar?: () => void }) {
  const { S } = useCatalogoDoEstudio();
  const oficios = useMemo(() => (S?.custos?.perfis ?? []).map((x) => ({ id: x.id, n: x.n })), [S?.custos?.perfis]);
  const t = TECS.find((x) => x.id === id) as FichaTecnico | undefined;
  if (!t) return null;
  // grava no RH e muda já a lista desta página (sem recarregar)
  const gravado = (novo: FichaTecnico) => {
    const lista = [...((S?.tecnicos ?? TECS) as FichaTecnico[]).filter((x) => x.id !== novo.id), novo];
    if (S) S.tecnicos = lista;
    usarTecnicos(lista);
    aoMudar?.();
  };
  return (
    <Suspense fallback={null}>
      <EditarFuncoes tecnico={t} oficios={oficios} fechar={fechar} aoGravar={gravado}
        aoCriarOficio={(o) => { if (S?.custos && !S.custos.perfis.some((x) => x.id === o.id)) S.custos.perfis.push({ id: o.id, n: o.n, salario: null }); }} />
    </Suspense>
  );
}
