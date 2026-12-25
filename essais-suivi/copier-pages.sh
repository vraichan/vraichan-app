#!/bin/bash
# Recopie la page du chauffeur (dépôt vraichan-site, dossier suivi/) dans l'appli Chauffeur. Avec --verifier : contrôle seulement.
set -e
site="$(cd "$1" && pwd)"; cd "$(dirname "$0")/../chauffeur/src/main"; mkdir -p assets/suivi assets/font
for f in suivi/chauffeur.html suivi/chauffeur.js suivi/commun.js suivi/config.js suivi/suivi.css logo.png favicon.png font/archivo.woff2; do
  if [ "$2" = --verifier ]; then cmp "$site/$f" "assets/$f"; else cp "$site/$f" "assets/$f"; fi
done
