#!/usr/bin/env bash
# Sandaran MyProduktiviti: pangkalan data + fail bukti persendirian.
# Penggunaan: bash scripts/sandaran.sh [direktori_sasaran]
set -euo pipefail
cd "$(dirname "$0")/.."
# Muatkan .env tanpa mengatasi pemboleh ubah yang telah ditetapkan
if [ -f .env ]; then while IFS='=' read -r k v; do [[ "$k" =~ ^[A-Z_][A-Z0-9_]*$ ]] && [ -z "${!k:-}" ] && export "$k=$v"; done < <(grep -v '^\s*#' .env); fi
DATA_DIR="${DATA_DIR:-.data}"
OUT="${1:-sandaran}/myproduktiviti-$(date +%Y%m%d-%H%M%S)"
mkdir -p "$OUT"
if [ -n "${DATABASE_URL:-}" ]; then
  pg_dump --format=custom --no-owner --file "$OUT/pangkalan-data.dump" "$DATABASE_URL"
  echo "Pangkalan data PostgreSQL disandarkan: $OUT/pangkalan-data.dump"
else
  echo "Mod PGlite: hentikan pelayan sebelum sandaran untuk salinan yang konsisten."
  tar -czf "$OUT/pglite.tar.gz" -C "$DATA_DIR" pg
fi
[ -d "$DATA_DIR/fail" ] && tar -czf "$OUT/fail-bukti.tar.gz" -C "$DATA_DIR" fail || true
sha256sum "$OUT"/* > "$OUT/SHA256SUMS"
echo "Sandaran selesai: $OUT"
