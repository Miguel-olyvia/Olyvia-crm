/**
 * «Atribuir linha» (P5): dá a linha a uma pessoa (o utilizador da linha). Chama só `rpc_linha_atribuir`. A linha não muda de mãos no RH nem toca no equipamento da
 * pessoa: o aparelho muda de pessoa noutro momento. A pessoa escolhe-se das pessoas ativas da organização (a base recusa uma que já saiu, ou uma linha que já tem
 * utilizador, com ATV78) e a data de início não é futura. Os erros da base aparecem traduzidos e o diálogo fica aberto; a meio da gravação não fecha (nem por Escape, nem
 * fora, nem em Cancelar), para não se perder a resposta. As opções só se leem com o diálogo aberto.
 */
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { NativeSelect } from "@/components/ui/native-select";
import { FOCO } from "@/components/ficha-comum/estilosAbas";
import { CampoTexto, Envolvente, descricaoDoCampo } from "@/components/rh-exemplo/form/Campos";
import { useLinhaMutacoes } from "@/hooks/ativos/useLinhaMutacoes";
import { useLinhasOpcoes } from "@/hooks/ativos/useLinhas";
import { useTranslation } from "@/hooks/useTranslation";
import { hojeLocal } from "@/lib/hr/custoBase";
import { cn } from "@/lib/utils";
import { AvisoAtivo } from "./AvisoAtivo";
import { dataReal } from "./lib/numeroCampo";

export interface LinhaAAtribuir {
  id: string;
  /** O que o diálogo diz (o número formatado e o plano). */
  descricao: string;
}

interface Props {
  linha: LinhaAAtribuir | null;
  aoFechar: () => void;
  /** Ao fechar, devolve o foco a quem abriu. */
  aoFecharFoco?: (e: Event) => void;
  /** Depois de gravar: a página avisa. */
  aoFeito?: (aviso: { descricao: string }) => void;
}

const ID = { pessoa: "linha-atribuir-pessoa", desde: "linha-atribuir-desde" } as const;

function Formulario({ linha, aoFechar, aoFeito, aoOcupado }: { linha: LinhaAAtribuir; aoFechar: () => void; aoFeito?: Props["aoFeito"]; aoOcupado: (o: boolean) => void }) {
  const { t } = useTranslation();
  const { atribuir } = useLinhaMutacoes();
  const { opcoes, aCarregar, falhou } = useLinhasOpcoes(true);
  const hoje = hojeLocal();
  const [pessoaId, setPessoaId] = useState("");
  const [desde, setDesde] = useState(hoje);
  const [erroPessoa, setErroPessoa] = useState<string | null>(null);
  const [erroDesde, setErroDesde] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [aGuardar, setAGuardar] = useState(false);
  const ocupado = useRef(false);
  const formulario = useRef<HTMLFormElement>(null);

  const confirmar = async () => {
    if (ocupado.current) return;
    const ePessoa = pessoaId === "" ? t("ativos.lin.atribuir.valPessoa") : null;
    const eDesde = !dataReal(desde) || desde > hoje ? t("ativos.lin.valDataNaoFutura") : null;
    setErroPessoa(ePessoa);
    setErroDesde(eDesde);
    setAviso(null);
    const primeiroErro = ePessoa ? ID.pessoa : eDesde ? ID.desde : null;
    if (primeiroErro) {
      formulario.current?.querySelector<HTMLElement>(`#${primeiroErro}`)?.focus();
      return;
    }
    ocupado.current = true;
    setAGuardar(true);
    aoOcupado(true);
    try {
      const r = await atribuir(linha.id, pessoaId, desde);
      if (r.ok) {
        aoFeito?.({ descricao: linha.descricao });
        aoFechar();
      } else setAviso(r.mensagem ?? t("ativos.erro.generico"));
    } finally {
      ocupado.current = false;
      setAGuardar(false);
      aoOcupado(false);
    }
  };

  const ajuda = aCarregar ? t("ativos.lin.opcoes.carregar") : falhou ? t("ativos.lin.opcoes.falhou") : undefined;
  return (
    <form ref={formulario} className="space-y-4" noValidate onSubmit={(e) => { e.preventDefault(); void confirmar(); }}>
      <Envolvente id={ID.pessoa} label={t("ativos.lin.atribuir.pessoa")} erro={erroPessoa} ajuda={ajuda}>
        <NativeSelect
          id={ID.pessoa} className={cn("min-h-11", FOCO, erroPessoa && "border-destructive")} value={pessoaId} aria-invalid={erroPessoa ? true : undefined}
          aria-busy={aCarregar ? true : undefined} aria-describedby={descricaoDoCampo(ID.pessoa, { ajuda, erro: erroPessoa })}
          onValueChange={(v) => { setPessoaId(v); setErroPessoa(null); }}
          options={[{ value: "", label: t("ativos.lin.escolher") }, ...(opcoes?.pessoas ?? []).map((p) => ({ value: p.id, label: p.nome }))]}
        />
      </Envolvente>
      <CampoTexto id={ID.desde} label={t("ativos.lin.atribuir.desde")} tipo="date" valor={desde} max={hoje} erro={erroDesde} onChange={(v) => { setDesde(v); setErroDesde(null); }} />
      {aviso && <AvisoAtivo tom="erro" role="alert">{aviso}</AvisoAtivo>}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={aoFechar} disabled={aGuardar} className={cn("min-h-11", FOCO)}>{t("ativos.sheet.cancelar")}</Button>
        <Button type="submit" disabled={aGuardar} className={cn("min-h-11", FOCO)}>{t("ativos.lin.atribuir.confirmar")}</Button>
      </DialogFooter>
    </form>
  );
}

export function AtribuirLinhaDialogo({ linha, aoFechar, aoFecharFoco, aoFeito }: Props) {
  const { t } = useTranslation();
  // A meio da gravação o diálogo não fecha: a resposta (e o aviso de «feito») perdia-se.
  const [aGravar, setAGravar] = useState(false);
  const impedir = (e: Event) => { if (aGravar) e.preventDefault(); };
  return (
    <Dialog open={linha !== null} onOpenChange={(aberto) => !aberto && !aGravar && aoFechar()}>
      <DialogContent className="sm:max-w-md" onCloseAutoFocus={aoFecharFoco} onEscapeKeyDown={impedir} onInteractOutside={impedir} onPointerDownOutside={impedir}>
        <DialogHeader>
          <DialogTitle>{t("ativos.lin.atribuir.titulo")}</DialogTitle>
          <DialogDescription>{linha ? `${linha.descricao}. ${t("ativos.lin.atribuir.ajuda")}` : ""}</DialogDescription>
        </DialogHeader>
        {linha && <Formulario key={linha.id} linha={linha} aoFechar={aoFechar} aoFeito={aoFeito} aoOcupado={setAGravar} />}
      </DialogContent>
    </Dialog>
  );
}
