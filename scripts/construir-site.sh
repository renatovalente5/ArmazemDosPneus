#!/usr/bin/env bash
# =============================================================
# A _site COMO O CI A FAZ, para a ver, medir e capturar em local (não se
# publica: o .github/preparar-site.sh exclui /scripts).
#
# Uso: PYTHON=<python com Pillow> scripts/construir-site.sh <destino> <aberta|brevemente>
#      (o <destino> não pode ter ficheiros, nem ficar dentro do repositório)
#
#   1. Copia para uma pasta temporária os ficheiros que o git conhece
#      (git ls-files: os do índice e os novos que o .gitignore não esconde),
#      tal como estão na árvore de trabalho — o que se vê é o que lá está, como
#      no .github/test-checkout.mjs. Sem a pasta .git: a «Última atualização»
#      das páginas legais fica a que está escrita (no CI sai do histórico).
#   2. Põe a loja no estado pedido (data/settings.json, shop.mode), escrito com
#      a serialização das regras (R.serializar, com a terminação de antes).
#   3. Corre os .github/preparar-site.sh e .github/preparar-cloudflare.sh da
#      cópia, como o job «construir» do pages.yml.
# Depois: node scripts/servir.mjs <destino> <porta>, ou node scripts/medir.mjs <destino>.
# =============================================================
set -euo pipefail
USO='uso: PYTHON=<python com Pillow> scripts/construir-site.sh <destino> <aberta|brevemente>'
DESTINO="${1:?$USO}"
ESTADO="${2:?$USO}"
case "$ESTADO" in aberta|brevemente) ;; *) echo "O estado é «aberta» ou «brevemente» (veio «$ESTADO»). $USO" >&2; exit 2 ;; esac
PYTHON="${PYTHON:-python3}"
"$PYTHON" -c 'import PIL' 2>/dev/null || { echo "Preciso de um python com Pillow: PYTHON=<caminho> $0 $*" >&2; exit 2; }
RAIZ="$(cd "$(dirname "$0")/.." && pwd)"

if [ -e "$DESTINO" ] && [ -n "$(ls -A "$DESTINO" 2>/dev/null)" ]; then
  echo "A pasta $DESTINO já tem ficheiros: apague-a primeiro." >&2; exit 1
fi
# A pasta de cima tem de existir; a de destino só se cria depois de saber que fica fora do repositório.
PAI="$(cd "$(dirname "$DESTINO")" 2>/dev/null && pwd)" || { echo "A pasta onde vai ficar o destino ($(dirname "$DESTINO")) não existe." >&2; exit 2; }
DESTINO="$PAI/$(basename "$DESTINO")"
case "$DESTINO/" in "$RAIZ"/*) echo "O destino ($DESTINO) não pode ficar dentro do repositório: escolha uma pasta fora dele." >&2; exit 2 ;; esac
mkdir -p "$DESTINO"

COPIA="$(mktemp -d "${TMPDIR:-/tmp}/ap-construir-XXXXXX")"
trap 'rm -rf "$COPIA"' EXIT

# --- 1. os ficheiros que o git conhece, como estão na árvore de trabalho -----
N=0
while IFS= read -r -d '' f; do
  [ -f "$RAIZ/$f" ] || continue   # apagado na árvore de trabalho (ainda no índice)
  mkdir -p "$COPIA/$(dirname "$f")"
  cp -p "$RAIZ/$f" "$COPIA/$f"
  N=$((N + 1))
done < <(git -C "$RAIZ" ls-files -z --cached --others --exclude-standard)
echo "--- $N ficheiros copiados da árvore de trabalho ($(git -C "$RAIZ" rev-parse --abbrev-ref HEAD) $(git -C "$RAIZ" rev-parse --short HEAD)$(git -C "$RAIZ" diff --quiet HEAD -- 2>/dev/null || echo ', com mudanças por gravar'))"

# --- 2. a loja no estado pedido -------------------------------------------------
node --input-type=module - "$COPIA" "$ESTADO" <<'JS'
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
const [copia, estado] = process.argv.slice(2);
const R = await import(pathToFileURL(join(copia, '.github', 'regras.mjs')).href);
const f = join(copia, 'data', 'settings.json');
const texto = readFileSync(f, 'utf8');
const s = JSON.parse(texto);
s.shop = { ...(s.shop && typeof s.shop === 'object' && !Array.isArray(s.shop) ? s.shop : {}), mode: estado };
writeFileSync(f, R.serializar(s, R.terminacaoDe(texto)));
console.log(`--- a loja no site: ${estado} (data/settings.json, shop.mode)`);
JS

# --- 3. o que o CI corre ---------------------------------------------------------
( cd "$COPIA" && PYTHON="$PYTHON" bash .github/preparar-site.sh "$DESTINO" && bash .github/preparar-cloudflare.sh "$DESTINO" )
echo "--- a _site ($ESTADO): $DESTINO ($(find "$DESTINO" -type f | wc -l | tr -d ' ') ficheiros)"
