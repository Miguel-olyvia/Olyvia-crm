#!/bin/bash
# APLICA a Fase 1 BMG na base de RH (uetjghdkwbywbftedtth) pelo rhq.ps1, como a Fase 0. SÓ COM DECISÃO EXPRESSA DO UTILIZADOR.
#   0) Mudelar intacta ANTES                    → <saida>/intacta-antes.out
#   1) as 4 migrações por ordem, uma de cada vez, cada uma com o seu BEGIN/COMMIT e guardas; pára na 1.ª falha
#      depois de cada uma: regista ESSA versão em supabase_migrations.schema_migrations (version, name, statements = o ficheiro
#      inteiro num só elemento, como a Fase 0) e copia o rascunho para supabase/migrations/<versão>_<nome>.sql
#   2) DADOS-demo-fase1.sql
#   3) POS-fase1.sql (contagens, papéis, visibilidade por perfil) e Mudelar intacta DEPOIS
# Uso: bash APLICAR-fase1.correr.sh <pasta-de-saida>
set -euo pipefail
AQUI="$(cd "$(dirname "$0")" && pwd)"
MIGS_DIR="$(cd "$AQUI/../migrations" && pwd)"
OUT="${1:?pasta de saída}"
mkdir -p "$OUT"
RHQ='C:\Olyvia\vault\auditoria-permissoes\rhq.ps1'
REF="$(cat "$AQUI/../.temp/project-ref" 2>/dev/null || true)"
[ -z "$REF" ] || [ "$REF" = "uetjghdkwbywbftedtth" ] || { echo "ERRO: project-ref $REF não é o ramo RH" >&2; exit 1; }
grep -q 'uetjghdkwbywbftedtth' "$(cygpath -u "$RHQ")" || { echo "ERRO: rhq.ps1 não aponta para o ramo RH" >&2; exit 1; }

rhq() {  # $1 = ficheiro sql, $2 = saída; falha se a resposta não for JSON
  powershell -NoProfile -ExecutionPolicy Bypass -File "$RHQ" -SqlFile "$(cygpath -w "$1")" > "$2" 2>&1 || true
  if ! head -c 1 "$2" | grep -q '\['; then echo "FALHOU: $1"; cat "$2"; exit 1; fi
}

rhq "$AQUI/TESTE-bmg-mudelar-intacta.sql" "$OUT/intacta-antes.out"
echo "intacta antes: $(head -c 300 "$OUT/intacta-antes.out")"

for m in 20270160100000:bmg_edificios 20270160110000:bmg_equipamentos_inspecoes 20270160120000:bmg_ocorrencias 20270160130000:bmg_papeis_execucao; do
  v="${m%%:*}"; n="${m#*:}"; f="$AQUI/NOVO-${v}_${n}.sql"
  [ -f "$f" ] || { echo "ERRO: falta $f" >&2; exit 1; }
  [ ! -e "$MIGS_DIR/${v}_${n}.sql" ] || { echo "ERRO: $MIGS_DIR/${v}_${n}.sql já existe" >&2; exit 1; }
  grep -q 'f1reg' "$f" && { echo "ERRO: marcador f1reg dentro de $f" >&2; exit 1; }
  rhq "$f" "$OUT/$v.out"
  echo "aplicada $v: $(cat "$OUT/$v.out")"
  {
    printf "INSERT INTO supabase_migrations.schema_migrations (version, name, statements)\nSELECT '%s', '%s', ARRAY[\$f1reg\$" "$v" "$n"
    cat "$f"
    printf "\$f1reg\$]\nWHERE NOT EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE version = '%s')\nRETURNING version;\n" "$v"
  } > "$OUT/reg-$v.sql"
  rhq "$OUT/reg-$v.sql" "$OUT/reg-$v.out"
  echo "registada: $(cat "$OUT/reg-$v.out")"
  cp "$f" "$MIGS_DIR/${v}_${n}.sql"
done

rhq "$AQUI/DADOS-demo-fase1.sql" "$OUT/dados.out"
echo "demo: $(cat "$OUT/dados.out")"
rhq "$AQUI/POS-fase1.sql" "$OUT/pos.out"
rhq "$AQUI/TESTE-bmg-mudelar-intacta.sql" "$OUT/intacta-depois.out"
echo "pos: $OUT/pos.out"
echo "intacta depois: $(head -c 300 "$OUT/intacta-depois.out")"
