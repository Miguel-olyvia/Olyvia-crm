/**
 * Eliminar uma pessoa do RH (soft delete), num AlertDialog: motivo obrigatório e o nome da pessoa escrito para confirmar.
 *
 * - Explica o que acontece: a ficha sai das listas e a ligação à conta é revogada; o histórico fica; a conta de utilizador
 *   não é desativada (isso é em Utilizadores).
 * - O botão fica desativado até haver motivo e o nome bater certo (sem distinguir maiúsculas nem espaços a mais).
 * - Quem decide é a base (`rpc_hr_pessoa_eliminar`): permissão hr.pessoas.eliminar, nunca a própria ficha, nunca com contrato
 *   vivo («Termine primeiro o contrato»). O erro fica no ecrã, anunciado, e o diálogo continua aberto.
 */
import { useEffect, useId, useRef, useState } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useTranslation } from "@/hooks/useTranslation";
import { hrRpc, isPermissionError } from "@/lib/hr/hrDb";
import { captureFlowError } from "@/lib/observability/captureFlowError";

export const MOTIVO_ELIMINAR_MAXIMO = 500;

interface EliminarPessoaDialogProps {
  aberto: boolean;
  pessoaId: string;
  nome: string;
  onFechar: () => void;
  /** Depois de a base confirmar: quem chama fecha a ficha e relê a lista. */
  onEliminada: () => void;
}

/** O nome comparado sem maiúsculas nem espaços a mais (o que se pede é atenção, não a ortografia exata dos espaços). */
export function nomeConfere(escrito: string, nome: string): boolean {
  const normalizar = (texto: string) => texto.trim().replace(/\s+/g, " ").toLocaleLowerCase("pt-PT");
  return normalizar(escrito) !== "" && normalizar(escrito) === normalizar(nome);
}

/** A chave da mensagem para cada recusa da base (SQLSTATE de rpc_hr_pessoa_eliminar). */
export function chaveDoErro(erro: unknown): string {
  const codigo = (erro as { code?: unknown } | null)?.code;
  if (codigo === "HRE03") return "rhForm.eliminar.erro.contrato";
  if (codigo === "HRE02") return "rhForm.eliminar.erro.propria";
  if (codigo === "HRE01") return "rhForm.eliminar.erro.motivo";
  if (isPermissionError(erro)) return "rhForm.eliminar.erro.permissao";
  return "rhForm.eliminar.erro.generico";
}

export function EliminarPessoaDialog({ aberto, pessoaId, nome, onFechar, onEliminada }: EliminarPessoaDialogProps) {
  const { t } = useTranslation();
  const id = useId();
  const [motivo, setMotivo] = useState("");
  const [confirmacao, setConfirmacao] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [aEliminar, setAEliminar] = useState(false);
  const aEliminarRef = useRef(false);

  useEffect(() => {
    if (!aberto) return;
    setMotivo("");
    setConfirmacao("");
    setErro(null);
    setAEliminar(false);
    aEliminarRef.current = false;
  }, [aberto]);

  const motivoLimpo = motivo.trim();
  const pronto = motivoLimpo !== "" && motivoLimpo.length <= MOTIVO_ELIMINAR_MAXIMO && nomeConfere(confirmacao, nome);
  const idErro = `${id}-erro`;

  const eliminar = async (evento: React.MouseEvent) => {
    // O AlertDialogAction fecha sozinho; quem decide se fecha é a resposta da base.
    evento.preventDefault();
    if (!pronto || aEliminarRef.current) return;
    aEliminarRef.current = true;
    setAEliminar(true);
    setErro(null);
    try {
      const { error } = await hrRpc("rpc_hr_pessoa_eliminar", { p_pessoa_id: pessoaId, p_motivo: motivoLimpo });
      if (error) {
        const chave = chaveDoErro(error);
        if (chave === "rhForm.eliminar.erro.generico") captureFlowError(error, "hr-pessoa-eliminar");
        setErro(t(chave));
        return;
      }
      onEliminada();
    } catch (e) {
      captureFlowError(e, "hr-pessoa-eliminar");
      setErro(t("rhForm.eliminar.erro.generico"));
    } finally {
      aEliminarRef.current = false;
      setAEliminar(false);
    }
  };

  return (
    <AlertDialog open={aberto} onOpenChange={(estado) => !estado && !aEliminar && onFechar()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t("rhForm.eliminar.titulo", { nome })}</AlertDialogTitle>
          <AlertDialogDescription>{t("rhForm.eliminar.explicacao")}</AlertDialogDescription>
        </AlertDialogHeader>

        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor={`${id}-motivo`}>{t("rhForm.eliminar.motivo")}</Label>
            <Textarea
              id={`${id}-motivo`}
              rows={3}
              value={motivo}
              maxLength={MOTIVO_ELIMINAR_MAXIMO}
              aria-describedby={`${id}-motivo-ajuda`}
              onChange={(e) => {
                setMotivo(e.target.value);
                setErro(null);
              }}
            />
            <p id={`${id}-motivo-ajuda`} className="text-xs text-muted-foreground">{t("rhForm.eliminar.motivoAjuda")}</p>
          </div>
          <div className="space-y-2">
            <Label htmlFor={`${id}-nome`}>{t("rhForm.eliminar.confirmar", { nome })}</Label>
            <Input
              id={`${id}-nome`}
              value={confirmacao}
              autoComplete="off"
              aria-describedby={erro ? idErro : undefined}
              onChange={(e) => {
                setConfirmacao(e.target.value);
                setErro(null);
              }}
            />
          </div>
          {erro && (
            <p id={idErro} role="alert" className="text-sm font-medium text-destructive">
              {erro}
            </p>
          )}
        </div>

        <AlertDialogFooter>
          <AlertDialogCancel className="min-h-11" disabled={aEliminar}>
            {t("rhForm.eliminar.cancelar")}
          </AlertDialogCancel>
          <AlertDialogAction
            className="min-h-11 bg-destructive text-destructive-foreground hover:bg-destructive/90"
            disabled={!pronto || aEliminar}
            onClick={eliminar}
          >
            {t(aEliminar ? "rhForm.eliminar.aEliminar" : "rhForm.eliminar.botao")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
