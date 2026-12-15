#!/bin/bash
# Monta e corre (via rhq.ps1, só base RH uetjghdkwbywbftedtth) as provas da Fase 1 BMG, tudo dentro de BEGIN … ROLLBACK.
#   1) fase1.sql: TESTE-bmg-fase1.sql com os marcadores substituídos pelas 4 migrações, pela demo e pelo APAGAR
#   2) prova.sql: bmg_edificios continua a não existir (nada ficou gravado)
# Uso: bash TESTE-bmg-fase1.correr.sh <pasta-de-saida>
set -euo pipefail
AQUI="$(cd "$(dirname "$0")" && pwd)"
OUT="${1:?pasta de saída}"
mkdir -p "$OUT"
RHQ='C:\Olyvia\vault\auditoria-permissoes\rhq.ps1'
MIG=(NOVO-20270160100000_bmg_edificios.sql NOVO-20270160110000_bmg_equipamentos_inspecoes.sql NOVO-20270160120000_bmg_ocorrencias.sql NOVO-20270160130000_bmg_papeis_execucao.sql)

sem_tx() {  # um ficheiro com exatamente 1 «BEGIN;» e 1 «COMMIT;» de topo, sem eles
  local f="$AQUI/$1" nb nc
  nb=$(grep -c '^BEGIN;\r\?$' "$f" || true); nc=$(grep -c '^COMMIT;\r\?$' "$f" || true)
  if [ "$nb" != 1 ] || [ "$nc" != 1 ]; then echo "ERRO: $1 devia ter 1 BEGIN; e 1 COMMIT; (tem $nb/$nc)" >&2; exit 1; fi
  echo "-- ===== $1"
  grep -v -e '^BEGIN;\r\?$' -e '^COMMIT;\r\?$' "$f"
}

{
  while IFS= read -r linha || [ -n "$linha" ]; do
    case "${linha%$'\r'}" in
      '-- @@MIGRACOES@@') for m in "${MIG[@]}"; do sem_tx "$m"; done ;;
      '-- @@DADOS@@')     sem_tx DADOS-demo-fase1.sql ;;
      '-- @@APAGAR@@')    sem_tx APAGAR-demo-fase1.sql ;;
      *) printf '%s\n' "$linha" ;;
    esac
  done < "$AQUI/TESTE-bmg-fase1.sql"
} > "$OUT/fase1.sql"

# segurança: começa por BEGIN, acaba em ROLLBACK, nenhum COMMIT de topo
[ "$(grep -v -e '^--' -e '^[[:space:]]*$' "$OUT/fase1.sql" | head -n1 | tr -d '\r')" = "BEGIN;" ] || { echo "ERRO: não começa por BEGIN;" >&2; exit 1; }
[ "$(tail -n1 "$OUT/fase1.sql" | tr -d '\r')" = "ROLLBACK;" ] || { echo "ERRO: não acaba em ROLLBACK;" >&2; exit 1; }
if grep -n -i -E '^[[:space:]]*(commit|end[[:space:]]+transaction)[[:space:];]' "$OUT/fase1.sql" >/dev/null; then echo "ERRO: há COMMIT" >&2; exit 1; fi
[ "$(grep -c -i '^ROLLBACK;' "$OUT/fase1.sql")" = 1 ] || { echo "ERRO: ROLLBACK a meio" >&2; exit 1; }

powershell -NoProfile -ExecutionPolicy Bypass -File "$RHQ" -SqlFile "$(cygpath -w "$OUT/fase1.sql")" > "$OUT/fase1.out" 2>&1 || true
echo "SELECT to_regclass('public.bmg_edificios') IS NULL AS nada_gravado;" > "$OUT/prova.sql"
powershell -NoProfile -ExecutionPolicy Bypass -File "$RHQ" -SqlFile "$(cygpath -w "$OUT/prova.sql")" > "$OUT/prova.out" 2>&1
echo "fase1: $OUT/fase1.out"; echo "prova: $(cat "$OUT/prova.out")"
