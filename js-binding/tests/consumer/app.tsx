import React, { useState } from "react"
import { createRoot } from "react-dom/client"
import { Rating, entryPath } from "@test/react"
import { createClient, entryPath as servicePath } from "@test/reviews/api"
import { entryPath as domPath } from "@test/reviews/dom"

const base = new URL(import.meta.env.BASE_URL, document.baseURI)
const widget = new URL(entryPath, base)
if (entryPath !== domPath) throw Error("Different React and DOM assets")
const api = await createClient({ entry: new URL(servicePath, base) })
const initial = await api.percent({ value: 3 })

function Review() {
  const [value, set] = useState(3)
  const [percent, show] = useState(initial)
  return (
    <div>
      <Rating
        value={value}
        entry={widget}
        style={{ width: 180, height: 44 }}
        onChange={(next) => {
          set(next)
          void api.percent({ value: next }).then(show)
        }}
      />
      <output>{percent}%</output>
    </div>
  )
}
createRoot(document.getElementById("root")!).render(<Review />)
