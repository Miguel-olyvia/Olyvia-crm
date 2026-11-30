// 30/11: a miniatura de uma linha da lista de produtos. Ordem: a foto real do produto (como sempre) > a imagem fixa do 3D (só se o produto resolve um GLB próprio e a linha já entrou
// no ecrã) > o ícone da caixa. O ícone aparece enquanto a imagem carrega, quando o desenho falha e quando o produto não tem GLB próprio. Imagem fixa, sem rotação nem animação:
// o movimento reduzido fica respeitado de raiz (a imagem aparece, sem efeito nenhum).
import { useRef, useState } from "react";
import { FotoOuIlustracao, Ilustracao, fotoPrincipal, type IlustracaoKey } from "../ilustracoes";
import type { PedidoMiniatura } from "./pedidoMiniatura";
import { useMiniatura3D } from "./useMiniatura3D";

interface Props { fotos?: readonly string[] | null; nome: string; k: IlustracaoKey | undefined | null; pedido: PedidoMiniatura | null }

export function Miniatura3DOuIlustracao({ fotos, nome, k, pedido }: Props) {
  if (fotoPrincipal(fotos)) return <FotoOuIlustracao fotos={fotos} nome={nome} k={k} />;
  return <SoTresD nome={nome} k={k} pedido={pedido} />;
}

function SoTresD({ nome, k, pedido }: Omit<Props, "fotos">) {
  const ref = useRef<HTMLSpanElement>(null);
  const url = useMiniatura3D(ref, pedido);
  const [falhou, setFalhou] = useState<string | null>(null);
  return (
    <span ref={ref} className="inline-flex h-16 w-16 shrink-0 items-center justify-center">
      {url && falhou !== url
        ? <img data-testid="miniatura-3d" src={url} alt={nome} width={64} height={64} decoding="async" onError={() => setFalhou(url)} className="h-16 w-16 shrink-0 rounded-lg border border-border bg-muted object-contain" />
        : <Ilustracao k={k} />}
    </span>
  );
}
