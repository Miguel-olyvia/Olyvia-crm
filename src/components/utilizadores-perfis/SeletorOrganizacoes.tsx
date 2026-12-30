// As organizações de um vínculo por gravar: marcam-se uma ou várias, e a role vale em todas.
import { useState } from "react";
import { ChevronDown, Search } from "lucide-react";
import { useTranslation } from "@/hooks/useTranslation";
import { cn } from "@/lib/utils";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { FOCO } from "@/components/negocio-metas/estilos";
import { RotuloCampo } from "./CampoForm";
import type { Organizacao } from "./tipos";

interface SeletorOrganizacoesProps {
  id: string;
  opcoes: Organizacao[];
  escolhidas: string[];
  desativado: boolean;
  invalido: boolean;
  aoMudar: (ids: string[]) => void;
}

/** Sem acentos nem maiúsculas, para procurar. */
const simples = (s: string): string => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

export function SeletorOrganizacoes({ id, opcoes, escolhidas, desativado, invalido, aoMudar }: SeletorOrganizacoesProps) {
  const { t } = useTranslation();
  const [texto, setTexto] = useState("");
  const nomes = escolhidas.map((x) => opcoes.find((o) => o.id === x)?.nome ?? x);
  const vistas = opcoes.filter((o) => simples(o.nome).includes(simples(texto.trim())));
  const marcar = (x: string) => aoMudar(escolhidas.includes(x) ? escolhidas.filter((y) => y !== x) : [...escolhidas, x]);
  return (
    <div className="space-y-1.5">
      <RotuloCampo para={id} texto={t("usersProfiles.form.links.organizations")} obrigatorio />
      <Popover modal onOpenChange={(aberto) => { if (aberto) setTexto(""); }}>
        <PopoverTrigger asChild>
          <button
            id={id} type="button" disabled={desativado} aria-invalid={invalido ? true : undefined}
            className={cn("flex min-h-11 w-full items-center justify-between gap-2 rounded-md border border-input bg-background px-3 py-2 text-left text-sm disabled:cursor-not-allowed disabled:opacity-50", FOCO)}
          >
            <span className="min-w-0 break-words">{nomes.length ? nomes.join(", ") : t("usersProfiles.form.links.organizations.placeholder")}</span>
            <ChevronDown className="h-4 w-4 shrink-0 opacity-50" aria-hidden="true" />
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" collisionPadding={12} className="flex max-h-[min(24rem,var(--radix-popover-content-available-height))] w-[max(16rem,var(--radix-popover-trigger-width))] max-w-[calc(100vw-1.5rem)] flex-col gap-2 p-2">
          {opcoes.length > 7 && (
            <div className="relative shrink-0">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <Input type="search" className="h-11 pl-9" value={texto} onChange={(e) => setTexto(e.target.value)} aria-label={t("usersProfiles.form.links.organizations.search")} placeholder={t("usersProfiles.form.links.organizations.search")} />
            </div>
          )}
          <ul className="min-h-0 flex-1 overflow-y-auto" aria-label={t("usersProfiles.form.links.organizations")}>
            {vistas.map((o) => (
              <li key={o.id}>
                <label htmlFor={`${id}-${o.id}`} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-md px-2 py-2 text-sm hover:bg-muted">
                  <Checkbox id={`${id}-${o.id}`} checked={escolhidas.includes(o.id)} onCheckedChange={() => marcar(o.id)} className="h-5 w-5 shrink-0" />
                  <span className="min-w-0 break-words">{o.nome}</span>
                </label>
              </li>
            ))}
            {vistas.length === 0 && <li className="px-2 py-3 text-sm text-muted-foreground">{t("usersProfiles.form.links.organizations.none")}</li>}
          </ul>
        </PopoverContent>
      </Popover>
    </div>
  );
}
