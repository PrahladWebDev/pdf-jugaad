#!/usr/bin/env bash
# Pulls the newest code, builds it beside the live site, then swaps it in.
# Visitors keep the old version until the new one is ready. Used by GitHub Actions and by hand.
set -euo pipefail

SITE=pdf.prahladsingh.in

# Asks this server for the site, without going through DNS.
answers() { curl -fsS --max-time 15 --resolve "$SITE:443:127.0.0.1" "https://$SITE/" 2>/dev/null | grep -q 'PDF Jugaad'; }

main() {
  cd "$(dirname "$0")/.."

  if ! command -v npm >/dev/null && [ -s "$HOME/.nvm/nvm.sh" ]; then set +u; . "$HOME/.nvm/nvm.sh"; set -u; fi
  command -v npm >/dev/null || { echo "npm was not found. Is Node installed for this user?"; exit 1; }

  echo "== Getting the newest code"
  git pull --ff-only

  echo "== Installing packages"
  npm ci --no-audit --no-fund

  echo "== Building"
  rm -rf dist-next
  npm run build -- --outDir dist-next --emptyOutDir
  [ -s dist-next/index.html ] && [ -s dist-next/assets/pdfium.wasm ] || { echo "The build is incomplete. The live site was not touched."; exit 1; }

  local was_up=no
  if answers; then was_up=yes; fi

  rm -rf dist-old
  if [ -d dist ]; then mv dist dist-old; fi
  mv dist-next dist

  if answers; then
    echo "== Live: https://$SITE ($(git log -1 --format='%h %s'))"
  elif [ "$was_up" = yes ]; then
    rm -rf dist
    mv dist-old dist
    echo "The site stopped answering, so the previous version was put back."
    exit 1
  else
    echo "== Built. The site does not answer yet, so finish the Nginx and SSL steps in DEPLOY.md."
  fi
  exit 0
}
main "$@"
