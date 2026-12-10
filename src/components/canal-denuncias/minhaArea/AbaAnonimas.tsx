// A aba «Anónimas» de «As minhas denúncias». Uma denúncia anónima não fica ligada à pessoa: por isso não há lista dela,
// só o acompanhamento com o código e o PIN (igual ao público) e os códigos que a pessoa guardou nesta sessão, em memória.
import { useState } from "react";
import { EyeOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FOCO } from "@/components/ficha-comum/estilosAbas";
import { useTranslation } from "@/hooks/useTranslation";
import { AvisoLeitura } from "../comum/AvisoLeitura";
import { FormularioAcesso } from "../acompanhar/FormularioAcesso";
import { VistaAcompanhamento } from "../acompanhar/VistaAcompanhamento";
import { guardarCodigo, useCodigosGuardados } from "../dados/codigosGuardados";
import { useFonte } from "../dados/fonte";

function CodigosGuardados({ codigos, onUsar }: { codigos: readonly string[]; onUsar: (codigo: string) => void }) {
  const { t } = useTranslation();
  return (
    <section aria-labelledby="minhas-codigos" className="space-y-2.5 rounded-[20px] border border-border bg-card p-5 shadow-[0_1px_2px_hsl(var(--primary)/0.06)]">
      <h3 id="minhas-codigos" className="text-base font-extrabold tracking-[-0.02em] text-violet-950 dark:text-violet-100">{t("cdm.anonimas.guardadosTitulo")}</h3>
      {codigos.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("cdm.anonimas.guardadosVazio")}</p>
      ) : (
        <>
          <p className="text-xs text-muted-foreground">{t("cdm.anonimas.guardadosNota")}</p>
          <ul className="flex flex-wrap gap-2">
            {codigos.map((c) => (
              <li key={c}>
                <button
                  type="button"
                  onClick={() => onUsar(c)}
                  aria-label={t("cdm.anonimas.usarCodigo", { codigo: c })}
                  className={`min-h-11 rounded-xl border border-border bg-primary/[0.06] px-3.5 font-mono text-sm font-semibold text-violet-800 transition-colors duration-150 hover:border-primary/40 hover:bg-primary/10 motion-reduce:transition-none dark:bg-primary/15 dark:text-violet-200 ${FOCO}`}
                >
                  {c}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function Aberta({ id, onSair }: { id: string; onSair: () => void }) {
  const { t } = useTranslation();
  const leitura = useFonte().useDenuncia(id, "denunciante");
  const d = leitura.dados;
  const guardados = useCodigosGuardados();
  if (!d) {
    if (leitura.estado === "ok") return <p role="status" className="text-sm text-muted-foreground">{t("cd.acomp.sessaoAcabou")}</p>;
    return <AvisoLeitura estado={leitura.estado} onTentar={leitura.recarregar} />;
  }
  const jaGuardado = guardados.includes(d.codigo);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" variant="outline" className="min-h-11" disabled={jaGuardado} onClick={() => guardarCodigo(d.codigo)}>
          {jaGuardado ? t("cdm.codigoGuardado") : t("cdm.guardarCodigo")}
        </Button>
        {jaGuardado && <p role="status" className="text-sm text-muted-foreground">{t("cdm.guardarCodigoNota")}</p>}
      </div>
      <VistaAcompanhamento id={id} onSair={onSair} />
    </div>
  );
}

export function AbaAnonimas({ organizacaoId }: { organizacaoId: string }) {
  const { t } = useTranslation();
  const [aberta, setAberta] = useState<string | null>(null);
  const [codigo, setCodigo] = useState("");
  const guardados = useCodigosGuardados();
  const fonte = useFonte();
  // Aspeto (lote 4): o formulário de acesso é o MESMO do público (não se altera); aqui só ganha os cantos e a sombra por herança.
  return (
    <div className="space-y-4 [&>form]:rounded-[20px] [&>form]:shadow-[0_1px_2px_hsl(var(--primary)/0.06)]">
      <div role="note" className="flex items-start gap-3 rounded-2xl border border-primary/20 bg-primary/[0.05] p-4 text-sm text-foreground dark:border-primary/30 dark:bg-primary/10">
        <span aria-hidden="true" className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-violet-700 dark:bg-primary/20 dark:text-violet-300">
          <EyeOff className="h-4 w-4" />
        </span>
        <p className="pt-1.5">{t("cdm.anonimas.explica")}</p>
      </div>
      {aberta === null ? (
        <FormularioAcesso key={codigo} organizacaoId={organizacaoId} codigoInicial={codigo} onAcesso={setAberta} />
      ) : (
        <Aberta id={aberta} onSair={() => { fonte.sair(aberta); setAberta(null); setCodigo(""); }} />
      )}
      {aberta === null && <CodigosGuardados codigos={guardados} onUsar={setCodigo} />}
    </div>
  );
}
