#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p target/fonts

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
