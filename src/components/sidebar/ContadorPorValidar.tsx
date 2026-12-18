/**
 * BMG-Services (18/12): o contador da entrada «Por validar» do menu Edifícios: quantas tarefas feitas pelos técnicos esperam validação
 * (bmg_contar_por_validar; volta a ler a cada 2 minutos e ao voltar à janela). Só pede com a permissão bmg.tarefas.validar; sem nenhuma
 * (ou com a função ainda por aplicar na base) não desenha nada.
 */
import { CounterPill } from "@/components/inventory/ui/CounterPill";
import { useContarPorValidar } from "@/hooks/bmg/useValidacao";
import { usePermissions } from "@/hooks/usePermissions";

export function ContadorPorValidar() {
  const { hasPermission, loading } = usePermissions();
  const n = useContarPorValidar(!loading && hasPermission("bmg.tarefas.validar"));
  return <CounterPill value={n} tone="warn" hint={n === 1 ? "tarefa por validar" : "tarefas por validar"} />;
}
