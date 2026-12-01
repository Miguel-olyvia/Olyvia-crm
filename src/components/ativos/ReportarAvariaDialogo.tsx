/**
 * «Reportar uma avaria» (P9): a pessoa descreve o que se passa com um equipamento que tem consigo e a base avisa, pelo sino, quem gere os equipamentos. Chama só
 * `rpc_patrimonio_avaria_reportar`. A descrição tem de ter entre 5 e 500 caracteres (a mesma regra da base, que recusa o resto com ATV84): o erro aparece no campo e a base só é
 * chamada com uma descrição que serve. Os erros da base aparecem traduzidos. A meio do envio o diálogo não fecha (nem por Escape, nem fora, nem em Cancelar) e um segundo clique não
 * envia duas vezes. O estado do equipamento não muda com este aviso: quem trata decide.
 */
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { FOCO } from "@/components/ficha-comum/estilosAbas";
import { Envolvente, descricaoDoCampo } from "@/components/rh-exemplo/form/Campos";
import { useReportarAvaria } from "@/hooks/ativos/useMeusEquipamentos";
import { useTranslation } from "@/hooks/useTranslation";
import { cn } from "@/lib/utils";
import { AvisoAtivo } from "./AvisoAtivo";
import { DESCRICAO_MAX, descricaoValida, normalizarDescricao } from "./lib/meusEquipamentos";

/** O equipamento de que se reporta a avaria. */
export interface AvariaAlvo {
  id: string;
  nome: string;
}

interface Props {
  alvo: AvariaAlvo | null;
  aoFechar: () => void;
  /** Depois de enviar: a página avisa, com quantas pessoas ficaram a saber. */
  aoFeito?: (avisados: number) => void;
  /** Ao fechar, o foco volta ao botão que abriu o diálogo, salvo se isto devolver verdadeiro (a página já o pôs noutro sítio, por exemplo na confirmação). */
  focoFinal?: () => boolean;
}

const ID_DESCRICAO = "avaria-descricao";

function Formulario({ alvo, aoFechar, aoFeito, aoOcupado }: { alvo: AvariaAlvo; aoFechar: () => void; aoFeito?: Props["aoFeito"]; aoOcupado: (o: boolean) => void }) {
  const { t } = useTranslation();
  const { reportar } = useReportarAvaria();
  const [descricao, setDescricao] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [aEnviar, setAEnviar] = useState(false);
  // Um segundo clique antes de a base responder não envia um segundo aviso.
  const ocupado = useRef(false);
  // Com a descrição inválida o foco vai para o campo (e o erro lê-se como a sua descrição): o contador só serve para o efeito correr depois de o erro estar no ecrã.
  const campo = useRef<HTMLTextAreaElement>(null);
  const [recusas, setRecusas] = useState(0);
  useEffect(() => { if (recusas > 0) campo.current?.focus(); }, [recusas]);

  const enviar = async () => {
    if (ocupado.current) return;
    setAviso(null);
    if (!descricaoValida(descricao)) {
      setErro(t("ativos.avaria.valDescricao"));
      setRecusas((n) => n + 1);
      return;
    }
    setErro(null);
    ocupado.current = true;
    setAEnviar(true);
    aoOcupado(true);
    try {
      const r = await reportar(alvo.id, normalizarDescricao(descricao));
      if (r.ok) {
        aoFeito?.(r.avisados ?? 0);
        aoFechar();
      } else {
        setAviso(r.mensagem ?? t("ativos.erro.generico"));
      }
    } finally {
      ocupado.current = false;
      setAEnviar(false);
      aoOcupado(false);
    }
  };

  return (
    <form className="space-y-4" noValidate onSubmit={(e) => { e.preventDefault(); void enviar(); }}>
      <Envolvente id={ID_DESCRICAO} label={t("ativos.avaria.campo")} erro={erro}>
        <Textarea
          id={ID_DESCRICAO}
          ref={campo}
          rows={4}
          maxLength={DESCRICAO_MAX}
          value={descricao}
          disabled={aEnviar}
          aria-invalid={erro ? true : undefined}
          aria-describedby={descricaoDoCampo(ID_DESCRICAO, { erro })}
          className={cn("min-h-28", FOCO, erro && "border-destructive")}
          onChange={(e) => { setDescricao(e.target.value); setErro(null); }}
        />
        <p className="text-right text-xs tabular-nums text-muted-foreground">{t("ativos.avaria.contador", { n: descricao.length })}</p>
      </Envolvente>
      {aviso && <AvisoAtivo tom="erro" role="alert">{aviso}</AvisoAtivo>}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={aoFechar} disabled={aEnviar} className={cn("min-h-11", FOCO)}>{t("ativos.avaria.cancelar")}</Button>
        <Button type="submit" disabled={aEnviar} className={cn("min-h-11", FOCO)}>{t(aEnviar ? "ativos.avaria.aEnviar" : "ativos.avaria.enviar")}</Button>
      </DialogFooter>
    </form>
  );
}

export function ReportarAvariaDialogo({ alvo, aoFechar, aoFeito, focoFinal }: Props) {
  const { t } = useTranslation();
  // A meio do envio o diálogo não fecha: a resposta (e o aviso de «feito») perdia-se.
  const [aEnviar, setAEnviar] = useState(false);
  const impedir = (e: Event) => { if (aEnviar) e.preventDefault(); };
  return (
    <Dialog open={alvo !== null} onOpenChange={(aberto) => !aberto && !aEnviar && aoFechar()}>
      <DialogContent
        className="sm:max-w-md"
        closeLabel={t("ativos.avaria.fechar")}
        onEscapeKeyDown={impedir}
        onInteractOutside={impedir}
        onPointerDownOutside={impedir}
        onCloseAutoFocus={(e) => { if (focoFinal?.()) e.preventDefault(); }}
      >
        <DialogHeader>
          <DialogTitle>{t("ativos.avaria.titulo")}</DialogTitle>
          <DialogDescription>{alvo ? t("ativos.avaria.ajuda", { nome: alvo.nome }) : ""}</DialogDescription>
        </DialogHeader>
        {alvo && <Formulario key={alvo.id} alvo={alvo} aoFechar={aoFechar} aoFeito={aoFeito} aoOcupado={setAEnviar} />}
      </DialogContent>
    </Dialog>
  );
}
