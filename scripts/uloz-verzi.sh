#!/bin/sh
# Uloží kopii hry do /workspace/verze/NN-nazev, než se začne upravovat.
set -eu
ROOT=/workspace
NAME=${1:-pred-upravou}
n=$(find "$ROOT/verze" -mindepth 1 -maxdepth 1 -type d -name '[0-9][0-9]-*' 2>/dev/null | wc -l)
next=$(printf '%02d' $((n + 1)))
SNAP="$ROOT/verze/${next}-${NAME}"
rm -rf "$SNAP"
mkdir -p "$SNAP/.grok"
for item in package.json package-lock.json tsconfig.json vite.config.ts eslint.config.mjs vercel.json startup.sh SPUSTENI.txt NAVOD.txt src server public scripts migrations pc-ollama; do
  if [ -e "$ROOT/$item" ]; then
    cp -a "$ROOT/$item" "$SNAP/$item"
  fi
done
if [ -f "$ROOT/.grok/app-env.json" ]; then
  cp -a "$ROOT/.grok/app-env.json" "$SNAP/.grok/app-env.json"
fi
rm -rf "$SNAP/public/__grok"
printf 'Skinwalker — verze %s (%s)\n' "$next" "$NAME" > "$SNAP/VERZE.txt"
echo "$SNAP"
