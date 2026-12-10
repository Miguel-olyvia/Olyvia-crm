// Uma secção do painel "Nova pessoa": título, linha fina por cima (a secção das fichas) e, quando faz sentido, o interruptor
// "Pedir à pessoa no convite" (os campos da secção deixam de se exigir aqui e ficam para a pessoa preencher).
//
// Novo aspeto (lote 1): o título em roxo profundo e o interruptor com o gradiente da marca quando ligado. A marcação é a
// mesma de `ficha-comum/Seccao` (secção ligada ao título por `aria-labelledby`, título h3 focável por programa), mas com as
// classes próprias, para não mudar o aspeto das fichas, que não são deste lote.
import { useId, type ReactNode } from "react";
import { Switch } from "@/components/ui/switch";
import { useTranslation } from "@/hooks/useTranslation";
import { useNova } from "./contextoNova";
import type { SeccaoConvite } from "./ids";

interface SeccaoNovaProps {
  titulo: string;
  /** Com valor, a secção tem o interruptor "Pedir à pessoa no convite". */
  convite?: SeccaoConvite;
  children: ReactNode;
}

function PedirNoConvite({ seccao }: { seccao: SeccaoConvite }) {
  const { t } = useTranslation();
  const { valores, alterar } = useNova();
  const id = `rh-nova-convite-${seccao}`;
  const ligado = valores.extra.noConvite[seccao] === true;
  return (
    <label htmlFor={id} className="ml-auto flex min-h-11 cursor-pointer items-center gap-2.5 text-sm text-muted-foreground">
      <span>{t("rhNova.pedirConvite")}</span>
      <Switch
        id={id} checked={ligado}
        className="h-[26px] w-[46px] transition-all duration-200 data-[state=checked]:bg-[image:var(--gradient-primary)] data-[state=checked]:shadow-[0_4px_12px_hsl(var(--primary)/0.3)] motion-reduce:transition-none"
        onCheckedChange={(v) => alterar("extra", { noConvite: { ...valores.extra.noConvite, [seccao]: v } })}
      />
    </label>
  );
}

export function SeccaoNova({ titulo, convite, children }: SeccaoNovaProps) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="space-y-1 border-t border-border/70 pt-4">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <h3 id={id} tabIndex={-1} className="text-[15px] font-bold text-violet-950 outline-none dark:text-violet-200">{titulo}</h3>
        {convite ? <PedirNoConvite seccao={convite} /> : null}
      </div>
      {children}
    </section>
  );
}
