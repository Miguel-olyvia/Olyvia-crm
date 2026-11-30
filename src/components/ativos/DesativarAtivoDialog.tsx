/**
 * «Desativar ativo»: a data e o motivo (abatido, vendido, perdido, outro) e uma nota opcional. Um ativo nunca se apaga: fica
 * desativado e deixa de depreciar (ou de pagar renda) nessa data, que não pode ser antes da compra ou do início do aluguer nem antes
 * da última devolução a uma pessoa. Se estiver atribuído a uma pessoa a base recusa (ATV17: «Devolva-o primeiro no RH») e o texto
 * aparece aqui, traduzido.
 *
 * «Perdido» (perda ou roubo) pede a participação anexada antes de confirmar (P6, ATV80 na base): o campo de envio aparece aqui e o botão só se liga com ela anexada. O abate, a venda e
 * «outro» não pedem nada, e o auto de abate nunca se exige. Se a base não mandou a chave `tem_participacao` (base antiga) ou o ativo ainda se lê, o ecrã não decide por palpite: é a
 * base que responde (ATV80), com o texto traduzido. A chave é um booleano que a base dá mesmo a quem não vê o termo nem a participação na lista (esses identificam a pessoa).
 *
 * Há UM só aviso de estado (`role="status"`), sempre montado: a leitura a verificar, o ficheiro a enviar ou enviado e a participação já anexada. Quando a participação fica anexada o
 * campo de envio desaparece, por isso o foco passa ao botão «Desativar ativo» (um elemento estável). Quem escolhe «Perdido» num ativo ainda atribuído a uma pessoa é avisado logo
 * (a base recusa com ATV17, e o RH só aceita devolver em bom estado, desgaste ou danificado), em vez de anexar um ficheiro e só então receber a recusa.
 */
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FOCO } from "@/components/ficha-comum/estilosAbas";
import { CampoSelect, CampoTexto } from "@/components/rh-exemplo/form/Campos";
import { useAtivoLido } from "@/hooks/ativos/useAtivoLido";
import { useAtivoMutacoes } from "@/hooks/ativos/useAtivoMutacoes";
import { useTranslation } from "@/hooks/useTranslation";
import { hojeLocal } from "@/lib/hr/custoBase";
import { cn } from "@/lib/utils";
import { AvisoAtivo } from "./AvisoAtivo";
import { EnviarAnexoPatrimonio } from "./EnviarAnexoPatrimonio";
import { LIMITES_ATIVO, MOTIVOS_DESATIVACAO, type Ativo } from "./lib/tipos";
import { dataMaximaAtivo, dataValida } from "./lib/validarAtivo";

interface Props {
  ativo: Ativo | null;
  aoFechar: () => void;
  /** Ao fechar, devolve o foco a quem abriu (a página guarda a origem). */
  aoFecharFoco?: (e: Event) => void;
  /** Depois de desativar: o nome do ativo (a página avisa). */
  aoDesativar?: (aviso: { nome: string }) => void;
}

