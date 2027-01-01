import { copyAssets } from "@test/react/assets"
import { createClient } from "@test/scores"
import { createClient as reviewClient } from "@test/reviews/api"
import { Rating } from "@test/reviews/react"
import { Rating as dom } from "@test/reviews/dom"

const client = await createClient()
const api = await reviewClient()
try {
  if (
    (await client.percent({ value: 4 })) !== 80 ||
    (await api.percent({ value: 3 })) !== 60 ||
    dom.spec.name !== "Rating" ||
    !Rating
  )
    throw Error("Unexpected package contents")
  const selected = await copyAssets({ publicDir: "public", entries: ["widgets"] })
  console.log(selected.widgets)
} finally {
  client.close()
  api.close()
  await Promise.all([client.done, api.done])
}
