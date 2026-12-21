// BMG-Services (Parâmetros do Método BMG, 21/12): por baixo de cada €/h do cartão «Custo por perfil», a referência REAL do RH
// (bmg_metodo_ref_custos via useRefCustos). Só leitura: não muda nenhum cálculo. Sem nomes. Sem permissão de ver retribuições, a média
// só com 3+ técnicos («valor oculto» abaixo disso) e os ofícios só com a contagem. Aviso quando a versão se afasta 10 % ou mais do real.
import { TriangleAlert } from "lucide-react";
import { useRefCustos } from "@/hooks/bmg/useRefCustos";
import { NOTA_OFICIOS_OCULTOS, REF_CUSTO_PARAMETRO, avisoDesvio, temRefCusto, eurHora, nomeCurto, resumoEmpresa } from "./regrasRefCusto";

export function RefCustoReal({ chave, valor, validada }: { chave: string; valor: number | null; validada: boolean }) {
  const { dados, carregando, emPreparacao, erro } = useRefCustos();
  if (!temRefCusto(chave) || emPreparacao) return null;
  const tipo = REF_CUSTO_PARAMETRO[chave];
  const nota = "text-xs text-muted-foreground";
  if (tipo === null) return <p className={nota} data-ref-custo={chave}>Sem referência no RH (não há um cargo de Gestor FM).</p>;
  if (carregando) return <p className={nota} data-ref-custo={chave}>A ler o custo real no RH…</p>;
  if (erro) return <p className={nota} data-ref-custo={chave}>Não foi possível ler o custo real no RH.</p>;
  const e = dados?.empresas[tipo] ?? null;
  if (!e) return <p className={nota} data-ref-custo={chave}>Sem referência no RH.</p>;
  const aviso = e.oculto ? null : avisoDesvio(valor, e.custo_hora, validada);
  return (
    <div className="space-y-1" data-ref-custo={chave}>
      <p className={nota}>{resumoEmpresa(e)}</p>
      {e.oficios.length ? (
        <details className="text-xs">
          <summary className="cursor-pointer font-medium text-primary underline-offset-4 hover:underline">Ver ofícios</summary>
          <table className="mt-1 w-full text-xs" aria-label={`Ofícios da ${nomeCurto(e.empresa)}`}>
            <thead>
              <tr className="text-left text-muted-foreground"><th className="py-0.5 font-medium">Ofício</th><th className="py-0.5 text-right font-medium">Técnicos</th><th className="py-0.5 text-right font-medium">€/h</th></tr>
            </thead>
            <tbody>
              {e.oficios.map((o) => (
                <tr key={o.oficio} className="border-t">
                  <td className="py-0.5">{o.oficio}</td>
                  <td className="bmg-num py-0.5 text-right">{o.tecnicos}</td>
                  <td className="bmg-num py-0.5 text-right">{o.oculto || o.custo_hora == null ? "—" : eurHora(o.custo_hora)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {e.oficios.some((o) => o.oculto) ? <p className="mt-1 text-muted-foreground">{NOTA_OFICIOS_OCULTOS}</p> : null}
        </details>
      ) : null}
      {aviso ? (
        <p className="flex items-start gap-1 text-xs font-medium text-amber-700 dark:text-warning" role="status">
          <TriangleAlert className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden="true" />{aviso}
        </p>
      ) : null}
    </div>
  );
}
