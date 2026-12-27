import { useEffect, useMemo, useState } from 'react'
import { tools, type ToolMeta } from './registry'
import type { Results } from './search'

type Search = typeof import('./search')

let loaded: Search | null = null
let pending: Promise<Search> | null = null

/** The matcher and the words it matches are their own chunk (./search) so first paint doesn't carry them. */
export function loadSearch(): Promise<Search> {
  pending ??= import('./search').then(
    (module) => (loaded = module),
    (error: unknown) => {
      // Offline before the chunk was ever cached: filters keep matching names,
      // and the next keystroke tries again.
      pending = null
      throw error
    },
  )
  return pending
}

/** The search once there is something to look up (the first keystroke), else null. */
export function useSearch(query: string): Search | null {
  const [search, setSearch] = useState(loaded)
  const searching = query.trim() !== ''
  useEffect(() => {
    if (!searching || search) return
    let live = true
    loadSearch().then((value) => { if (live) setSearch(value) }, () => {})
    return () => { live = false }
  }, [query, searching, search])
  return search
}

/** Stands in until ./search arrives: names, slugs and categories holding every word. */
export function matchNames(query: string): ToolMeta[] {
  const words = query.toLowerCase().split(/\s+/)
  return tools.filter((tool) => words.every((word) => `${tool.name} ${tool.slug} ${tool.category}`.toLowerCase().includes(word)))
}

/** Tools matching the landing or sidebar filter, best first; all of them while it is empty. `partial`: none has every word. */
export function useToolSearch(query: string): Results<ToolMeta> {
  const search = useSearch(query)
  return useMemo(() => search?.searchTools(query) ?? { found: matchNames(query), partial: false }, [query, search])
}
