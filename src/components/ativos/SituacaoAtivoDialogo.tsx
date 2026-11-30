/**
 * «Mudar situação» de um ativo (P2): em uso, em armazém, em reparação ou a devolver, com uma nota opcional. É só a situação de uso: o estado
 * (ativo ou desativado) não muda e o ativo continua a contar nos totais. Um ativo atribuído a uma pessoa não vai para armazém daqui (a base
 * recusa com ATV59): devolve-se no RH, e a opção diz-o antes de se tentar. Os erros da base aparecem traduzidos. A nota com mais de 500
 * caracteres é um erro do campo (junto dele, com o foco); o aviso de baixo é só para o que a base responde. A meio da gravação o diálogo
 * não fecha (nem por Escape, nem fora, nem em Cancelar), para não se perder a resposta.
 */
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FOCO } from "@/components/ficha-comum/estilosAbas";
import { CampoTexto } from "@/components/rh-exemplo/form/Campos";
import { useAtivoMutacoes } from "@/hooks/ativos/useAtivoMutacoes";
import { useTranslation } from "@/hooks/useTranslation";
import { cn } from "@/lib/utils";
import { AvisoAtivo } from "./AvisoAtivo";
import { LIMITES_ATIVO, SITUACOES_ATIVO, type Ativo, type SituacaoAtivo } from "./lib/tipos";

interface Props {
  ativo: Ativo | null;
  aoFechar: () => void;
  /** Ao fechar, devolve o foco a quem abriu (a página guarda a origem). */
  aoFecharFoco?: (e: Event) => void;
  /** Depois de gravar: o nome do ativo e a situação nova (a página avisa). */
  aoMudada?: (aviso: { nome: string; situacao: SituacaoAtivo }) => void;
}

interface FormularioProps {
  ativo: Ativo;
  aoFechar: () => void;
  aoMudada?: Props["aoMudada"];
  /** Diz ao diálogo se há uma gravação a meio (enquanto houver, não fecha). */
  aoOcupado: (ocupado: boolean) => void;
}

function Formulario({ ativo, aoFechar, aoMudada, aoOcupado }: FormularioProps) {
  const { t } = useTranslation();
  const { definirSituacao } = useAtivoMutacoes();
  const [escolhida, setEscolhida] = useState<SituacaoAtivo | null>(ativo.situacao ?? null);
  const [nota, setNota] = useState("");
  const [erroNota, setErroNota] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [aGuardar, setAGuardar] = useState(false);
  const ocupado = useRef(false);
  const formulario = useRef<HTMLFormElement>(null);

  const confirmar = async () => {
    if (ocupado.current) return;
    if (escolhida === null || escolhida === ativo.situacao) {
      setAviso(t("ativos.situacao.igual"));
      return;
    }
    if (nota.trim().length > LIMITES_ATIVO.notaSituacao) {
      setAviso(null);
      setErroNota(t("ativos.situacao.valNota"));
      formulario.current?.querySelector<HTMLElement>("#ativo-situacao-nota")?.focus();
      return;
    }
    setAviso(null);
    setErroNota(null);
    ocupado.current = true;
    setAGuardar(true);
    aoOcupado(true);
    try {
      const r = await definirSituacao(ativo.id, escolhida, nota.trim() === "" ? null : nota.trim());
      if (r.ok) {
        aoMudada?.({ nome: ativo.nome, situacao: escolhida });
        aoFechar();
      } else setAviso(r.mensagem ?? t("ativos.erro.generico"));
    } finally {
      ocupado.current = false;
      setAGuardar(false);
      aoOcupado(false);
    }
  };

  return (
    <form ref={formulario} className="space-y-4" noValidate onSubmit={(e) => { e.preventDefault(); void confirmar(); }}>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium leading-none">{t("ativos.situacao.legenda")}</legend>
        <div className="grid gap-2">
          {SITUACOES_ATIVO.map((s) => {
            // Atribuído a uma pessoa: só o RH o devolve (ATV59).
            const desligada = s === "em_armazem" && ativo.ligado;
            return (
              <label
                key={s}
                className={cn(
                  "flex min-h-11 items-start gap-2.5 rounded-xl border-[1.5px] px-3.5 py-3 text-sm transition-colors motion-reduce:transition-none",
                  desligada ? "cursor-not-allowed opacity-60" : "cursor-pointer hover:bg-muted/60",
                  "has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring has-[:checked]:border-primary has-[:checked]:bg-primary/5",
                )}
              >
                <input
                  type="radio" name="ativo-situacao" value={s} checked={escolhida === s} disabled={desligada}
                  onChange={() => { setEscolhida(s); setAviso(null); }} className="mt-0.5 h-4 w-4 shrink-0 accent-primary"
                />
                <span className="flex flex-col">
                  <span className="font-medium">{t(`ativos.situacao.${s}`)}</span>
                  <span className="text-xs text-muted-foreground">{t(`ativos.situacao.${s}.desc`)}</span>
                  {desligada && <span className="text-xs font-medium text-amber-800 dark:text-warning">{t("ativos.situacao.atribuido")}</span>}
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>
      <CampoTexto id="ativo-situacao-nota" label={t("ativos.situacao.nota")} valor={nota} onChange={(v) => { setNota(v); setErroNota(null); }} erro={erroNota} />
      {aviso && <AvisoAtivo tom="erro" role="alert">{aviso}</AvisoAtivo>}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={aoFechar} disabled={aGuardar} className={cn("min-h-11", FOCO)}>{t("ativos.sheet.cancelar")}</Button>
        <Button type="submit" disabled={aGuardar} className={cn("min-h-11", FOCO)}>{t("ativos.situacao.confirmar")}</Button>
      </DialogFooter>
    </form>
  );
}

export function SituacaoAtivoDialogo({ ativo, aoFechar, aoFecharFoco, aoMudada }: Props) {
  const { t } = useTranslation();
  // A meio da gravação o diálogo não fecha: a resposta (e o aviso de «guardado») perdia-se.
  const [aGravar, setAGravar] = useState(false);
  const impedir = (e: Event) => { if (aGravar) e.preventDefault(); };
  return (
    <Dialog open={ativo !== null} onOpenChange={(aberto) => !aberto && !aGravar && aoFechar()}>
      <DialogContent className="sm:max-w-md" onCloseAutoFocus={aoFecharFoco} onEscapeKeyDown={impedir} onInteractOutside={impedir} onPointerDownOutside={impedir}>
        <DialogHeader>
          <DialogTitle>{t("ativos.situacao.titulo")}</DialogTitle>
          <DialogDescription>{ativo ? `${ativo.nome}. ${t("ativos.situacao.ajuda")}` : ""}</DialogDescription>
        </DialogHeader>
        {ativo && <Formulario key={ativo.id} ativo={ativo} aoFechar={aoFechar} aoMudada={aoMudada} aoOcupado={setAGravar} />}
      </DialogContent>
    </Dialog>
  );
}
