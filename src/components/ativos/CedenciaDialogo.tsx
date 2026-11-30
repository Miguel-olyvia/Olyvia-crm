/**
 * «Ceder a outra empresa» e «Terminar cedência» de uma viatura (P7): a empresa proprietária cede a viatura a UMA empresa do mesmo grupo (a lista vem da base, já só com as do grupo),
 * desde um dia (hoje por omissão, nunca depois de hoje: a lista só mostra a cedência em vigor) e, se quiser, até outro, com uma nota. A viatura continua a ser da proprietária; a outra empresa passa a vê-la (matrícula, modelo, código e datas, sem
 * custos). Uma viatura já cedida só se TERMINA (a base recusa mudar a empresa, o alvo ou o início). Valida como a base (empresa escolhida, datas coerentes), e os erros da base (ATV83: fora
 * do grupo, sobreposição…) aparecem traduzidos junto do campo a que se referem (empresa, desde, até, nota) ou, se não são de um campo, num aviso ligado ao botão, com o diálogo aberto. A meio da gravação o diálogo não fecha (nem por Escape, nem fora, nem em Cancelar), para não se perder a
 * resposta. Só cede viaturas: a cedência de um ativo existe na base (`rpc_patrimonio_cedencia_gravar`), mas nenhum ecrã a pede nesta fase.
 */
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { NativeSelect } from "@/components/ui/native-select";
import { FOCO } from "@/components/ficha-comum/estilosAbas";
import { CampoTexto, Envolvente, descricaoDoCampo } from "@/components/rh-exemplo/form/Campos";
import { dataPt } from "@/components/rh-exemplo/custo/formato";
import { useViaturaMutacoes } from "@/hooks/ativos/useViaturaMutacoes";
import { useTranslation } from "@/hooks/useTranslation";
import { cn } from "@/lib/utils";
import { AvisoAtivo } from "./AvisoAtivo";
import { dataReal } from "./lib/numeroCampo";
import type { EmpresaDoGrupo, ViaturaLista } from "./lib/viaturas";

export interface AvisoCedencia {
  matricula: string;
  /** Verdadeiro: a cedência terminou (senão foi criada). */
  terminada: boolean;
  /** A empresa utilizadora. */
  empresa: string;
}

interface Props {
  /** A viatura a ceder ou cuja cedência se termina; sem ela o diálogo não abre. */
  viatura: ViaturaLista | null;
  /** As outras empresas do mesmo grupo (a quem se pode ceder). */
  empresas: readonly EmpresaDoGrupo[];
  /** Hoje (AAAA-MM-DD). */
  hoje: string;
  aoFechar: () => void;
  /** Ao fechar, devolve o foco a quem abriu (a página guarda a origem). */
  aoFecharFoco?: (e: Event) => void;
  /** Depois de gravar: a página avisa. */
  aoGuardado?: (aviso: AvisoCedencia) => void;
}

const ID = { empresa: "via-ced-empresa", desde: "via-ced-desde", ate: "via-ced-ate", nota: "via-ced-nota", terminarEm: "via-ced-terminar-em" } as const;
const ID_AVISO = "via-ced-aviso";
const LIMITE_NOTA = 500;

type CampoCedencia = keyof typeof ID;
type ErrosCedencia = Partial<Record<CampoCedencia, string>>;

interface FormularioProps {
  viatura: ViaturaLista;
  empresas: readonly EmpresaDoGrupo[];
  hoje: string;
  aoFechar: () => void;
  aoGuardado?: Props["aoGuardado"];
  /** Diz ao diálogo se há uma gravação a meio (enquanto houver, não fecha). */
  aoOcupado: (ocupado: boolean) => void;
}

