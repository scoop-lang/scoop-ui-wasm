#include <emscripten.h>
#include <stdint.h>

// Copy the encoded Skia image while the Wasm pointer is still borrowed.
EM_JS(void, save_png, (const uint8_t *ptr, int count, int preset), {
  const url = URL.createObjectURL(new Blob([HEAPU8.slice(ptr, ptr + count)], {type: "image/png"}));
  const a = document.createElement("a");
  a.href = url;
  a.download = ["santorini", "alps", "sahara"][preset] + "-poster.png";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
});
void studio_download(const uint8_t *bytes, int count, int preset) {
  save_png(bytes, count, preset);
}
