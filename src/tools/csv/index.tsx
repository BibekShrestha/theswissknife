import {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
} from 'react'
import { sendTo } from '../../shell/handoff'
import { ToolHeader } from '../../shell/ToolHeader'
import { useCopy } from '../../shell/useCopy'
import { Toast } from '../../shell/Toast'
import { shortName } from '../../shell/shortName'
import { useToast } from '../../shell/useToast'
import { Grid } from './Grid'
import { GroupPicker } from './GroupPicker'
import { decodeBytes, ENCODING_LABELS } from './decode'
import {
  DELIMITERS,
  DELIMITER_LABELS,
  detectDelimiter,
  parseCsv,
} from './parse'
import { FILE_META, quoteField, serialize, type Format } from './serialize'
import { clearSession, EMPTY, getSession, restoreSession, setters, useSession, type Origin, type ParseInput, type Session } from './session'
import {
  columnName,
  columnTypes,
  buildOrder,
  applyFilters,
  describeFilter,
  groupedDisplay,
  groupRows,
  initialWidths,
  VALUELESS,
  type Filter,
  looksLikeHeader,
  measureColumn,
} from './view'
import './csv.css'

const SAMPLE = `id,name,email,signed_up,plan,mrr,active,notes
1,"Alvarez, Renata",renata@example.com,2024-01-14,pro,49.00,true,"Moved off the legacy plan
on the second attempt"
2,Nikhil Bhatt,nikhil@example.com,2024-02-02,free,0.00,true,
3,"O'Neill, Sam",sam@example.com,2023-11-30,team,199.00,false,"Churned — said ""too many seats"""
4,Wei Chen,wei@example.com,2024-03-19,pro,49.00,true,Referred by #2
5,Amara Okafor,amara@example.com,2022-08-07,team,199.00,true,"Annual, invoiced"
6,Jonas Lindqvist,jonas@example.com,2024-04-01,free,0.00,false,
7,Priya Raman,priya@example.com,2023-05-22,pro,49.00,true,Renewal due
8,Tomás Ferreira,tomas@example.com,2024-05-11,team,199.00,true,"Two seats, one dormant"`

/** Past this, the raw text is shown read-only: a textarea that size locks up. */
const EDITABLE_CHARS = 2_000_000
/** Past this, a browser tab cannot hold the text and the parsed rows at once. */
const MAX_FILE_BYTES = 128 * 1024 * 1024

/** Where a keystroke or a paste belongs to the reader, not to the tool. */
const TYPING = 'input, textarea, [contenteditable="true"]'

const FORMATS: Format[] = ['csv', 'tsv', 'json', 'json-rows', 'markdown']

const formatBytes = (bytes: number) =>
  bytes < 1024
    ? `${bytes} B`
    : bytes < 1024 * 1024
      ? `${(bytes / 1024).toFixed(1)} KB`
      : `${(bytes / 1024 / 1024).toFixed(1)} MB`

const sameInput = (a: ParseInput | null, b: ParseInput) =>
  a !== null && (Object.keys(b) as (keyof ParseInput)[]).every((key) => a[key] === b[key])

const {
  setText, setOrigin, setSourceOpen, setDelimiterChoice, setQuote, setComment, setSkipEmptyLines,
  setTrim, setHeaderChoice, setOptionsOpen, setQuery, setCaseSensitive, setSearchColumn, setSort,
  setFilters, setGroupBy, setCollapsed, setCursor, setFormat, setInferTypes, setEdits, setUnsaved, setParsed,
  setParsedFrom, setParsing, setParseMs, setWidths, setWidthsFor,
} = setters

