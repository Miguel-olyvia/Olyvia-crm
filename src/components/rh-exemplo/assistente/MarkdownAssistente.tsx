/**
 * O markdown das respostas do Assistente do RH, SEGURO: só negrito, títulos, listas, parágrafos e ligações internas.
 *
 * Nada de HTML: o texto do modelo nunca vai para `innerHTML`; cada bocado vira um elemento React (o React escapa o texto).
 * Uma ligação `[rótulo](/rh-exemplo/...)` só é ligação se `ligacaoPermitida` a aceitar, e abre com o router (`aoNavegar`),
 * sem recarregar a página. Qualquer outro endereço (externo, `javascript:`, o portal público) fica só o rótulo, em texto.
 */
import { Fragment, type ReactNode } from "react";
import { ligacaoPermitida } from "./rotas";

const INLINE = /\*\*([^*\n]+?)\*\*|\[([^\]\n]{1,200})\]\(([^)\s]{1,300})\)/g;

function inline(texto: string, aoNavegar: (href: string) => void, chave: string): ReactNode[] {
  const partes: ReactNode[] = [];
  let ultimo = 0;
  let k = 0;
  for (const m of texto.matchAll(INLINE)) {
    const i = m.index ?? 0;
    if (i > ultimo) partes.push(texto.slice(ultimo, i).replace(/\*\*/g, ""));
    if (m[1] !== undefined) {
      partes.push(<strong key={`${chave}-b${k++}`}>{m[1]}</strong>);
    } else {
      const rotulo = m[2];
      const destino = ligacaoPermitida(m[3]);
      partes.push(
        destino ? (
          <a
            key={`${chave}-a${k++}`}
            href={destino}
            data-ligacao-assistente=""
            className="font-semibold text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm"
            onClick={(e) => {
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return; // abrir noutro separador continua a funcionar
              e.preventDefault();
              aoNavegar(destino);
            }}
          >
            {rotulo}
          </a>
        ) : (
          <Fragment key={`${chave}-t${k++}`}>{rotulo}</Fragment>
        ),
      );
    }
    ultimo = i + m[0].length;
  }
  if (ultimo < texto.length) partes.push(texto.slice(ultimo).replace(/\*\*/g, ""));
  return partes;
}

export function MarkdownAssistente({ texto, aoNavegar }: { texto: string; aoNavegar: (href: string) => void }) {
  const blocos: ReactNode[] = [];
  let lista: { tipo: "ul" | "ol"; itens: ReactNode[] } | null = null;
  let n = 0;
  const fechar = () => {
    if (!lista) return;
    const Tag = lista.tipo;
    blocos.push(
      <Tag key={`l${n++}`} className={Tag === "ul" ? "my-1 list-disc space-y-0.5 pl-5" : "my-1 list-decimal space-y-0.5 pl-5"}>
        {lista.itens}
      </Tag>,
    );
    lista = null;
  };
  for (const bruta of String(texto ?? "").replace(/\r/g, "").split("\n")) {
    const linha = bruta.trimEnd();
    let m: RegExpExecArray | null;
    if ((m = /^\s*[-*•]\s+(.*)$/.exec(linha))) {
      if (lista?.tipo !== "ul") {
        fechar();
        lista = { tipo: "ul", itens: [] };
      }
      lista.itens.push(<li key={`i${n++}`}>{inline(m[1], aoNavegar, `i${n}`)}</li>);
    } else if ((m = /^\s*\d+[.)]\s+(.*)$/.exec(linha))) {
      if (lista?.tipo !== "ol") {
        fechar();
        lista = { tipo: "ol", itens: [] };
      }
      lista.itens.push(<li key={`i${n++}`}>{inline(m[1], aoNavegar, `i${n}`)}</li>);
    } else if (!linha.trim()) {
      fechar();
    } else {
      fechar();
      const titulo = /^#{1,6}\s+(.*)$/.exec(linha);
      const soNegrito = /^\*\*[^*\n]+\*\*:?$/.test(linha.trim());
      if (titulo || soNegrito) {
        blocos.push(
          <p key={`t${n++}`} className="mt-3 text-xs font-bold uppercase tracking-wide text-violet-700 first:mt-0 dark:text-violet-300">
            {inline(titulo ? titulo[1] : linha.trim().replace(/^\*\*|\*\*:?$/g, ""), aoNavegar, `t${n}`)}
          </p>,
        );
      } else {
        blocos.push(
          <p key={`p${n++}`} className="my-1">
            {inline(linha, aoNavegar, `p${n}`)}
          </p>,
        );
      }
    }
  }
  fechar();
  return <div className="text-sm leading-relaxed">{blocos}</div>;
}
