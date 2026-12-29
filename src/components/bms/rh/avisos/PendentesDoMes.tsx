// Antes de fechar o mês, que não se volta a abrir: o que ainda falta decidir nesse período. Só se fecha com o visto de quem o viu.
import { useEffect } from "react";
import { Link } from "react-router-dom";
import { useFilaDeTrabalho } from "@/hooks/useFilaDeTrabalho";
import { usePermissions } from "@/hooks/usePermissions";
import { lerTudo, useLeitura } from "../dadosRh";
import { somarDias } from "../regrasSaida";
import { contarPendentes, frasesDosPendentes } from "./contas";

export function PendentesDoMes({ de, ate, visto, aoVer }: { de: string; ate: string; visto: boolean; aoVer: (visto: boolean, preciso: boolean) => void }) {
  const { hasPermission } = usePermissions();
  const fila = useFilaDeTrabalho();
  const verAusencias = hasPermission("hr.ausencias.view");
  const pedidos = useLeitura<{ id: string }>(["pendentes-do-mes", de, ate], (org) => lerTudo("pessoas_ausencias_pedidos", "id", (q) => q.eq("organization_id", org).in("estado", ["pendente_chefia", "pendente_rh"]).lte("data_inicio", ate).gte("data_fim", de)), verAusencias);
  const aCarregar = fila.aCarregar || pedidos.estado === "a_carregar";
  const porLer = !aCarregar && (Object.values(fila.fontes).some((f) => f !== "ok") || pedidos.estado !== "pronto");
  // A lista do ponto só vai até ao período anterior: num mês mais antigo não se pode dizer que está tudo visto.
  const foraDaLista = !aCarregar && (fila.periodo === null || ate < somarDias(fila.periodo.de, -1));
  const frases = frasesDosPendentes({ ...contarPendentes(fila.itens, de, ate), ausencia: pedidos.dados.length });
  const preciso = aCarregar || porLer || foraDaLista || frases.length > 0;
  useEffect(() => aoVer(false, preciso), [preciso]); // eslint-disable-line react-hooks/exhaustive-deps

  if (aCarregar) return <p role="status" className="text-sm text-muted-foreground">A ver se falta alguma coisa…</p>;
  if (!preciso) return <p role="status" className="rounded-2xl bg-emerald-50 px-4 py-3 text-sm text-emerald-900 dark:bg-emerald-500/15 dark:text-emerald-100">Não há nada por decidir neste período.</p>;
  return (
    <div className="space-y-3 rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-950 dark:bg-amber-500/15 dark:text-amber-100">
      {frases.length > 0 ? <><p className="font-semibold">Ainda falta decidir:</p><ul className="list-disc space-y-1 pl-5">{frases.map((f) => <li key={f}>{f}</li>)}</ul></> : null}
      {porLer || foraDaLista ? <p>Não foi possível ver todas as pendências. Confirme na lista do ponto.</p> : null}
      <Link className="inline-flex min-h-11 items-center font-semibold underline" to="/rh-exemplo/assiduidade-e-ausencias?dominio=assiduidade">Ir resolver</Link>
      <label className="flex min-h-11 cursor-pointer items-center gap-3 font-semibold"><input type="checkbox" className="h-5 w-5 shrink-0" checked={visto} onChange={(e) => aoVer(e.target.checked, true)} />Já vi. Quero fechar mesmo assim.</label>
    </div>
  );
}
