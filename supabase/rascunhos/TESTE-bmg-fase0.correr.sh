#!/bin/bash
# Monta e corre (via rhq.ps1, só base RH uetjghdkwbywbftedtth) as provas da Fase 0 BMG, tudo dentro de BEGIN … ROLLBACK.
#   1) fase0:    BEGIN + 4 rascunhos (sem «BEGIN;»/«COMMIT;») + TESTE-bmg-fase0.sql + ROLLBACK
#   2) intacta:  BEGIN + 4 rascunhos + corpo de TESTE-bmg-mudelar-intacta.sql + ROLLBACK   (comparar com BASELINE-mudelar-fase0.txt)
#   3) prova:    org_perfil continua a não existir (nada ficou gravado)
# Uso: bash TESTE-bmg-fase0.correr.sh <pasta-de-saida>
set -euo pipefail
AQUI="$(cd "$(dirname "$0")" && pwd)"
OUT="${1:?pasta de saída}"
mkdir -p "$OUT"
RHQ='C:\Olyvia\vault\auditoria-permissoes\rhq.ps1'
RASC=(NOVO-20270160000000_bmg_org_perfil_modulos.sql NOVO-20270160010000_bmg_permissoes.sql NOVO-20270160020000_bmg_semente_grupo.sql NOVO-20270160030000_bmg_papeis.sql)

corpo_rascunhos() {
  for f in "${RASC[@]}"; do
    local nb nc
    nb=$(grep -c '^BEGIN;$' "$AQUI/$f" || true); nc=$(grep -c '^COMMIT;$' "$AQUI/$f" || true)
    if [ "$nb" != 1 ] || [ "$nc" != 1 ]; then echo "ERRO: $f devia ter 1 BEGIN; e 1 COMMIT; (tem $nb/$nc)" >&2; exit 1; fi
    echo "-- ===== $f"
    grep -v -e '^BEGIN;$' -e '^COMMIT;$' "$AQUI/$f"
  done
}

seguro() {  # recusa enviar se sobrar algum COMMIT/END de topo ou ROLLBACK a meio
  local f="$1"
  if grep -n -i -E '^[[:space:]]*(commit|end[[:space:]]*;|end[[:space:]]+transaction|commit[[:space:]]+work)' "$f" | grep -v -i -E '^[0-9]+:[[:space:]]*end;[[:space:]]*$' >/dev/null; then
    echo "ERRO: $f tem COMMIT" >&2; exit 1
  fi
  [ "$(grep -c -i '^ROLLBACK;$' "$f")" = 1 ] && [ "$(tail -n1 "$f")" = "ROLLBACK;" ] || { echo "ERRO: $f sem ROLLBACK final único" >&2; exit 1; }
  [ "$(head -n1 "$f")" = "BEGIN;" ] || { echo "ERRO: $f não começa por BEGIN;" >&2; exit 1; }
}

{ echo "BEGIN;"; corpo_rascunhos; cat "$AQUI/TESTE-bmg-fase0.sql"; echo; echo "ROLLBACK;"; } > "$OUT/fase0.sql"
{ echo "BEGIN;"; corpo_rascunhos; grep -v -e '^BEGIN;$' -e '^ROLLBACK;$' "$AQUI/TESTE-bmg-mudelar-intacta.sql"; echo; echo "ROLLBACK;"; } > "$OUT/intacta-depois.sql"
seguro "$OUT/fase0.sql"; seguro "$OUT/intacta-depois.sql"

powershell -NoProfile -ExecutionPolicy Bypass -File "$RHQ" -SqlFile "$(cygpath -w "$OUT/fase0.sql")" > "$OUT/fase0.out"
powershell -NoProfile -ExecutionPolicy Bypass -File "$RHQ" -SqlFile "$(cygpath -w "$OUT/intacta-depois.sql")" > "$OUT/intacta-depois.out"
echo "SELECT to_regclass('public.org_perfil') IS NULL AS nada_gravado, (SELECT count(*) FROM public.anew_permissions WHERE code LIKE 'bmg.%') AS bmg_perms;" > "$OUT/prova.sql"
powershell -NoProfile -ExecutionPolicy Bypass -File "$RHQ" -SqlFile "$(cygpath -w "$OUT/prova.sql")" > "$OUT/prova.out"
echo "fase0:    $OUT/fase0.out"; echo "intacta:  $OUT/intacta-depois.out"; echo "prova:    $(cat "$OUT/prova.out")"
