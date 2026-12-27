/**
 * Does this text hold a secret in a format that can't be mistaken: a private
 * key, an OTP link, a JWT, an Authorization credential, a Wi-Fi password, a
 * login in a URL, or a value assigned to a name such as password, token or
 * api_key? useDraft drops such input when the visitor leaves the tool.
 *
 * It can't know a password in prose or a bare random string. Every pattern is
 * linear: no unbounded run may start again inside itself, because the text can
 * be megabytes long.
 */

const PATTERNS = [
  /-{4} ?BEGIN [A-Z0-9 ]{0,40}PRIVATE KEY|PuTTY-User-Key-File-\d/,
  // the same PEM header in Base64, as in a kubeconfig or a Kubernetes Secret
  /LS0tLS1CRUdJTiB(?:QUklW|[SE]U0EgUFJJ|FQyBQUkl|PUEVO|FTkNS)/,
  /otpauth(?:-migration)?:/i,
  /(?:^|[^\w-])eyJ[\w-]{5,}\.(?:eyJ[\w-]+\.|[\w-]*\.[\w-]+\.[\w-]+\.[\w-]+)/,
  /authorization["'\\]{0,4}[ \t]{0,20}[:=][ \t]{0,20}["'\\]{0,4}(?:bearer|basic|token|apikey)[ \t]{1,20}[\w+/=~.-]{4}/i,
  /\bbearer[ \t]{1,20}(?:(?=[\w+/~.-]{0,200}\d)[\w+/~.-]{12}|[\w+/~.-]{20})/i,
  /WIFI:(?:[^\n]{0,300}[^\n\\])?;[ \t]{0,9}P:[^;\s]|WIFI:[ \t]{0,9}P:[^;\s]/i,
  /:\/\/(?:[^\s/?#@:"'<>]{0,200}:[^\s/?#@"'<>]{1,500}|[\w-]{20,200})@/,
]
/** Short and specific enough not to turn up in random bytes. */
const IN_BINARY = PATTERNS.slice(0, 4)

/** A name such as password, DB_PASSWORD or refresh_token, what assigns to it, an opening quote and the rest of the line. */
const ASSIGNED = /(?:passw(?:or)?d|passphrase|pwd|secret(?:[_-]?(?:access[_-]?)?key)?|token|(?:api|private|preshared)[_-]?key)(["'\\]{0,4})([ \t]{0,20})(=>|:=|=|:)([ \t]{0,20}(?:\r?\n[ \t]{0,40})?)(?:\\{0,3}(["']))?(?=([^\r\n]{0,200}))/gi
/** Not a value: a type, a mask, or the field's own label. */
const STAND_IN = /^(?:null|true|false|none|undefined|string|str|text|varchar|number|int|integer|bool|boolean|any|unknown|read|write|password|passwd|token|secret|\*+|x{4,}|[•█]+)$/i
/** The start of a template, a placeholder, a regular expression or a comment. */
const TEMPLATE = /^(?:[<[(|>={]|\$[{(]|%\(|\.[*+]|\\[\w.]|#|\/\/|&\w*=)/
/** The rest of a line of code: a call, a member, a type, or a variable that punctuation follows. */
const CODE = /^(?:(?:await|new)\s|[A-Za-z_$][\w$.?]*\((?!\d+\)$)|[A-Za-z_$][\w$]*\[|[A-Za-z_$][\w$]*(?:\??\.[A-Za-z_$][\w$]*)+(?:[;,)\s]|$)|[A-Za-z_$]+[;,)}>.?]|(?:[A-Z][a-z]+)+$)/

/** A value assigned to a secret's name; code that only handles one is common in a diff and doesn't count. */
function hasAssigned(text: string): boolean {
  for (const match of text.matchAll(ASSIGNED)) {
    const [whole, nameQuote, space, sign, gap, quote, rest] = match
    const before = text.slice(Math.max(0, match.index - 100), match.index)
    // next_page_token pages a list; "Unexpected token: 'x'" is a parser's message
    if (/(?:unexpected |page_?|next_?|sync_?)$/i.test(before) && /^token/i.test(whole)) continue
    if (/["']/.test(nameQuote) && !/["'\\][\w.-]*$/.test(before)) continue // the end of a sentence in quotes, not a name
    if (quote) {
      const value = rest.split(quote)[0].replace(/\\+$/, '')
      if (/[^\W_]/.test(value) && !STAND_IN.test(value) && !/^(?:\$[{(]|\{[{%]|%\(|<)/.test(value) && (nameQuote || !gap.includes('\n'))) return true
      continue
    }
    if (sign === ':' && /^[|>][+-]?\d?[ \t]*$/.test(rest)) { // a YAML block
      if (/^[^\n]*\n[ \t]+[^\s<{$]/.test(text.slice(match.index + whole.length, match.index + whole.length + 300))) return true
      continue
    }
    if (sign.length > 1 || gap.includes('\n') || !rest.trim()) continue
    const tight = !space && !gap
    if (sign === '=' && tight && /[?&#][\w.-]*$/.test(before)) { // a link's parameter
      const value = /^[^\s&"'<>]*/.exec(rest)![0]
      if (value && !STAND_IN.test(value) && !TEMPLATE.test(value)) return true
      continue
    }
    const line = before.slice(before.lastIndexOf('\n') + 1)
    const word = /^\S*/.exec(rest)![0]
    if (TEMPLATE.test(rest) || STAND_IN.test(/^[^\s;,|)}]*/.exec(rest)![0]) || CODE.test(rest.trimEnd())) continue
    if (sign === ':' && /^[A-Za-z]+[ \t]+[^\s#]/.test(rest)) continue // "Password: ask the desk"
    const starts = (before.includes('\n') || match.index <= 100) && /^[ \t>+-]*(?:(?:export|set|env)[ \t]+)?["']?[\w.-]*$/i.test(line)
    if (starts || (tight && /(?:^|\s)--?[\w-]*$/.test(line))) { // .env, YAML, INI, or an option
      // PWD=/home/me is the shell's working directory; "token = next" is code
      if (/^pwd=\//i.test(whole + rest) && !/[\w]$/.test(line.replace(/OLD$/, ''))) continue
      if (/[^\s"',;&]/.test(word) && (sign === ':' || tight || /[^A-Za-z_$]/.test(word))) return true
    } else if (!space && /^(?=[^\s"',;&(){}[\]<>|\\]*\d)[^\s"',;&(){}[\]<>|\\]{6}/.test(rest)) return true // inside a line, only what looks made up
  }
  return false
}

/** Base64 of `user:password`; plain words after "Basic" don't decode to text with a colon. */
function hasBasicLogin(text: string): boolean {
  for (const [, encoded] of text.matchAll(/\bbasic[ \t]{1,20}([a-z0-9+/]{6,400}={0,2})(?![\w+/=])/gi)) {
    try {
      if (/^[\x20-\x7e\xa0-\xff]*:[\x20-\x7e\xa0-\xff]*$/.test(atob(encoded))) return true
    } catch { /* not Base64 */ }
  }
  return false
}

export function holdsSecret(text: string): boolean {
  const found = (text: string) => PATTERNS.some((pattern) => pattern.test(text)) || hasBasicLogin(text) || hasAssigned(text)
  if (found(text)) return true
  // A secret can sit inside a link's parameter: ?text=otpauth%3A%2F%2F…
  return /%[2-7][0-9a-f]/i.test(text) && found(text.replace(/%([2-7][0-9a-f])/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16))))
}

/** A file larger than this is not searched: leaving the tool must not stall. */
export const MAX_SEARCHED_BYTES = 64 * 1024 * 1024

/** The same for a draft: text, file bytes, or an object holding either. */
export function carriesSecret(value: unknown): boolean {
  if (typeof value === 'string') return holdsSecret(value)
  if (value instanceof Uint8Array) {
    if (value.length > MAX_SEARCHED_BYTES) return false
    const encoding = value[0] === 0xff && value[1] === 0xfe ? 'utf-16le' : value[0] === 0xfe && value[1] === 0xff ? 'utf-16be' : 'latin1'
    const text = new TextDecoder(encoding).decode(value)
    // A zip or a photo: "pwd=" turns up by chance in megabytes of random bytes.
    if (encoding === 'latin1' && value.subarray(0, 8192).includes(0)) return IN_BINARY.some((pattern) => pattern.test(text))
    return holdsSecret(text)
  }
  if (Array.isArray(value)) return value.some(carriesSecret)
  if (value && Object.getPrototypeOf(value) === Object.prototype) return Object.values(value).some(carriesSecret)
  return false
}
