// 10/12 (Rúben: «a plataforma está muito pesada»): as traduções das 5 línguas iam inteiras no arranque de todas as páginas
// (~4,5 MB de JS, dentro do chunk App). Só no BUILD, este plugin parte a tabela por língua:
//   - `src/translations/tabelaFundida.ts` passa a começar vazia (a fusão continua a fazer-se no mesmo ficheiro, que não muda);
//   - `src/translations/linguasSeparadas.ts` passa a dar um carregador por língua (`import("virtual:traducoes/pt")`…);
//   - cada `virtual:traducoes/<lingua>` é a tabela fundida dessa língua, em JSON, num chunk próprio (muda só quando os textos mudam).
// Quem as carrega é `src/translations/carregarTraducoes.ts` (antes de montar a app: a língua guardada e o inglês, que é a reserva).
// Em dev e nos testes nada disto corre: a tabela vem cheia, como sempre.
import { build } from "esbuild";
import path from "node:path";
import { pathToFileURL } from "node:url";
import fs from "node:fs";
import os from "node:os";
import type { Plugin } from "vite";

const PREFIXO = "virtual:traducoes/";
const norm = (p: string) => p.split("?")[0].replace(/\\/g, "/").toLowerCase();

export function traducoesPorLingua(raiz: string): Plugin {
  const ficheiroTabela = path.resolve(raiz, "src/translations/tabelaFundida.ts");
  const ficheiroLinguas = path.resolve(raiz, "src/translations/linguasSeparadas.ts");
  let tabela: Promise<Record<string, Record<string, string>>> | null = null;

  // A tabela fundida, avaliada em Node (os módulos de textos são dados puros; os 4 de fora são exemplos sem efeitos).
  const lerTabela = () => (tabela ??= (async () => {
    const r = await build({
      entryPoints: [ficheiroTabela], bundle: true, format: "esm", platform: "neutral", write: false,
      tsconfig: path.resolve(raiz, "tsconfig.app.json"), define: { "import.meta.env": "{}" }, logLevel: "error",
    });
    const tmp = path.join(os.tmpdir(), `olyvia-traducoes-${process.pid}-${Date.now()}.mjs`);
    fs.writeFileSync(tmp, r.outputFiles[0].text);
    try {
      const m = await import(pathToFileURL(tmp).href);
      const t = m.tabelaFundida as Record<string, Record<string, string>>;
      if (!t || !t.en || !t.pt) throw new Error("traducoesPorLingua: a tabela fundida não tem en/pt");
      return t;
    } finally { fs.rmSync(tmp, { force: true }); }
  })());

  return {
    name: "olyvia-traducoes-por-lingua",
    apply: "build",
    enforce: "pre",
    resolveId(id) {
      if (id.startsWith(PREFIXO)) return "\0" + id;
      return null;
    },
    async load(id) {
      if (id.startsWith("\0" + PREFIXO)) {
        const lingua = id.slice(PREFIXO.length + 1);
        const t = (await lerTabela())[lingua];
        if (!t) throw new Error(`traducoesPorLingua: não há a língua «${lingua}»`);
        // JSON.parse de uma string é mais rápido de ler pelo browser do que um objeto literal deste tamanho
        return `export default JSON.parse(${JSON.stringify(JSON.stringify(t))});`;
      }
      const n = norm(id);
      if (n === norm(ficheiroTabela)) {
        await lerTabela(); // falha o build se a tabela não se puder avaliar (nunca uma app sem textos)
        return `// tabela partida por língua no build (vite-plugins/traducoesPorLingua.ts): enche-se em carregarTraducoes.ts\nexport const tabelaFundida = {};`;
      }
      if (n === norm(ficheiroLinguas)) {
        const linguas = Object.keys(await lerTabela());
        return `export const carregadores = {\n${linguas.map((l) => `  ${JSON.stringify(l)}: () => import(${JSON.stringify(PREFIXO + l)}),`).join("\n")}\n};`;
      }
      return null;
    },
  };
}
