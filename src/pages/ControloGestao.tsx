/**
 * Controlo de Gestão (painel do CEO) · só para administradores (`controlo_gestao.view` + âmbito total; o servidor recusa o resto).
 *
 * O ecrã é a maquete aprovada (vault/gestao-geral/v2), gerada para a app por scripts/controlo-gestao/preparar-maquete.cjs.
 * Os números vêm em direto das RPCs `cg_*` (leitura das tabelas de cada módulo); nada é copiado nem guardado.
 */
import { useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { useDadosCG } from "@/hooks/controloGestao/useDadosCG";
import { MARKUP, arrancarMaquete } from "@/emylia/controloGestao/maquete/maquete.js";
import "@/emylia/controloGestao/maquete/maquete.css";

function Aviso({ titulo, texto }: { titulo: string; texto: string }) {
  return (
    <div className="mx-auto max-w-xl p-8 text-center">
      <h1 className="text-xl font-semibold">{titulo}</h1>
      <p className="mt-2 text-sm text-muted-foreground">{texto}</p>
    </div>
  );
}

export default function ControloGestao() {
  const { estado, dados, org } = useDadosCG();
  const raizRef = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  const navRef = useRef(navigate);
  navRef.current = navigate;

  useEffect(() => {
    const raiz = raizRef.current;
    if (!raiz || !dados) return;
    // o tema é o da app (classe «dark» no <html>)
    raiz.dataset.theme = document.documentElement.classList.contains("dark") ? "dark" : "light";
    raiz.innerHTML = MARKUP;
    let parar: (() => void) | null = null;
    try {
      parar = arrancarMaquete(structuredClone(dados.D), raiz, { ir: (rota) => navRef.current(rota) });
    } catch (e) {
      raiz.innerHTML = "";
      throw e;
    }
    return () => {
      parar?.();
      raiz.innerHTML = "";
    };
  }, [dados, org]);

  if (estado === "recusado") return <Aviso titulo="Só para administradores" texto="O Controlo de Gestão mostra a empresa inteira, por isso só abre para quem tem acesso total." />;
  if (estado === "indisponivel") return <Aviso titulo="Controlo de Gestão ainda não está disponível" texto="As leituras deste painel ainda não foram instaladas nesta base de dados." />;
  if (estado === "erro") return <Aviso titulo="Não foi possível ler os dados" texto="Tenta outra vez dentro de momentos." />;
  if (estado === "sem_organizacao") return <Aviso titulo="Escolhe uma empresa" texto="O painel mostra os dados da empresa aberta." />;

  return (
    <>
      {estado === "a_carregar" && (
        <div className="flex items-center justify-center gap-2 p-16 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> A ler os módulos…
        </div>
      )}
      <div ref={raizRef} className="cg-root" />
    </>
  );
}
