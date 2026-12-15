#!/usr/bin/env bash
# Vérification formelle du devis : les deux modèles TLA+ avec TLC, puis la
# vérification bornée des montants sur le vrai code. Code de sortie 1 si une
# règle casse. Voir .claude/skills/verifier-devis/SKILL.md.
#
# TLC vient de tla2tools.jar 1.7.4. Sans TLA2TOOLS, le script le télécharge
# une fois depuis GitHub dans ~/.cache/mikado-verification et contrôle son
# empreinte. Java 11 ou plus est nécessaire (JAVA pour en choisir un).
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$here/../.." && pwd)
url=https://github.com/tlaplus/tlaplus/releases/download/v1.7.4/tla2tools.jar
sum=936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88
java=${JAVA:-java}
jar=${TLA2TOOLS:-}
if [ -z "$jar" ]; then
  jar="${XDG_CACHE_HOME:-$HOME/.cache}/mikado-verification/tla2tools-1.7.4.jar"
  if [ ! -f "$jar" ]; then
    mkdir -p "$(dirname "$jar")"
    curl -fsSL -o "$jar.part" "$url"
    mv "$jar.part" "$jar"
  fi
fi
got=$( (sha256sum "$jar" 2>/dev/null || shasum -a 256 "$jar") | cut -d' ' -f1)
if [ "$got" != "$sum" ]; then
  echo "tla2tools.jar inattendu ($jar) : empreinte $got" >&2
  exit 2
fi

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
status=0
for model in Devis CodeSignature; do
  cp "$here/$model.tla" "$here/$model.cfg" "$work/"
  if (cd "$work" && "$java" -XX:+UseParallelGC -cp "$jar" tlc2.TLC -workers 1 \
      -metadir "$work/states-$model" -config "$model.cfg" "$model.tla") > "$work/$model.out" 2>&1 \
     && grep -q "No error has been found" "$work/$model.out"; then
    echo "$model : $(grep -o '[0-9,]* distinct states found' "$work/$model.out" | head -1), aucune règle cassée."
  else
    status=1
    echo "$model : règle cassée ou erreur de modèle. Sortie de TLC :" >&2
    grep -v '^Picked up JAVA_TOOL_OPTIONS' "$work/$model.out" >&2
  fi
done
(cd "$repo" && node --import tsx verification/devis/montants.check.ts) || status=1
exit $status
