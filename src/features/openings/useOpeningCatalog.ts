import { useEffect, useMemo, useState } from 'react'
import {
  isBlackOpening,
  OPENING_DATA_FILES,
  parseOpeningCatalog,
  POPULAR_OPENING_TERMS,
} from './catalog'
import type { OpeningEntry, OpeningGroup } from '../chess/types'

export function useOpeningCatalog() {
  const [catalog, setCatalog] = useState<OpeningEntry[]>([])
  const [catalogError, setCatalogError] = useState('')
  const [search, setSearch] = useState('')
  const [side, setSide] = useState<'all' | 'white' | 'black'>('all')
  const [selectedOpening, setSelectedOpening] = useState('')

  useEffect(() => {
    let disposed = false
    void Promise.all(OPENING_DATA_FILES.map(async (file) => {
      const response = await fetch(`/openings/${file}`)
      if (!response.ok) throw new Error(`Could not load the opening catalog file ${file}.`)
      return response.text()
    }))
      .then((files) => {
        if (!disposed) setCatalog(parseOpeningCatalog(files))
      })
      .catch((cause: unknown) => {
        if (!disposed) setCatalogError(cause instanceof Error ? cause.message : 'The opening catalog could not be loaded.')
      })

    return () => { disposed = true }
  }, [])

  const groups = useMemo(() => {
    const groupsByName = new Map<string, OpeningGroup>()
    for (const entry of catalog) {
      const group = groupsByName.get(entry.name)
      if (group) group.variants.push(entry)
      else groupsByName.set(entry.name, { name: entry.name, eco: entry.eco, variants: [entry] })
    }

    return [...groupsByName.values()].sort((first, second) => {
      const firstTerm = POPULAR_OPENING_TERMS.findIndex((term) => first.name.toLowerCase().startsWith(term))
      const secondTerm = POPULAR_OPENING_TERMS.findIndex((term) => second.name.toLowerCase().startsWith(term))
      const firstRank = firstTerm < 0 ? Number.MAX_SAFE_INTEGER : firstTerm
      const secondRank = secondTerm < 0 ? Number.MAX_SAFE_INTEGER : secondTerm
      return firstRank - secondRank || first.name.localeCompare(second.name)
    })
  }, [catalog])

  const featuredGroups = useMemo(() => {
    const featured = POPULAR_OPENING_TERMS.flatMap((term) => {
      const family = groups
        .filter((group) => group.name.toLowerCase().startsWith(term))
        .sort((first, second) => first.name.length - second.name.length)
      return family[0] ? [family[0]] : []
    })
    return [...new Map(featured.map((group) => [group.name, group])).values()]
  }, [groups])

  const visibleGroups = useMemo(() => (search.trim() ? groups : featuredGroups)
    .filter((group) => side === 'all' || (side === 'black' ? isBlackOpening(group.name) : !isBlackOpening(group.name)))
    .filter((group) => `${group.name} ${group.eco}`.toLowerCase().includes(search.trim().toLowerCase()))
    .slice(0, 48), [groups, featuredGroups, search, side])

  return {
    catalog,
    catalogError,
    search,
    setSearch,
    side,
    setSide,
    selectedOpening,
    setSelectedOpening,
    groups,
    visibleGroups,
    selectedGroup: groups.find((group) => group.name === selectedOpening),
  }
}
