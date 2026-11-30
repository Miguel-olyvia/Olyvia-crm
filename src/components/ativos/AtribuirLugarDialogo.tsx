/**
 * «Atribuir lugar» (P4): dá um lugar livre de uma licença a uma pessoa (modelo por utilizador) ou a um dispositivo (por dispositivo). Chama só
 * `rpc_licenca_lugar_atribuir`. Quem já tem um lugar aberto desta licença não se oferece (a base recusa com ATV70 de qualquer modo, e sem lugares livres com
 * ATV68), e a data de início não é futura. Os erros da base aparecem traduzidos e o diálogo fica aberto; a meio da gravação não fecha (nem por Escape, nem
 * fora, nem em Cancelar), para não se perder a resposta. As opções (pessoas e dispositivos) só se leem com o diálogo aberto.
 */
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { NativeSelect } from "@/components/ui/native-select";
import { FOCO } from "@/components/ficha-comum/estilosAbas";
import { CampoTexto, Envolvente, descricaoDoCampo } from "@/components/rh-exemplo/form/Campos";
import { useLicencaMutacoes } from "@/hooks/ativos/useLicencaMutacoes";
import { useLicencasOpcoes } from "@/hooks/ativos/useLicencas";
import { useTranslation } from "@/hooks/useTranslation";
import { hojeLocal } from "@/lib/hr/custoBase";
import { cn } from "@/lib/utils";
import { AvisoAtivo } from "./AvisoAtivo";
import type { ModeloLicenca, OpcoesLicencas } from "./lib/licencas";
import { dataReal } from "./lib/numeroCampo";

export interface LicencaAAtribuir {
  id: string;
  /** O que o diálogo diz. */
  produto: string;
  modelo: ModeloLicenca;
  /** As pessoas (por utilizador) ou os dispositivos (por dispositivo) que já têm um lugar aberto: não se oferecem. */
  idsComLugar: readonly string[];
}

interface Props {
  licenca: LicencaAAtribuir | null;
  aoFechar: () => void;
  /** Ao fechar, devolve o foco a quem abriu. */
  aoFecharFoco?: (e: Event) => void;
  /** Depois de gravar: a página avisa. */
  aoFeito?: (aviso: { produto: string }) => void;
}

const ID = { escolha: "lugar-atribuir-escolha", desde: "lugar-atribuir-desde" } as const;

interface FormularioProps {
  licenca: LicencaAAtribuir;
  /** As pessoas e os dispositivos (lidos pelo diálogo, só com ele aberto); `null` se ainda carregam ou não puderam ser lidos. */
  opcoes: OpcoesLicencas | null;
  /** As opções ainda estão a chegar. */
  aCarregar: boolean;
  falhou: boolean;
  aoFechar: () => void;
  aoFeito?: Props["aoFeito"];
  aoOcupado: (ocupado: boolean) => void;
}