function Formulario({ ativo, aoFechar, aoDesativar }: { ativo: Ativo; aoFechar: () => void; aoDesativar?: Props["aoDesativar"] }) {
  const { t } = useTranslation();
  const { desativar } = useAtivoMutacoes();
  const lido = useAtivoLido(ativo.id, true);
  const [data, setData] = useState(() => hojeLocal());
  const [motivo, setMotivo] = useState("");
  const [nota, setNota] = useState("");
  const [erroData, setErroData] = useState<string | null>(null);
  const [erroMotivo, setErroMotivo] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [aGuardar, setAGuardar] = useState(false);
  const [mensagemEnvio, setMensagemEnvio] = useState<string | null>(null);
  const ocupado = useRef(false);
  const botaoConfirmar = useRef<HTMLButtonElement>(null);
  // Não se desativa antes da compra (ou do início do aluguer) nem antes da última devolução a uma pessoa (a base recusa com ATV16 e ATV29).
  const primeira = ativo.dataCompra ?? ativo.inicioAluguer ?? LIMITES_ATIVO.dataMinima;
  const ultimaDevolucao = ativo.ocupacoes.reduce((mais, o) => (o.devolucao && o.devolucao > mais ? o.devolucao : mais), "");
  const minimo = ultimaDevolucao > primeira ? ultimaDevolucao : primeira;
  // Só se sabe se há participação válida quando a base mandou a chave `tem_participacao` (`null`: não se sabe; o ativo a carregar também). A lista pode não trazer a participação a quem
  // não vê a pessoa, por isso o nome só aparece quando ela vem.
  const participacao = lido.ativo?.temParticipacao ?? null;
  const nomeDaParticipacao = lido.ativo?.anexos?.find((a) => a.tipo === "participacao")?.nomeOriginal ?? "";
  const perdido = motivo === "perdido";
  const faltaParticipacao = perdido && participacao === false;
  const aVerificar = perdido && lido.aCarregar;
  // A atribuição aberta: a base recusa a perda enquanto o ativo estiver atribuído (ATV17).
  const atribuido = (lido.ativo?.ocupacoes ?? ativo.ocupacoes).some((o) => o.estado === "atribuido");
  const estado = perdido && participacao
    ? (nomeDaParticipacao ? t("ativos.desativar.participacaoAnexada", { nome: nomeDaParticipacao }) : t("ativos.desativar.participacaoJaAnexada"))
    : (perdido && mensagemEnvio) || (aVerificar ? t("ativos.desativar.aVerificarAnexos") : "");

  // Quando a participação fica anexada o campo de envio (e o botão que tinha o foco) desaparece: o foco passa ao botão «Desativar ativo». Só na passagem de «falta» a «há», nunca
  // quando a leitura acaba de carregar nem quando já havia.
  const anterior = useRef(participacao);
  useEffect(() => {
    if (anterior.current === false && participacao === true && perdido) botaoConfirmar.current?.focus();
    anterior.current = participacao;
  }, [participacao, perdido]);

  const confirmar = async () => {
    if (ocupado.current) return;
    if (faltaParticipacao) {
      setAviso(t("ativos.erro.ATV80"));
      return;
    }
    const dataMa = !dataValida(data) || data < minimo;
    const semMotivo = motivo === "";
    const notaLonga = nota.trim().length > LIMITES_ATIVO.notaDesativacao;
    setErroData(dataMa ? t("ativos.desativar.valData") : null);
    setErroMotivo(semMotivo ? t("ativos.desativar.valMotivo") : null);
    setAviso(notaLonga ? t("ativos.val.notas") : null);
    if (dataMa || semMotivo || notaLonga) return;
    ocupado.current = true;
    setAGuardar(true);
    try {
      const r = await desativar(ativo.id, { data, motivo, nota: nota.trim() === "" ? null : nota.trim() });
      if (r.ok) {
        aoDesativar?.({ nome: ativo.nome });
        aoFechar();
      } else setAviso(r.mensagem);
    } finally {
      ocupado.current = false;
      setAGuardar(false);
    }
  };

  return (
    <form className="space-y-4" noValidate onSubmit={(e) => { e.preventDefault(); void confirmar(); }}>
      <CampoTexto id="ativo-des-data" label={t("ativos.desativar.data")} tipo="date" valor={data} onChange={setData} obrigatorio min={minimo} max={dataMaximaAtivo()} erro={erroData} />
      <CampoSelect
        id="ativo-des-motivo" label={t("ativos.desativar.motivo")} valor={motivo} onChange={setMotivo} obrigatorio erro={erroMotivo}
        vazioLabel={t("ativos.desativar.motivoEscolher")} opcoes={MOTIVOS_DESATIVACAO.map((x) => ({ value: x, label: t(`ativos.desativar.motivo.${x}`) }))}
      />
      {/* O único aviso de estado do diálogo, sempre montado: o texto entra e sai, o elemento fica (e não desaparece com o campo de envio). */}
      <p role="status" className={estado ? "text-sm text-muted-foreground" : "sr-only"}>{estado}</p>
      {perdido && atribuido && <AvisoAtivo tom="aviso" role="note" data-testid="desativar-atribuido">{t("ativos.desativar.perdidoAtribuido")}</AvisoAtivo>}
      {faltaParticipacao && (
        <div className="space-y-2 rounded-lg border bg-muted/20 p-3" data-testid="desativar-participacao">
          <p id="ativo-des-participacao-ajuda" className="text-sm">{t("ativos.erro.ATV80")}</p>
          <EnviarAnexoPatrimonio
            alvo="ativo" alvoId={ativo.id} tipo="participacao" idCampo="ativo-des-participacao" aoMensagem={setMensagemEnvio}
            rotulo={t("ativos.desativar.participacaoCampo")} rotuloBotao={t("ativos.desativar.participacaoAnexar")}
          />
        </div>
      )}
      <CampoTexto id="ativo-des-nota" label={t("ativos.desativar.nota")} valor={nota} onChange={setNota} />
      {aviso && <AvisoAtivo tom="erro" role="alert">{aviso}</AvisoAtivo>}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={aoFechar} className={cn("min-h-11", FOCO)}>{t("ativos.sheet.cancelar")}</Button>
        <Button ref={botaoConfirmar} type="submit" disabled={aGuardar || faltaParticipacao} aria-describedby={faltaParticipacao ? "ativo-des-participacao-ajuda" : undefined} className={cn("min-h-11", FOCO)}>{t("ativos.desativar.confirmar")}</Button>
      </DialogFooter>
    </form>
  );
}

export function DesativarAtivoDialog({ ativo, aoFechar, aoFecharFoco, aoDesativar }: Props) {
  const { t } = useTranslation();
  return (
    <Dialog open={ativo !== null} onOpenChange={(aberto) => !aberto && aoFechar()}>
      <DialogContent className="sm:max-w-md" onCloseAutoFocus={aoFecharFoco}>
        <DialogHeader>
          <DialogTitle>{t("ativos.desativar.titulo")}</DialogTitle>
          <DialogDescription>{ativo ? `${ativo.nome}. ${t("ativos.desativar.ajuda")}` : ""}</DialogDescription>
        </DialogHeader>
        {ativo && <Formulario key={ativo.id} ativo={ativo} aoFechar={aoFechar} aoDesativar={aoDesativar} />}
      </DialogContent>
    </Dialog>
  );
}
