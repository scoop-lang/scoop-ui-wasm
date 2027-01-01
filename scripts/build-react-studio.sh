#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
demo=examples/react-studio
site=target/react-studio
modules=$demo/node_modules
mkdir -p "$site/licenses"
scripts/copy-underglass.sh "$site"
if [[ ! -x "$modules/.bin/esbuild" ]]; then
  npm ci --prefix "$demo" --ignore-scripts --no-audit --no-fund
fi

scripts/prepare-demo-font.sh
cp "$demo/Noto-LICENSE.txt" examples/html-view/licenses/* "$site/licenses/"
cp "$modules/@expo-google-fonts/outfit/LICENSE_FONT" "$site/licenses/Outfit-OFL.txt"
for lib in react react-dom scheduler lucide-react; do
  cp "$modules/$lib/LICENSE" "$site/licenses/$lib-LICENSE.txt"
done
cp "$demo/web/index.html" "$site/"
npm run bundle --prefix "$demo"
if [[ ${WEBGPU:-0} == 1 ]]; then
  export EMCC_CFLAGS="${EMCC_CFLAGS:-} --use-port=emdawnwebgpu -Wno-unused-command-line-argument"
fi
scoop build "$demo" --target wasm32-unknown-wasmgc --release \
  --cache-dir "target/cache-${WEBGPU:-0}" \
  --web-resource "$modules/@expo-google-fonts/outfit/800ExtraBold/Outfit_800ExtraBold.ttf" \
  --web-resource "target/fonts/Gallery-NotoSansCJKsc-Regular.otf" "$@" -o "$site/studio.web"