function Formulario({ licenca, opcoes, aCarregar, falhou, aoFechar, aoFeito, aoOcupado }: FormularioProps) {
  const { t } = useTranslation();
  const { atribuirLugar } = useLicencaMutacoes();
  const porDispositivo = licenca.modelo === "por_dispositivo";
  const hoje = hojeLocal();
  const [escolha, setEscolha] = useState("");
  const [desde, setDesde] = useState(hoje);
  const [erroEscolha, setErroEscolha] = useState<string | null>(null);
  const [erroDesde, setErroDesde] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [aGuardar, setAGuardar] = useState(false);
  const ocupado = useRef(false);
  const formulario = useRef<HTMLFormElement>(null);

  const confirmar = async () => {
    if (ocupado.current) return;
    const eEscolha = escolha === "" ? t(porDispositivo ? "ativos.lic.atribuir.valDispositivo" : "ativos.lic.atribuir.valPessoa") : null;
    const eDesde = !dataReal(desde) || desde > hoje ? t("ativos.lic.valDataNaoFutura") : null;
    setErroEscolha(eEscolha);
    setErroDesde(eDesde);
    setAviso(null);
    const primeiroErro = eEscolha ? ID.escolha : eDesde ? ID.desde : null;
    if (primeiroErro) {
      formulario.current?.querySelector<HTMLElement>(`#${primeiroErro}`)?.focus();
      return;
    }
    ocupado.current = true;
    setAGuardar(true);
    aoOcupado(true);
    try {
      const r = await atribuirLugar(licenca.id, { pessoaId: porDispositivo ? null : escolha, ativoId: porDispositivo ? escolha : null, desde });
      if (r.ok) {
        aoFeito?.({ produto: licenca.produto });
        aoFechar();
      } else setAviso(r.mensagem ?? t("ativos.erro.generico"));
    } finally {
      ocupado.current = false;
      setAGuardar(false);
      aoOcupado(false);
    }
  };

  const ocupados = new Set(licenca.idsComLugar);
  const lista = porDispositivo
    ? (opcoes?.dispositivos ?? []).filter((d) => !ocupados.has(d.id)).map((d) => ({ value: d.id, label: d.codigo ? `${d.codigo} · ${d.nome}` : d.nome }))
    : (opcoes?.pessoas ?? []).filter((p) => !ocupados.has(p.id)).map((p) => ({ value: p.id, label: p.nome }));
  // A lista dos dispositivos vem vazia, sem erro, a quem não tem `ativos.view`: a base não o diz, por isso a lista vazia explica as duas causas.
  const semDispositivos = porDispositivo && !aCarregar && !falhou && opcoes !== null && lista.length === 0;
  const ajuda = aCarregar ? t("ativos.lic.opcoes.carregar") : falhou ? t("ativos.lic.opcoes.falhou") : semDispositivos ? t("ativos.lic.atribuir.semDispositivos") : undefined;
  return (
    <form ref={formulario} className="space-y-4" noValidate onSubmit={(e) => { e.preventDefault(); void confirmar(); }}>
      <Envolvente id={ID.escolha} label={t(porDispositivo ? "ativos.lic.atribuir.dispositivo" : "ativos.lic.atribuir.pessoa")} erro={erroEscolha} ajuda={ajuda}>
        <NativeSelect
          id={ID.escolha} className={cn("min-h-11", FOCO, erroEscolha && "border-destructive")} value={escolha} aria-invalid={erroEscolha ? true : undefined}
          aria-busy={aCarregar ? true : undefined} aria-describedby={descricaoDoCampo(ID.escolha, { ajuda, erro: erroEscolha })}
          onValueChange={(v) => { setEscolha(v); setErroEscolha(null); }}
          options={[{ value: "", label: t("ativos.lic.escolher") }, ...lista]}
        />
      </Envolvente>
      <CampoTexto id={ID.desde} label={t("ativos.lic.atribuir.desde")} tipo="date" valor={desde} max={hoje} erro={erroDesde} onChange={(v) => { setDesde(v); setErroDesde(null); }} />
      {aviso && <AvisoAtivo tom="erro" role="alert">{aviso}</AvisoAtivo>}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={aoFechar} disabled={aGuardar} className={cn("min-h-11", FOCO)}>{t("ativos.sheet.cancelar")}</Button>
        <Button type="submit" disabled={aGuardar} className={cn("min-h-11", FOCO)}>{t("ativos.lic.atribuir.confirmar")}</Button>
      </DialogFooter>
    </form>
  );
}

export function AtribuirLugarDialogo({ licenca, aoFechar, aoFecharFoco, aoFeito }: Props) {
  const { t } = useTranslation();
  // A meio da gravação o diálogo não fecha: a resposta (e o aviso de «feito») perdia-se.
  const [aGravar, setAGravar] = useState(false);
  const impedir = (e: Event) => { if (aGravar) e.preventDefault(); };
  // As opções só se leem com o diálogo aberto (o formulário, que as lê, só existe com uma licença).
  const { opcoes, aCarregar, falhou } = useLicencasOpcoes(licenca !== null);
  return (
    <Dialog open={licenca !== null} onOpenChange={(aberto) => !aberto && !aGravar && aoFechar()}>
      <DialogContent className="sm:max-w-md" onCloseAutoFocus={aoFecharFoco} onEscapeKeyDown={impedir} onInteractOutside={impedir} onPointerDownOutside={impedir}>
        <DialogHeader>
          <DialogTitle>{t("ativos.lic.atribuir.titulo")}</DialogTitle>
          <DialogDescription>{licenca ? `${licenca.produto}. ${t(licenca.modelo === "por_dispositivo" ? "ativos.lic.atribuir.ajudaDispositivo" : "ativos.lic.atribuir.ajudaPessoa")}` : ""}</DialogDescription>
        </DialogHeader>
        {licenca && <Formulario key={licenca.id} licenca={licenca} opcoes={opcoes} aCarregar={aCarregar} falhou={falhou} aoFechar={aoFechar} aoFeito={aoFeito} aoOcupado={setAGravar} />}
      </DialogContent>
    </Dialog>
  );
}
