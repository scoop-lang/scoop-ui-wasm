#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
demo=examples/react-studio
site=target/react-studio
modules=$demo/node_modules
mkdir -p "$site/licenses" target/fonts
scripts/copy-underglass.sh "$site"
if [[ ! -x "$modules/.bin/esbuild" ]]; then
  npm ci --prefix "$demo" --ignore-scripts --no-audit --no-fund
fi

# Reuse Scoop UI Gallery's OFL font for Chinese poster text. Keep the 16 MB
# font out of this repository and out of the library's published archive.
font=Gallery-NotoSansCJKsc-Regular.otf
src="src/scoop.ui.component/examples/shadcn/web/fonts/$font"
revision=93434ea70fc45856aec99ba9db0fec323f7dbece473d6aaad046d13eb0f4369b
checksum=2c76254f6fc379fddfce0a7e84fb5385bb135d3e399294f6eeb6680d0365b74b
check_font() {
  [[ -f "$1" ]] && echo "$checksum  $1" | shasum -a 256 -c - >/dev/null
}
if ! check_font "target/fonts/$font"; then
  if check_font "../scoop-ui/$src"; then
    cp "../scoop-ui/$src" "target/fonts/$font"
  else
    curl -fsSL --retry 3 "https://raw.githubusercontent.com/scoop-lang/scoop-ui/$revision/$src" -o "target/fonts/$font"
    check_font "target/fonts/$font"
  fi
fi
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
  --web-resource "target/fonts/$font" "$@" -o "$site/studio.web"
