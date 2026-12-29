/** As condições do contrato (cargo, datas, horas e salário) e os dados legais da empresa, na janela «Enviar contrato». */
import type { ReactNode } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { FOCO } from "@/components/ficha-comum/estilosAbas";
import { useTranslation } from "@/hooks/useTranslation";
import {
  CAMPOS_EMPRESA, DIAS_CONTRATO, experimentalMaximo, mudarCondicao,
  type CampoCondicao, type CampoEmpresa, type CargoContrato, type CondicoesContrato, type EmpresaContrato, type TipoContratoAdmissao,
} from "@/lib/hr/contratoAdmissao";
import { cn } from "@/lib/utils";

const K = "rhPortalReal.condicoes";
const euros = (v: number) => new Intl.NumberFormat("pt-PT", { style: "currency", currency: "EUR" }).format(v);

function Campo({ id, rotulo, ajuda, erro, largo, children }: { id: string; rotulo: string; ajuda?: string; erro?: string | null; largo?: boolean; children: ReactNode }) {
  return (
    <div className={cn("space-y-1.5", largo && "sm:col-span-2")}>
      <Label htmlFor={id}>{rotulo}</Label>
      {children}
      {ajuda && <p className="text-xs text-muted-foreground">{ajuda}</p>}
      {erro && <p id={`${id}-erro`} role="alert" className="text-sm text-destructive">{erro}</p>}
    </div>
  );
}

interface CondicoesProps { valor: CondicoesContrato; aoMudar: (v: CondicoesContrato) => void; cargos: CargoContrato[]; erros: readonly CampoCondicao[] }