export default function CsvTool() {
  // The file, its edits and how it is viewed are held outside the component (see session.ts).
  const {
    text, origin, sourceOpen, delimiterChoice, quote, comment, skipEmptyLines, trim, headerChoice,
    optionsOpen, query, caseSensitive, searchColumn, sort, filters, groupBy, collapsed, cursor,
    format, inferTypes, edits, parsed, parsedFrom, parsing, parseMs, widths,
  } = useSession()
  const [dragging, setDragging] = useState(false)
  const [groupPicker, setGroupPicker] = useState<HTMLElement | null>(null)
  const closeGroupPicker = useCallback(() => setGroupPicker(null), [])

  const { toast, showToast, dismissToast } = useToast()
  const copy = useCopy(showToast)
  const fileRef = useRef<HTMLInputElement>(null)
  const sourceRef = useRef<HTMLTextAreaElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)

  /**
   * Edits live in the parsed rows, not in the text, so anything that re-reads
   * the text — a parse option, typing in the source, new data — drops them.
   * That is asked first, never done quietly; on yes the count resets with
   * them. Returns whether to go ahead. Either way an Undo still on offer goes:
   * it would overwrite what comes next.
   */
  const confirmDiscard = useCallback((what: string) => {
    dismissToast()
    const count = getSession().edits.length
    if (count === 0) return true
    const ok = window.confirm(
      `${what} re-reads the text and discards your ${count} cell edit${count === 1 ? '' : 's'} — the text does not contain ${count === 1 ? 'it' : 'them'}. Copy or download the table first to keep ${count === 1 ? 'it' : 'them'}.`,
    )
    if (ok) {
      setEdits([])
      setUnsaved(false)
      // Even if what comes next is the same text again, its rows are not.
      setParsedFrom(null)
    }
    return ok
  }, [dismissToast])

  // Re-parsing a large paste on every keystroke would stutter; deferring keeps
  // typing smooth and lets React drop superseded work.
  const deferredText = useDeferredValue(text)
  const deferredQuery = useDeferredValue(query)
  const deferredFilters = useDeferredValue(filters)

  const detection = useMemo(() => detectDelimiter(deferredText, quote), [deferredText, quote])
  const delimiter = delimiterChoice === 'auto' ? detection.delimiter : delimiterChoice

  useEffect(() => {
    // Already superseded (typed on, or cleared): the deferred value catches up next.
    if (deferredText !== getSession().text) return
    const input = { text: deferredText, delimiter, quote, comment, skipEmptyLines, trim }
    // Coming back to the tool: these rows are already here, edits included.
    if (sameInput(parsedFrom, input)) {
      setParsing(false)
      return
    }
    if (!deferredText) {
      setParsed(EMPTY)
      setParsedFrom(input)
      setParseMs(0)
      setParsing(false)
      return
    }
    setParsing(true)
    let cancelled = false
    // One frame with "parsing…" on screen beats a silent freeze on a big file.
    const timer = window.setTimeout(() => {
      if (cancelled) return
      const started = performance.now()
      const result = parseCsv(deferredText, { delimiter, quote, comment, skipEmptyLines, trim })
      setParsed(result)
      setParsedFrom(input)
      setParseMs(performance.now() - started)
      setParsing(false)
    }, 0)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [deferredText, delimiter, quote, comment, skipEmptyLines, trim, parsedFrom])

  const { rows, width } = parsed
  const autoHeader = useMemo(() => looksLikeHeader(rows, width), [rows, width])
  const hasHeaderRow = headerChoice === 'auto' ? autoHeader : headerChoice === 'yes'
  const bodyStart = hasHeaderRow && rows.length > 0 ? 1 : 0
  const headers = useMemo(
    () => (bodyStart ? Array.from({ length: width }, (_, c) => rows[0][c] ?? '') : null),
    [bodyStart, rows, width],
  )
  const types = useMemo(() => columnTypes(rows, width, bodyStart), [rows, width, bodyStart])

  const order = useMemo(
    () =>
      applyFilters(
        rows,
        buildOrder(rows, bodyStart, deferredQuery, { caseSensitive, column: searchColumn }, sort, types),
        deferredFilters,
        types,
        caseSensitive,
      ),
    [rows, bodyStart, deferredQuery, caseSensitive, searchColumn, sort, types, deferredFilters],
  )

  const groups = useMemo(
    () => (groupBy >= 0 && groupBy < width ? groupRows(rows, order, groupBy, types, sort) : null),
    [groupBy, width, rows, order, types, sort],
  )
  // What the grid shows: rows, or group headers with their (expanded) rows.
  const display = useMemo(() => (groups ? groupedDisplay(groups, collapsed) : order), [groups, collapsed, order])
  // What an export writes: every row that passes, in on-screen order — rows
  // of a collapsed group included, since collapsing is about the view.
  const exportOrder = useMemo(() => (groups ? groups.flatMap((group) => group.rows) : order), [groups, order])

  // Widths follow the content. Sorting and searching leave them alone; a
  // re-parse re-measures, since the columns themselves may be different.
  // Reopening the tool does not, so hand-set widths survive it.
  useEffect(() => {
    const measured = getSession().widthsFor
    if (measured?.rows === rows && measured.bodyStart === bodyStart) return
    setWidthsFor({ rows, bodyStart })
    setWidths(initialWidths(rows, width, bodyStart))
  }, [rows, width, bodyStart])

  useEffect(() => {
    if (searchColumn >= width) setSearchColumn(-1)
    if (groupBy >= width) setGroupBy(-1)
    setFilters((prev) => (prev.some((filter) => filter.column >= width) ? prev.filter((filter) => filter.column < width) : prev))
  }, [searchColumn, groupBy, width])

  const hasData = rows.length > 0
  const showSource = !hasData || sourceOpen

  /* ---- loading ------------------------------------------------------- */

  /**
   * New data means every view decision taken about the old data is stale — a
   * search left running over a file that no longer has those words hides
   * everything, and a column scope points at a column that is now something
   * else entirely.
   */
  const load = useCallback((value: string, from: Origin | null) => {
    setText(value)
    setOrigin(from)
    setSort(null)
    setCursor(null)
    setEdits([])
    setUnsaved(false)
    setQuery('')
    setSearchColumn(-1)
    setFilters([])
    setGroupBy(-1)
    setGroupPicker(null)
    setCollapsed(new Set())
    setSourceOpen(false)
  }, [])

  /** Says what was loaded or cleared; if that replaced the user's own data, with the way back. */
  const report = useCallback(
    (before: Session, message: string, always = false) => {
      const made = before.text !== '' && (before.text !== SAMPLE || before.edits.length > 0)
      if (made) showToast(message, { label: 'Undo', run: () => restoreSession(before) })
      else if (always) showToast(message)
    },
    [showToast],
  )

  const openFile = useCallback(
    async (file: File | undefined) => {
      if (!file) return
      if (file.size > MAX_FILE_BYTES) {
        showToast(`${shortName(file.name)} is ${formatBytes(file.size)} — larger than a browser tab can hold`)
        return
      }
      const before = getSession()
      if (!confirmDiscard(`Opening ${file.name}`)) return
      const buffer = await file.arrayBuffer()
      const { text: decoded, encoding, fromBom } = decodeBytes(new Uint8Array(buffer))
      load(decoded, { name: file.name, bytes: file.size, encoding, fromBom })
      report(before, `${shortName(file.name)} · ${formatBytes(file.size)} · ${ENCODING_LABELS[encoding]}`, true)
    },
    [confirmDiscard, load, report, showToast],
  )

  const loadSample = () => {
    const before = getSession()
    if (!confirmDiscard('Loading the sample')) return
    load(SAMPLE, null)
    report(before, 'Sample loaded')
  }

  const clear = () => {
    const before = getSession()
    if (!confirmDiscard('Clearing')) return
    clearSession()
    report(before, 'Input cleared')
    // After the render: a text too large to edit had no box until now.
    requestAnimationFrame(() => sourceRef.current?.focus())
  }

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    setDragging(false)
    void openFile(event.dataTransfer.files?.[0])
  }

  // Paste anywhere — copying a block of cells out of a spreadsheet puts tabs
  // on the clipboard, and the delimiter sniffer picks those up on its own.
  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      // A paste aimed at a field the reader is typing into belongs to that
      // field. The target is not always an Element (document, window).
      const target = event.target
      if (target instanceof Element && target.closest(TYPING)) return
      // Nor does a paste aimed at the grid replace the file under it: cells
      // are edited by double-clicking, and Cmd+V there is far more likely a
      // slip than a request to throw the table away.
      if (target instanceof Element && target.closest('.csv-grid')) return
      const pasted = event.clipboardData?.getData('text/plain')
      if (!pasted?.trim()) return
      event.preventDefault()
      const before = getSession()
      if (!confirmDiscard('Pasting')) return
      load(pasted, null)
      report(before, `Pasted ${formatBytes(new Blob([pasted]).size)} from the clipboard`, true)
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  }, [confirmDiscard, load, report])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey) return
      const target = event.target
      if (target instanceof Element && target.closest(TYPING)) return
      event.preventDefault()
      searchRef.current?.focus()
      searchRef.current?.select()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  /* ---- grid callbacks ------------------------------------------------ */

  const onSort = (column: number) =>
    setSort((prev) =>
      prev?.column !== column
        ? { column, direction: 'asc' }
        : prev.direction === 'asc'
          ? { column, direction: 'desc' }
          : null,
    )

  const onResize = (column: number, next: number) =>
    setWidths((prev) => {
      const copyOf = prev.slice()
      copyOf[column] = next
      return copyOf
    })

  const onAutoFit = (column: number) =>
    setWidths((prev) => {
      const copyOf = prev.slice()
      copyOf[column] = measureColumn(rows, bodyStart, column, headers?.[column] ?? columnName(column))
      return copyOf
    })

  const onToggleGroup = useCallback(
    (value: string) =>
      setCollapsed((prev) => {
        const next = new Set(prev)
        if (!next.delete(value)) next.add(value)
        return next
      }),
    [],
  )

  const changeGroupBy = (column: number) => {
    setGroupBy(column)
    setGroupPicker(null)
    setCollapsed(new Set())
    setCursor(null)
  }

  const allCollapsed = groups !== null && groups.length > 0 && groups.every((group) => collapsed.has(group.value))
  const toggleAllGroups = () =>
    setCollapsed(allCollapsed || !groups ? new Set() : new Set(groups.map((group) => group.value)))

  const setColumnFilter = useCallback(
    (column: number, filter: Filter | null) =>
      setFilters((prev) => {
        const rest = prev.filter((entry) => entry.column !== column)
        return filter ? [...rest, filter] : rest
      }),
    [],
  )

  const onEdit = (row: number, column: number, value: string) => {
    // Leaving a cell as it was is not an edit, and is not counted as one.
    if ((rows[row]?.[column] ?? '') === value) return
    dismissToast()
    setEdits((prev) => [...prev, { row, column, cells: rows[row], width }])
    setParsed((prev) => {
      if ((prev.rows[row]?.[column] ?? '') === value) return prev
      const next = prev.rows.slice()
      const cells = next[row].slice()
      while (cells.length <= column) cells.push('')
      cells[column] = value
      next[row] = cells
      return { ...prev, rows: next, width: Math.max(prev.width, cells.length) }
    })
    setUnsaved(true)
  }

  const undoEdit = () => {
    const last = edits.at(-1)
    if (!last) return
    const next = rows.slice()
    next[last.row] = last.cells
    setParsed((prev) => ({ ...prev, rows: next, width: last.width }))
    setEdits(edits.slice(0, -1))
    setUnsaved(edits.length > 1)
    showToast(`Undid the edit to ${columnLabel(last.column)} in row ${last.row - bodyStart + 1}`)
  }

  /* ---- export -------------------------------------------------------- */

  const buildOutput = () =>
    serialize(
      exportOrder.map((index) => rows[index]),
      { format, delimiter, quote: quote || '"', headers, types, inferTypes, width },
    )

  const baseName = (origin?.name ?? 'pasted.csv').replace(/\.[^.]+$/, '') || 'data'

  const download = () => {
    const { ext, mime } = FILE_META[format]
    const blob = new Blob([buildOutput()], { type: `${mime};charset=utf-8` })
    const link = document.createElement('a')
    link.href = URL.createObjectURL(blob)
    link.download = `${baseName}.${ext}`
    link.click()
    URL.revokeObjectURL(link.href)
    // Rows hidden by a search or a filter are not in the file; their edits may not be either.
    if (exportOrder.length === rows.length - bodyStart) setUnsaved(false)
    showToast(`Saved ${link.download}`)
  }

  /**
   * Hands the whole file — every row, edits included; search, filters and sort
   * are views, not data — to the SQLite viewer as comma-separated CSV, so the
   * delimiter and quote settings chosen here are already applied. Rows keep
   * their own lengths, so the importer can still report ragged ones, and the
   * header choice travels as RFC 4180's header= MIME parameter.
   */
  const queryWithSql = () => {
    const csvText = rows
      .map((row) => (row.length === 1 && row[0] === '' ? '""' : row.map((cell) => quoteField(cell, ',', '"')).join(',')))
      .join('\r\n')
    sendTo('sqlite', {
      name: `${baseName}.csv`,
      text: `${csvText}\r\n`,
      type: `text/csv; charset=utf-8; header=${hasHeaderRow ? 'present' : 'absent'}`,
    })
  }

  /* ---- derived display ----------------------------------------------- */

  const needle = caseSensitive ? deferredQuery : deferredQuery.toLowerCase()
  const bodyCount = Math.max(0, rows.length - bodyStart)
  const activeFilters = deferredFilters.filter((filter) => VALUELESS.has(filter.op) || filter.value !== '').length
  const narrowed = deferredQuery !== '' || activeFilters > 0
  const filtered = narrowed || sort !== null || groups !== null
  const cursorItem = cursor !== null ? display[cursor.index] : undefined
  const cursorGroup = groups && cursorItem !== undefined && cursorItem < 0 ? groups[~cursorItem] : undefined
  const cursorRow = cursorItem !== undefined && cursorItem >= 0 ? rows[cursorItem] : undefined
  const cursorValue = cursor && cursorRow ? (cursorRow[cursor.column] ?? '') : ''
  const columnLabel = (column: number) => headers?.[column]?.trim() || columnName(column)
  const cursorLabel = cursor
    ? `${columnLabel(cursor.column)} · row ${
        groups && cursorItem !== undefined ? cursorItem - bodyStart + 1 : cursor.index + 1
      }`
    : ''

  return (
    <div
      className={`csv-app${dragging ? ' dragging' : ''}`}
      onDragOver={(event) => {
        event.preventDefault()
        setDragging(true)
      }}
      onDragLeave={(event) => {
        if (event.currentTarget.contains(event.relatedTarget as Node)) return
        setDragging(false)
      }}
      onDrop={onDrop}
    >
      <ToolHeader
        brand={
          <>
            <span className="tool-mark-accent">▤</span> CSV viewer
          </>
        }
        localLabel="local parsing"
      >
        <button
          className={sourceOpen ? 'on' : ''}
          aria-pressed={sourceOpen}
          onClick={() => setSourceOpen((open) => !open)}
          disabled={!hasData}
          aria-label="Show the pasted text"
          title="Paste or edit the raw CSV"
        >
          <span className="material-symbols-outlined" aria-hidden>content_paste</span>
        </button>

        <button onClick={() => fileRef.current?.click()} aria-label="Open a CSV file" title="Open a .csv or .tsv file">
          <span className="material-symbols-outlined" aria-hidden>folder_open</span>
        </button>
        <button
          onClick={queryWithSql}
          disabled={!hasData}
          aria-label="Query with SQL"
          aria-describedby={hasData ? undefined : 'csv-sql-hint'}
          title={
            hasData
              ? 'Open this file in the SQLite viewer as a table — every row, edits included'
              : 'Paste, drop or open a CSV first — then it opens in the SQLite viewer'
          }
        >
          <span className="material-symbols-outlined" aria-hidden>database</span>
        </button>
        {/* A disabled button shows no tooltip; this says why it is disabled. */}
        <span id="csv-sql-hint" className="csv-sr-only">
          Paste, drop or open a CSV first
        </span>
        <input
          ref={fileRef}
          type="file"
          accept=".csv,.tsv,.tab,.txt,text/csv,text/tab-separated-values,text/plain"
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0]
            event.target.value = ''
            void openFile(file)
          }}
        />
      </ToolHeader>

      <main id="main-content" className="csv-main">
        {showSource && (
          <section className="csv-source">
            <header>
              <span className="csv-step">01</span>
              <strong>Paste CSV</strong>
              <span className="csv-source-hint">
                or drop a file anywhere — copied spreadsheet cells paste as tabs and are detected
              </span>
              {/* The first load of a large file has no grid to report into yet. */}
              {parsing && <span className="csv-parsing">parsing…</span>}
              <div className="spacer" />
              <button onClick={loadSample} disabled={text === SAMPLE && edits.length === 0} title="Load a sample CSV">Sample</button>
              <button onClick={clear} disabled={!text} aria-label="Clear" title="Clear">
                <span className="material-symbols-outlined" aria-hidden>close</span>
              </button>
              {hasData && (
                <button onClick={() => setSourceOpen(false)} aria-label="Close the paste pane" title="Close this pane">
                  <span className="material-symbols-outlined" aria-hidden>expand_less</span>
                </button>
              )}
            </header>
            {edits.length > 0 && (
              <p className="csv-source-edits" role="note">
                This is the text as it came in — your {edits.length} cell edit{edits.length === 1 ? ' is' : 's are'} in
                the grid and in copies and downloads, not here. Changing this text re-reads it and
                discards {edits.length === 1 ? 'it' : 'them'}.
              </p>
            )}
            {text.length > EDITABLE_CHARS ? (
              <p className="csv-source-large">
                {origin?.name ?? 'The text'} is {formatBytes(origin?.bytes ?? text.length)} — too large
                to edit here, so it stays in the grid below. Open a smaller file or paste to replace it.
              </p>
            ) : (
              <textarea
                ref={sourceRef}
                className="csv-textarea mono"
                value={text}
                onChange={(event) => {
                  if (!confirmDiscard('Editing the text')) return
                  setText(event.target.value)
                  setOrigin(null)
                  // The grid takes this pane's place once there are rows; not while someone is typing them.
                  if ((event.nativeEvent as InputEvent).inputType !== 'insertFromPaste') setSourceOpen(true)
                }}
                onPaste={(event) => {
                  if (text === SAMPLE) event.currentTarget.select()
                }}
                spellCheck={false}
                aria-label="CSV text"
                placeholder={
                  'Paste CSV or TSV text here — the first line usually names the columns, then one record per line.\n\nNothing here yet: Sample fills in an example.'
                }
              />
            )}
            <footer>
              <button onClick={() => fileRef.current?.click()}>Open a file…</button>
            </footer>
          </section>
        )}

        {hasData && (
          <>
            <div className="csv-bar">
              <div className={`csv-search${searchColumn >= 0 ? ' scoped' : ''}`} role="search">
                <span className="material-symbols-outlined" aria-hidden>search</span>
                <input
                  ref={searchRef}
                  type="text"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Escape') setQuery('')
                  }}
                  placeholder={searchColumn >= 0 ? `Search ${columnLabel(searchColumn)}` : 'Search rows'}
                  aria-label="Search rows"
                />
                {/* Where the search looks — part of the search, so it lives in the box. */}
                <select
                  className="csv-search-scope"
                  value={searchColumn}
                  onChange={(event) => setSearchColumn(Number(event.target.value))}
                  aria-label="Search in"
                  title="Search every column, or only one"
                >
                  <option value={-1}>in all columns</option>
                  {Array.from({ length: width }, (_, c) => (
                    <option key={c} value={c}>
                      in {columnLabel(c)}
                    </option>
                  ))}
                </select>
                <kbd>/</kbd>
              </div>
              <div className={`csv-groupby${groups ? ' on' : ''}`}>
                <button
                  className={groupPicker ? 'open' : ''}
                  onClick={(event) => {
                    const anchor = event.currentTarget
                    setGroupPicker((open) => (open ? null : anchor))
                  }}
                  aria-haspopup="menu"
                  aria-expanded={groupPicker !== null}
                  title="Fold rows that share a value under one header"
                >
                  <span className="material-symbols-outlined" aria-hidden>category</span>
                  {groups ? (
                    <span>
                      Grouped by <strong>{columnLabel(groupBy)}</strong>
                    </span>
                  ) : (
                    <span>Group</span>
                  )}
                  <span className="material-symbols-outlined csv-groupby-caret" aria-hidden>expand_more</span>
                </button>
                {groups && (
                  <button
                    className="csv-groupby-clear"
                    onClick={() => changeGroupBy(-1)}
                    aria-label="Stop grouping"
                    title="Stop grouping"
                  >
                    <span className="material-symbols-outlined" aria-hidden>close</span>
                  </button>
                )}
              </div>
              {groups && (
                <button
                  onClick={toggleAllGroups}
                  aria-label={allCollapsed ? 'Expand every group' : 'Collapse every group'}
                  title={allCollapsed ? 'Expand every group' : 'Collapse every group'}
                >
                  <span className="material-symbols-outlined" aria-hidden>{allCollapsed ? 'unfold_more' : 'unfold_less'}</span>
                </button>
              )}

              <span className="csv-count">
                {narrowed ? (
                  <>
                    <strong>{order.length.toLocaleString()}</strong> of {bodyCount.toLocaleString()} rows
                  </>
                ) : (
                  <>
                    <strong>{bodyCount.toLocaleString()}</strong> row{bodyCount === 1 ? '' : 's'} ×{' '}
                    {width} col{width === 1 ? '' : 's'}
                  </>
                )}
                {groups && (
                  <>
                    {' '}
                    · <strong>{groups.length.toLocaleString()}</strong> group{groups.length === 1 ? '' : 's'}
                  </>
                )}
              </span>

              <div className="spacer" />

              <select
                value={headerChoice}
                onChange={(event) => setHeaderChoice(event.target.value as 'auto' | 'yes' | 'no')}
                aria-label="Header row"
                title="Whether the first row names the columns"
              >
                <option value="auto">Header: auto ({autoHeader ? 'yes' : 'no'})</option>
                <option value="yes">Header: first row</option>
                <option value="no">Header: none</option>
              </select>
              <select
                value={delimiterChoice}
                onChange={(event) => confirmDiscard('Changing the separator') && setDelimiterChoice(event.target.value)}
                aria-label="Delimiter"
                title="The character that separates fields"
              >
                <option value="auto">Sep: auto ({DELIMITER_LABELS[detection.delimiter]})</option>
                {DELIMITERS.map((value) => (
                  <option key={value} value={value}>
                    Sep: {DELIMITER_LABELS[value]}
                  </option>
                ))}
              </select>
              <button
                className={optionsOpen ? 'on' : ''}
                aria-pressed={optionsOpen}
                onClick={() => setOptionsOpen((open) => !open)}
                aria-label="Parsing options"
                title="Parsing options"
              >
                <span className="material-symbols-outlined" aria-hidden>tune</span>
              </button>

              <select
                value={format}
                onChange={(event) => setFormat(event.target.value as Format)}
                aria-label="Export format"
              >
                {FORMATS.map((value) => (
                  <option key={value} value={value}>
                    {FILE_META[value].label}
                  </option>
                ))}
              </select>
              <button
                onClick={() => void copy(buildOutput(), FILE_META[format].label)}
                aria-label="Copy the rows on screen"
                title="Copy what is on screen — sort order, search and edits included"
              >
                <span className="material-symbols-outlined" aria-hidden>content_copy</span>
              </button>
              <button onClick={download} aria-label="Download the rows on screen" title="Download">
                <span className="material-symbols-outlined" aria-hidden>download</span>
              </button>
            </div>

            {filters.length > 0 && (
              <div className="csv-filters" role="group" aria-label="Column filters">
                <span className="material-symbols-outlined" aria-hidden>filter_alt</span>
                {filters.map((filter) => (
                  <span className="csv-filter" key={filter.column}>
                    <strong>{columnLabel(filter.column)}</strong> {describeFilter(filter)}
                    <button
                      onClick={() => setColumnFilter(filter.column, null)}
                      aria-label={`Remove the filter on ${columnLabel(filter.column)}`}
                      title="Remove this filter"
                    >
                      <span className="material-symbols-outlined" aria-hidden>close</span>
                    </button>
                  </span>
                ))}
                {filters.length > 1 && (
                  <button className="csv-filter-clear" onClick={() => setFilters([])}>
                    Clear all
                  </button>
                )}
              </div>
            )}

            {optionsOpen && (
              <div className="csv-options">
                <label>
                  <span>Quote</span>
                  <select value={quote} onChange={(event) => confirmDiscard('Changing the quote') && setQuote(event.target.value)}>
                    <option value={'"'}>double "</option>
                    <option value={"'"}>single '</option>
                    <option value="">none</option>
                  </select>
                </label>
                <label>
                  <span>Comments</span>
                  <select value={comment} onChange={(event) => confirmDiscard('Changing comment handling') && setComment(event.target.value)}>
                    <option value="">keep every line</option>
                    <option value="#">skip # lines</option>
                    <option value="//">skip // lines</option>
                  </select>
                </label>
                <label className="csv-check">
                  <input
                    type="checkbox"
                    checked={skipEmptyLines}
                    onChange={(event) => confirmDiscard('Changing blank-line handling') && setSkipEmptyLines(event.target.checked)}
                  />
                  <span>Skip blank lines</span>
                </label>
                <label className="csv-check">
                  <input
                    type="checkbox"
                    checked={trim}
                    onChange={(event) => confirmDiscard('Changing trimming') && setTrim(event.target.checked)}
                  />
                  <span>Trim fields</span>
                </label>
                <label className="csv-check">
                  <input type="checkbox" checked={caseSensitive} onChange={(event) => setCaseSensitive(event.target.checked)} />
                  <span>Case-sensitive search</span>
                </label>
                {(format === 'json' || format === 'json-rows') && (
                  <label className="csv-check" title="Write numbers, true/false and blanks as JSON scalars">
                    <input type="checkbox" checked={inferTypes} onChange={(event) => setInferTypes(event.target.checked)} />
                    <span>Infer JSON types</span>
                  </label>
                )}
                <span className="csv-options-note">
                  {origin
                    ? `${origin.name} · ${formatBytes(origin.bytes)} · ${ENCODING_LABELS[origin.encoding]}${origin.fromBom ? ' (BOM)' : ' (detected)'}`
                    : `pasted · ${text.length.toLocaleString()} chars`}
                  {` · parsed in ${parseMs < 1 ? '<1' : Math.round(parseMs)} ms`}
                </span>
              </div>
            )}

            {(parsed.raggedRows > 0 || parsed.issues.some((issue) => issue.kind === 'unterminated-quote') || !detection.found || detection.alternatives.length > 0) && (
              <div className="csv-issues" role="status">
                <span className="material-symbols-outlined" aria-hidden>report</span>
                <div>
                  {!detection.found && (
                    <p>
                      No separator found — nothing split this into more than one column, so it is
                      shown as a single column. Pick one above if you know better.
                    </p>
                  )}
                  {detection.alternatives.length > 0 && (
                    <p>
                      <strong>{DELIMITER_LABELS[detection.delimiter]}</strong> and{' '}
                      {detection.alternatives.map((value) => DELIMITER_LABELS[value]).join(', ')} split
                      this file equally well — check the columns, and switch separator if this is wrong.
                    </p>
                  )}
                  {parsed.issues
                    .filter((issue) => issue.kind === 'unterminated-quote')
                    .slice(0, 1)
                    .map((issue) => (
                      <p key={issue.row}>
                        Row {issue.row + 1}: {issue.detail}.
                      </p>
                    ))}
                  {parsed.raggedRows > 0 && (
                    <p>
                      <strong>{parsed.raggedRows.toLocaleString()}</strong>{' '}
                      {parsed.raggedRows === 1 ? 'row does' : 'rows do'} not have{' '}
                      {rows[0]?.length ?? 0} fields — first at row{' '}
                      {(parsed.issues.find((issue) => issue.kind === 'ragged')?.row ?? 0) + 1}. Their
                      extra columns are still shown, and short rows are padded.
                    </p>
                  )}
                </div>
              </div>
            )}

            <Grid
              rows={rows}
              order={display}
              groups={groups}
              groupColumn={groupBy}
              collapsed={collapsed}
              bodyStart={bodyStart}
              width={width}
              headers={headers}
              types={types}
              widths={widths}
              sort={sort}
              needle={needle}
              caseSensitive={caseSensitive}
              cursor={cursor}
              editable
              onSort={onSort}
              onResize={onResize}
              onAutoFit={onAutoFit}
              onCursor={setCursor}
              onEdit={onEdit}
              onUndo={undoEdit}
              onToggleGroup={onToggleGroup}
              filters={filters}
              onFilter={setColumnFilter}
            />

            <footer className="csv-foot">
              {cursorGroup ? (
                <>
                  <span className="csv-foot-label">{columnLabel(groupBy)}</span>
                  <code className="csv-foot-value">{cursorGroup.value || <em>empty</em>}</code>
                  <span className="csv-foot-meta">
                    {cursorGroup.rows.length.toLocaleString()} row{cursorGroup.rows.length === 1 ? '' : 's'} · Enter to{' '}
                    {collapsed.has(cursorGroup.value) ? 'expand' : 'collapse'}
                  </span>
                </>
              ) : cursor ? (
                <>
                  <span className="csv-foot-label">{cursorLabel}</span>
                  <code className="csv-foot-value">{cursorValue || <em>empty</em>}</code>
                  <span className="csv-foot-meta">
                    {types[cursor.column]} · {cursorValue.length} chars
                  </span>
                  <button onClick={() => void copy(cursorValue, 'Cell')} disabled={!cursorValue}>
                    Copy cell
                  </button>
                </>
              ) : (
                <span className="csv-foot-label">
                  Click a cell to inspect it · double-click to edit · filter from a column's header
                </span>
              )}
              <div className="spacer" />
              {edits.length > 0 && (
                <>
                  <span className="csv-foot-edits">{edits.length} edit{edits.length === 1 ? '' : 's'}</span>
                  <button onClick={undoEdit} title="Undo the last cell edit (⌘Z or Ctrl+Z in the grid)">Undo edit</button>
                </>
              )}
              {parsing && <span className="csv-foot-meta">parsing…</span>}
              {filtered && <span className="csv-foot-meta">export follows this view</span>}
            </footer>
          </>
        )}
      </main>

      {groupPicker && hasData && (
        <GroupPicker
          anchor={groupPicker}
          rows={rows}
          bodyStart={bodyStart}
          width={width}
          types={types}
          label={columnLabel}
          current={groupBy}
          onPick={changeGroupBy}
          onClose={closeGroupPicker}
        />
      )}
      {dragging && <div className="csv-dropveil">Drop a CSV, TSV or text file</div>}
      <Toast message={toast} />
    </div>
  )
}
