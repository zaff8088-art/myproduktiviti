#!/usr/bin/env bash
# Pemulihan MyProduktiviti daripada direktori sandaran.
# Penggunaan: bash scripts/pulih.sh <direktori_sandaran>
set -euo pipefail
cd "$(dirname "$0")/.."
SRC="${1:?Nyatakan direktori sandaran}"
# Muatkan .env tanpa mengatasi pemboleh ubah yang telah ditetapkan
if [ -f .env ]; then while IFS='=' read -r k v; do [[ "$k" =~ ^[A-Z_][A-Z0-9_]*$ ]] && [ -z "${!k:-}" ] && export "$k=$v"; done < <(grep -v '^\s*#' .env); fi
DATA_DIR="${DATA_DIR:-.data}"
(cd "$SRC" && sha256sum -c SHA256SUMS)
if [ -f "$SRC/pangkalan-data.dump" ]; then
  : "${DATABASE_URL:?DATABASE_URL diperlukan untuk memulihkan PostgreSQL}"
  read -r -p "Ini akan MENGGANTIKAN data dalam $DATABASE_URL. Taip PULIH untuk meneruskan: " ok; [ "$ok" = "PULIH" ] || exit 1
  pg_restore --clean --if-exists --no-owner --dbname "$DATABASE_URL" "$SRC/pangkalan-data.dump"
elif [ -f "$SRC/pglite.tar.gz" ]; then
  read -r -p "Hentikan pelayan dahulu. Ini akan MENGGANTIKAN $DATA_DIR/pg. Taip PULIH: " ok; [ "$ok" = "PULIH" ] || exit 1
  rm -rf "$DATA_DIR/pg" && mkdir -p "$DATA_DIR" && tar -xzf "$SRC/pglite.tar.gz" -C "$DATA_DIR"
fi
[ -f "$SRC/fail-bukti.tar.gz" ] && mkdir -p "$DATA_DIR" && tar -xzf "$SRC/fail-bukti.tar.gz" -C "$DATA_DIR"
echo "Pemulihan selesai. Jalankan: npm run migrate"
