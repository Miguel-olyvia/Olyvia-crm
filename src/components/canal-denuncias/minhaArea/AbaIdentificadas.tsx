// A aba «Identificadas» de «As minhas denúncias»: as denúncias identificadas da própria pessoa, na organização ativa, com
// o estado, o prazo e o resumo. Clicar numa abre o painel lateral com a conversa. Sem nenhuma, um estado vazio útil
// com «Nova denúncia» (secundário: o botão principal da página é só um). Aspeto do lote 4: cartões de 20 px em grelha.
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { FOCO } from "@/components/ficha-comum/estilosAbas";
import { useTranslation } from "@/hooks/useTranslation";
import { AvisoLeitura } from "../comum/AvisoLeitura";
import { EstadoChip, PrazoTexto } from "../comum/Etiquetas";
import { useFonte, type EstadoLeitura } from "../dados/fonte";
import { dataCurta } from "../lib/datas";
import { prazoAtual } from "../lib/prazos";
import type { Denuncia } from "../lib/tipos";
import { PainelMinhaDenuncia } from "./PainelMinhaDenuncia";

function SemDenuncias({ onNova }: { onNova: () => void }) {
  const { t } = useTranslation();
  return (
    <div className="space-y-3 rounded-[20px] border border-dashed border-primary/25 bg-card p-8 text-center dark:border-primary/30">
      <p className="text-base font-bold text-violet-950 dark:text-violet-100">{t("cdm.identificadas.vazioTitulo")}</p>
      <p className="mx-auto max-w-md text-sm text-muted-foreground">{t("cdm.identificadas.vazioTexto")}</p>
      <Button
        type="button"
        variant="outline"
        className="min-h-11 rounded-xl border-border bg-card font-semibold text-foreground transition-all duration-200 hover:-translate-y-px hover:border-primary/40 hover:bg-card hover:text-foreground hover:shadow-[0_4px_16px_hsl(var(--primary)/0.15)] motion-reduce:transition-none motion-reduce:hover:translate-y-0"
        onClick={onNova}
      >{t("cdm.denunciar.botao")}</Button>
    </div>
  );
}

function Cartao({ d, onAbrir }: { d: Denuncia; onAbrir: (id: string) => void }) {
  const { t } = useTranslation();
  const hoje = useFonte().hoje();
  return (
    <li>
      <button
        type="button"
        onClick={() => onAbrir(d.id)}
        aria-label={t("cd.lista.abrir", { codigo: d.codigo })}
        className={`flex h-full min-h-11 w-full flex-col gap-2.5 rounded-[20px] border border-l-4 border-border border-l-primary bg-card p-5 text-left shadow-[0_1px_2px_hsl(var(--primary)/0.06)] transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/40 hover:border-l-primary hover:shadow-[0_8px_24px_hsl(var(--primary)/0.12)] motion-reduce:transition-none motion-reduce:hover:translate-y-0 ${FOCO}`}
      >
        <span className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-sm font-semibold text-violet-700 dark:text-violet-300">{d.codigo}</span>
          <EstadoChip estado={d.estado} />
          <span className="text-xs text-muted-foreground">{t("cdm.identificadas.recebidaEm", { data: dataCurta(d.recebidaEm, true) })}</span>
        </span>
        <span className="break-words text-base font-bold leading-snug text-foreground">{d.resumo}</span>
        <span className="text-sm text-muted-foreground"><PrazoTexto prazo={prazoAtual(d, hoje)} /></span>
      </button>
    </li>
  );
}

interface AbaIdentificadasProps {
  denuncias: readonly Denuncia[];
  estado: EstadoLeitura;
  onTentar: () => void;
  onNova: () => void;
}

export function AbaIdentificadas({ denuncias, estado, onTentar, onNova }: AbaIdentificadasProps) {
  const { t } = useTranslation();
  const [aberta, setAberta] = useState<string | null>(null);
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">{t("cdm.identificadas.intro")}</p>
      {estado !== "ok" ? (
        <AvisoLeitura estado={estado} onTentar={onTentar} />
      ) : denuncias.length === 0 ? (
        <SemDenuncias onNova={onNova} />
      ) : (
        <ul aria-label={t("cdm.identificadas.lista")} className="grid gap-3 sm:grid-cols-2">
          {denuncias.map((d) => <Cartao key={d.id} d={d} onAbrir={setAberta} />)}
        </ul>
      )}
      <PainelMinhaDenuncia id={aberta} onFechar={() => setAberta(null)} />
    </div>
  );
}
