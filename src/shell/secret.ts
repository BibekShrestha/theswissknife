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

/** Named like a secret, whatever comes before it (DB_PASSWORD, refresh_token). */
const NAME = String.raw`(?:passw(?:or)?d|passphrase|pwd|secret(?:[_-]?(?:access[_-]?)?key)?|token|(?:api|private|preshared)[_-]?key)`
/** Stand-ins for a value: types, masks and templates. */
const STAND_IN = String.raw`(?:null|true|false|none|undefined|string|str|text|varchar|number|int|integer|bool|boolean|any|unknown)(?![\w!@#$%^*-])|\*{3}|x{4}|[•█<]|\$[{(]|\{[{%]|%\(`
/** Code and regular expressions that compute or describe one. */
const CODE = String.raw`[\w$.]{1,80}\([^)\n]{0,200}\)|(?:await|new)[ \t]+\w|(?:this|self|req|request|process|props|state|params|args|opts|options|config|env|os)\??\.\w|\(\??[\\[.:=!<]|\.[*+]|#[ \t]|\/\/[ \t]`

const PATTERNS = [
  /-{4} ?BEGIN [A-Z0-9 ]{0,40}PRIVATE KEY|PuTTY-User-Key-File-\d/,
  // the same PEM header in Base64, as in a kubeconfig or a Kubernetes Secret
  /LS0tLS1CRUdJTiB(?:QUklW|[SE]U0EgUFJJ|FQyBQUkl|PUEVO|FTkNS)/,
  /otpauth(?:-migration)?:/i,
  /(?:^|[^\w-])eyJ[\w-]{5,}\.(?:eyJ[\w-]+\.|[\w-]*\.[\w-]+\.[\w-]+\.[\w-]+)/,
  /authorization["'\\]{0,4}[ \t]{0,20}[:=][ \t]{0,20}["'\\]{0,4}(?:bearer|basic|token|apikey)[ \t]{1,20}[\w+/=~.-]{4}/i,
  /\bbearer[ \t]{1,20}(?=[\w+/~.-]{0,200}\d)[\w+/~.-]{12}/i,
  /WIFI:(?:[^\n]{0,300}[^\n\\])?;[ \t]{0,9}P:[^;\s]|WIFI:[ \t]{0,9}P:[^;\s]/i,
  /:\/\/(?:[^\s/?#@:"'<>]{0,200}:[^\s/?#@"'<>]{1,500}|[\w-]{20,200})@/,
  new RegExp(String.raw`${NAME}["'\\]{0,4}[ \t]{0,20}(?:=>|:=|=|:)[ \t]{0,20}(?:\\{0,3}["'](?!${STAND_IN})[^"'\\\s]|(?!${STAND_IN}|${CODE})[^\s"'\\,;&=)\]}>|<{[])`, 'i'),
]
/** `PWD=/home/me` is the shell's working directory. */
const WORKING_DIR = /\b(?:OLD)?PWD=["']?\//g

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
  // A secret can sit inside a link's parameter: ?text=otpauth%3A%2F%2F…
  const plain = /%[2-7][0-9a-f]/i.test(text) ? text.replace(/%([2-7][0-9a-f])/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16))) : text
  const checked = plain.includes('PWD=') ? plain.replace(WORKING_DIR, '/') : plain
  return PATTERNS.some((pattern) => pattern.test(checked)) || hasBasicLogin(checked)
}

/** A file larger than this is not searched: leaving the tool must not stall. */
export const MAX_SEARCHED_BYTES = 64 * 1024 * 1024

/** The same for a draft: text, file bytes, or an object holding either. */
export function carriesSecret(value: unknown): boolean {
  if (typeof value === 'string') return holdsSecret(value)
  if (value instanceof Uint8Array) {
    if (value.length > MAX_SEARCHED_BYTES) return false
    const encoding = value[0] === 0xff && value[1] === 0xfe ? 'utf-16le' : value[0] === 0xfe && value[1] === 0xff ? 'utf-16be' : 'latin1'
    return holdsSecret(new TextDecoder(encoding).decode(value))
  }
  if (Array.isArray(value)) return value.some(carriesSecret)
  if (value && Object.getPrototypeOf(value) === Object.prototype) return Object.values(value).some(carriesSecret)
  return false
}
