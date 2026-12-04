#!/usr/bin/env bash
# 04/12/2026 (Rúben: «temos de lançar esta aplicação deste branch para se fazer login sem acesso ao Vercel»).
#
# Publica o feature/rh-pessoas (tal como está no GitHub) no projeto Vercel «olyvia-obra» (equipa bmgest), que tem a base de teste
# (uetjgh) e um endereço público: https://olyvia-obra.vercel.app (sem a proteção do Vercel; as pré-visualizações continuam protegidas).
# O projeto não está ligado ao GitHub (a conta do Vercel deste PC não tem a integração com o repositório do Miguel), por isso não se
# atualiza sozinho: corre-se isto depois de cada push que deva ir para lá.
#
# Uso (Git Bash): bash scripts/publicar-olyvia-obra.sh
set -euo pipefail
RAMO="${1:-feature/rh-pessoas}"
PASTA="${PASTA_OLYVIA_OBRA:-/d/Olyvia/deploy-olyvia-obra}"
git fetch -q origin "$RAMO"
echo "A publicar $(git log --oneline -1 "origin/$RAMO")"
# a pasta guarda a ligação ao projeto (.vercel); o resto é o ramo como está no GitHub
mkdir -p "$PASTA"
find "$PASTA" -mindepth 1 -maxdepth 1 ! -name .vercel -exec rm -rf {} +
git archive "origin/$RAMO" | tar -x -C "$PASTA"
# fora do envio: as migrações, a função dos agentes, os testes e os documentos (a app não os importa)
printf '/supabase/migrations\n/supabase/functions/agentes-obra\n/tests\n/docs\n' > "$PASTA/.vercelignore"
cd "$PASTA"
[ -f .vercel/project.json ] || npx vercel@latest link --yes --project olyvia-obra --scope bmgest
rm -f .env.local
npx vercel@latest deploy --prod --yes --scope bmgest
curl -s -o /dev/null -w "https://olyvia-obra.vercel.app: %{http_code}\n" https://olyvia-obra.vercel.app/
