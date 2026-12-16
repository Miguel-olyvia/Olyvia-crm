// BMG-Services (fase 5): o botão que escolhe uma fotografia e a carrega no bucket privado bmg-fotos (valida o tipo e o tamanho antes;
// o servidor volta a verificar) e a regista com bmg_registar_foto. Erros em toast.
import { useRef, type ChangeEvent } from "react";
import { Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "@/hooks/use-toast";
import { useCarregarFoto, validarFicheiroFoto, type PedidoCarregar } from "@/hooks/bmg/useFotos";

const ACEITES = "image/jpeg,image/png,image/webp";

/** Botão que abre a escolha de ficheiro e carrega (valida tipo e tamanho antes; o servidor volta a verificar). */
export function BotaoCarregar({ rotulo, pedido, variante = "default", disabled }: {
  rotulo: string;
  pedido: Omit<PedidoCarregar, "ficheiro">;
  variante?: "default" | "outline";
  disabled?: boolean;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const carregar = useCarregarFoto();
  const escolher = (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    const erro = validarFicheiroFoto(f);
    if (erro) { toast({ title: "Não foi possível", description: erro, variant: "destructive" }); return; }
    carregar.mutate({ ...pedido, ficheiro: f });
  };
  return (
    <>
      <input ref={ref} type="file" accept={ACEITES} className="sr-only" tabIndex={-1} aria-hidden="true" onChange={escolher} />
      <Button type="button" size="sm" variant={variante} className="gap-1.5" disabled={disabled || carregar.isPending} onClick={() => ref.current?.click()}>
        <Upload className="h-4 w-4" aria-hidden="true" />{carregar.isPending ? "A carregar…" : rotulo}
      </Button>
    </>
  );
}