export function CondicoesContratoForm({ valor: c, aoMudar, cargos, erros }: CondicoesProps) {
  const { t } = useTranslation();
  const muda = <X extends CampoCondicao>(campo: X, v: CondicoesContrato[X]) => aoMudar(mudarCondicao(c, campo, v, cargos));
  const cargo = cargos.find((x) => x.id === c.cargo_id);
  const termo = c.tipo_contrato === "termo_certo";
  const p = (campo: CampoCondicao) => ({ id: `contrato-${campo}`, "aria-invalid": erros.includes(campo) || undefined, "aria-describedby": erros.includes(campo) ? `contrato-${campo}-erro` : undefined });
  const e = (campo: CampoCondicao) => (erros.includes(campo) ? t(`${K}.erro.${campo}`, { max: experimentalMaximo(c) }) : null);
  const salario = cargo && Number(cargo.salario) > 0 && cargo.periodicidade === "mensal" ? t(`${K}.salario`, { valor: euros(Number(cargo.salario)) }) : undefined;
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Campo id="contrato-cargo_id" rotulo={t(`${K}.cargo_id`)} ajuda={salario} erro={e("cargo_id")}>
        <NativeSelect {...p("cargo_id")} className="h-11" value={c.cargo_id} placeholder={t(`${K}.escolha`)} onValueChange={(v) => muda("cargo_id", v)} options={cargos.map((x) => ({ value: x.id, label: x.nome }))} />
      </Campo>
      <Campo id="contrato-tipo_contrato" rotulo={t(`${K}.tipo_contrato`)}>
        <NativeSelect
          {...p("tipo_contrato")} className="h-11" value={c.tipo_contrato} onValueChange={(v) => muda("tipo_contrato", v as TipoContratoAdmissao)}
          options={(["termo_certo", "sem_termo"] as const).map((v) => ({ value: v, label: t(`${K}.tipo.${v}`) }))}
        />
      </Campo>
      <Campo id="contrato-data_inicio" rotulo={t(`${K}.data_inicio`)} erro={e("data_inicio")}>
        <Input {...p("data_inicio")} type="date" className="h-11" value={c.data_inicio} onChange={(x) => muda("data_inicio", x.target.value)} />
      </Campo>
      {termo && (
        <Campo id="contrato-meses" rotulo={t(`${K}.meses`)} erro={e("meses")}>
          <Input {...p("meses")} type="number" inputMode="numeric" min={1} max={24} className="h-11" value={c.meses} onChange={(x) => muda("meses", x.target.value)} />
        </Campo>
      )}
      <Campo id="contrato-experimental_dias" rotulo={t(`${K}.experimental_dias`)} erro={e("experimental_dias")}>
        <Input {...p("experimental_dias")} type="number" inputMode="numeric" min={0} max={experimentalMaximo(c)} className="h-11" value={c.experimental_dias} onChange={(x) => muda("experimental_dias", x.target.value)} />
      </Campo>
      <Campo id="contrato-horas_semanais" rotulo={t(`${K}.horas_semanais`)} erro={e("horas_semanais")}>
        <Input {...p("horas_semanais")} inputMode="decimal" className="h-11" value={c.horas_semanais} onChange={(x) => muda("horas_semanais", x.target.value)} />
      </Campo>
      <fieldset className="space-y-1.5 sm:col-span-2">
        <legend className="text-sm font-medium">{t(`${K}.dias`)}</legend>
        <div className="grid grid-cols-4 gap-2 sm:grid-cols-7">
          {DIAS_CONTRATO.map((d) => {
            const sim = c.dias.includes(d);
            return (
              <button
                key={d} type="button" aria-pressed={sim} aria-label={t(`${K}.dia.${d}`)} onClick={() => muda("dias", sim ? c.dias.filter((x) => x !== d) : [...c.dias, d])}
                className={cn("min-h-11 rounded-full text-sm font-medium transition-colors", FOCO, sim ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground hover:text-foreground")}
              >
                {t(`${K}.dia.${d}`).slice(0, 3)}
              </button>
            );
          })}
        </div>
        {e("dias") && <p role="alert" className="text-sm text-destructive">{e("dias")}</p>}
      </fieldset>
      <Campo id="contrato-duodecimos_pct" rotulo={t(`${K}.duodecimos_pct`)} erro={e("duodecimos_pct")}>
        <NativeSelect {...p("duodecimos_pct")} className="h-11" value={c.duodecimos_pct} placeholder={t(`${K}.escolha`)} onValueChange={(v) => muda("duodecimos_pct", v)} options={["0", "50", "100"].map((v) => ({ value: v, label: t(`${K}.duodecimos.${v}`) }))} />
      </Campo>
      <Campo id="contrato-subsidio_modo" rotulo={t(`${K}.subsidio_modo`)}>
        <NativeSelect
          {...p("subsidio_modo")} className="h-11" value={c.subsidio_modo || "-"} onValueChange={(v) => muda("subsidio_modo", v === "-" ? "" : v)}
          options={["-", "cartao", "dinheiro"].map((v) => ({ value: v, label: t(`${K}.subsidio.${v === "-" ? "nenhum" : v}`) }))}
        />
      </Campo>
      <Campo id="contrato-local" rotulo={t(`${K}.local`)} erro={e("local")} largo>
        <Input {...p("local")} className="h-11" maxLength={500} value={c.local} onChange={(x) => muda("local", x.target.value)} />
      </Campo>
      <Campo id="contrato-funcoes" rotulo={t(`${K}.funcoes`)} ajuda={t(`${K}.funcoesAjuda`)} erro={e("funcoes")} largo>
        <Textarea {...p("funcoes")} rows={5} maxLength={4000} value={c.funcoes} onChange={(x) => muda("funcoes", x.target.value)} />
      </Campo>
      {termo && (
        <Campo id="contrato-motivo_termo" rotulo={t(`${K}.motivo_termo`)} ajuda={t(`${K}.motivoAjuda`)} erro={e("motivo_termo")} largo>
          <Textarea {...p("motivo_termo")} rows={5} maxLength={4000} value={c.motivo_termo} onChange={(x) => muda("motivo_termo", x.target.value)} />
        </Campo>
      )}
    </div>
  );
}

export function EmpresaContratoForm({ valor, aoMudar, erros }: { valor: EmpresaContrato; aoMudar: (v: EmpresaContrato) => void; erros: readonly CampoEmpresa[] }) {
  const { t } = useTranslation();
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {CAMPOS_EMPRESA.map((k) => (
        <Campo key={k} id={`empresa-${k}`} rotulo={t(`${K}.empresa.${k}`)} erro={erros.includes(k) ? t(`${K}.erro.${k === "nipc" ? "nipc" : "empresa"}`) : null} largo={k === "designacao" || k === "sede"}>
          <Input
            id={`empresa-${k}`} className="h-11" inputMode={k === "nipc" ? "numeric" : undefined} aria-invalid={erros.includes(k) || undefined} aria-describedby={erros.includes(k) ? `empresa-${k}-erro` : undefined}
            value={valor[k] ?? ""} onChange={(x) => aoMudar({ ...valor, [k]: x.target.value })}
          />
        </Campo>
      ))}
    </div>
  );
}