function Formulario({ viatura, empresas, hoje, aoFechar, aoGuardado, aoOcupado }: FormularioProps) {
  const { t } = useTranslation();
  const { ceder, terminarCedencia } = useViaturaMutacoes();
  const atual = viatura.cedencia;
  const [empresaId, setEmpresaId] = useState("");
  const [desde, setDesde] = useState(hoje);
  const [ate, setAte] = useState("");
  const [nota, setNota] = useState("");
  const [terminarEm, setTerminarEm] = useState(hoje);
  const [erros, setErros] = useState<ErrosCedencia>({});
  const [aviso, setAviso] = useState<string | null>(null);
  const [aGuardar, setAGuardar] = useState(false);
  const ocupado = useRef(false);
  const formulario = useRef<HTMLFormElement>(null);

  const focarPrimeiroErro = () => requestAnimationFrame(() => formulario.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
  const limpar = (campo: CampoCedencia) => {
    setErros((e) => {
      const seguinte = { ...e };
      delete seguinte[campo];
      return seguinte;
    });
    setAviso(null);
  };

  const validar = (): ErrosCedencia => {
    const e: ErrosCedencia = {};
    if (atual) {
      if (!dataReal(terminarEm) || terminarEm < atual.desde) e.terminarEm = t("ativos.via.ced.val.terminar");
      return e;
    }
    if (empresaId === "") e.empresa = t("ativos.via.ced.val.empresa");
    if (!dataReal(desde)) e.desde = t("ativos.via.ced.val.desde");
    else if (desde > hoje) e.desde = t("ativos.via.ced.val.desdeFuturo");
    if (ate.trim() !== "" && (!dataReal(ate) || (dataReal(desde) && ate < desde))) e.ate = t("ativos.via.ced.val.ate");
    if (nota.trim().length > LIMITE_NOTA) e.nota = t("ativos.via.ced.val.nota");
    return e;
  };

  const confirmar = async () => {
    if (ocupado.current) return;
    setAviso(null);
    const encontrados = validar();
    if (Object.keys(encontrados).length > 0) {
      setErros(encontrados);
      focarPrimeiroErro();
      return;
    }
    setErros({});
    ocupado.current = true;
    setAGuardar(true);
    aoOcupado(true);
    try {
      const r = atual
        ? await terminarCedencia(atual.id, terminarEm)
        : await ceder({ vehicleId: viatura.id, ativoId: null }, { orgUtilizadoraId: empresaId, desde, ate: ate.trim() === "" ? null : ate, nota: nota.trim() === "" ? null : nota.trim() });
      if (r.ok) {
        aoGuardado?.({ matricula: viatura.matricula, terminada: atual !== null, empresa: atual?.empresa ?? empresas.find((e) => e.id === empresaId)?.nome ?? "" });
        aoFechar();
      } else {
        const mensagem = r.mensagem ?? t("ativos.erro.generico");
        // Um motivo de um campo fica junto dele; o do fim da cedência (ATV83 «ate») é o do «Terminar em» quando se está a terminar.
        const campoErro: CampoCedencia | null = atual ? (r.campoCedencia === "ate" ? "terminarEm" : null) : r.campoCedencia ?? null;
        if (campoErro) {
          setErros({ [campoErro]: mensagem });
          focarPrimeiroErro();
        } else setAviso(mensagem);
      }
    } finally {
      ocupado.current = false;
      setAGuardar(false);
      aoOcupado(false);
    }
  };

  return (
    <form ref={formulario} className="space-y-4" noValidate onSubmit={(e) => { e.preventDefault(); void confirmar(); }}>
      {atual ? (
        <>
          <p className="text-sm font-medium">
            {atual.ate
              ? t("ativos.via.cedida.deAte", { empresa: atual.empresa, desde: dataPt(atual.desde), ate: dataPt(atual.ate) })
              : t("ativos.via.cedida.desde", { empresa: atual.empresa, desde: dataPt(atual.desde) })}
          </p>
          <CampoTexto
            id={ID.terminarEm} label={t("ativos.via.ced.terminarEm")} tipo="date" valor={terminarEm} erro={erros.terminarEm} min={atual.desde} ajuda={t("ativos.via.ced.terminarAjuda")}
            onChange={(v) => { setTerminarEm(v); limpar("terminarEm"); }}
          />
        </>
      ) : (
        <>
          <Envolvente id={ID.empresa} label={t("ativos.via.ced.empresa")} erro={erros.empresa} obrigatorio>
            <NativeSelect
              id={ID.empresa} value={empresaId} required aria-required aria-invalid={erros.empresa ? true : undefined} aria-describedby={descricaoDoCampo(ID.empresa, { erro: erros.empresa })}
              className={cn("min-h-11", erros.empresa && "border-destructive", FOCO)} onValueChange={(v) => { setEmpresaId(v); limpar("empresa"); }}
              options={[{ value: "", label: t("ativos.via.ced.empresaEscolher") }, ...empresas.map((e) => ({ value: e.id, label: e.nome }))]}
            />
          </Envolvente>
          <div className="grid gap-4 sm:grid-cols-2">
            <CampoTexto id={ID.desde} label={t("ativos.via.ced.desde")} tipo="date" valor={desde} erro={erros.desde} max={hoje} onChange={(v) => { setDesde(v); limpar("desde"); }} />
            <CampoTexto id={ID.ate} label={t("ativos.via.ced.ate")} tipo="date" valor={ate} erro={erros.ate} min={desde || undefined} onChange={(v) => { setAte(v); limpar("ate"); }} />
          </div>
          <CampoTexto id={ID.nota} label={t("ativos.via.ced.nota")} valor={nota} erro={erros.nota} onChange={(v) => { setNota(v); limpar("nota"); }} />
        </>
      )}
      {aviso && <AvisoAtivo tom="erro" role="alert" id={ID_AVISO}>{aviso}</AvisoAtivo>}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={aoFechar} disabled={aGuardar} className={cn("min-h-11", FOCO)}>{t("ativos.sheet.cancelar")}</Button>
        <Button type="submit" disabled={aGuardar} aria-describedby={aviso ? ID_AVISO : undefined} className={cn("min-h-11", FOCO)}>{t(atual ? "ativos.via.ced.confirmarTerminar" : "ativos.via.ced.confirmar")}</Button>
      </DialogFooter>
    </form>
  );
}

export function CedenciaDialogo({ viatura, empresas, hoje, aoFechar, aoFecharFoco, aoGuardado }: Props) {
  const { t } = useTranslation();
  // A meio da gravação o diálogo não fecha: a resposta (e o aviso de «guardado») perdia-se.
  const [aGravar, setAGravar] = useState(false);
  const impedir = (e: Event) => { if (aGravar) e.preventDefault(); };
  const terminar = viatura?.cedencia != null;
  return (
    <Dialog open={viatura !== null} onOpenChange={(aberto) => !aberto && !aGravar && aoFechar()}>
      <DialogContent className="sm:max-w-md" onCloseAutoFocus={aoFecharFoco} onEscapeKeyDown={impedir} onInteractOutside={impedir} onPointerDownOutside={impedir}>
        <DialogHeader>
          <DialogTitle>{t(terminar ? "ativos.via.ced.tituloTerminar" : "ativos.via.ced.titulo")}</DialogTitle>
          <DialogDescription>{viatura ? t(terminar ? "ativos.via.ced.ajudaTerminar" : "ativos.via.ced.ajuda", { matricula: viatura.matricula }) : ""}</DialogDescription>
        </DialogHeader>
        {viatura && <Formulario key={viatura.id} viatura={viatura} empresas={empresas} hoje={hoje} aoFechar={aoFechar} aoGuardado={aoGuardado} aoOcupado={setAGravar} />}
      </DialogContent>
    </Dialog>
  );
}
