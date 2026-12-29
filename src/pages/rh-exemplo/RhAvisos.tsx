// «Avisos e prazos» do RH (29/12/2026): o que está por fazer, a empresa inteira por assunto, e o que cada empresa escolhe.
import { useSearchParams } from "react-router-dom";
import { Tabs, TabsContent, TabsTrigger } from "@/components/ui/tabs";
import { OlyviaLoader } from "@/components/ui/olyvia-loader";
import { NoOrganizationState } from "@/components/NoOrganizationState";
import { SemAcessoCard } from "@/components/rh-exemplo/SemAcessoCard";
import { useCompany } from "@/components/rh-exemplo/hooks/useCompany";
import { usePermissions } from "@/components/rh-exemplo/hooks/usePermissions";
import { HeroRh } from "@/components/rh-exemplo/visual/HeroRh";
import { CLASSE_SEPARADOR_RH, ListaSeparadoresRh } from "@/components/rh-exemplo/visual/SeparadoresRh";
import { Configurar } from "@/components/bms/rh/avisos/Configurar";
import { ListaAvisos } from "@/components/bms/rh/avisos/ListaAvisos";
import { PainelFerias, PainelFormacao, PainelMedicina, PainelSalarios } from "@/components/bms/rh/avisos/Paineis";

const PAINEIS = ["medicina", "formacao", "ferias", "salarios", "configurar"] as const;

export default function RhAvisos() {
  const { activeCompany, isLoading } = useCompany();
  const { hasPermission, loading } = usePermissions();
  const [params, setParams] = useSearchParams();
  if (isLoading || loading) return <OlyviaLoader />;
  if (!activeCompany) return <NoOrganizationState />;
  if (!hasPermission("hr.pessoas.vinculos.edit")) return <SemAcessoCard className="m-6" />;
  const ver = params.get("ver");
  const gere = hasPermission("hr.contratos.regras.gerir");
  // `?ver=contabilidade` (a ligação de um aviso) é a lista já filtrada por esse assunto.
  const aba = (PAINEIS as readonly string[]).includes(ver ?? "") && (ver !== "configurar" || gere) ? (ver as string) : "avisos";
  return (
    <div className="space-y-5">
      <HeroRh titulo="Avisos e prazos" subtitulo="O que falta fazer, antes de o prazo acabar" />
      <Tabs value={aba} onValueChange={(v) => setParams(v === "avisos" ? {} : { ver: v })} className="space-y-5">
        <ListaSeparadoresRh>
          <TabsTrigger value="avisos" className={CLASSE_SEPARADOR_RH}>A tratar</TabsTrigger>
          <TabsTrigger value="medicina" className={CLASSE_SEPARADOR_RH}>Medicina</TabsTrigger>
          <TabsTrigger value="formacao" className={CLASSE_SEPARADOR_RH}>Formação</TabsTrigger>
          <TabsTrigger value="ferias" className={CLASSE_SEPARADOR_RH}>Férias</TabsTrigger>
          <TabsTrigger value="salarios" className={CLASSE_SEPARADOR_RH}>Salários</TabsTrigger>
          {gere ? <TabsTrigger value="configurar" className={CLASSE_SEPARADOR_RH}>Configurar</TabsTrigger> : null}
        </ListaSeparadoresRh>
        <TabsContent value="avisos" className="mt-0"><ListaAvisos key={activeCompany.id + (ver ?? "")} tipoInicial={ver} /></TabsContent>
        <TabsContent value="medicina" className="mt-0"><PainelMedicina /></TabsContent>
        <TabsContent value="formacao" className="mt-0"><PainelFormacao /></TabsContent>
        <TabsContent value="ferias" className="mt-0"><PainelFerias /></TabsContent>
        <TabsContent value="salarios" className="mt-0"><PainelSalarios key={activeCompany.id} /></TabsContent>
        <TabsContent value="configurar" className="mt-0"><Configurar key={activeCompany.id} /></TabsContent>
      </Tabs>
    </div>
  );
}
