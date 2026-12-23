// 23/12/2026: a porta dos fornecedores e subcontratados da BMG Services, sem conta (/bmg/parceiro#código, migração 20270170800000).
// A base diz de quem é a ligação: o fornecedor gere os serviços, os técnicos e a agenda; um técnico dele abre o Pulse, igual ao dos
// técnicos da casa. O código vai depois do «#», que nunca chega ao servidor das páginas.
import { useEffect, useLayoutEffect, useState, type ReactNode } from "react";
import { useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useTemaEmpresa } from "@/hooks/useTemaEmpresa";
import { supabase } from "@/integrations/supabase/client";
import { desligarPortal, ligarPortal } from "@/lib/bms/ligacaoPortal";
import { abrirPortalDoTecnico } from "@/lib/bms/ligacaoParceiro";
import { Predio } from "@/components/bms/Predio";
import { BotaoPrincipal, Carregando } from "@/components/bms/pecas";
import { PortalFornecedor, type ChamarParceiro } from "@/components/bms/fornecedores/PortalFornecedor";
import type { VistaFornecedor } from "@/components/bms/fornecedores/regrasFornecedores";
import { codigoDaLigacao } from "@/components/bms/percurso/regrasPercurso";
import { Pulse } from "@/components/bms/pulse/Pulse";

const TEMA = { tema: "bmg" as const, corAcento: null, modulos: { bmg_estetica: true } };
type VistaTecnico = { quem: "tecnico"; org: string; pessoa_id: string; fornecedor: string };
type Estado = { fase: "a_abrir" | "fechada" | "falhou" } | { fase: "fornecedor"; vista: VistaFornecedor } | { fase: "tecnico"; vista: VistaTecnico };

export default function PortalParceiro() {
  const codigo = codigoDaLigacao(useLocation().hash);
  return <Pagina key={codigo ?? "sem"} codigo={codigo} />;
}

function Pagina({ codigo }: { codigo: string | null }) {
  useTemaEmpresa(TEMA);
  // uma memória só desta página: não se mistura com o que uma pessoa da equipa tenha aberto noutro separador
  const [qc] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: 1, staleTime: 20_000, refetchOnWindowFocus: true } } }));
  const [estado, setEstado] = useState<Estado>({ fase: codigo ? "a_abrir" : "fechada" }), [vez, setVez] = useState(0);

  useLayoutEffect(() => {
    if (!codigo) return;
    let vivo = true;
    const portal = abrirPortalDoTecnico(codigo);
    setEstado({ fase: "a_abrir" });
    portal.ler().then((r) => {
      if (!vivo) return;
      if (r.error) return setEstado({ fase: r.error.code === "42501" ? "fechada" : "falhou" });
      const vista = r.data as VistaFornecedor | VistaTecnico;
      if (vista.quem === "tecnico") { ligarPortal(portal, vista.org); setEstado({ fase: "tecnico", vista }); }
      else setEstado({ fase: "fornecedor", vista });
    }, () => { if (vivo) setEstado({ fase: "falhou" }); });
    return () => { vivo = false; desligarPortal(portal); qc.clear(); };
  }, [codigo, qc, vez]);

  useEffect(() => {
    const antes = document.title, novas = [["robots", "noindex, nofollow"], ["referrer", "no-referrer"]].map(([n, c]) => Object.assign(document.createElement("meta"), { name: n, content: c }));
    document.title = "BMG Services";
    document.head.append(...novas);
    return () => { document.title = antes; novas.forEach((m) => m.remove()); };
  }, []);

  const [chamar] = useState((): ChamarParceiro => async (nome, a) => {
    // as funções bmg_beta_* não estão nos tipos gerados da base
    const { data, error } = await (supabase as any).rpc(nome, { p_codigo: codigo, ...a });
    if (error) throw error;
    return data;
  });

  if (estado.fase === "tecnico") return <main className="bms-pagina min-h-[100dvh] bg-background text-foreground"><QueryClientProvider client={qc}><Pulse pessoaId={estado.vista.pessoa_id} /></QueryClientProvider></main>;
  return (
    <main className="bms-pagina min-h-[100dvh] bg-background px-4 pb-16 pt-6 text-foreground">
      <div className="mx-auto max-w-4xl">
        <p className="mb-6 text-lg font-bold">BMG Services</p>
        {estado.fase === "fornecedor" ? <QueryClientProvider client={qc}><PortalFornecedor inicial={estado.vista} chamar={chamar} /></QueryClientProvider>
          : estado.fase === "a_abrir" ? <Carregando texto="A abrir…" />
            : estado.fase === "fechada" ? <Aviso titulo="Esta ligação já não está ativa" texto="Peça uma nova a quem lha enviou." />
              : <Aviso titulo="Não conseguimos abrir a página" texto="Tente outra vez daqui a pouco. Se continuar, fale com a BMG Services."><BotaoPrincipal onClick={() => setVez((v) => v + 1)}>Tentar outra vez</BotaoPrincipal></Aviso>}
      </div>
    </main>
  );
}

function Aviso({ titulo, texto, children }: { titulo: string; texto: string; children?: ReactNode }) {
  return (
    <div className="mx-auto max-w-md space-y-3 pt-10 text-center">
      <Predio semente="aviso" humor="dorme" className="mx-auto h-28" />
      <h1 className="text-balance text-2xl font-bold">{titulo}</h1>
      <p className="text-muted-foreground">{texto}</p>
      {children}
    </div>
  );
}
