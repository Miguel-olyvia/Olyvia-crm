// O último passo antes de enviar: a página do cliente, tal e qual, com os botões dele desligados.
import { cn } from "@/lib/utils";
import { TOM } from "../../pecas";
import { PercursoCliente } from "../PercursoCliente";
import type { Percurso } from "../regrasPercurso";
import { linhasPublicas, paraBase, type Orcamento } from "./contas";
import type { FolhaDaProposta } from "./PassoDocumento";

const NADA = () => Promise.resolve(null);

export function PassoVer({ o, folha, contacto, tituloNegocio, semSql, resposta }: { o: Orcamento; folha: FolhaDaProposta; contacto: string | null; tituloNegocio: string; /** A base ainda não guarda as linhas: o cliente só recebe o resumo. */ semSql: boolean; resposta: boolean }) {
  const v = folha.valor, dados = paraBase(o, semSql);
  const p: Percurso = {
    id: "previa", negocio_id: folha.semente, edificio: folha.edificio ? { id: "previa", nome: folha.edificio } : null, empresa: "BMG Services", cliente: { nome: folha.cliente, contacto },
    proposta: {
      titulo: dados.titulo ?? tituloNegocio, linhas: semSql ? dados.linhas : linhasPublicas(o), documento: dados.documento ?? null, valor_mes: v.valor_mes, meses: v.meses, iva_taxa: v.iva_taxa, periodicidade: v.periodicidade, duracao_meses: v.duracao_meses,
      data_inicio: v.data_inicio, validade: v.validade, mensagem: dados.mensagem || null, condicoes: dados.condicoes, estado: "enviada", enviada_em: `${folha.hoje}T12:00:00Z`, respondida_em: null, respondida_nome: null, motivo_recusa: null, pre_visualizacao: true, fora_de_prazo: false,
    },
    contrato: null, fatura: null, como_pagar: null, ajuste: { pedido: null, em: null, aceita: true },
  };
  return (
    <div className="space-y-6">
      <div className="text-center"><h3 className="text-2xl font-bold leading-tight">{resposta ? "É esta a nova proposta?" : "É assim que o cliente a vê"}</h3><p className="mx-auto max-w-lg text-pretty text-sm text-muted-foreground">Toca em cada serviço para confirmar o detalhe. Só segue quando carregares em «Enviar».</p></div>
      {semSql ? <p role="status" className={cn("rounded-3xl px-5 py-4 text-sm font-semibold", TOM.aviso)}>Nesta base falta correr o SQL «BMG 12». Sem ele, o cliente recebe só o resumo de cada serviço, sem as linhas, e a apresentação que preparaste não segue.</p> : null}
      <div className="rounded-[2rem] bg-[hsl(var(--cartao-dentro))] px-3 py-6 sm:px-8 sm:py-10"><PercursoCliente percurso={p} agir={NADA} aAgir={false} erro={null} previa /></div>
    </div>
  );
}
