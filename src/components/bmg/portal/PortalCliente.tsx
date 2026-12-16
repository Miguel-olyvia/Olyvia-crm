// BMG-Services (fase 5): a área do cliente do portal BMG (/portal-edificio). O cliente entra pelo mesmo /auth (portal-login) e não
// tem anew_users: o /auth manda-o para aqui quando bmg_portal_eu().acesso = true (lib/auth/destinoLogin.ts). Aqui:
//  - sem sessão → /auth; conta sem acesso (suspenso, revogado ou não é cliente BMG) → aviso e «Sair»;
//  - primeiro acesso → aviso de privacidade (RGPD) a aceitar (bmg_portal_aceitar_privacidade);
//  - o seu edifício (escolha, se tiver mais de um), fiel ao protótipo: ocorrências, contratos, faturas, relatórios enviados e
//    «Fazer pedido»; aprovar/recusar estimativas com código SMS.
// O tema é o da BMG (classe tema-bmg no <html> enquanto a página está aberta). O ecrã só mostra o que o servidor manda.
// F2d (16/12): bmg_portal_eu() devolve `tipo` e `propostas`. Um prospect (sem edifícios) vê só as suas propostas (PropostaCliente:
// apresentação, escolher o pacote, aceitar com SMS ou recusar); um cliente que também tenha propostas vê as duas coisas; um
// prospect sem nenhuma proposta visível (estado «sem_proposta») vê uma mensagem clara.
import { useEffect, useState, type ReactNode } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { LogOut, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { NativeSelect } from "@/components/ui/native-select";
import { supabase } from "@/integrations/supabase/client";
import { useTemaEmpresa } from "@/hooks/useTemaEmpresa";
import { useAceitarPrivacidade, usePortalEu, usePortalLer, usePortalPedir, usePortalRelatorioCliente } from "@/hooks/bmg/usePortalCliente";
import { emPreparacao } from "@/hooks/bmg/rpcBmg";
import type { EstimativaPortal, PortalEu } from "@/hooks/bmg/tiposF5";
import { Carregando, ErroLeitura } from "../pecas";
import { DocumentoRelatorio, MarcaBmg } from "../relatorio/DocumentoRelatorio";
import { DialogoDecidirEstimativa } from "./DialogoDecidirEstimativa";
import { PropostasDoCliente } from "./PropostaCliente";
import { VistaPortal } from "./VistaPortal";
import "../documento.css";

const TEMA = { tema: "bmg" as const, corAcento: null };
type Sessao = "a_ver" | "sem" | "com";

export function PortalCliente() {
  const navigate = useNavigate();
  const [sessao, setSessao] = useState<Sessao>("a_ver");
  useTemaEmpresa(TEMA);

  useEffect(() => {
    let vivo = true;
    supabase.auth.getSession().then(({ data }) => { if (vivo) setSessao(data.session ? "com" : "sem"); });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((evento, s) => {
      if (evento === "SIGNED_OUT" || !s) setSessao("sem");
    });
    return () => { vivo = false; subscription.unsubscribe(); };
  }, []);
  useEffect(() => { const antes = document.title; document.title = "BMG-Services · Área de cliente"; return () => { document.title = antes; }; }, []);

  const eu = usePortalEu(sessao === "com");
  const sair = async () => { await supabase.auth.signOut(); navigate("/auth", { replace: true }); };

  if (sessao === "sem") return <Navigate to="/auth" replace />;
  return (
    <div className="bmg-mod bmg-entra min-h-screen bg-background px-3 py-6 sm:px-6" data-testid="bmg-portal-cliente">
      <main className="mx-auto max-w-6xl space-y-4">
        {sessao === "a_ver" || eu.isLoading ? <Carregando />
          : eu.isError ? (emPreparacao(eu.error) ? <SemAcesso eu={{ acesso: false }} aoSair={sair} /> : <ErroLeitura erro={eu.error} aoTentar={() => eu.refetch()} />)
          : !eu.data?.acesso ? <SemAcesso eu={eu.data ?? { acesso: false }} aoSair={sair} />
          : !eu.data.utilizador?.privacidade_em ? <AvisoPrivacidade eu={eu.data} aoSair={sair} />
          : <AreaCliente eu={eu.data} aoSair={sair} />}
      </main>
    </div>
  );
}

function Cartao({ children }: { children: ReactNode }) {
  return <div className="bmg-doc portal-c mx-auto max-w-xl"><div className="pc-topo"><MarcaBmg /><span>Área de cliente</span></div><div className="pc-corpo">{children}</div></div>;
}

function SemAcesso({ eu, aoSair }: { eu: PortalEu; aoSair: () => void }) {
  const texto = eu.estado === "sem_proposta" ? "A proposta que lhe enviámos já não está disponível no portal: foi retirada, expirou ou já foi tratada. Se precisar dela, fale com o seu comercial."
    : eu.estado === "suspenso" ? "O seu acesso ao portal está suspenso. Fale com o seu gestor de Facility Management."
    : eu.estado === "revogado" ? "O seu acesso ao portal terminou. Se precisar de voltar a entrar, peça ao seu gestor de Facility Management."
    : eu.estado === "convidado" ? "O seu acesso ainda não está ativo. Use o convite que recebeu por email ou fale com o seu gestor."
    : "Esta conta não tem acesso ao portal do cliente BMG-Services.";
  return (
    <Cartao>
      <h1 className="text-xl font-bold">{eu.estado === "sem_proposta" ? "Sem propostas disponíveis" : "Sem acesso ao portal"}</h1>
      <p>{texto}</p>
      <div><Button type="button" variant="outline" className="gap-1.5" onClick={aoSair}><LogOut className="h-4 w-4" aria-hidden="true" />Sair</Button></div>
    </Cartao>
  );
}

function AvisoPrivacidade({ eu, aoSair }: { eu: PortalEu; aoSair: () => void }) {
  const aceitar = useAceitarPrivacidade();
  return (
    <Cartao>
      <h1 className="flex items-center gap-2 text-xl font-bold"><ShieldCheck className="h-5 w-5" aria-hidden="true" />Antes de entrar: privacidade</h1>
      <p>Olá{eu.utilizador?.nome ? `, ${eu.utilizador.nome}` : ""}. Para lhe dar acesso ao portal tratamos apenas o seu nome, email, telemóvel e cargo{eu.utilizador?.entidade ? ` na ${eu.utilizador.entidade}` : ""}.</p>
      <ul className="list-disc space-y-1 ps-5 text-sm">
        <li>O telemóvel serve só para o código SMS de confirmar decisões (estimativas ou a aceitação de uma proposta).</li>
        <li>Os registos de acesso são guardados 24 meses.</li>
        <li>Se o acesso terminar, os seus dados são anonimizados ao fim de 12 meses.</li>
        <li>Pode pedir ao seu gestor de Facility Management a remoção do acesso a qualquer momento.</li>
      </ul>
      <div className="flex flex-wrap gap-2">
        <Button type="button" disabled={aceitar.isPending} onClick={() => aceitar.mutate(undefined)}>{aceitar.isPending ? "A registar…" : "Li e aceito"}</Button>
        <Button type="button" variant="outline" onClick={aoSair}>Sair</Button>
      </div>
    </Cartao>
  );
}

function AreaCliente({ eu, aoSair }: { eu: PortalEu; aoSair: () => void }) {
  const eds = eu.edificios ?? [];
  const [escolhido, setEscolhido] = useState<string | null>(null);
  const id = escolhido && eds.some((b) => b.id === escolhido) ? escolhido : eds[0]?.id ?? null;
  const ler = usePortalLer(id);
  const pedir = usePortalPedir();
  const [decidir, setDecidir] = useState<{ x: EstimativaPortal; aprovar: boolean; titulo: string } | null>(null);
  const [relatorio, setRelatorio] = useState<{ mes: string | null } | null>(null);

  const propostas = eu.propostas ?? [];
  const topo = (
    <span className="flex flex-wrap items-center gap-3">
      <span className="text-sm">{eu.utilizador?.nome}</span>
      <Button type="button" size="sm" variant="outline" className="gap-1.5" onClick={aoSair}><LogOut className="h-4 w-4" aria-hidden="true" />Sair</Button>
    </span>
  );
  // F2d: as propostas (prospect, ou cliente que também tem propostas) aparecem primeiro
  const blocoPropostas = propostas.length ? <PropostasDoCliente propostas={propostas} topo={eds.length ? undefined : topo} /> : null;
  if (!eds.length && blocoPropostas) return blocoPropostas;
  if (!eds.length) {
    return (
      <Cartao>
        <h1 className="text-xl font-bold">Sem edifícios</h1>
        <p>O seu acesso ainda não tem edifícios associados. Fale com o seu gestor de Facility Management.</p>
        <div><Button type="button" variant="outline" onClick={aoSair}>Sair</Button></div>
      </Cartao>
    );
  }
  return (
    <>
      {blocoPropostas}
      {eds.length > 1 ? (
        <label className="flex max-w-sm flex-col gap-1 text-sm">
          <span className="font-semibold">Edifício</span>
          <NativeSelect value={id ?? ""} onValueChange={setEscolhido} options={eds.map((b) => ({ value: b.id, label: b.nome }))} />
        </label>
      ) : null}
      {ler.isError ? <ErroLeitura erro={ler.error} aoTentar={() => ler.refetch()} /> : ler.isLoading || !ler.data ? <Carregando /> : (
        <VistaPortal
          p={ler.data}
          topo={topo}
          pedindo={pedir.isPending}
          aoPedir={(dados) => pedir.mutateAsync({ edificio: id!, dados })}
          aoDecidir={(x, aprovar) => {
            const oc = ler.data?.ocorrencias.find((o) => o.estimativa?.id === x.id);
            setDecidir({ x, aprovar, titulo: oc?.titulo ?? "Estimativa" });
          }}
          aoAbrirRelatorio={(mes) => setRelatorio({ mes })}
        />
      )}
      {decidir ? <DialogoDecidirEstimativa x={decidir.x} aprovar={decidir.aprovar} titulo={decidir.titulo} aoFechar={() => setDecidir(null)} /> : null}
      {relatorio && id ? <DialogoRelatorioCliente edificio={id} mes={relatorio.mes} aoFechar={() => setRelatorio(null)} /> : null}
    </>
  );
}

function DialogoRelatorioCliente({ edificio, mes, aoFechar }: { edificio: string; mes: string | null; aoFechar: () => void }) {
  const q = usePortalRelatorioCliente(edificio, mes, true);
  return (
    <Dialog open onOpenChange={(a) => { if (!a) aoFechar(); }}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle>Relatório mensal</DialogTitle>
          <DialogDescription>Relatório de Facility Management enviado pelo seu gestor.</DialogDescription>
        </DialogHeader>
        {q.isError ? <ErroLeitura erro={q.error} /> : q.isLoading || !q.data ? <Carregando /> : (
          <>
            <div className="bmg-nao-imprimir flex justify-end"><Button type="button" size="sm" variant="outline" onClick={() => window.print()}>Imprimir ou guardar em PDF</Button></div>
            <DocumentoRelatorio doc={q.data.documento} versao={q.data.versao} enviadoEm={q.data.enviado_em} retificacao={q.data.retificacao} />
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

export default PortalCliente;
