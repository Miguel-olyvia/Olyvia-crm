/**
 * «Editar características» (P3b), no detalhe do ativo: o subtipo e os campos que a empresa definiu para o tipo, com os valores que o ativo já tem. Grava por
 * `rpc_ativo_campos_gravar` (`ativos.edit`, sem exigir custos: estes campos nunca os têm), com os mesmos limites e formatos da base. Os obrigatórios exigem-se sempre
 * aqui. O erro da base (ATV86 a ATV89) fica no campo da chave que o DETAIL diz. A meio da gravação o diálogo não fecha, para não se perder a resposta.
 */
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FOCO } from "@/components/ficha-comum/estilosAbas";
import { useCamposTipoMutacoes } from "@/hooks/ativos/useCamposTipoMutacoes";
import { useTranslation } from "@/hooks/useTranslation";
import { cn } from "@/lib/utils";
import { AvisoAtivo } from "./AvisoAtivo";
import { AvisoCamposPerdem, CamposTipoNoPainel, EstadoLeituraCampos } from "./CamposTipoNoPainel";
import type { ValorCampo } from "./lib/camposTipo";
import type { Ativo } from "./lib/tipos";
import { useCamposTipoFormulario } from "./useCamposTipoFormulario";

interface Props {
  ativo: Ativo | null;
  aoFechar: () => void;
  aoFecharFoco?: (e: Event) => void;
  /** Depois de gravar: o nome do ativo (a página avisa). */
  aoGuardar?: (aviso: { nome: string }) => void;
}

function Formulario({ ativo, aoFechar, aoGuardar, aoOcupado }: { ativo: Ativo; aoFechar: () => void; aoGuardar?: Props["aoGuardar"]; aoOcupado: (o: boolean) => void }) {
  const { t, language } = useTranslation();
  const { gravarValores } = useCamposTipoMutacoes();
  const ct = useCamposTipoFormulario({ ativo, grupo: ativo.grupo, tipo: ativo.tipo ?? "", ligado: true, lingua: language === "en" ? "en" : "pt" });
  const [aviso, setAviso] = useState<string | null>(null);
  const [aGuardar, setAGuardar] = useState(false);
  const ocupado = useRef(false);
  const formulario = useRef<HTMLFormElement>(null);

  const guardar = async () => {
    if (ocupado.current || ct.bloqueado) return;
    setAviso(null);
    if (!ct.validar(true)) {
      requestAnimationFrame(() => formulario.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
      return;
    }
    if (Object.keys(ct.envio).length === 0) {
      aoFechar();
      return;
    }
    ocupado.current = true;
    setAGuardar(true);
    aoOcupado(true);
    try {
      const r = await gravarValores(ativo.id, ct.subtipoId === "" ? null : ct.subtipoId, (ct.envio.campos_tipo ?? {}) as Record<string, ValorCampo | null>);
      if (r.ok) {
        aoGuardar?.({ nome: ativo.nome });
        aoFechar();
      } else if (r.chave && ct.erroDaBase(r.chave, r.mensagem ?? "")) {
        requestAnimationFrame(() => formulario.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
      } else setAviso(r.mensagem ?? t("ativos.erro.generico"));
    } finally {
      ocupado.current = false;
      setAGuardar(false);
      aoOcupado(false);
    }
  };

  return (
    <form ref={formulario} className="space-y-4" noValidate onSubmit={(e) => { e.preventDefault(); void guardar(); }}>
      <div className="max-h-[60vh] overflow-y-auto pr-1">
        <EstadoLeituraCampos estado={ct} />
        <AvisoCamposPerdem estado={ct} />
        <CamposTipoNoPainel estado={ct} />
      </div>
      {aviso && <AvisoAtivo tom="erro" role="alert">{aviso}</AvisoAtivo>}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={aoFechar} disabled={aGuardar} className={cn("min-h-11", FOCO)}>{t("ativos.campos.dialogo.cancelar")}</Button>
        <Button type="submit" disabled={aGuardar || ct.bloqueado} className={cn("min-h-11", FOCO)}>{aGuardar ? t("ativos.campos.dialogo.aGuardar") : t("ativos.campos.dialogo.guardar")}</Button>
      </DialogFooter>
    </form>
  );
}

export function CaracteristicasDialogo({ ativo, aoFechar, aoFecharFoco, aoGuardar }: Props) {
  const { t } = useTranslation();
  const [aGravar, setAGravar] = useState(false);
  const impedir = (e: Event) => { if (aGravar) e.preventDefault(); };
  return (
    <Dialog open={ativo !== null} onOpenChange={(aberto) => !aberto && !aGravar && aoFechar()}>
      <DialogContent className="sm:max-w-lg" onCloseAutoFocus={aoFecharFoco} onEscapeKeyDown={impedir} onInteractOutside={impedir} onPointerDownOutside={impedir}>
        <DialogHeader>
          <DialogTitle>{t("ativos.campos.dialogo.titulo")}</DialogTitle>
          <DialogDescription>{ativo ? `${ativo.nome}. ${t("ativos.campos.dialogo.ajuda")}` : ""}</DialogDescription>
        </DialogHeader>
        {ativo && <Formulario key={ativo.id} ativo={ativo} aoFechar={aoFechar} aoGuardar={aoGuardar} aoOcupado={setAGravar} />}
      </DialogContent>
    </Dialog>
  );
}
