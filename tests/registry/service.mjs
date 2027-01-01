import assert from "node:assert/strict"
import { pathToFileURL } from "node:url"
import { startSession } from "../../js-binding/packages/runtime/session.mjs"

const session = startSession({
  contract: "registry-v1",
  initial: () => ({}),
  load: async () => (await import(pathToFileURL(process.argv[2]))).default,
})
try {
  await session.ready
  assert.equal(await session.call("percent", { value: 4 }), 80)
  await assert.rejects(session.call("unknown", {}), { code: "SCOOP" })
  assert.equal(await session.call("percent", { value: 3 }), 60)
} finally {
  session.close()
  await session.done
}
assert.equal(globalThis[Symbol.for("scoop.js.pending.v1")].size, 0)
