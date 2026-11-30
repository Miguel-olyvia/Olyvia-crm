/**
 * «Devolver linha», «Reatribuir» e «Cancelar linha» (P5): fecha o utilizador aberto de uma linha (a data e, ao reatribuir, a pessoa que fica com ela: fecha e abre na mesma
 * transação) ou cancela a linha (fecha também o utilizador). Chama só `rpc_linha_devolver` e `rpc_linha_cancelar`. A data não é futura nem anterior ao início da
 * atribuição (a base recusa o resto com ATV78), e a pessoa nova escolhe-se das pessoas da organização, sem a que já tem a linha. Os erros da base aparecem traduzidos. A meio
 * da gravação o diálogo não fecha (nem por Escape, nem fora, nem em Cancelar), para não se perder a resposta. Serve o detalhe da linha e as saídas por devolver (Ativos e
 * RH), onde uma linha aberta bloqueia a saída de quem a tem.
 */
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { NativeSelect } from "@/components/ui/native-select";
import { FOCO } from "@/components/ficha-comum/estilosAbas";
import { dataPt } from "@/components/rh-exemplo/custo/formato";
import { CampoTexto, Envolvente, descricaoDoCampo } from "@/components/rh-exemplo/form/Campos";
import { useLinhaMutacoes } from "@/hooks/ativos/useLinhaMutacoes";
import { useLinhasOpcoes } from "@/hooks/ativos/useLinhas";
import { useTranslation } from "@/hooks/useTranslation";
import { hojeLocal } from "@/lib/hr/custoBase";
import { cn } from "@/lib/utils";
import { AvisoAtivo } from "./AvisoAtivo";
import { dataReal } from "./lib/numeroCampo";

export type ModoDoFechoDeLinha = "devolver" | "reatribuir" | "cancelar";

export interface LinhaAFechar {
  /** A atribuição (`linha_atribuicao.id`) ao devolver ou reatribuir; a linha (`linha_comunicacao.id`) ao cancelar. */
  id: string;
  /** O que o diálogo diz (o número formatado e o plano). */
  descricao: string;
  /** O início da atribuição (AAAA-MM-DD): a data de devolução não é anterior. */
  desde?: string | null;
  /** A pessoa que tem a linha agora: não se oferece ao reatribuir. */
  pessoaAtualId?: string | null;
}

interface Props {
  alvo: LinhaAFechar | null;
  modo: ModoDoFechoDeLinha;
  aoFechar: () => void;
  /** Ao fechar, devolve o foco a quem abriu. */
  aoFecharFoco?: (e: Event) => void;
  /** Depois de gravar: a página avisa. */
  aoFeito?: (aviso: { modo: ModoDoFechoDeLinha; descricao: string }) => void;
}

const ID = { data: "linha-fechar-data", pessoa: "linha-fechar-pessoa" } as const;

