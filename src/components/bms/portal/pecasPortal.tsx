// Peças do portal do cliente: a janela dos formulários e o chip do estado de um pedido em palavras simples.
import type { FormEvent, ReactNode } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { EstadoPedido } from "@/lib/bms/tiposOperacao";
import { BotaoPrincipal, BotaoSecundario, Chip, Etiqueta } from "../pecas";
import { ESTADO_PARA_CLIENTE } from "./regrasPortal";

export function ChipEstadoCliente({ estado }: { estado: EstadoPedido }) {
  const e = ESTADO_PARA_CLIENTE[estado];
  return <Chip tom={e.tom}>{e.rotulo}</Chip>;
}

/** A janela dos formulários do portal. No telemóvel ocupa o ecrã inteiro: o corpo rola e os botões ficam sempre à vista. */
export function JanelaPortal({
  etiqueta, titulo, descricao, erro, aGravar, rotuloEnviar, aoSubmeter, fechar, rodape, children,
}: {
  etiqueta: string;
  titulo: string;
  descricao: string;
  erro: string | null;
  aGravar: boolean;
  rotuloEnviar: string;
  aoSubmeter: () => void;
  fechar: () => void;
  /** Substitui os botões (por exemplo, depois de enviar com um aviso). */
  rodape?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Dialog open onOpenChange={(o) => !o && fechar()}>
      <DialogContent className="flex h-[100dvh] max-h-[100dvh] w-full max-w-full flex-col gap-0 overflow-hidden rounded-none p-0 sm:h-auto sm:max-h-[92dvh] sm:max-w-xl sm:rounded-none [&>button]:h-11 [&>button]:w-11">
        <form
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            aoSubmeter();
          }}
          className="flex min-h-0 flex-1 flex-col"
        >
          <DialogHeader className="space-y-1 border-b border-border p-5 pr-14 text-left">
            <Etiqueta>{etiqueta}</Etiqueta>
            <DialogTitle className="break-words text-2xl">{titulo}</DialogTitle>
            <DialogDescription>{descricao}</DialogDescription>
          </DialogHeader>
          <fieldset disabled={aGravar || !!rodape} className="min-h-0 flex-1 space-y-5 overflow-y-auto p-5">
            {children}
          </fieldset>
          <div className="space-y-2 border-t border-border bg-background p-4">
            {erro ? <p role="alert" className="text-sm text-destructive">{erro}</p> : null}
            {rodape ?? (
              <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <BotaoSecundario type="button" onClick={fechar}>Cancelar</BotaoSecundario>
                <BotaoPrincipal type="submit" disabled={aGravar}>{aGravar ? "A enviar…" : rotuloEnviar}</BotaoPrincipal>
              </div>
            )}
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Lista de escolha de um ativo (rádios com pesquisa). Alvos de 44 px. */
export function ListaEscolhaAtivo<T extends { id: string; nome: string; codigo: string | null; piso: string | null }>({
  nome, ativos, escolhido, aoEscolher, vazio,
}: {
  nome: string;
  ativos: readonly T[];
  escolhido: string;
  aoEscolher: (id: string) => void;
  vazio: string;
}) {
  return (
    <ul role="radiogroup" aria-label="Equipamentos" className="max-h-64 overflow-y-auto border border-border">
      {ativos.map((a) => (
        <li key={a.id} className="border-b border-border last:border-b-0">
          <label className="flex min-h-11 cursor-pointer items-center gap-3 px-3 py-2 text-sm has-[:checked]:bg-accent has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring">
            <input type="radio" name={nome} value={a.id} checked={escolhido === a.id} onChange={() => aoEscolher(a.id)} className="h-4 w-4 shrink-0" />
            <span className="min-w-0 break-words">
              {a.nome}
              {[a.codigo, a.piso].filter(Boolean).length ? (
                <span className="text-muted-foreground"> · {[a.codigo, a.piso].filter(Boolean).join(" · ")}</span>
              ) : null}
            </span>
          </label>
        </li>
      ))}
      {ativos.length === 0 ? <li className="px-3 py-3 text-sm text-muted-foreground">{vazio}</li> : null}
    </ul>
  );
}
