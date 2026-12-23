// Portal do cliente: os documentos dele, num só sítio: propostas, contratos assinados (com cópia para guardar), pagamentos e os
// serviços feitos. Só aparece o que existe; uma fatura certificada mostra o número dela.
import { useMemo, type ReactNode } from "react";
import { Check, FileCheck2, FileText, Printer, Receipt, Wrench } from "lucide-react";
import { useAvisarPagamento, useTemCobrancas } from "@/hooks/bms/useCobrancasBms";
import { useComoPagar } from "@/hooks/bms/usePercursoBms";
import { useServicosDoCliente } from "@/hooks/bms/usePortalBms";
import { SERVICOS } from "@/lib/bms/tipos";
import { ESTADOS_CONTRATO } from "@/lib/bms/tiposOperacao";
import { cn } from "@/lib/utils";
import { dataPorExtenso, descreverAvenca, descreverPeriodo } from "../contratos/regrasContratos";
import { BotaoPrincipal, BotaoSecundario, CARTAO, Carregando, Chip, ErroLeitura, TOM, Vazio, type Tom } from "../pecas";
import { imprimirContrato } from "../percurso/imprimirContrato";
import { cadaQuanto, comIva, dinheiro, etapaDoPercurso, type EtapaCliente, type Percurso } from "../percurso/regrasPercurso";
import { diaLisboa, hojeLisboa } from "../tarefas/regrasTarefas";
import type { FaturaPortal } from "./regrasAlertas";
import type { ContratoPortal, EdificioPortal } from "./regrasPortal";

const NOME_SERVICO = new Map(SERVICOS.map((s) => [s.id, s.nome]));
const ESTADO: Record<EtapaCliente, { t: string; tom: Tom }> = {
  responder: { t: "Por responder", tom: "azul" }, fora_de_prazo: { t: "Fora do prazo", tom: "aviso" }, recusada: { t: "Não aceite", tom: "neutro" }, a_ajustar: { t: "A ser ajustada", tom: "aviso" }, a_preparar: { t: "A preparar o contrato", tom: "aviso" }, assinar: { t: "Por assinar", tom: "azul" }, falta_bmg: { t: "Falta a BMG assinar", tom: "aviso" }, pagar: { t: "Assinado", tom: "ok" },
  a_confirmar: { t: "Assinado", tom: "ok" }, servico: { t: "Em vigor", tom: "ok" }, suspenso: { t: "Suspenso", tom: "aviso" }, terminado: { t: "Terminado", tom: "neutro" }, em_revisao: { t: "A ser revista", tom: "aviso" },
};
interface Leitura<T> { data?: T; isLoading: boolean; error: unknown }

function Linha({ Icone, titulo, texto, estado, children }: { Icone: typeof FileText; titulo: string; texto: string; estado?: { t: string; tom: Tom }; children?: ReactNode }) {
  return (
    <li className={cn(CARTAO, "flex flex-wrap items-center gap-x-4 gap-y-3 p-4")}>
      <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-secondary text-secondary-foreground"><Icone className="h-5 w-5" aria-hidden="true" /></span>
      <span className="min-w-0 flex-1 basis-40"><span className="block break-words font-bold">{titulo}</span><span className="block break-words text-sm text-muted-foreground">{texto}</span></span>
      {estado ? <Chip tom={estado.tom}>{estado.t}</Chip> : null}
      {children}
    </li>
  );
}
const Grupo = ({ titulo, children }: { titulo: string; children: ReactNode }) => <section className="space-y-3"><h3 className="text-lg font-bold">{titulo}</h3><ul className="space-y-2">{children}</ul></section>;