function Formulario({ alvo, modo, aoFechar, aoFeito, aoOcupado }: { alvo: LinhaAFechar; modo: ModoDoFechoDeLinha; aoFechar: () => void; aoFeito?: Props["aoFeito"]; aoOcupado: (o: boolean) => void }) {
  const { t } = useTranslation();
  const { devolver, cancelar } = useLinhaMutacoes();
  const { opcoes, aCarregar, falhou } = useLinhasOpcoes(modo === "reatribuir");
  const hoje = hojeLocal();
  const [data, setData] = useState(hoje);
  const [pessoaId, setPessoaId] = useState("");
  const [erroData, setErroData] = useState<string | null>(null);
  const [erroPessoa, setErroPessoa] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [aGuardar, setAGuardar] = useState(false);
  const ocupado = useRef(false);
  const formulario = useRef<HTMLFormElement>(null);

  const confirmar = async () => {
    if (ocupado.current) return;
    let primeiroErro: string | null = null;
    let eData: string | null = null;
    let ePessoa: string | null = null;
    if (!dataReal(data) || data > hoje) eData = t("ativos.lin.valDataNaoFutura");
    else if (alvo.desde && data < alvo.desde) eData = t("ativos.lin.fechar.valAntes", { data: dataPt(alvo.desde) });
    if (eData) primeiroErro = ID.data;
    if (modo === "reatribuir" && pessoaId === "") {
      ePessoa = t("ativos.lin.fechar.valPessoa");
      primeiroErro = ID.pessoa;
    }
    setErroData(eData);
    setErroPessoa(ePessoa);
    setAviso(null);
    if (primeiroErro) {
      formulario.current?.querySelector<HTMLElement>(`#${primeiroErro}`)?.focus();
      return;
    }
    ocupado.current = true;
    setAGuardar(true);
    aoOcupado(true);
    try {
      const r = modo === "cancelar"
        ? await cancelar(alvo.id, data)
        : await devolver(alvo.id, { data, motivo: modo === "reatribuir" ? "reatribuida" : "devolvida", novaPessoaId: modo === "reatribuir" ? pessoaId : null });
      if (r.ok) {
        aoFeito?.({ modo, descricao: alvo.descricao });
        aoFechar();
      } else setAviso(r.mensagem ?? t("ativos.erro.generico"));
    } finally {
      ocupado.current = false;
      setAGuardar(false);
      aoOcupado(false);
    }
  };

  const pessoas = (opcoes?.pessoas ?? []).filter((p) => p.id !== alvo.pessoaAtualId);
  const ajudaPessoa = aCarregar ? t("ativos.lin.opcoes.carregar") : falhou ? t("ativos.lin.opcoes.falhou") : undefined;
  return (
    <form ref={formulario} className="space-y-4" noValidate onSubmit={(e) => { e.preventDefault(); void confirmar(); }}>
      {modo === "reatribuir" && (
        <Envolvente id={ID.pessoa} label={t("ativos.lin.fechar.pessoa")} erro={erroPessoa} ajuda={ajudaPessoa}>
          <NativeSelect
            id={ID.pessoa} className={cn("min-h-11", FOCO, erroPessoa && "border-destructive")} value={pessoaId} aria-invalid={erroPessoa ? true : undefined}
            aria-busy={aCarregar ? true : undefined} aria-describedby={descricaoDoCampo(ID.pessoa, { ajuda: ajudaPessoa, erro: erroPessoa })}
            onValueChange={(v) => { setPessoaId(v); setErroPessoa(null); }}
            options={[{ value: "", label: t("ativos.lin.escolher") }, ...pessoas.map((p) => ({ value: p.id, label: p.nome }))]}
          />
        </Envolvente>
      )}
      <CampoTexto
        id={ID.data} label={t(modo === "cancelar" ? "ativos.lin.fechar.dataCancelar" : "ativos.lin.fechar.data")} tipo="date" valor={data} max={hoje} min={alvo.desde ?? undefined}
        erro={erroData} onChange={(v) => { setData(v); setErroData(null); }}
      />
      {aviso && <AvisoAtivo tom="erro" role="alert">{aviso}</AvisoAtivo>}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={aoFechar} disabled={aGuardar} className={cn("min-h-11", FOCO)}>{t("ativos.sheet.cancelar")}</Button>
        <Button type="submit" variant={modo === "cancelar" ? "destructive" : "default"} disabled={aGuardar} className={cn("min-h-11", FOCO)}>{t(`ativos.lin.fechar.confirmar.${modo}`)}</Button>
      </DialogFooter>
    </form>
  );
}

export function FecharLinhaDialogo({ alvo, modo, aoFechar, aoFecharFoco, aoFeito }: Props) {
  const { t } = useTranslation();
  // A meio da gravação o diálogo não fecha: a resposta (e o aviso de «feito») perdia-se.
  const [aGravar, setAGravar] = useState(false);
  const impedir = (e: Event) => { if (aGravar) e.preventDefault(); };
  return (
    <Dialog open={alvo !== null} onOpenChange={(aberto) => !aberto && !aGravar && aoFechar()}>
      <DialogContent className="sm:max-w-md" onCloseAutoFocus={aoFecharFoco} onEscapeKeyDown={impedir} onInteractOutside={impedir} onPointerDownOutside={impedir}>
        <DialogHeader>
          <DialogTitle>{t(`ativos.lin.fechar.titulo.${modo}`)}</DialogTitle>
          <DialogDescription>{alvo ? `${alvo.descricao}. ${t(`ativos.lin.fechar.ajuda.${modo}`)}` : ""}</DialogDescription>
        </DialogHeader>
        {alvo && <Formulario key={`${alvo.id}-${modo}`} alvo={alvo} modo={modo} aoFechar={aoFechar} aoFeito={aoFeito} aoOcupado={setAGravar} />}
      </DialogContent>
    </Dialog>
  );
}
