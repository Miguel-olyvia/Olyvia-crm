// 4/12/2026 (Rúben: «eu preciso de uma área para super admin onde se gere acessos»; «e aqui também se atribuem permissões»).
// O separador «Acessos à Olyvia» da página Utilizadores e perfis: os links de entrada (técnicos de fora e primeira entrada de quem já
// tem conta), tirar acessos, editar o técnico e, para quem tem conta da empresa, «Perfil e permissões» abre a ficha do utilizador
// (o perfil e as permissões mudam-se aí). Está em hooks/ porque fala com a base (ver semBase.test.ts).
import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useCompany } from "@/contexts/CompanyContext";
import { TECS } from "@/emylia/motor";
import { useCatalogoDoEstudio } from "@/pages/prototipo-estudio/catalogoDoEstudio";
import { carregarEquipasObra, useEquipasObra } from "@/emylia/equipa/equipasObra";
import { AcessosTecnicosFora } from "@/emylia/equipa/AcessosTecnicosFora";
import { EditarTecnico } from "@/emylia/equipa/EditarTecnico";
import { useContasDaEquipa } from "./useContasDaEquipa";

export default function AbaAcessos({ aoVerPerfil }: { aoVerPerfil: (email: string) => void }) {
  const { activeCompany } = useCompany();
  const org = activeCompany?.id ?? null;
  const { S, aLer, erro } = useCatalogoDoEstudio();
  const equipas = useEquipasObra();
  // 9/12: dar contas da empresa com função, mudar a função, desativar e reativar
  const contas = useContasDaEquipa();
  const [editar, setEditar] = useState<string | null>(null);
  const [versao, setVersao] = useState(0);
  useEffect(() => { if (org) void carregarEquipasObra(supabase, org); }, [org]);
  const tecs = useMemo(() => [...TECS].sort((a, b) => a.n.localeCompare(b.n, "pt")), [S, versao]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="space-y-3">
      {aLer && !TECS.length && <p role="status" className="text-[15px] text-muted-foreground">A ler os técnicos do RH…</p>}
      {erro && <p className="text-sm text-amber-800 dark:text-amber-300">{erro}</p>}
      <AcessosTecnicosFora sb={org ? (supabase as unknown as Parameters<typeof AcessosTecnicosFora>[0]["sb"]) : null} org={org}
        empresa={activeCompany?.name ?? ""} tecs={tecs} equipas={equipas}
        aoVerPerfil={(a) => aoVerPerfil(a.email)} aoEditarTecnico={setEditar} contas={contas} />
      {editar && <EditarTecnico id={editar} fechar={() => setEditar(null)} aoMudar={() => setVersao((n) => n + 1)} />}
    </div>
  );
}
