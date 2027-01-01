import { execFileSync } from "node:child_process"
import { copyFileSync, mkdirSync, writeFileSync } from "node:fs"
import { resolve } from "node:path"
import { fileURLToPath } from "node:url"

process.chdir(fileURLToPath(new URL("../", import.meta.url)))
function run(cli, ...args) {
  execFileSync(process.execPath, [resolve("packages", cli, "cli.mjs"), ...args], { stdio: "inherit" })
}
execFileSync("../scripts/prepare-demo-font.sh", { stdio: "inherit" })
run("generator", "build", "--project", "examples/scores", "--out", "dist/scores")
const metadata = "target/demo-package"
mkdirSync(metadata, { recursive: true })
copyFileSync("../examples/react-studio/Noto-LICENSE.txt", metadata + "/noto-license.txt")
copyFileSync(
  "node_modules/@expo-google-fonts/space-grotesk/LICENSE_FONT",
  metadata + "/space-grotesk-license.txt",
)
writeFileSync(
  metadata + "/package.json",
  JSON.stringify({
    name: "@generated/widgets",
    version: "0.1.0",
    private: true,
    scoopNotices: {
      "widgets.web/Gallery-NotoSansCJKsc-Regular.otf": "noto-license.txt",
      "widgets.web/SpaceGrotesk_700Bold.ttf": "space-grotesk-license.txt",
    },
  }),
)
run(
  "ui-generator",
  "build",
  "--project",
  "examples/widgets",
  "--out",
  "dist/widgets",
  "--npm-manifest",
  metadata + "/package.json",
  "--resource",
  "node_modules/@expo-google-fonts/space-grotesk/700Bold/SpaceGrotesk_700Bold.ttf",
  "--resource",
  "../target/fonts/Gallery-NotoSansCJKsc-Regular.otf",
)
