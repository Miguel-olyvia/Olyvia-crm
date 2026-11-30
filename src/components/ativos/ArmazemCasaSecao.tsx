/**
 * O armazém de casa de uma máquina de serviço: de onde sai e para onde volta numa requisição. É o primeiro passo (sem ele a máquina não se
 * requisita). Sem `ativos.edit` mostra só o nome (ou «Sem armazém de casa», ou «Armazém apagado»); com `ativos.edit` um campo com etiqueta
 * visível e «Guardar» (desligado até mudar). Escolhe-se aqui, no detalhe da máquina, e não no formulário de registo. Um erro da base (por
 * exemplo ATV51, a máquina está requisitada e não pode ficar sem armazém) aparece por baixo do campo. Quando a máquina está ligada a um
 * equipamento do catálogo com armazém, o campo fica desligado com o motivo à vista (a base recusaria com ATV54). As opções (até 2000
 * pessoas e 500 obras, na leitura que as traz) só se pedem quando o campo ganha foco: ver o detalhe não custa essa leitura. Diferente do
 * armazém de uma estrutura de instalações (`ArmazemDoAtivoSecao`): esse é o próprio armazém.
 */
import { useEffect, useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { FOCO } from "@/components/ficha-comum/estilosAbas";
import { useMaquinaMutacoes } from "@/hooks/ativos/useMaquinaMutacoes";
import { useMaquinasOpcoes } from "@/hooks/ativos/useMaquinasOpcoes";
import { useTranslation } from "@/hooks/useTranslation";
import { cn } from "@/lib/utils";
import { TITULO_SECCAO } from "./DetalheBlocos";
import type { Ativo } from "./lib/tipos";

interface Props {
  ativo: Ativo;
  /** Tem `ativos.edit`. */
  podeEditar: boolean;
}

export function ArmazemCasaSecao({ ativo, podeEditar }: Props) {
  const { t } = useTranslation();
  const idBase = useId();
  const idCampo = "ativo-armazem-casa";
  const { definirArmazemCasa } = useMaquinaMutacoes();
  const doCatalogo = ativo.armazemCasaDoCatalogo === true;
  // Só se pedem quando há algo a escolher e o campo ganha foco (e ficam em cache depois).
  const [focado, setFocado] = useState(false);
  const { opcoes } = useMaquinasOpcoes(podeEditar && !doCatalogo && focado);
  const atual = ativo.armazemCasa ?? null;
  const [escolhido, setEscolhido] = useState(atual?.id ?? "");
  const [erro, setErro] = useState<string | null>(null);
  const [aGuardar, setAGuardar] = useState(false);
  // Depois de guardar (ou de outra pessoa mudar) o ativo relê-se: o campo acompanha o valor guardado.
  useEffect(() => { setEscolhido(atual?.id ?? ""); setErro(null); }, [atual?.id]);

  const guardar = async () => {
    if (aGuardar) return;
    setAGuardar(true);
    setErro(null);
    try {
      const r = await definirArmazemCasa(ativo.id, escolhido === "" ? null : escolhido);
      if (!r.ok) setErro(r.mensagem ?? t("ativos.erro.generico"));
    } finally {
      setAGuardar(false);
    }
  };

  const tituloId = `${idBase}-titulo`;
  const nomeAtual = atual ? (atual.nome ?? "—") : null;

  if (!podeEditar) {
    return (
      <section aria-labelledby={tituloId} data-testid="detalhe-armazem-casa" className="rounded-2xl border bg-card p-4 sm:p-5">
        <h3 id={tituloId} className={TITULO_SECCAO}>{t("ativos.maquina.armazemCasa")}</h3>
        <p className="mt-2 flex flex-wrap items-center gap-2 text-sm font-semibold">
          {nomeAtual ?? <span className="font-normal text-muted-foreground">{t("ativos.maquina.semArmazem")}</span>}
          {atual?.apagado && <span className="rounded-full bg-destructive/10 px-2 py-0.5 text-xs font-semibold text-red-700 dark:text-red-400">{t("ativos.maquina.apagado")}</span>}
        </p>
      </section>
    );
  }

  const armazens = opcoes?.armazens ?? [];
  // O armazém escolhido já foi apagado (ou ainda não chegaram as opções): continua a poder ver-se como opção.
  const naLista = atual !== null && armazens.some((a) => a.id === atual.id);
  const opcoesDoCampo = [
    { value: "", label: t("ativos.maquina.semArmazem") },
    ...(atual && !naLista ? [{ value: atual.id, label: atual.apagado ? `${atual.nome ?? "—"} (${t("ativos.maquina.apagado")})` : (atual.nome ?? "—") }] : []),
    ...armazens.map((a) => ({ value: a.id, label: a.codigo ? `${a.nome} (${a.codigo})` : a.nome })),
  ];
  const mudou = escolhido !== (atual?.id ?? "");
  const descritoPor = [`${idCampo}-ajuda`, erro ? `${idCampo}-erro` : null].filter(Boolean).join(" ");
  const textoAjuda = doCatalogo ? t("ativos.maquina.doCatalogo") : t("ativos.maquina.ajuda");

  return (
    <section aria-labelledby={tituloId} data-testid="detalhe-armazem-casa" className="space-y-3 rounded-2xl border bg-card p-4 sm:p-5">
      <h3 id={tituloId} className={TITULO_SECCAO}>{t("ativos.maquina.armazemCasa")}</h3>
      {atual?.apagado && <p className="text-sm font-semibold text-red-700 dark:text-red-400">{t("ativos.maquina.apagadoAviso")}</p>}
      <div className="space-y-1.5">
        <Label htmlFor={idCampo}>{t("ativos.maquina.campo")}</Label>
        <NativeSelect
          id={idCampo} value={escolhido} options={opcoesDoCampo} onValueChange={(v) => { setEscolhido(v); setErro(null); }}
          disabled={doCatalogo} onFocus={() => setFocado(true)}
          aria-invalid={erro ? true : undefined} aria-describedby={descritoPor} className={cn("min-h-11", FOCO, erro && "border-destructive")}
        />
        <p id={`${idCampo}-ajuda`} className={cn("text-xs", doCatalogo ? "font-medium text-foreground" : "text-muted-foreground")}>{textoAjuda}</p>
        {erro && <p id={`${idCampo}-erro`} role="alert" className="text-xs text-destructive">{erro}</p>}
      </div>
      <Button type="button" onClick={() => void guardar()} disabled={!mudou || aGuardar || doCatalogo} className={cn("min-h-11 rounded-xl px-5 font-semibold", FOCO)}>
        {t("ativos.maquina.guardar")}
      </Button>
    </section>
  );
}
