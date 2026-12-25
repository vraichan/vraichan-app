#!/bin/bash
# Lance une base d'essai locale avec le suivi installé. Usage : lancer.sh <dossier vraichan-site>
# Variables : PGURL (superutilisateur), POSTGREST (chemin du programme)
set -e
ici="$(cd "$(dirname "$0")" && pwd)"; site="$(cd "$1" && pwd)"
PGURL="${PGURL:-postgresql://postgres@127.0.0.1:5433}"
psql -qv ON_ERROR_STOP=1 "$PGURL/postgres" -c 'drop database if exists suivi_essai with (force)' -c 'create database suivi_essai'
psql -qv ON_ERROR_STOP=1 "$PGURL/suivi_essai" -f "$ici/base-essai.sql"
psql -qAtv ON_ERROR_STOP=1 "$PGURL/suivi_essai" -f "$site/supabase/suivi-gps.sql"
psql -qAtv ON_ERROR_STOP=1 "$PGURL/suivi_essai" -f "$site/supabase/suivi-gps.sql"      # relance sans erreur
hote="${PGURL##*@}"
PGRST_DB_URI="postgresql://porte:essai@$hote/suivi_essai" PGRST_DB_SCHEMAS=public PGRST_DB_ANON_ROLE=anon PGRST_SERVER_PORT=3001 \
  PGRST_JWT_SECRET=cle-d-essai-locale-de-32-caracteres-mini PGRST_LOG_LEVEL=crit nohup "${POSTGREST:-postgrest}" >/tmp/postgrest.log 2>&1 &
nohup node "$ici/serveur.mjs" "$site" >/tmp/serveur-suivi.log 2>&1 &
for i in $(seq 40); do curl -sf -o /dev/null http://127.0.0.1:8080/suivi/index.html && curl -sf -o /dev/null http://127.0.0.1:3001/ && exit 0; sleep .5; done
cat /tmp/postgrest.log /tmp/serveur-suivi.log; exit 1
