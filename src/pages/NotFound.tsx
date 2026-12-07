import { useLocation } from "react-router-dom";
import { useEffect } from "react";
import olyviaIcon from "@/assets/olyvia-icon.png";

// 7/12: a página que não existe com a cara da Olyvia (fundo branco, português, um só caminho de volta).
const NotFound = () => {
  const location = useLocation();

  useEffect(() => {
    console.error("404 Error: User attempted to access non-existent route:", location.pathname);
  }, [location.pathname]);

  return (
    <main className="flex min-h-[100dvh] items-center justify-center bg-background px-4">
      <div className="max-w-sm space-y-4 text-center">
        <img src={olyviaIcon} alt="" aria-hidden="true" className="mx-auto h-12 w-12" />
        <h1 className="text-2xl font-semibold tracking-tight">Esta página não existe</h1>
        <p className="text-[15px] text-muted-foreground">O endereço pode estar errado ou a página mudou de sítio.</p>
        <a href="/home" className="inline-flex min-h-11 items-center justify-center rounded-lg bg-primary px-5 text-sm font-medium text-primary-foreground hover:bg-primary/90">
          Voltar ao início
        </a>
      </div>
    </main>
  );
};

export default NotFound;
