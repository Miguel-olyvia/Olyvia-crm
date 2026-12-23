// BMLar Beta: criar ou editar um contrato do cliente (só o crítico: título, estado, datas, avença e notas).
import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { NativeSelect } from "@/components/ui/native-select";
import { useGravarContrato } from "@/hooks/bms/useContratosBms";
import { PERIODICIDADES_PAGAMENTO, ESTADOS_CONTRATO, contratoNoPercurso, type Contrato } from "@/lib/bms/tiposOperacao";
import { cn } from "@/lib/utils";
import { Campo, TOM } from "../pecas";
import { JanelaForm } from "./JanelaForm";
import { contratoParaBase, hoje, validarContrato, type FormContrato } from "./regrasContratos";

export function DialogoContrato({ contrato, clienteId, fechar }: { contrato: Contrato | null; clienteId: string; fechar: () => void }) {
  const gravar = useGravarContrato();
  const [f, setF] = useState<FormContrato>({
    titulo: contrato?.titulo ?? "",
    estado: contrato?.estado ?? "rascunho",
    data_inicio: contrato?.data_inicio ?? hoje(),
    data_fim: contrato?.data_fim ?? "",
    tem_avenca: contrato?.tem_avenca ?? false,
    valor_avenca: contrato?.valor_avenca != null ? String(contrato.valor_avenca).replace(".", ",") : "",
    periodicidade_pagamento: contrato?.periodicidade_pagamento ?? "",
    notas: contrato?.notas ?? "",
  });
  const [erro, setErro] = useState<string | null>(null);
  const mudar = <K extends keyof FormContrato>(k: K, v: FormContrato[K]) => setF((x) => ({ ...x, [k]: v }));

  // O contrato que o cliente está a assinar ou a pagar não se muda a meio: só se escreve uma nota ou se termina.
  const preso = !!contrato && contratoNoPercurso(contrato.estado);
  const estados = ESTADOS_CONTRATO.filter((e) => (preso ? e.id === contrato.estado || e.id === "terminado" : !contratoNoPercurso(e.id)));

  const desiste = preso && f.estado === "terminado";

  function submeter() {
    const problema = validarContrato(f);
    setErro(problema);
    if (problema) return;
    gravar.mutate({ id: contrato?.id, clienteId, dados: contratoParaBase(f), antes: contrato ?? undefined }, { onSuccess: fechar });
  }

  return (
    <JanelaForm
      etiqueta="Contrato"
      titulo={contrato ? "Editar contrato" : "Novo contrato"}
      descricao={preso ? "O cliente está a tratar deste contrato no portal. Aqui só podes escrever uma nota ou terminá-lo." : "Só os contratos ativos geram tarefas a partir das rotinas."}
      erro={erro}
      aGravar={gravar.isPending}
      aoSubmeter={submeter}
      fechar={fechar}
      gravarRotulo={desiste ? "Terminar o contrato" : undefined}
    >
      {preso ? null : (
        <Campo id="ct-titulo" rotulo="Título">
          <Input id="ct-titulo" value={f.titulo} onChange={(e) => mudar("titulo", e.target.value)} className="h-11" />
        </Campo>
      )}
      <Campo id="ct-estado" rotulo="Estado">
        <NativeSelect
          id="ct-estado"
          value={f.estado}
          onValueChange={(v) => mudar("estado", v as FormContrato["estado"])}
          options={estados.map((e) => ({ value: e.id, label: e.nome }))}
          className="h-11"
        />
      </Campo>
      {desiste ? <p role="alert" className={cn("rounded-3xl px-4 py-3 text-sm font-semibold", TOM.aviso)}>O contrato fica sem efeito, o que houver a pagar é anulado e o negócio volta ao orçamento. Não se desfaz. Se o cliente já pagou, confirma antes o pagamento no Pipeline.</p> : null}
      {preso ? null : (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <Campo id="ct-inicio" rotulo="Início">
              <Input id="ct-inicio" type="date" value={f.data_inicio} onChange={(e) => mudar("data_inicio", e.target.value)} className="h-11" />
            </Campo>
            <Campo id="ct-fim" rotulo="Fim (opcional)">
              <Input id="ct-fim" type="date" value={f.data_fim} min={f.data_inicio} onChange={(e) => mudar("data_fim", e.target.value)} className="h-11" />
            </Campo>
          </div>
          <label className="flex min-h-11 items-center gap-3 text-sm">
            <Switch checked={f.tem_avenca} onCheckedChange={(v) => mudar("tem_avenca", v)} aria-label="Tem avença" />
            Tem avença
          </label>
          {f.tem_avenca ? (
            <div className="space-y-4 rounded-3xl bg-card p-4 shadow-cartao">
              <Campo id="ct-valor" rotulo="Valor da avença (€)">
                <Input id="ct-valor" inputMode="decimal" value={f.valor_avenca} onChange={(e) => mudar("valor_avenca", e.target.value)} placeholder="4200,00" className="h-11" />
              </Campo>
              <Campo id="ct-periodicidade" rotulo="Periodicidade de pagamento" ajuda="Escreve o que combinaste, por exemplo «De 2 em 2 meses».">
                <Input id="ct-periodicidade" value={f.periodicidade_pagamento} onChange={(e) => mudar("periodicidade_pagamento", e.target.value)} className="h-11" />
                <div className="flex flex-wrap gap-2 pt-1" role="group" aria-label="Sugestões de periodicidade">
                  {PERIODICIDADES_PAGAMENTO.map((p) => (
                    <button
                      key={p}
                      type="button"
                      aria-pressed={f.periodicidade_pagamento === p}
                      onClick={() => mudar("periodicidade_pagamento", p)}
                      className={cn(
                        "bms-mola min-h-11 rounded-full px-5 text-sm font-bold",
                        f.periodicidade_pagamento === p ? "bg-primary text-primary-foreground" : "bg-[hsl(var(--cartao-dentro))] text-foreground hover:bg-muted",
                      )}
                    >
                      {p}
                    </button>
                  ))}
                </div>
              </Campo>
            </div>
          ) : null}
        </>
      )}
      <Campo id="ct-notas" rotulo="Notas">
        <Textarea id="ct-notas" value={f.notas} onChange={(e) => mudar("notas", e.target.value)} rows={3}  />
      </Campo>
    </JanelaForm>
  );
}
