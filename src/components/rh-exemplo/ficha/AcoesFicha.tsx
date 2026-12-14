// Os botões de ação do cabeçalho da ficha de RH: Criar acesso (o único primário, só a quem ainda não tem conta), Enviar
// convite e Mais. RH é a pessoa como trabalhadora: o acesso à plataforma é uma ação à parte, nunca obrigatória.
// Aspeto novo: vivem no fundo do herói escuro (primário em gradiente, os outros em vidro).
// «Eliminar pessoa» (soft delete) fica no fim do menu Mais, separado, só para quem tem hr.pessoas.eliminar.
import { MoreHorizontal, Send, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { BotaoCriarAcesso } from "@/components/rh-exemplo/BotaoCriarAcesso";
import { PermissionGate } from "@/components/rh-exemplo/PermissionGate";
import { BOTAO_VIDRO } from "@/components/rh-exemplo/visual/estilos";
import { useTranslation } from "@/hooks/useTranslation";

/** As abas a que o menu "Mais" salta (as que não cabem em botões). */
const SALTOS = ["contratos", "planeamento", "documentos", "ausencias"] as const;

interface AcoesFichaProps {
  temConta: boolean;
  /** Em admissão, criar acesso e convidar são passos do cartão «Admissão» (o acesso só depois de o contrato estar assinado). */
  emAdmissao?: boolean;
  /** Quantos campos faltam na admissão (bloqueia "Criar acesso"); 0 deixa o botão ativo. */
  pendencias: number;
  aoCriarAcesso: () => void;
  aoEnviarConvite: () => void;
  /**
   * Pode abrir-se outro convite? So sem processo de admissao aberto: a V2 recusa um segundo (`processo_aberto`).
   * Com processo aberto, as acoes (Reenviar, Prolongar, Cancelar) estao no cartao do estado do convite.
   */
  podeEnviarConvite?: boolean;
  aoAbrirAba: (aba: string) => void;
  /** Abre o diálogo «Eliminar pessoa». Sem ele, o item não aparece (a permissão decide-se aqui, com o PermissionGate). */
  aoEliminar?: () => void;
}

export function AcoesFicha({
  temConta, emAdmissao = false, pendencias, aoCriarAcesso, aoEnviarConvite, podeEnviarConvite = true, aoAbrirAba, aoEliminar,
}: AcoesFichaProps) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-wrap items-start gap-2.5">
      {!emAdmissao && (
        <PermissionGate permission="hr.pessoas.conta.criar">
          <BotaoCriarAcesso reenviar={temConta} pendencias={pendencias} principal={!temConta} onClick={aoCriarAcesso} naFaixa />
        </PermissionGate>
      )}
      {!temConta && !emAdmissao && podeEnviarConvite && (
        <PermissionGate permission="hr.pessoas.convite.enviar">
          <Button type="button" variant="outline" className={BOTAO_VIDRO} onClick={aoEnviarConvite}>
            <Send className="h-4 w-4" aria-hidden="true" />
            {t("hr.convite.enviar")}
          </Button>
        </PermissionGate>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button type="button" variant="outline" className={BOTAO_VIDRO} aria-label={t("rhForm.ficha.maisAjuda")}>
            <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
            {t("rhForm.ficha.mais")}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="min-w-60 rounded-2xl p-1.5 shadow-[0_16px_40px_rgba(31,11,65,0.3)]">
          {SALTOS.map((aba) => (
            <DropdownMenuItem key={aba} className="min-h-11 rounded-xl px-3 font-medium" onSelect={() => aoAbrirAba(aba)}>
              {t("rhForm.ficha.irPara", { aba: t(`hr.pessoa.tabs.${aba}`) })}
            </DropdownMenuItem>
          ))}
          {aoEliminar && (
            <PermissionGate permission="hr.pessoas.eliminar">
              <DropdownMenuSeparator />
              <DropdownMenuItem
                className="min-h-11 rounded-xl px-3 font-medium text-destructive focus:bg-destructive/10 focus:text-destructive"
                onSelect={aoEliminar}
              >
                <Trash2 className="mr-2 h-4 w-4" aria-hidden="true" />
                {t("rhForm.eliminar.acao")}
              </DropdownMenuItem>
            </PermissionGate>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
