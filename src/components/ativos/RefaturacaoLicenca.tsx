/**
 * O editor das empresas a quem a licença se refatura (P4): as outras empresas do mesmo grupo (a base é que diz quais, em `rpc_licencas_opcoes`) e, em cada uma
 * marcada, a percentagem (opcional). Grava a lista INTEIRA por `rpc_licenca_refaturacao_gravar`, por isso só se abre a quem vê os custos (sem eles o ecrã
 * não conhece as percentagens e gravar apagá-las-ia). A soma das percentagens não passa de 100 e cada uma está entre 0 e 100; a base volta a verificar tudo e
 * recusa uma empresa fora do grupo (ATV72). Uma empresa já ligada que o grupo já não oferece fica à vista, para se poder tirar.
 */
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FOCO } from "@/components/ficha-comum/estilosAbas";
import { useLicencaMutacoes, type DestinoDeRefaturacao } from "@/hooks/ativos/useLicencaMutacoes";
import { useLicencasOpcoes } from "@/hooks/ativos/useLicencas";
import { useTranslation } from "@/hooks/useTranslation";
import { cn } from "@/lib/utils";
import { AvisoAtivo } from "./AvisoAtivo";
import type { LicencaLida } from "./lib/licencas";
import { numeroDoCampo } from "./lib/numeroCampo";

interface Props {
  licenca: LicencaLida;
  aoFechar: () => void;
  aoGuardada: () => void;
}

interface Linha {
  id: string;
  nome: string;
  marcada: boolean;
  /** O texto da percentagem (vazio = não se disse). */
  percentagem: string;
}

const TOTAL_MAXIMO = 100;

/** As empresas do grupo e as já ligadas, cada uma marcada ou não; as ligadas trazem a sua percentagem. */
function linhasIniciais(licenca: LicencaLida, grupo: readonly { id: string; nome: string }[]): Linha[] {
  const ligadas = new Map(licenca.refaturacao.map((r) => [r.orgDestinoId, r]));
  const linhas: Linha[] = grupo.map((g) => {
    const r = ligadas.get(g.id);
    return { id: g.id, nome: g.nome, marcada: r !== undefined, percentagem: r?.percentagem == null ? "" : String(r.percentagem) };
  });
  for (const r of licenca.refaturacao) {
    if (!linhas.some((x) => x.id === r.orgDestinoId)) linhas.push({ id: r.orgDestinoId, nome: r.nome, marcada: true, percentagem: r.percentagem === null ? "" : String(r.percentagem) });
  }
  return linhas;
}

export function EditorRefaturacao({ licenca, aoFechar, aoGuardada }: Props) {
  const { t } = useTranslation();
  const { gravarRefaturacao } = useLicencaMutacoes();
  const { opcoes, aCarregar, falhou } = useLicencasOpcoes(true);
  const [alteradas, setAlteradas] = useState<ReadonlyMap<string, Pick<Linha, "marcada" | "percentagem">>>(new Map());
  const [erro, setErro] = useState<string | null>(null);
  const [aGuardar, setAGuardar] = useState(false);
  const formulario = useRef<HTMLFormElement>(null);

  // Ao abrir, o botão que o abriu desaparece e o foco ia ao vazio: vai ao primeiro campo (ou ao próprio formulário, se ainda não há nenhum).
  useEffect(() => {
    const f = formulario.current;
    if (f) (f.querySelector<HTMLElement>("input") ?? f).focus();
  }, []);

  const base = linhasIniciais(licenca, opcoes?.empresasGrupo ?? []);
  const linhas = base.map((l) => ({ ...l, ...(alteradas.get(l.id) ?? {}) }));
  const mudar = (id: string, parcial: Partial<Pick<Linha, "marcada" | "percentagem">>) => {
    const atual = linhas.find((l) => l.id === id);
    if (!atual) return;
    setAlteradas((m) => new Map(m).set(id, { marcada: atual.marcada, percentagem: atual.percentagem, ...parcial }));
    setErro(null);
  };

  const guardar = async (e: FormEvent) => {
    e.preventDefault();
    if (aGuardar) return;
    const destinos: DestinoDeRefaturacao[] = [];
    let soma = 0;
    for (const l of linhas) {
      if (!l.marcada) continue;
      const n = numeroDoCampo(l.percentagem);
      if (n !== null && (Number.isNaN(n) || n < 0 || n > TOTAL_MAXIMO)) {
        setErro(t("ativos.lic.refaturacao.valPercentagem"));
        return;
      }
      soma += n ?? 0;
      destinos.push({ org_destino_id: l.id, percentagem: n });
    }
    if (soma > TOTAL_MAXIMO) {
      setErro(t("ativos.lic.refaturacao.valSoma"));
      return;
    }
    setErro(null);
    setAGuardar(true);
    try {
      const r = await gravarRefaturacao(licenca.id, destinos);
      if (r.ok) aoGuardada();
      else setErro(r.mensagem ?? t("ativos.erro.generico"));
    } finally {
      setAGuardar(false);
    }
  };

  return (
    <form ref={formulario} tabIndex={-1} noValidate onSubmit={(e) => { void guardar(e); }} className="mt-2 space-y-3 outline-none">
      <p className="text-sm text-muted-foreground">{t("ativos.lic.refaturacao.ajuda")}</p>
      {aCarregar && <p role="status" className="text-sm text-muted-foreground">{t("ativos.lic.opcoes.aCarregar")}</p>}
      {falhou && <AvisoAtivo tom="aviso" role="note">{t("ativos.lic.opcoes.falhou")}</AvisoAtivo>}
      {!aCarregar && !falhou && linhas.length === 0 && <p className="text-sm text-muted-foreground">{t("ativos.lic.refaturacao.semGrupo")}</p>}
      <ul className="space-y-2">
        {linhas.map((l) => (
          <li key={l.id} className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <label className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-3 text-sm font-medium">
              <input type="checkbox" checked={l.marcada} onChange={(e) => mudar(l.id, { marcada: e.target.checked })} className={cn("h-5 w-5 shrink-0", FOCO)} />
              {l.nome}
            </label>
            {l.marcada && (
              <div className="flex items-center gap-2">
                <Input
                  type="text" inputMode="decimal" autoComplete="off" value={l.percentagem} aria-label={t("ativos.lic.refaturacao.percentagemDe", { nome: l.nome })}
                  placeholder="%" onChange={(e) => mudar(l.id, { percentagem: e.target.value })} className={cn("h-11 w-24 text-right tabular-nums", FOCO)}
                />
                <span aria-hidden="true" className="text-sm text-muted-foreground">%</span>
              </div>
            )}
          </li>
        ))}
      </ul>
      {erro && <AvisoAtivo tom="erro" role="alert">{erro}</AvisoAtivo>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={aGuardar} className={cn("min-h-11 rounded-xl", FOCO)}>{t("ativos.lic.refaturacao.guardar")}</Button>
        <Button type="button" variant="outline" disabled={aGuardar} onClick={aoFechar} className={cn("min-h-11 rounded-xl", FOCO)}>{t("ativos.sheet.cancelar")}</Button>
      </div>
    </form>
  );
}
