/**
 * «Libertar lugar» e «Reatribuir» (P4): fecha um lugar de licença aberto, com a data e, ao reatribuir, a pessoa que fica com ele (fecha e abre na mesma transação).
 * Chama só `rpc_licenca_lugar_fechar`. A data não é futura nem anterior ao início do lugar (a base recusa o resto com ATV71), e a pessoa nova escolhe-se das
 * pessoas da organização, sem a que já tem o lugar (a base recusa uma que já saiu ou já tem lugar com ATV70). Os erros da base aparecem traduzidos. A meio da
 * gravação o diálogo não fecha (nem por Escape, nem fora, nem em Cancelar), para não se perder a resposta.
 * Serve o detalhe da licença e as saídas por devolver (Ativos e RH), onde um lugar aberto bloqueia a saída de quem o tem.
 */
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { NativeSelect } from "@/components/ui/native-select";
import { FOCO } from "@/components/ficha-comum/estilosAbas";
import { dataPt } from "@/components/rh-exemplo/custo/formato";
import { CampoTexto, Envolvente, descricaoDoCampo } from "@/components/rh-exemplo/form/Campos";
import { useLicencaMutacoes } from "@/hooks/ativos/useLicencaMutacoes";
import { useLicencasOpcoes } from "@/hooks/ativos/useLicencas";
import { useTranslation } from "@/hooks/useTranslation";
import { hojeLocal } from "@/lib/hr/custoBase";
import { cn } from "@/lib/utils";
import { AvisoAtivo } from "./AvisoAtivo";
import { dataReal } from "./lib/numeroCampo";

export interface LugarAFechar {
  /** O lugar (`licenca_lugar.id`). */
  id: string;
  /** O que o diálogo diz (o produto da licença). */
  descricao: string;
  /** O início do lugar (AAAA-MM-DD): a data de fecho não é anterior. */
  desde?: string | null;
  /** A pessoa que tem o lugar agora: não se oferece ao reatribuir. */
  pessoaAtualId?: string | null;
}

interface Props {
  lugar: LugarAFechar | null;
  modo: "libertar" | "reatribuir";
  aoFechar: () => void;
  /** Ao fechar, devolve o foco a quem abriu. */
  aoFecharFoco?: (e: Event) => void;
  /** Depois de gravar: a página avisa. */
  aoFeito?: (aviso: { modo: "libertar" | "reatribuir"; descricao: string }) => void;
}

const ID = { data: "lugar-fechar-data", pessoa: "lugar-fechar-pessoa" } as const;

function Formulario({ lugar, modo, aoFechar, aoFeito, aoOcupado }: { lugar: LugarAFechar; modo: Props["modo"]; aoFechar: () => void; aoFeito?: Props["aoFeito"]; aoOcupado: (o: boolean) => void }) {
  const { t } = useTranslation();
  const { fecharLugar } = useLicencaMutacoes();
  const { opcoes, aCarregar, falhou } = useLicencasOpcoes(modo === "reatribuir");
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
    if (!dataReal(data) || data > hoje) eData = t("ativos.lic.valDataNaoFutura");
    else if (lugar.desde && data < lugar.desde) eData = t("ativos.lic.fechar.valAntes", { data: dataPt(lugar.desde) });
    if (eData) primeiroErro = ID.data;
    if (modo === "reatribuir" && pessoaId === "") {
      ePessoa = t("ativos.lic.fechar.valPessoa");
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
      const r = await fecharLugar(lugar.id, { data, motivo: modo === "reatribuir" ? "reatribuido" : "libertado", novaPessoaId: modo === "reatribuir" ? pessoaId : null });
      if (r.ok) {
        aoFeito?.({ modo, descricao: lugar.descricao });
        aoFechar();
      } else setAviso(r.mensagem ?? t("ativos.erro.generico"));
    } finally {
      ocupado.current = false;
      setAGuardar(false);
      aoOcupado(false);
    }
  };

  const pessoas = (opcoes?.pessoas ?? []).filter((p) => p.id !== lugar.pessoaAtualId);
  const ajudaPessoa = aCarregar ? t("ativos.lic.opcoes.carregar") : falhou ? t("ativos.lic.opcoes.falhou") : undefined;
  return (
    <form ref={formulario} className="space-y-4" noValidate onSubmit={(e) => { e.preventDefault(); void confirmar(); }}>
      {modo === "reatribuir" && (
        <Envolvente id={ID.pessoa} label={t("ativos.lic.fechar.pessoa")} erro={erroPessoa} ajuda={ajudaPessoa}>
          <NativeSelect
            id={ID.pessoa} className={cn("min-h-11", FOCO, erroPessoa && "border-destructive")} value={pessoaId} aria-invalid={erroPessoa ? true : undefined}
            aria-busy={aCarregar ? true : undefined} aria-describedby={descricaoDoCampo(ID.pessoa, { ajuda: ajudaPessoa, erro: erroPessoa })}
            onValueChange={(v) => { setPessoaId(v); setErroPessoa(null); }}
            options={[{ value: "", label: t("ativos.lic.escolher") }, ...pessoas.map((p) => ({ value: p.id, label: p.nome }))]}
          />
        </Envolvente>
      )}
      <CampoTexto id={ID.data} label={t("ativos.lic.fechar.data")} tipo="date" valor={data} max={hoje} min={lugar.desde ?? undefined} erro={erroData} onChange={(v) => { setData(v); setErroData(null); }} />
      {aviso && <AvisoAtivo tom="erro" role="alert">{aviso}</AvisoAtivo>}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={aoFechar} disabled={aGuardar} className={cn("min-h-11", FOCO)}>{t("ativos.sheet.cancelar")}</Button>
        <Button type="submit" disabled={aGuardar} className={cn("min-h-11", FOCO)}>{t(modo === "reatribuir" ? "ativos.lic.fechar.reatribuir" : "ativos.lic.fechar.libertar")}</Button>
      </DialogFooter>
    </form>
  );
}

export function FecharLugarDialogo({ lugar, modo, aoFechar, aoFecharFoco, aoFeito }: Props) {
  const { t } = useTranslation();
  // A meio da gravação o diálogo não fecha: a resposta (e o aviso de «feito») perdia-se.
  const [aGravar, setAGravar] = useState(false);
  const impedir = (e: Event) => { if (aGravar) e.preventDefault(); };
  return (
    <Dialog open={lugar !== null} onOpenChange={(aberto) => !aberto && !aGravar && aoFechar()}>
      <DialogContent className="sm:max-w-md" onCloseAutoFocus={aoFecharFoco} onEscapeKeyDown={impedir} onInteractOutside={impedir} onPointerDownOutside={impedir}>
        <DialogHeader>
          <DialogTitle>{t(modo === "reatribuir" ? "ativos.lic.fechar.tituloReatribuir" : "ativos.lic.fechar.tituloLibertar")}</DialogTitle>
          <DialogDescription>{lugar ? `${lugar.descricao}. ${t(modo === "reatribuir" ? "ativos.lic.fechar.ajudaReatribuir" : "ativos.lic.fechar.ajudaLibertar")}` : ""}</DialogDescription>
        </DialogHeader>
        {lugar && <Formulario key={`${lugar.id}-${modo}`} lugar={lugar} modo={modo} aoFechar={aoFechar} aoFeito={aoFeito} aoOcupado={setAGravar} />}
      </DialogContent>
    </Dialog>
  );
}
