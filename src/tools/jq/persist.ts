import { defaultOptions, type Indent, type JqOptions, type NamedArg, type OutputMode, type PositionalArg } from './types'
import { DEFAULT_EXAMPLE, examples } from './examples'

export interface AppState {
  filter: string
  input: string
  options: JqOptions
  autoRun: boolean
}

/** `inputLost`: only the filter and options fitted in storage. */
export interface SavedState extends AppState {
  inputLost?: boolean
}

const STORAGE_KEY = 'jqplay.state.v1'
/** The user's sessions that something else replaced, latest last. */
const SET_ASIDE_KEY = 'jqplay.set-aside.v1'
export const MAX_KEPT = 10

function b64urlFromBytes(bytes: Uint8Array): string {
  let bin = ''
  const CHUNK = 0x8000
  for (let i = 0; i < bytes.length; i += CHUNK) {
    bin += String.fromCharCode(...bytes.subarray(i, i + CHUNK))
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function bytesFromB64url(s: string): Uint8Array {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/')
  const bin = atob(b64)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return bytes
}

async function gzip(text: string): Promise<Uint8Array> {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

async function gunzip(bytes: Uint8Array): Promise<string> {
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip'))
  return new Response(stream).text()
}

/** The values the settings panel offers; anything else came from a hand-edited link. */
export const TIMEOUT_CHOICES: readonly number[] = [5, 15, 60]
const OUTPUT_MODES: readonly OutputMode[] = ['json', 'raw', 'join']
const INDENTS: readonly Indent[] = [2, 4, 8, 'tab']

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

function namedArgs(value: unknown): NamedArg[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((a): NamedArg[] =>
    isRecord(a) && (a.kind === 'arg' || a.kind === 'argjson') && typeof a.name === 'string' && typeof a.value === 'string'
      ? [{ kind: a.kind, name: a.name, value: a.value }]
      : [],
  )
}

function positionalArgs(value: unknown): PositionalArg[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((a): PositionalArg[] =>
    isRecord(a) && (a.kind === 'string' || a.kind === 'json') && typeof a.value === 'string'
      ? [{ kind: a.kind, value: a.value }]
      : [],
  )
}

/**
 * Options from a share link or localStorage, field by field: only known keys,
 * each checked against its default's type and the values the UI offers. A
 * link is someone else's JSON — `namedArgs: null` would crash every render
 * and `timeoutSec: 0` would kill every run while the select still said 15 s.
 */
export function sanitizeOptions(raw: unknown): JqOptions {
  const o = isRecord(raw) ? raw : {}
  const bool = (key: keyof JqOptions) => (typeof o[key] === 'boolean' ? (o[key] as boolean) : (defaultOptions[key] as boolean))
  return {
    nullInput: bool('nullInput'),
    rawInput: bool('rawInput'),
    slurp: bool('slurp'),
    seq: bool('seq'),
    stream: bool('stream'),
    outputMode: OUTPUT_MODES.includes(o.outputMode as OutputMode) ? (o.outputMode as OutputMode) : defaultOptions.outputMode,
    compact: bool('compact'),
    indent: INDENTS.includes(o.indent as Indent) ? (o.indent as Indent) : defaultOptions.indent,
    sortKeys: bool('sortKeys'),
    asciiOutput: bool('asciiOutput'),
    exitStatus: bool('exitStatus'),
    timeoutSec: TIMEOUT_CHOICES.includes(o.timeoutSec as number) ? (o.timeoutSec as number) : defaultOptions.timeoutSec,
    namedArgs: namedArgs(o.namedArgs),
    positionalArgs: positionalArgs(o.positionalArgs),
    extraFlags: typeof o.extraFlags === 'string' ? o.extraFlags : defaultOptions.extraFlags,
  }
}

export function normalize(raw: Partial<AppState> | null | undefined): AppState | null {
  if (!isRecord(raw) || typeof raw.filter !== 'string' || typeof raw.input !== 'string') return null
  return {
    filter: raw.filter,
    input: raw.input,
    options: sanitizeOptions(raw.options),
    autoRun: raw.autoRun !== false,
  }
}

/** Gzipped base64url payload for a share link (the part after `#z=`). */
export async function encodeSharePayload(state: AppState): Promise<string> {
  return b64urlFromBytes(await gzip(JSON.stringify(state)))
}

/** Decode a share fragment: `#z=` (gzipped, current) or `#s=` (legacy plain). */
export async function decodeShareHash(hash: string): Promise<AppState | null> {
  try {
    const z = hash.match(/^#z=(.+)$/)
    if (z) return normalize(JSON.parse(await gunzip(bytesFromB64url(z[1]))))
    const s = hash.match(/^#s=(.+)$/)
    if (s) return normalize(JSON.parse(new TextDecoder().decode(bytesFromB64url(s[1]))))
  } catch {
    // malformed/corrupt fragment
  }
  return null
}

export async function encodeShareUrl(state: AppState): Promise<string> {
  return `${location.origin}${location.pathname}#z=${await encodeSharePayload(state)}`
}

export function sameState(a: AppState, b: AppState): boolean {
  return (
    a.filter === b.filter &&
    a.input === b.input &&
    a.autoRun === b.autoRun &&
    JSON.stringify(a.options) === JSON.stringify(b.options)
  )
}

/** Whether `a` has nothing `b` lacks: the same session, or the same one without its input (cleared, or too large to save). */
export function addsNothing(a: AppState, b: AppState): boolean {
  return sameState(a, b) || sameState(a, { ...b, input: '' })
}

/** `list` with `state` as its latest, unless another entry already covers it. */
export function keep(list: AppState[], state: AppState): AppState[] {
  if (list.some((s) => !sameState(state, s) && addsNothing(state, s))) return list
  return [...list.filter((s) => !addsNothing(s, state)), state].slice(-MAX_KEPT)
}

/** False for an untouched example (the sample is one), an example with its input cleared, and an empty session. */
export function holdsWork({ filter, input, options }: AppState): boolean {
  if (!input.trim()) return filter.trim() !== '' && !examples.some((ex) => ex.filter === filter)
  return !examples.some(
    (ex) =>
      ex.filter === filter &&
      ex.input === input &&
      JSON.stringify({ ...defaultOptions, ...ex.options }) === JSON.stringify(options),
  )
}

function readJson(key: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null')
  } catch {
    return null
  }
}

export function loadSaved(): SavedState | null {
  const raw = readJson(STORAGE_KEY)
  const st = normalize(raw as Partial<AppState> | null)
  return st && (raw as SavedState).inputLost === true ? { ...st, inputLost: true } : st
}

/** The previous session, or the sample (share links are decoded async in useSession). */
export function loadInitialState(): SavedState {
  return (
    loadSaved() ?? {
      filter: DEFAULT_EXAMPLE.filter,
      input: DEFAULT_EXAMPLE.input,
      options: { ...defaultOptions, ...(DEFAULT_EXAMPLE.options ?? {}) },
      autoRun: true,
    }
  )
}

export type SaveResult = 'saved' | 'without-input' | 'failed'

/**
 * A session too big for storage is saved without its input: leaving the
 * previous one there would bring it back on reload as if it were current.
 * Sessions set aside give way first, the latest last of all: useSession still
 * has them in memory, while this may be the only copy of what is on screen.
 */
export function saveState(state: SavedState): SaveResult {
  const json = JSON.stringify(state)
  try {
    localStorage.setItem(STORAGE_KEY, json)
    return 'saved'
  } catch {
    // too large, or storage full or unavailable
  }
  const aside = loadSetAside()
  for (const left of [1, 0]) {
    if (aside.length <= left) continue
    try {
      if (left) localStorage.setItem(SET_ASIDE_KEY, JSON.stringify(aside.slice(-left)))
      else localStorage.removeItem(SET_ASIDE_KEY)
      localStorage.setItem(STORAGE_KEY, json)
      return 'saved'
    } catch {
      writeSetAside(aside) // that was not enough, so keep them
    }
  }
  try {
    localStorage.removeItem(STORAGE_KEY)
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...state, input: '', inputLost: true }))
    return 'without-input'
  } catch {
    return 'failed'
  }
}

export function loadSetAside(): AppState[] {
  const raw = readJson(SET_ASIDE_KEY)
  return Array.isArray(raw) ? raw.flatMap((entry) => normalize(entry) ?? []) : []
}

/** Older ones go only when there is no room. */
function writeSetAside(list: AppState[]) {
  for (let from = 0; from < list.length; from++) {
    try {
      return localStorage.setItem(SET_ASIDE_KEY, JSON.stringify(list.slice(from)))
    } catch {
      // no room: try without the oldest — useSession still has them all in memory
    }
  }
}

/** Change the sessions set aside: `out` is on screen again, `add` no longer is. */
export function updateSetAside({ out, add }: { out?: AppState; add?: AppState }) {
  const rest = loadSetAside().filter((s) => !(out && addsNothing(s, out)))
  const next = add ? keep(rest, add) : rest
  try {
    if (!next.length) return localStorage.removeItem(SET_ASIDE_KEY)
  } catch {
    return // storage unavailable
  }
  writeSetAside(next)
}

/** Put the saved session out of the way of what replaces it. Moved, not copied: two copies may not fit. */
export function setAsideSaved(): SavedState | null {
  const saved = loadSaved()
  if (!saved || !holdsWork(saved)) return null
  try {
    localStorage.removeItem(STORAGE_KEY)
  } catch {
    return saved
  }
  updateSetAside({ add: saved })
  return saved
}
