import type { ChangeEvent } from 'react'
import type { OpeningEntry, OpeningGroup } from '../chess/types'

type OpeningLibraryProps = {
  visible: boolean
  catalogCount: number
  openingCount: number
  openingSearch: string
  openingSide: 'all' | 'white' | 'black'
  openingCatalogError: string
  visibleOpeningGroups: OpeningGroup[]
  selectedLibraryOpening: string
  selectedOpeningGroup: OpeningGroup | undefined
  onSearchChange: (value: string) => void
  onSideChange: (side: 'all' | 'white' | 'black') => void
  onSelectOpening: (name: string) => void
  onLoadLine: (entry: OpeningEntry) => void
  onClose: () => void
}

export function OpeningLibrary({
  visible,
  catalogCount,
  openingCount,
  openingSearch,
  openingSide,
  openingCatalogError,
  visibleOpeningGroups,
  selectedLibraryOpening,
  selectedOpeningGroup,
  onSearchChange,
  onSideChange,
  onSelectOpening,
  onLoadLine,
  onClose,
}: OpeningLibraryProps) {
  return (
    <section className="opening-library" id="opening-library" hidden={!visible}>
      <div className="opening-library-heading">
        <div>
          <span className="section-label">OPENING LIBRARY</span>
          <h2>Explore popular openings</h2>
          <p>Browse lines for White and Black, then load a variation onto the board as a study game.</p>
        </div>
        <div className="opening-heading-actions">
          <span className="opening-count">{catalogCount ? `${openingCount} openings` : 'Local catalog'}</span>
          <button type="button" className="secondary-button" onClick={onClose}>Back to analysis</button>
        </div>
      </div>
      <div className="opening-library-controls">
        <input
          type="search"
          value={openingSearch}
          onChange={(event: ChangeEvent<HTMLInputElement>) => onSearchChange(event.target.value)}
          placeholder="Search openings or ECO code"
          aria-label="Search openings"
        />
        <div className="opening-side-tabs" aria-label="Filter opening side">
          {([
            ['all', 'All openings'],
            ['white', 'White openings'],
            ['black', 'Black defenses'],
          ] as const).map(([side, label]) => (
            <button
              type="button"
              key={side}
              className={openingSide === side ? 'active' : ''}
              aria-pressed={openingSide === side}
              onClick={() => onSideChange(side)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <p className="opening-attribution">
        Source: <a href="https://github.com/lichess-org/chess-openings" target="_blank" rel="noreferrer">Lichess chess-openings</a> · CC0.
        This catalog provides lines and variations, not per-study uploader usernames.
        <a href="/openings/COPYING.txt" target="_blank" rel="noreferrer"> License</a>
      </p>
      {openingCatalogError && <p className="error-message" role="alert">{openingCatalogError}</p>}
      <div className="opening-library-layout">
        <div className="opening-results" aria-label="Opening catalog">
          {visibleOpeningGroups.map((group) => (
            <button
              type="button"
              className={`opening-result ${selectedLibraryOpening === group.name ? 'selected' : ''}`}
              key={group.name}
              onClick={() => onSelectOpening(group.name)}
            >
              <span className="opening-eco">{group.eco}</span>
              <span className="opening-result-name">{group.name}</span>
              <span className="opening-variant-count">{group.variants.length}</span>
            </button>
          ))}
          {!catalogCount && !openingCatalogError && <p className="empty-library">Loading local opening data…</p>}
          {catalogCount > 0 && !visibleOpeningGroups.length && <p className="empty-library">No openings match that search.</p>}
          {visibleOpeningGroups.length === 48 && <p className="opening-list-note">Showing 48 matches. Search to narrow the list.</p>}
        </div>
        <div className="opening-study">
          {selectedOpeningGroup ? (
            <>
              <div className="opening-study-heading">
                <div>
                  <span className="section-label">{selectedOpeningGroup.eco} · OPENING STUDY</span>
                  <h3>{selectedOpeningGroup.name}</h3>
                </div>
                <span>{selectedOpeningGroup.variants.length} lines</span>
              </div>
              <div className="opening-variants">
                {selectedOpeningGroup.variants.map((variant) => (
                  <button type="button" className="opening-variant" key={`${variant.eco}-${variant.pgn}`} onClick={() => onLoadLine(variant)}>
                    <span>{variant.pgn}</span>
                    <strong>Study line →</strong>
                  </button>
                ))}
              </div>
              <p className="opening-study-credit">Catalog credit: Lichess chess-openings contributors. Individual uploader names are not included in this CC0 dataset.</p>
            </>
          ) : (
            <div className="opening-study-empty">
              <span className="section-label">OPENING VARIATIONS</span>
              <p>Select an opening to browse its available lines.</p>
            </div>
          )}
        </div>
      </div>
    </section>
  )
}