export function SeparadorDocumentos({ clienteId, percursos, contratos, faturas, edificios, aoAbrirProposta }: {
  clienteId: string; percursos: Leitura<Percurso[]>; contratos: Leitura<ContratoPortal[]>; faturas: Leitura<FaturaPortal[]>; edificios: readonly EdificioPortal[]; aoAbrirProposta: () => void;
}) {
  const servicos = useServicosDoCliente(clienteId), onde = useMemo(() => new Map(edificios.map((e) => [e.id, e.nome])), [edificios]);
  // «Já paguei» em cada pagamento, e como se paga: só com o SQL das cobranças na base
  const avisa = useTemCobrancas(), avisar = useAvisarPagamento(), porPagar = (faturas.data ?? []).filter((f) => f.estado === "preparada" && !f.pagamento_avisado_em), como = useComoPagar(avisa && porPagar.length > 0);
  const ps = percursos.data ?? [], fs = faturas.data ?? [], ss = servicos.data ?? [];
  // contratos que não nasceram de uma proposta aceite aqui (assinados em papel, por exemplo): também são documentos dele
  const doPercurso = new Set(ps.map((p) => p.contrato?.id).filter(Boolean)), outros = (contratos.data ?? []).filter((c) => !doPercurso.has(c.id));
  const dia = hojeLisboa();
  if (percursos.isLoading || contratos.isLoading || faturas.isLoading || servicos.isLoading) return <Carregando texto="A juntar os seus documentos…" />;
  const erros = [percursos.error, contratos.error, faturas.error, servicos.error, como.error].filter(Boolean);
  if (!erros.length && !ps.length && !outros.length && !fs.length && !ss.length) return <Vazio titulo="Ainda não há documentos." texto="As propostas, os contratos, os pagamentos e os serviços feitos ficam guardados aqui." />;
  return (
    <div className="space-y-8">
      {erros.map((e, i) => <ErroLeitura key={i} erro={e} />)}
      {ps.length || outros.length ? (
        <Grupo titulo="Propostas e contratos">
          {ps.map((p) => {
            const assinado = p.contrato?.assinado_em ?? null, pr = p.proposta;
            return (
              <Linha key={p.id} Icone={assinado ? FileCheck2 : FileText} titulo={pr.titulo} estado={ESTADO[etapaDoPercurso(p)]}
                texto={[assinado ? `Assinado por ${p.contrato!.assinado_nome} a ${dataPorExtenso(diaLisboa(assinado))}` : `Enviada a ${dataPorExtenso(diaLisboa(pr.enviada_em))}`, `${dinheiro(comIva(pr.valor_mes * pr.meses, pr.iva_taxa))} ${cadaQuanto(pr.periodicidade)}`].join(" · ")}>
                {assinado ? <BotaoSecundario type="button" onClick={() => imprimirContrato(p)}><Printer className="h-4 w-4" aria-hidden="true" />Guardar cópia</BotaoSecundario>
                  : ["responder", "a_ajustar", "a_preparar", "assinar"].includes(etapaDoPercurso(p)) ? <BotaoSecundario type="button" onClick={aoAbrirProposta}>Abrir</BotaoSecundario> : null}
              </Linha>
            );
          })}
          {outros.map((c) => <Linha key={c.id} Icone={FileCheck2} titulo={c.titulo} texto={[descreverPeriodo(c), descreverAvenca(c)].filter(Boolean).join(" · ")} estado={{ t: ESTADOS_CONTRATO.find((e) => e.id === c.estado)?.nome ?? c.estado, tom: c.estado === "ativo" ? "ok" : c.estado === "terminado" ? "neutro" : "aviso" }} />)}
        </Grupo>
      ) : null}
      {fs.length ? (
        <Grupo titulo="Pagamentos">
          {porPagar.length && como.data ? <li className={cn(TOM.azul, "space-y-1 rounded-[1.75rem] p-5")}><p className="font-bold">Como pagar</p><p className="whitespace-pre-line break-words text-[15px]">{como.data}</p></li> : null}
          {fs.map((f) => (
            <Linha key={f.id} Icone={Receipt} titulo={f.descricao} estado={f.estado === "paga" ? { t: "Pago", tom: "ok" } : f.pagamento_avisado_em ? { t: "A confirmar", tom: "aviso" } : { t: "Por pagar", tom: f.vencimento < dia ? "alerta" : "azul" }}
              texto={[dinheiro(Number(f.total)), f.estado === "paga" && f.paga_em ? `Pago a ${dataPorExtenso(diaLisboa(f.paga_em))}` : `Até ${dataPorExtenso(f.vencimento)}`, f.documento ? `Fatura ${f.documento}` : null].filter(Boolean).join(" · ")}>
              {avisa && f.estado === "preparada" && !f.pagamento_avisado_em ? <BotaoPrincipal type="button" disabled={avisar.isPending} onClick={() => avisar.mutate(f.id)} aria-label={`Já paguei: ${f.descricao}, ${dinheiro(Number(f.total))}`} className="max-sm:w-full"><Check className="h-4 w-4" aria-hidden="true" />{avisar.isPending && avisar.variables === f.id ? "A avisar…" : "Já paguei"}</BotaoPrincipal> : null}
            </Linha>
          ))}
        </Grupo>
      ) : null}
      {ss.length ? (
        <Grupo titulo="Serviços feitos">
          {ss.map((t) => <Linha key={t.id} Icone={Wrench} titulo={t.titulo} texto={[dataPorExtenso(diaLisboa(t.checkout_em)), NOME_SERVICO.get(t.servico), onde.get(t.edificio_id)].filter(Boolean).join(" · ")} />)}
        </Grupo>
      ) : null}
    </div>
  );
}
