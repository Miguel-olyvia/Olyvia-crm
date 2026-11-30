/**
 * A marca, o modelo (o comercial, do fabricante), o código antigo e a garantia de um ativo (P3). Todos opcionais. A marca e o modelo sugerem os que
 * a organização já usou (uma lista de sugestões, sem obrigar). O código antigo não é único (só serve para pesquisar). A garantia não pode ser antes da
 * compra (a base e o formulário recusam).
 */
import { useId } from "react";
import { Input } from "@/components/ui/input";
import { CampoTexto, Envolvente, descricaoDoCampo } from "@/components/rh-exemplo/form/Campos";
import { useTranslation } from "@/hooks/useTranslation";
import { cn } from "@/lib/utils";
import type { DetalhesFicha } from "./lib/detalhesAtivo";

interface Props {
  detalhes: DetalhesFicha;
  mudar: (parcial: Partial<DetalhesFicha>) => void;
  /** O texto do erro de um campo (já traduzido), ou `null`. */
  erro: (campo: "marcaFicha" | "modeloFicha" | "codigoAntigo" | "garantia") => string | null;
  marcas: readonly string[];
  modelos: readonly string[];
}

/** Um campo de texto com sugestões (`<datalist>`): escreve-se à vontade, e as já usadas aparecem como atalho. */
function CampoComSugestoes({
  id, label, valor, aoMudar, erro, sugestoes,
}: { id: string; label: string; valor: string; aoMudar: (v: string) => void; erro: string | null; sugestoes: readonly string[] }) {
  const lista = useId();
  return (
    <Envolvente id={id} label={label} erro={erro}>
      <Input
        id={id} type="text" value={valor} list={sugestoes.length > 0 ? lista : undefined} autoComplete="off"
        aria-invalid={erro ? true : undefined} aria-describedby={descricaoDoCampo(id, { erro })} className={cn(erro && "border-destructive")}
        onChange={(e) => aoMudar(e.target.value)}
      />
      {sugestoes.length > 0 && (
        <datalist id={lista}>
          {sugestoes.map((s) => <option key={s} value={s} />)}
        </datalist>
      )}
    </Envolvente>
  );
}

export function CamposMarcaModelo({ detalhes, mudar, erro, marcas, modelos }: Props) {
  const { t } = useTranslation();
  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <CampoComSugestoes
          id="ativo-marca" label={t("ativos.ficha.marca")} valor={detalhes.marca} aoMudar={(v) => mudar({ marca: v })} erro={erro("marcaFicha")}
          sugestoes={marcas}
        />
        <CampoComSugestoes
          id="ativo-modelo-ficha" label={t("ativos.ficha.modelo")} valor={detalhes.modelo} aoMudar={(v) => mudar({ modelo: v })} erro={erro("modeloFicha")}
          sugestoes={modelos}
        />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <CampoTexto
          id="ativo-codigo-antigo" label={t("ativos.ficha.codigoAntigo")} valor={detalhes.codigoAntigo} onChange={(v) => mudar({ codigoAntigo: v })}
          ajuda={t("ativos.ficha.codigoAntigoAjuda")} erro={erro("codigoAntigo")}
        />
        <CampoTexto
          id="ativo-garantia" label={t("ativos.ficha.garantia")} tipo="date" valor={detalhes.garantiaAte} onChange={(v) => mudar({ garantiaAte: v })}
          ajuda={t("ativos.ficha.garantiaAjuda")} erro={erro("garantia")}
        />
      </div>
    </div>
  );
}
