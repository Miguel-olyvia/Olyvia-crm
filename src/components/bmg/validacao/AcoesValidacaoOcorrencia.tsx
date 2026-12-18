// BMG-Services (18/12): a ocorrência resolvida pelo técnico fica «Em verificação» até alguém com bmg.tarefas.validar a validar (ou a
// devolver com o motivo). Os botões vão no rodapé da ficha; só aparecem com a permissão e com a ocorrência em verificação.
import { useState } from "react";
import { Check, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useValidarTarefa } from "@/hooks/bmg/useValidacao";
import type { OcorrenciaResumo } from "@/hooks/bmg/tipos";
import { PERM_BMG, useTemBmg } from "../pecas";
import { DialogoCorrecao } from "./DialogoCorrecao";
import { emVerificacao } from "./SeloValidacao";

type Oc = Pick<OcorrenciaResumo, "id" | "titulo" | "numero" | "estado" | "validacao" | "responsavel_nome" | "edificio_nome">;

export function AcoesValidacaoOcorrencia({ o }: { o: Oc }) {
  if (!emVerificacao(o)) return null;
  return <Acoes o={o} />;
}

function Acoes({ o }: { o: Oc }) {
  const tem = useTemBmg();
  const validar = useValidarTarefa();
  const [corrigir, setCorrigir] = useState(false);
  const [feito, setFeito] = useState(false);
  if (!tem(PERM_BMG.tarefasValidar) || feito) return null;
  const titulo = `${o.numero ? `${o.numero} · ` : ""}${o.titulo}`;
  const chaves = [`ocorrencia:${o.id}`];
  return (
    <>
      <Button type="button" size="sm" variant="outline" className="gap-1.5" disabled={validar.isPending} onClick={() => setCorrigir(true)}>
        <RotateCcw className="h-4 w-4" aria-hidden="true" />Pedir correção
      </Button>
      <Button type="button" size="sm" className="gap-1.5" disabled={validar.isPending}
        onClick={() => { setFeito(true); validar.mutate({ tipo: "ocorrencia", id: o.id, chaves, titulo }, { onError: () => setFeito(false) }); }}>
        <Check className="h-4 w-4" aria-hidden="true" />Validar
      </Button>
      {corrigir ? (
        <DialogoCorrecao alvo={{ tipo: "ocorrencia", id: o.id, chaves, titulo, pessoa: o.responsavel_nome, edificio: o.edificio_nome }}
          aoFechar={() => setCorrigir(false)} aoFeito={() => setFeito(true)} />
      ) : null}
    </>
  );
}
