// O toque no botão do ponto: lê a posição uma vez, marca a entrada ou a saída, e diz como ficou. Serve ao botão grande e ao cartão.
import { useEffect, useRef, useState } from "react";
import { toast } from "@/hooks/use-toast";
import { lerPosicao, usePicar, type PosicaoLida } from "@/hooks/bms/usePontoBms";
import type { ErroLocalizacao } from "../pulse/regrasPulse";
import { entradaAberta, esquecida, type MeuPonto as Dados } from "./regrasPonto";

export const PORQUE: Record<ErroLocalizacao, string> = {
  negada: "A localização está bloqueada para esta página.",
  indisponivel: "O telemóvel não está a conseguir saber onde está.",
  tempo: "A localização está a demorar.",
  sem_suporte: "Este browser não dá a localização.",
};
/** Depois de marcar, o botão descansa: um segundo toque sem querer marcava logo a saída. */
export const DESCANSO_MS = 4_000;

export function useMarcacao(dados: Dados, agora: Date) {
  const picar = usePicar(), [aLer, setALer] = useState(false), [semPosicao, setSemPosicao] = useState<ErroLocalizacao | null>(null), [feito, setFeito] = useState<"entrada" | "saida" | null>(null);
  const montado = useRef(true), aMarcar = useRef(false), descanso = useRef<number>();
  useEffect(() => { montado.current = true; return () => { montado.current = false; window.clearTimeout(descanso.current); }; }, []);
  const aberta = entradaAberta(dados.picagens, agora), velha = aberta && esquecida(aberta, agora) ? aberta : null, dentro = aberta && !velha ? aberta : null;
  const sentido = dentro ? "saida" as const : "entrada" as const, ocupado = aLer || picar.isPending;

  async function marcar(posicao: PosicaoLida | null) {
    setSemPosicao(null);
    try {
      await picar.mutateAsync({ sentido, posicao });
      if (!montado.current) return;
      setFeito(sentido);
      descanso.current = window.setTimeout(() => setFeito(null), DESCANSO_MS);
    } catch { /* quem escreve já disse o que correu mal */ }
  }
  async function tocar() {
    if (ocupado || feito || aMarcar.current) return;
    aMarcar.current = true;
    try {
      setALer(true); setSemPosicao(null);
      const r = await lerPosicao();
      // quem mudou de ecrã enquanto se lia a posição já tinha tocado no botão: marca-se na mesma, ou diz-se que não ficou
      if (montado.current) setALer(false);
      if ("ok" in r) await marcar(r.ok);
      else if (montado.current) setSemPosicao(r.erro);
      else toast({ title: "O ponto não ficou marcado", description: `${PORQUE[r.erro]} Volta ao Ponto para o marcar.`, variant: "destructive" });
    } finally { aMarcar.current = false; }
  }
  return { dentro, velha, sentido, aLer, aGravar: picar.isPending, ocupado, feito, semPosicao, tocar: () => void tocar(), marcarSem: () => { if (!ocupado && !feito) void marcar(null); } };
}
export type Marcacao = ReturnType<typeof useMarcacao>;
