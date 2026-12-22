// 22/12/2026: o portal de um cliente, aberto com a ligação dele, sem conta e sem palavra-passe: os seus edifícios em 3D, os alertas,
// os documentos, os pedidos e a avença. O código vai depois do «#» (nunca chega ao servidor das páginas). A base só devolve o que é
// deste cliente e confirma cada ação (migração 20270169600000). Os ecrãs são os do portal que a equipa vê: muda só de onde se lê.
import { useEffect, useLayoutEffect, useState, type ReactNode } from "react";
import { useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useTemaEmpresa } from "@/hooks/useTemaEmpresa";
import { abrirPortal, desligarPortal, ligarPortal, type Instantaneo, type Portal as Ligacao } from "@/lib/bms/ligacaoPortal";
import { Predio } from "@/components/bms/Predio";
import { BotaoPrincipal, Carregando } from "@/components/bms/pecas";
import { codigoDaLigacao } from "@/components/bms/percurso/regrasPercurso";
import { Portal } from "@/components/bms/portal/PaginaPortalCliente";
import type { ClientePortal } from "@/components/bms/portal/regrasPortal";

const TEMA = { tema: "bmg" as const, corAcento: null, modulos: { bmg_estetica: true } };
type Estado = { fase: "a_abrir" | "fechada" | "falhou" } | { fase: "aberta"; cliente: ClientePortal; empresa: string };

/** Outra ligação aberta no mesmo separador só muda o que está depois do «#»: a página recomeça com o código novo. */
export default function MeuPortal() {
  const codigo = codigoDaLigacao(useLocation().hash);
  return <Pagina key={codigo ?? "sem"} codigo={codigo} />;
}

function Pagina({ codigo }: { codigo: string | null }) {
  useTemaEmpresa(TEMA);
  // uma memória só desta página: o que a equipa tem lido noutro separador não se mistura com o que o cliente pode ver
  const [qc] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: 1, staleTime: 20_000, refetchOnWindowFocus: true } } }));
  const [estado, setEstado] = useState<Estado>({ fase: codigo ? "a_abrir" : "fechada" }), [vez, setVez] = useState(0);

  useLayoutEffect(() => {
    if (!codigo) return;
    let vivo = true;
    const ligacao: Ligacao = abrirPortal(codigo);
    setEstado({ fase: "a_abrir" });
    ligacao.ler().then((r) => {
      if (!vivo) return;
      if (r.error) return setEstado({ fase: r.error.code === "42501" ? "fechada" : "falhou" });
      const d = r.data as Instantaneo, cliente = d.clientes?.[0] as unknown as ClientePortal | undefined;
      if (!cliente) return setEstado({ fase: "falhou" });
      ligarPortal(ligacao, d.org);
      setEstado({ fase: "aberta", cliente, empresa: d.empresa ?? "BMG Services" });
    }, () => { if (vivo) setEstado({ fase: "falhou" }); });
    return () => { vivo = false; desligarPortal(ligacao); qc.clear(); };
  }, [codigo, qc, vez]);

  useEffect(() => {
    const antes = document.title, novas = [["robots", "noindex, nofollow"], ["referrer", "no-referrer"]].map(([n, c]) => Object.assign(document.createElement("meta"), { name: n, content: c }));
    document.title = "Os seus edifícios | BMG Services";
    document.head.append(...novas);
    return () => { document.title = antes; novas.forEach((m) => m.remove()); };
  }, []);

  return (
    <main className="bms-pagina min-h-[100dvh] bg-background px-4 pb-16 pt-6 text-foreground">
      <div className="mx-auto max-w-5xl">
        <p className="mb-6 text-lg font-bold">BMG Services</p>
        {estado.fase === "aberta" ? <QueryClientProvider client={qc}><Portal cliente={estado.cliente} /></QueryClientProvider>
          : estado.fase === "a_abrir" ? <Carregando texto="A abrir os seus edifícios…" />
            : estado.fase === "fechada" ? <Aviso titulo="Esta ligação já não está ativa" texto="Peça uma nova à BMG Services." />
              : <Aviso titulo="Não conseguimos abrir o seu portal" texto="Tente outra vez daqui a pouco. Se continuar, fale com a BMG Services."><BotaoPrincipal onClick={() => setVez((v) => v + 1)}>Tentar outra vez</BotaoPrincipal></Aviso>}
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
