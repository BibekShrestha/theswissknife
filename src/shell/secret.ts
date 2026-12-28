/**
 * Does this text hold a secret in a format that can hardly be anything else?
 * useDraft drops such input when the visitor leaves the tool, without a word,
 * so a wrong yes loses their work: a rule belongs here only if ordinary code,
 * docs and translations don't trip it. `password: x` in general does not
 * qualify: the value must mix letters and digits, so a letters-only one is missed.
 *
 * Every pattern is linear: no unbounded run may start again inside itself,
 * because the text can be megabytes long.
 */

const NAME = 'password|passwd|passphrase|pwd|secret|token|(?:api|private|preshared|access)[_-]?key'
/** `${PASSWORD}`, `$1`, `%s`, `{{ token }}`, `<your password>`: filled in elsewhere. */
const TEMPLATE = String.raw`[$%{<]|\*{3}|x{4}|YOUR|your|CHANGE`
const PLAIN = String.raw`[^\s"',;\\(){}\[\]<>|]`
/** Six characters or more, letters and digits both, and no call: `hunter22`, not `required`, `u32`, `user.token` or `sha256(x)`. */
const MADE_UP = String.raw`(?!${TEMPLATE}|[#/]|u?int\d|float\d|[\w$.]{1,80}[(\[])(?=${PLAIN}{0,100}\d)(?=${PLAIN}{0,100}[a-z])${PLAIN}{6}`

const PATTERNS = [
  /-{4} ?BEGIN [A-Z0-9 ]{0,40}PRIVATE KEY|PuTTY-User-Key-File-\d/,
  // the same PEM header in Base64, as in a kubeconfig or a Kubernetes Secret
  /LS0tLS1CRUdJTiB(?:QUklW|[SE]U0EgUFJJ|FQyBQUkl|PUEVO|FTkNS)/,
  /otpauth(?:-migration)?:\/\/\w/i,
  /(?:^|[^\w-])eyJ[\w-]{5,}\.(?:eyJ[\w-]+\.|[\w-]*\.[\w-]+\.[\w-]+\.[\w-]+)/,
  /\bbearer[ \t]{1,20}(?=[\w+/~.-]{0,200}\d)[\w+/~.-]{12}/i,
  /WIFI:(?:[^\n]{0,300}[^\n\\])?;[ \t]{0,9}P:[^;\s]|WIFI:[ \t]{0,9}P:[^;\s]/i,
  // a login in a URL, also with JSON's escaped slashes; not one put together from variables
  /:\\?\/\\?\/(?:[^\s/?#@:"'<>\\]{0,200}:(?!(?:password|passwd|pass|pwd|secret|token)@|[$%]\{?\w{1,80}\}?@|[$%]?\(|\{)[^\s/?#@"'<>\\]{1,500}|(?=[\w-]{0,200}\d)[\w-]{20,200})@/i,
  // .env and shell: a name in capitals, no spaces, any value that is not a template
  new RegExp(String.raw`(?:^|[\s"'])(?:[A-Z0-9]{1,40}_){0,8}(?:PASSWORD|PASSWD|PASSPHRASE|PASS|SECRET|TOKEN|API_?KEY|(?:SECRET|PRIVATE|ACCESS)_KEY)(?:_[A-Z0-9]{1,40}){0,4}\d?=["']?(?!${TEMPLATE}|\d{1,8}(?!\w)|(?:true|false|null|none|string)\b)[^\s"'&|;()\\=]{4}`),
  // JSON, YAML, INI, code, options and links: "db_password": "…", accessToken: …, --password=…, ?pwd=…, 'password' => '…'
  new RegExp(String.raw`(?<!page[_-]?|unexpected )(?:${NAME})\\?["']?\]?[ \t]{0,20}(?:=>|:=|=|:(?!=))(?:\s{0,40}\\?["']|[ \t\u00a0]{0,20}|[ \t]{0,20}[|>][+-]?\d?[ \t]{0,20}\r?\n[ \t]{1,40})${MADE_UP}`, 'i'),
  // keys whose issuer gave them a prefix: GitHub, GitLab, AWS, Slack, Google, npm, SendGrid, Vault, OpenAI and others
  /(?<![\w-])(?:gh[opsur]_\w{30}|github_pat_\w{20}|glpat-[\w-]{20}|A[KS]IA[A-Z0-9]{16}|xox[abeprs]-[\w-]{10}|AIza[\w-]{35}|npm_\w{30}|SG\.[\w-]{16,40}\.|hvs\.\w{20}|sk[-_](?=[\w-]{0,60}\d)[\w-]{20})/,
]
/** Short and specific enough not to turn up in random bytes. */
const IN_BINARY = PATTERNS.slice(0, 4)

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
  const found = (text: string) => PATTERNS.some((pattern) => pattern.test(text)) || hasBasicLogin(text)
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
