# The Swiss Knife

Multi-tool developer site (theswissknife.com): a landing page plus dedicated,
fully client-side tools under path routes (`/jq`, `/jwt`, …). Vite + React 19 +
TypeScript, deployed to GitHub Pages by `.github/workflows/deploy.yml`
(tests gate every deploy; `ci.yml` runs the same checks on PRs).

This file is the single source of truth for agents. `CLAUDE.md` only imports
it — edit here.

## Architecture — read this before changing anything

```
src/
  main.tsx          bootstrap
  sw.ts             service worker — self-contained, emitted as /sw.js
  shell/            router, registry, landing, sidebar, palette, theme — SMALL and STABLE
  tools/<slug>/     ONE FOLDER PER TOOL — everything the tool needs
scripts/            build-time helpers (bundle check, sw precache, SEO metadata, icons)
```

**A tool is one folder plus one registry line** (plus its tagline and a README
row). To add one:

1. Create `src/tools/<slug>/index.tsx` default-exporting the tool component.
   Put ALL of its code there: components, helpers, workers, styles
   (`import './<slug>.css'`), tests (`*.test.ts`).
2. Add one entry to `src/shell/registry.ts` (`slug`, `name`, `mark`,
   `category`, and a `load: () => import(...)` thunk). That dynamic import is
   what makes the tool a lazy chunk. `category` must be one of the ids in
   `categories` in `src/shell/Landing.tsx`.
3. Add its one-line tagline to `taglines` and its search words to `keywords`
   in `src/shell/tool-copy.ts`, keyed by slug, and an everyday query or two to
   `src/shell/search-queries.test.tsx`. Keywords are what people type that the
   name doesn't say, only for things the tool really does, most important
   first; a listed phrase ("json to csv") lifts the tool for that query. A job
   the tool doesn't do but has all the words for goes in `notOffered` there. Both
   are kept out of the registry because the registry ships in the entry chunk;
   the search loads them lazily.
4. Add a row to the tool table in `README.md` — `| <name> | [/<slug>](https://theswissknife.com/<slug>) | … |`,
   with `<name>` exactly as in the registry.

Everything else derives from the registry: landing page, sidebar, ⌘K palette,
sitemap, landing JSON-LD and meta description (`scripts/tool-meta.ts`), each
tool's own page `dist/<slug>.html` (its title, tagline as description,
canonical `https://theswissknife.com/<slug>` matching the sitemap, JSON-LD —
GitHub Pages serves it for `/<slug>` with a 200; unknown paths still get
`404.html`), and the build's lazy-chunk check. `check-bundle.mjs` fails if a
tool page is missing, its canonical isn't in the sitemap, or its inline
script differs from `index.html`'s (the CSP hash). `src/shell/main-pages.test.ts` fails if a tool is
missing from any of them, including the README table.

## Hard rules

- **Never import from another tool's folder.** Tools may import ONLY from
  their own folder and these `src/shell/` modules:
  - `router.ts`: `Link`/`navigate`/`usePath`
  - `theme.ts`: `useTheme`
  - `ToolHeader.tsx`: the shared toolbar (menu, brand, ⌘K search, GitHub,
    theme toggle). Pass `brand` (rendered as the page's `<h1>`, so a tool's
    own titles start at `<h2>`), optional `localLabel` (the badge), optional
    `beforeSwitcher` (mode tabs only) and `children` (action buttons after the
    spacer). It is one 52 px row at every width: from 1300 px down there is
    no badge and search is an icon; from 960 px down the sidebar is a drawer
    that holds home, GitHub and the theme toggle, and the mode tabs get a
    second row to themselves. Actions must fit beside the brand at 375 px
    (icon only there, with an `aria-label` or `title`), and tool CSS never
    styles `.shell-*` or a bare `button` under the tool's root
    (`toolbar-css.test.ts`).
  - `useToast.ts`: `{ toast, showToast, dismissToast }` — 4 s toast state.
    `showToast(message, { label, run })` adds a button and stays 8 s. Used by
    keyboard, it hands the focus back to where it was, else to the first
    editable field in `#main-content`, unless `run` moved it.
  - `Toast.tsx`: render the state as `<Toast message={toast} />`, always
    mounted — a live region created together with its text often goes
    unannounced.
  - `useCopy.ts`: `useCopy(showToast)` — clipboard helper with toast feedback.
  - `useDraft.ts`: `useDraft(key, initial, incoming?)` — `useState` that
    survives a visit to another tool; memory only, gone on reload. `incoming`
    (a share link, a hand-off) wins; as a function it changes only what a link
    carries. Key it `<slug>.<name>`; never for a field made for a secret, and a
    value that turns out to hold one is dropped (below). Tests that mount a
    tool more than once call `clearDrafts()`.
    `useFragment(slug, isLink, onLink)` — for drafts that are also the URL
    fragment: a new link wins, an entry reached by Back or Forward
    (`history.state.shown`) never replaces newer edits. A link leaves
    alone what it doesn't carry, such as another tab or mode.
    `show(fragment, omitted?)` also takes what had no room in the fragment.
    Hold such a tool to `src/shell/links.test.tsx`.
  - `secret.ts`: `holdsSecret(text)` — does it contain a recognisable secret?
    `useDraft` already asks for every draft; call it only to keep part of a
    form (QR).
  - `shortName.ts`: `shortName(fileName)` — for a file name in a toast: at most
    32 characters, the middle cut.
  - `handoff.ts`: `sendTo(slug, { name, text?, bytes?, type? })` hands one
    payload to another tool and navigates there; that tool calls
    `takeHandoff(slug)` on mount (single use, memory only — never the URL or
    storage, since it is the user's data; dropped on any route change away
    from the target and after 30 s).

  Everything else in `shell/` (App, Landing, Knife, ToolSidebar, CommandPalette,
  palette, search, useToolSearch, sidebar, SiteControls, BladeMark, ErrorBoundary,
  pwa, tool-copy) is
  shell-internal; App
  already wraps every tool in `ErrorBoundary` and `Suspense`.
- **Keep the shell tiny.** Shared additions must be generic UI patterns (toast,
  toolbar, copy) — never tool-specific logic. Anything with a tool's flavour
  (JSON colorizer, drop zones, share-link codecs) is intentionally duplicated
  per tool so each folder stays self-contained and an agent can work on one
  tool with small context.
- **Everything runs client-side.** No network calls with user data, ever —
  the site's promise is "nothing you paste leaves your machine". (`fetch` of a
  local `blob:`/`data:` URL is fine.)
- **The same job works the same way in every tool:**
  - *Samples.* Pasting into an untouched sample replaces it; select it in
    `onPaste` and let the browser paste, so ⌘Z still works. Don't select on
    focus. A sample that was only swapped is still untouched. Tools made of
    several number fields start empty, with placeholders.
  - *Sample and Clear* sit in the input panel's header, not the toolbar:
    "Sample" as a word, Clear as a close icon with that name. Both, when they
    replace something the user made, show a toast with Undo that restores
    everything they changed; editing the input dismisses it, so Undo never
    overwrites newer work. Clear moves the focus to the emptied field: its own
    button is disabled by then. Where an open file hides that field, clear in
    `flushSync` first.
  - *Leaving a tool* keeps its input (`useDraft`) in memory until reload. Not
    kept:
    - what fields and tools made for secrets hold: OTP, JWT, cURL commands, the
      text being redacted, the HMAC key, a QR code's Wi-Fi password, and any
      SSL text that is not all public. These use plain `useState`.
    - a draft in which `src/shell/secret.ts` recognises a secret, or whose
      `also` form (Codec's decoded text, Binary's bytes) holds one. It knows
      formats, not meaning: private keys, OTP links, JWTs, Bearer and Basic
      credentials, Wi-Fi passwords, logins in URLs, keys with their issuer's
      prefix (GitHub, AWS, Slack…), `DB_PASSWORD=…` lines in capitals, and a
      value of six or more characters with both letters and digits assigned to
      a name like password, token, secret or api_key. Everything else is
      kept, `password: letters` too: a wrong match silently loses the
      visitor's work, so a new rule must not trip over code, docs or
      translations (`secret.test.ts`). A password in prose or a
      bare random string is kept, and so is a file over 64 MiB, unsearched.
      Every `useDraft` value is searched on leaving, with nothing to switch
      on; a match drops all drafts under the same `<slug>.`, so neither an
      older input nor settings for the lost one come back.

    CSV, SQLite, Markdown and jq keep the open document whatever it holds
    (CSV and SQLite in memory, Markdown and jq in this browser's storage):
    losing an open file or a long document to a false match is worse. Don't
    promise more than this in UI copy.
  - *Results* show only for the input that made them.
  - *Errors* go directly under the field: `role="alert"`, `aria-invalid`,
    `aria-describedby`.
  - *Files.* `folder_open` with "Open file" in the input header, and the whole
    input panel accepts a drop.
  - *Copy.* The main output's Copy and Download carry text, per-row copies are
    icons, and a link to the current state is "Copy link".
  - *Phones.* Input, answer, options, help, in that order; fields 16px
    (theme.css does this; `--field-fs` for larger), targets at least 40px.
  - *Number fields* keep what is typed and apply limits on blur or Enter.
  Older tools don't all do this yet; follow it when you touch one, and add a
  tool with a sample to `src/shell/sample-clear.test.tsx`.
- **Say only what the tool does.** Taglines, README rows and UI copy must match
  shipped behaviour — don't advertise an engine, mode or guard that isn't
  wired up.
- **Tools must stay lazy.** Nothing outside `shell/` may be imported by
  `main.tsx`/landing. `npm run build` ends with `scripts/check-bundle.mjs`:
  the entry chunk plus its static imports is ~75.1 KiB gz (react + shell +
  registry) against a budget of 73.1 KiB + 0.08 KiB per tool, so registry
  lines alone never trip it. Adding a tool should move it by ~0.05 KiB (its
  registry line; taglines and keywords load lazily); a jump of kilobytes means the tool
  leaked into the eager graph.
- **Sub-tools within a tool must also be lazy** when there are many (PDF
  Buddy's 15 sub-tools are each a `lazy()` chunk), and so must heavy optional
  paths (image's GIF encoder, pdf.js).
- **Untrusted work goes in a worker with a deadline** when it can hang: jq runs
  in workers that are reloaded after a crash; regex runs in a worker that is
  terminated on timeout (`tools/regex/runner.ts`).
- **Accessibility guards** (`src/shell/a11y.test.ts`): every tool has an
  element with `id="main-content"` (the skip link's target), toasts go
  through `<Toast>`, and icon spans are `aria-hidden` — their ligature text
  ("content_copy") is otherwise read aloud, so put the label on the button.
  Older offenders are listed in `src/shell/a11y-baseline.json`; counts may
  only go down.
- Use the CSS variables from `src/shell/theme.css` (both themes come free).
  Text on an accent fill uses `--on-accent` (white fails contrast on the dark
  accent); form-field outlines use `--control-border` (≥3:1 on every surface).
  Corners are square: use the `--radius-*` tokens (all 0), never a px radius —
  pills (`--radius-pill`) are for status badges and toasts, `50%` for dots.
  Sizes come from `--fs-*` (10.5px floor, mono labels only), uppercase mono
  labels from `font: var(--label); letter-spacing: var(--label-track)`, and
  spacing/elevation from `--sp-*` / `--elev-*`. Text is the platform UI font;
  `--font-display` (self-hosted Inter Tight subset) is for the hero and brands.
  Prefix tool class names with the slug (`.jwt-…`) to avoid collisions —
  tool CSS is global once loaded. `html-table` uses `htable-`, `json-types` uses `jtypes-`, `nepali-date` uses `ndate-`, `driving-test` uses `dtest-`. jq predates the
  rule and still has unprefixed classes; don't copy that, and don't add new
  bare class names that another tool might also define.

## Offline (installable PWA)

The site installs and runs with no network. `src/sw.ts` is transpiled and
emitted as `/sw.js` by the `pwa()` plugin in `vite.config.ts`, which inlines
the precache list built by `scripts/sw-manifest.ts`.

- **The shell is precached; tools are cached when first opened.** The list
  follows the entry chunk's *static* import graph, so anything that leaks
  into the eager graph is downloaded by every visitor on first paint — a second
  reason the laziness rule matters. The one exception is the shell's own lazy
  chunks (command palette, `search` with the `tool-copy` taglines and keywords,
  `pwa`, the landing's `Knife` blade fan; ~8 KB gz together):
  dynamic imports into `src/shell/` modules are precached too
  (`isShellChunk` in `vite.config.ts`), so search works offline before anyone
  has opened it. Dynamic imports into `src/tools/` never are.
- **HTML is network-first, revalidated.** Navigations and any `.html`/shell
  fetch go to the network with `cache: 'no-cache'` (GitHub Pages sends
  `max-age=600`, which would otherwise hand returning visitors the previous
  deploy's page whose chunks are gone) and fall back to the precached shell
  offline. Hashed chunks are cache-first.
- **Don't precache the heavy assets.** The jq wasm (929 KB), pdf.js worker
  (1.3 MB), sql.js wasm (658 KB) and the Unicode inspector's names table
  (a 431 KB / 113 KiB gz JS chunk) are runtime-cached on first use. The
  wasm files and the pdf.js worker are invisible to
  `dist/.vite/manifest.json`, which is why the list is built from the Rollup
  bundle instead.
- **The icon font is a subset, and precached.** Every page draws icons, so
  `src/shell/MaterialSymbolsOutlined.woff2` holds only the ~160 ligatures the
  source uses (~25 KB, axes pinned to `wght 400 / FILL 0 / GRAD 0`, `opsz`
  kept) and rides in with the shell as an `importedAssets` entry of the entry
  chunk's CSS. The full 3.9 MB font lives in `scripts/fonts/`, which is never
  emitted. **Using an icon not yet in the subset fails `src/shell/icons.test.ts`**
  (otherwise the browser just prints its name as a word): run
  `npm run icon-font` and commit `scripts/fonts/` and the font. The names are
  found by `scripts/icon-names.ts`: every Material Symbols ligature written as
  a string literal or lone JSX word in a src file that renders the class or
  mentions "icon" — so tables, ternaries and `{t.icon}` all count, but a name
  assembled at runtime (`'arrow_' + side`) would not. `check-bundle.mjs` fails
  if the font is not precached or exceeds 64 KiB. `font-display: block` stays:
  with a precached 25 KB font the block period is negligible, and `swap` would
  flash the names as words.
- **So is the display face.** `src/shell/InterTight-display.woff2` (~16 KB,
  Inter Tight, OFL — licence in `scripts/fonts/inter-tight/`) holds weights
  600–900 and printable ASCII only; it rides in with the shell like the icon
  font. `check-bundle.mjs` fails if it is not precached or exceeds 32 KiB.
- `src/shell/pwa.ts` registers the worker and renders the update prompt; it is
  imported lazily from `main.tsx` to stay out of the entry chunk, and is plain
  DOM rather than React for the same reason. Dev never registers a worker.
- A new build prompts to reload rather than swapping itself in. `sw.js` must
  differ byte-wise per deploy or no browser sees the update, so the version
  hash covers the icons and `index.html`, not just hashed asset names.
- A tool never opened online fails to load offline; `ErrorBoundary` says so
  instead of reporting a crash (only for chunk-load errors — a real crash
  offline is still a crash). A failed tool stylesheet counts as a stale chunk
  and offers Reload: Vite never re-requests CSS, so that is the only retry.

## Commands

- `npm run dev` — dev server (SPA fallback covers deep links like /jq)
- `npm test` — Vitest; includes integration suites that run the real jq wasm
- `npm run build` — tsc + vite build + 404.html copy (GitHub Pages fallback)
  + `check-bundle.mjs` (entry budget, one lazy chunk per registry slug, sw.js
  precache sanity)
- `npm run icon-font` — rebuild the subset icon font from
  `scripts/fonts/MaterialSymbolsOutlined-full.woff2` (one-shot; commit the
  output). Needs Node >= 22.18 and Python 3 with `pip install fonttools brotli`
  (`PYTHON=/path/to/venv/python` to pick the interpreter)
- `npm run display-font` — rebuild the display font subset from
  `scripts/fonts/inter-tight/` (one-shot; commit the output; same fontTools
  prerequisite)
- `npm run icons` — regenerate `public/icons/*.png` from the site mark
  (one-shot; commit the output — the build does not run it)
- `npm run og-image` — redraw `public/og.png`, the 1200×630 link preview that
  index.html and every tool page name as `og:image`/`twitter:image`
  (`scripts/gen-og.mjs`: the mark from `gen-icons.mjs`, text from Inter Tight
  via `scripts/fonts/outline.py`, so it needs the fontTools prerequisite;
  one-shot, commit the output). It is a public/ file, so the service worker
  never precaches it — `check-bundle.mjs` fails if sw.js mentions it
- `npm run unicode-names` — regenerate `src/tools/unicode/names/table.ts`
  (and `table.check.json`) from CPython 3.14's `unicodedata`, pinned to UCD
  16.0.0; the script refuses any other version (one-shot; commit the output;
  `PYTHON=/path/to/python3.14` picks the interpreter)

## Existing tools

- `shell/Landing.tsx` — the hero (promise + search that filters the index in
  place; Enter opens the best match, named under the box and marked in the
  index; `/` focuses it, ⌘K beside it opens the palette) and the tool index: a left sidebar above 880 px, the page's own
  stacked list (44 px rows) at or below it — there is no drawer. The blade
  fan (`Knife.tsx`) is artwork, shown above 1180 px only: a lazy shell chunk
  whose scaled box `.landing-knife-wrap` reserves, so nothing shifts when it
  lands. It takes `categories` as a prop because a runtime import from
  Landing is a cycle the bundler answers by splitting the entry (+0.6 KiB).
- `shell/search.ts` — the one matcher behind the palette, the landing and
  sidebar filters and the 404 suggestions; a lazy shell chunk. Every query word
  (minus filler such as "to" or "file") must start a word of the name, slug,
  category, keywords or tagline; name beats slug and keyword beats tagline, and
  an earlier word beats a later one. Two neighbours also count as one word, in
  the query ("x.509", "base 64") and in ours ("qrcode"), so don't list such
  spellings. When no tool has every word, those with the most in their name and
  keywords are returned as `partial`, and each filter says "No exact match"; so
  it does for the jobs in `notOffered` ("image to text"). "convert" beside other
  words is left out when that finds a tool with all the rest, but that is a
  match only if the rest is a listed phrase ("csv to json", not "heic").
  Letter-by-letter matches in names ("jwtg") come last. The 404 page is
  stricter: no taglines or categories, a keyword phrase counts only when the
  path has all of it, and a word any site has in its paths (`SITE_WORDS`: add
  yours if a new keyword is one) says nothing alone. Until the chunk arrives the
  filters match names, slugs and categories (`useToolSearch.ts`).
  `search-queries.test.tsx` holds the everyday queries and the tool each must
  put first.

- `tools/jq/` — jq playground: real jq 1.8.2 wasm in workers, CodeMirror
  editor with input-aware autocomplete, state shared as `#z=` (gzipped) in the
  URL fragment. Engine quirks are in README.md's "jq engine notes" (argv ~1 MB
  crash guard, `$ARGS` emulation, `--args` unusable in-wasm).
  `useSession.ts` owns filter/input/options: loaded from localStorage on
  mount, saved after 500 ms and flushed on unmount and `pagehide`. When an
  example, Clear, a file or a link replaces the user's own work (`holdsWork` —
  not an untouched example), the old session is kept for "Restore my input":
  in memory (module-level, so it survives a visit to another tool) and in the
  list in `jqplay.set-aside.v1` (at most 10), so also after a reload. That
  list gives way, latest last, when the current session needs its room. A link
  is not saved until it is edited, so the saved session joins the list only
  then, and the fragment is dropped from the address bar so a reload shows the
  edits.
  Restoring swaps: the work it replaces joins that list. A
  session too large for storage is saved without its input, and the pane says
  so.
- `tools/jwt/` — JWT decode/verify/sign via WebCrypto (HS/RS/PS/ES/EdDSA).
- `tools/ssl/` — `x509.ts` is a hand-written DER/X.509 parser (strict DER
  lengths, duplicate extensions and impossible dates rejected); chain
  signatures (RSA PKCS#1, RSA-PSS, ECDSA, Ed25519) are verified with WebCrypto
  against certificates the user supplies — nothing is fetched. `checkChain`
  also requires every issuer to be a CA (basicConstraints, keyCertSign,
  pathLen), valid today, and named as the child's issuer; any failure turns
  the verdict red. Hostnames match DNS SANs and IP SANs as bytes — the Common
  Name is never used (browsers ignore it). No trust store, revocation or
  Public Suffix List, and the limits copy says so. The same input also takes
  CSRs and keys: `inputs.ts` splits a paste into PEM blocks, RFC 4716 SSH2
  blocks and OpenSSH public lines, each parsed on its own (a bad block is
  listed, the rest still shown; messages never quote the input). `der.ts` is
  the shared strict reader (minimal lengths, no high tag numbers; key
  INTEGERs must be minimal and non-negative). `csr.ts` reads PKCS#10
  (extensionRequest via `parseExtensionList`, challengePassword value never
  shown) and verifies proof of possession with `verifySignature`. `spki.ts`
  reduces SPKI, PKCS#1 and OpenSSH wire keys to one model whose `identity`
  is how keys, CSRs and certificates are matched; it computes the SPKI pin
  and ssh-keygen's SHA256/MD5 fingerprints (`md5.ts` is hand-written —
  WebCrypto has none — and used for nothing else). `keys.ts` reads PKCS#8
  (v1/v2), PKCS#1, SEC1, DSA, SPKI and openssh-key-v1: private numbers are
  only checked for encoding, never kept; a public key a file omits (SEC1
  without the point, Ed25519/X25519 seeds) is derived once through
  WebCrypto's JWK export. Encrypted keys (PBES1/PBES2 PKCS#8, `Proc-Type:
  4,ENCRYPTED`, OpenSSH with a KDF) are described, never decrypted; OpenSSH
  keeps its public half in the clear, so those still fingerprint. Private
  keys never reach the URL, storage, logs or the draft (only text that
  `scanText` calls `publicOnly` is kept: every block parses as public, with
  no text around it and none its parser skips — PEM headers, authorized_keys
  options, OpenSSL's trust settings; key comments are kept); the UI flags a pasted one and can cut it from the
  textarea. Fixtures in `fixtures/` are throwaway keys
  from `fixtures/generate.sh` (OpenSSL 3 + ssh-keygen); Vite refuses
  `*.pem?raw` in jsdom, so the UI test reads them with `node:fs`.
- `tools/regex/` — JavaScript regex match/replace. Every evaluation — matches
  and the Tests tab's cases, each with its own runner and worker — runs in
  `regex.worker.ts` via `runner.ts`, which terminates the worker after
  `REGEX_TIMEOUT_MS` and spawns a fresh one, so catastrophic backtracking costs
  an error message, not a frozen tab. Nothing user-supplied runs on the main
  thread. The lab starts with `g` alone: `u` refuses everyday escapes such as
  `\-`, and `unicodeFlag.ts` offers to turn off a `u`/`v` that is all a
  pattern fails on.
  `syntax/parser.ts` is a hand-written ES2025 parser (Annex B, modifiers,
  duplicate named groups, v-flag class sets); its validity is fuzzed against
  the engine in `parser.test.ts`, so keep that test green when touching it —
  only `\p{…}` names are looked up by compiling `\p{Name}` alone. It feeds the
  Explain tab (`explain.ts`), the nested-quantifier / overlapping-alternative
  warning (`redos.ts`), and group names for results. The subject is a lazy
  CodeMirror chunk (`editor/`) that decorates only the visible range;
  `highlight.ts` keeps UTF-16 indices (CodeMirror's unit too) and widens
  ranges that split a surrogate pair without u/v. Share links are
  `#r=<base64url(deflate-raw(json))>` (`share.ts`, same approach as redact):
  pattern, flags, operation and replacement always; subject and test cases
  only when ticked; inflation is capped. A link stays in the address while it
  is edited; `regex.loaded` is what tells edits from it on Back. `copyjs.ts`
  writes literal and constructor forms. `pcre2/` holds a scripted PCRE2 wasm
  build that is **not** wired in yet (see its README).
- `tools/redact/` — masks text with a block character. Segments by grapheme
  (`Intl.Segmenter`), so a family emoji is one block rather than seven, and
  reports what each space setting still leaks (word lengths above all).
  Schemes share as `#p=<base64url(deflate-raw(json))>` in the fragment, like
  jq's `#z=`: patterns travel, hand-picked literals do not unless the sharer
  opts in (they are the very values that were redacted), and the text never
  does. `lib/share.ts` normalises anything arriving from a link (fragment
  length and inflated size are capped; masks that hide invisible characters
  are refused), and applying a scheme keeps the hand-picked terms already in
  use (`keepLiterals`). Pattern matching runs in `lib/match.worker.ts` behind
  `lib/runner.ts` (the regex deadline pattern, copied): a pattern that hangs
  is named, the output stays blank and Copy stays disabled. Text that comes
  out unchanged (no picks, or none that match) is never shown as output: the
  pane says nothing is hidden yet and Copy is disabled.
- `tools/codec/` — Base64, URL, HTML-entity and UTF-8 hex encode/decode
  (`codec.ts`). HTML entities decode through a `<textarea>` in a detached
  document, so markup stays text and the browser's full entity table applies.
- `tools/unicode/` — Unicode inspector. `lib/analyze.ts` makes one pass:
  grapheme boundaries (`Intl.Segmenter`, kept as a `Uint32Array` so the list
  is built a page of `PAGE_SIZE` = 200 at a time, at most `CP_CAP` code points
  per grapheme), counts, and findings with capped occurrences. General
  category, script and Script_Extensions come from regex `\p{…}` escapes
  (`lib/props.ts`: one combined alternation per property, script names
  filtered by what the engine compiles, cached per code point), so they
  follow the browser's Unicode version. `lib/classify.ts` is the
  context-free kind of a code point (bidi, invisible, tag, variation, space,
  BOM, surrogate, control, combining, private/non/unassigned) and the hand
  list of Latin look-alikes — not UTS #39's confusables table; compatibility
  forms are caught by NFKC folding to ASCII instead. Context: ZWJ, VS15/16,
  keycap and tags inside an `\p{RGI_Emoji}` (v flag, with a fallback) grapheme
  are not findings; mixed scripts use UTS #39 resolution (scx intersection
  with Han/kana/Hangul augmentation, Latin+CJK reported as info); Trojan
  Source = a line ending with an override/isolate still open. `lib/views.ts`
  builds the page, NFC/NFD/NFKC/NFKD views (changes listed per grapheme,
  output normalised whole) and strip/reveal. Everything runs in
  `worker/unicode.worker.ts` behind `worker/runner.ts` (markdown's
  latest-wins runner with `INSPECT_TIMEOUT_MS`); the worker keeps the last
  analysis so paging doesn't rescan. Names: `names/table.ts` is generated by
  `scripts/unicode-names.py` (front-coded lines, NR2 prefix runs, Hangul
  computed in `names.ts`, control aliases checked with `unicodedata.lookup`;
  CPython leaves Tangut unnamed, so the script adds that prefix); the worker
  reaches it only through `import()` (guarded in `worker.test.ts`), and
  `names.test.ts` CRCs every decoded name against `table.check.json`. Raw
  user text is never rendered where it could reorder the page: invisibles and
  bidi controls appear as `[LABEL]`s (`copy.ts`'s `visible`), glyphs sit in
  `<bdi>`. Keep invisible characters out of this folder's sources — write
  them as `\u` escapes.
- `tools/diff/` — line diff with hand-written linear-space Myers
  (`myers.ts`, tested minimal against a brute-force LCS). Runs in
  `diff.worker.ts` behind `runner.ts`'s deadline (O(ND) blows up on large,
  unrelated inputs). JSON mode re-prints both sides with sorted keys; every
  number keeps its exact decimal value via JSON.parse source text
  (`normalizeNumber`), so 1 and 1.0 compare equal but values a double can't
  tell apart don't. JSON mode writes no patch (it diffs the re-printed text).
  `patch.ts` writes `diff -u` output with `a/`/`b/` labels, including
  `\ No newline at end of file`; lines split on LF only and keep their CR, so
  `patch -p1` and `git apply` reproduce CRLF files (tested against both).
  The first paste or file on a side that is empty or still the sample also
  empties an untouched sample on the other side; with one side empty the tool
  asks for the other text and offers "Compare with empty" instead of diffing.
  An empty file counts as that side's text (`emptyFiles`), so it is compared.
- `tools/time/` — Unix timestamps from seconds to nanoseconds, held as
  `bigint` nanoseconds so precision survives; local, UTC and any IANA zone.
  Fields set from the clock count as a sample, whatever unit is chosen: until
  the visitor enters a time, the tool reopens on the current one in that unit.
- `tools/cron/` — five-field cron explainer, no library: `parse.ts` (Vixie
  semantics — day-of-month/day-of-week OR only when neither field starts
  with `*`), `describe.ts` (English), `next.ts` (wall-clock search in an IANA
  zone via `Intl.DateTimeFormat`; spring-forward gap times are skipped,
  fall-back repeats run once at the first occurrence; a 400-year search bound
  turns `0 0 30 2 *` into "never runs").
- `tools/dates/` — time zone converter and date math, no library. `zone.ts`
  does wall-clock ⇄ instant in IANA zones with `Intl.DateTimeFormat` only
  (`resolveWall`: Temporal-style 'compatible' — gap times move forward,
  repeated times take the earlier occurrence; the converter says so and
  offers the later one). `convert.ts`: one instant (whole minutes) read in
  every listed zone — day shift and offset difference from the first
  (reference) zone, letter abbreviation where the engine has one, and
  `nextTransition` (daily steps then bisection to the minute, 30-day window).
  Typing a date or time in any row resolves it in that row's zone; with no
  `at` in the link the converter follows the clock. `catalog.ts` adds city
  aliases, current names for renamed ids (engines may list `Asia/Calcutta`)
  and abbreviations, each with all its meanings (IST, CST, BST… are flagged
  ambiguous). `duration.ts`: ISO 8601 parse/format, add (years/months with
  month-end clamping, then days on the wall clock, then exact time) with an
  exact (D = 24 h) alternative, calendar difference in the start zone,
  business days (Mon–Fri, start date excluded). Fragment: `#zones=…[&at=…Z]`
  / `#d=…`; old meeting-planner links (`#zones=…&date=…`) open at 09:00 on
  that date in their first zone.
- `tools/pdf/` — PDF Buddy: `pdf-lib` writes, `pdfjs-dist` reads/renders
  (`lib/pdfjs.ts` loads it lazily and points it at its runtime-cached worker).
  15 sub-tools under `tools/`, each a lazy chunk; their pipelines are plain
  functions in `ops/` (no DOM), tested in Node against pdf.js and against
  fixtures written by macOS PDFKit/CoreGraphics (`test/fixtures/`). Every
  pdf-lib pipeline runs in `pdf.worker.ts` (`jobs.ts` maps job names to
  `ops/`; `protocol.ts` types them): the screens call `runPdfJob` and never
  import pdf-lib (guarded by `lazy.test.ts`). `runner.ts` queues jobs, transfers
  bytes both ways, and terminates the worker when a job reports no step for
  `PDF_STALL_MS` (steps: every 2,000 objects parsed, every page, part, file or
  image) — the error names the operation and the next job gets a fresh worker.
  `lib/work.ts` is the memory guard: object and xref streams, the only data
  pdf-lib inflates while parsing, are decoded by `inflateGuarded` (the
  browser's streaming `DecompressionStream`, pdf-lib's decoders as fallback)
  against a per-job budget (`MAX_INFLATED_BYTES`), so a deflate bomb is refused
  by counting bytes; `loadPdf` also walks the page tree once and refuses
  shared or looping nodes. `runner.test.ts` drives the real jobs with a
  virtual clock that advances with bytes inflated, so the bomb-vs-deadline
  test counts work, not wall-clock time. Remove Metadata (`ops/metadata.ts`)
  strips Info, every XMP stream, /PieceInfo + /LastModified, /Thumb and
  optionally attachments/JavaScript, garbage-collects, then re-parses its
  output for the "found → remain" counts and byte-compares page content;
  JPEG EXIF inside images is listed, not removed.
  `FileDropzone` takes 50 MB a file unless the screen passes `maxSize`; Split
  takes 500 MB, since a file too big for the other tools is what it is for.
  Parsing and page edits never let pdf-lib pause on `setTimeout` (`parsePdf`,
  `savePdf`): a worker has nothing to repaint, and at 4 ms a pause a file with
  a million objects would sit silent past the deadline.
  Page tools never ask for typed page numbers: `components/usePdfDocument.ts`
  opens the chosen file with pdf.js, `components/PageThumb.tsx` draws each
  page small when it nears the screen (one render at a time per document),
  and `components/PageGrid.tsx` lays them out — click to pick (Shift-click
  for a run) in Remove, Split's Extract and PDF to Image, per-page turns in
  Rotate (`rotatePdf` takes one angle per page), scissors between pages for
  Split. Reorder and the Merge / Image to PDF file lists sort by drag
  (`components/Sortable.tsx` on @dnd-kit: mouse, press-and-hold touch,
  keyboard, announced moves). The screens turn the picks into the same page
  specs the jobs always took, and a result is shown only for the file and
  picks it was made from. Every sub-tool gets that rule from
  `components/useJobResult.ts`: pass it the `File` object (or its opened
  document, or the list of files) and every option, and it reports the result,
  error and running
  state only while those are unchanged, also for a job that
  finishes late. Preview (`PdfPreviewModal.tsx`, sizes from `previewSize` in
  `ops/read.ts`) shows the whole page, with a zoom to twice that; the canvas
  follows the screen's density within `renderScale`'s limits.
  Everything loads through `lib/load.ts` → `lib/parse.ts`, pdf-lib's parser
  with a fix: pdf-lib ignores the xref and lets any object stream override
  earlier objects, and Preview-saved files carry a stale one — so object
  streams are only unpacked when an xref stream in the chain from the last
  startxref (every /Prev and /XRefStm) points into them.
  Page edits never use pdf-lib's `copyPages`, which drags every page a link
  or widget reaches into the output as an orphan (`lib/structure.ts`):
  Remove/Reorder edit the parsed file in place, Split cuts each part from a
  fork of it, Merge imports whole files under fresh object numbers. Links,
  bookmarks, widgets, named dests and structure elements that lead to
  left-out pages are pruned, labels recomputed, the page tree rebuilt and
  unreachable objects collected; `ops/organize.test.ts` inflates every
  stream of the output to prove a left-out page's bytes are gone.
  pdf-lib has no encryption: `lib/crypt/` is a hand-written Standard
  security handler (reads R2–R6: RC4, AES-128, AES-256; Protect writes R6
  AES-256), and every other tool refuses encrypted input rather than writing
  a half-decrypted file.
  Image to PDF can shrink images first (`lib/shrink.ts`, on the main thread
  because it needs a canvas): anything longer than the chosen side is redrawn
  upright on white in halving steps and saved as JPEG, or PNG for a non-JPEG
  source, whichever takes less room *in the PDF* (pdf-lib re-deflates PNGs, so
  the file size is no guide) — the original included, since scaling a
  black-and-white scan can triple it. Images that already fit go in byte for
  byte. It takes 200 MB an image, so a photo need not be resized elsewhere.
  Fill & Sign (`tools/FillSign.tsx`, screen parts in `fillsign/`, pipeline
  `ops/form.ts` as the `read-form` and `fill-sign` jobs) fills AcroForms and
  stamps pages. Fields (text with multiline/maxLength/comb, checkbox, radio,
  dropdown incl. editable, list box incl. multi-select; read-only and
  required flags, /TU as the label) are listed as ordinary labelled controls
  and drawn as markers over a pdf.js render (`ENABLE_FORMS` plus a throwaway
  `annotationCanvasMap`, so no widget is painted twice); markers are
  `aria-hidden` pointer shortcuts to the list. Only changed values are sent.
  Appearances are drawn with pdf-lib's providers in Helvetica for changed
  fields and fields without one (all text/choice fields when the file had
  NeedAppearances); NeedAppearances is then removed, or set — with a note
  naming the fields — only when an existing value could not be drawn.
  Auto-sized multi-line text is drawn at ≤ 12 pt (pdf-lib would fill the
  box), and every /DA is restored after drawing, because pdf-lib writes the
  size it used into it. [export, label] options write the export value.
  Text outside WinAnsi (`lib/winansi.ts`, held equal to pdf-lib's table) is
  refused by name — the site ships no font to embed for other scripts.
  Flatten is our own (`flattenForm`): each visible widget's current
  appearance is mapped BBox×Matrix→Rect per §12.5.5 (pdf-lib's flatten
  ignores both and throws on a checkbox with no Off state), hidden widgets
  are dropped, then widgets, the field tree and the AcroForm are deleted.
  XFA: hybrid forms fill the AcroForm side and drop the XFA with a note;
  XFA-only (no fields, or NeedsRendering) is refused before anything is
  drawn. Encrypted files are refused like every other tool — owner-password
  (restrictions-only) files included; Unlock PDF removes the protection.
  Stamps (signature PNG/JPEG, text, date, a vector checkmark — `lib/stamp.ts`
  shares the geometry with the overlay) are drawn into page content through
  `viewFrame` (crop box and /Rotate honoured), after any flatten, never as
  annotations; the UI says it is a visual signature, not a digital one.
  Signatures are drawn (pointer events, low-pass + midpoint quadratic
  smoothing in `fillsign/pad.ts`), typed (system handwriting fonts on a
  canvas, nothing fetched) or picked (canvas re-encode, optional white→alpha),
  exported as trimmed transparent PNG, and kept in React state only — no
  storage, no URL. Placed items move by drag or arrow keys (Shift = 10 pt),
  resize by handle or +/−, and Delete removes them.
- `tools/image/` — batch convert/resize/crop/compress. One engine
  (`useImagePipeline`) behind five screens; canvas work runs in
  `image.worker.ts`. Crop (`lib/crop.ts`, pure geometry; `CropPanel.tsx`)
  keeps one rect per file in decoded, EXIF-rotated pixels together with the
  size it was drawn on, so "use for all" maps onto other sizes and the
  worker's `resolveCrop` is what the box displays; files never touched get
  the centred largest box of the chosen ratio. The crop is cut by the first
  canvas draw, then resize applies to the kept area; SVG is rasterised at
  the scale that makes the kept area come out at the output size. The
  picture is an aria-hidden pointer shortcut — the X/Y/W/H fields are the
  control; they keep what is typed and apply it on Enter or blur. A size
  target that cost pixels (`shrunk` in `lib/job.ts`) is a warning on the row.
  `gif/` is a hand-written GIF89a encoder (median cut,
  Floyd–Steinberg, LZW) because browsers cannot encode GIF — it is
  dynamically imported so it only loads when GIF output is picked, and its
  tests decode what it writes. SVG is input-only and rasterises on the main
  thread (Chrome's `createImageBitmap` rejects SVG blobs).
- `tools/qr/` — QR generator: `uqr` encodes, our own `render.ts` draws (one
  path string feeds both SVG and canvas via `Path2D`). Scan check decodes the
  render with `BarcodeDetector` where the browser has one. Only style settings
  are persisted — never content; the form is kept in memory for a visit to
  another tool, without the Wi-Fi password and any field holding a secret
  (`shell/secret.ts`; the other fields stay). The Scan tab (`#scan`, `scan/`) is a lazy chunk. `scan.worker.ts` runs ZXing-C++ (`zxing-wasm`,
  every code in the image) and, only when it finds nothing, OpenCV's WeChat
  CNN decoder (`qr-scanner-wechat`, ~2.5 MB gz, dynamically imported),
  retried on 1024 and 512 px copies because its detector is scale-sensitive
  (`WECHAT_RETRY_EDGES`). Between ZXing and WeChat comes the browser's
  `BarcodeDetector`, on the main thread under a deadline, where one exists
  (Chrome on Android uses Google's barcode model, Chrome on Mac Apple
  Vision) — it saves the WeChat download there. It reports no version or
  ECC level, and Node tests cannot run it, so `readCodes` skips it.
  Both wasm payloads are served from the site — `prepareZXingModule`'s
  `locateFile` override is what stops zxing-wasm fetching from a CDN, and
  `qr-scanner-wechat/wasm` is a vite.config alias to the package's raw
  OpenCV module (its exports map only offers a first-code wrapper). On
  BoofCV's 1,232-code photo benchmark the pair reads 82.5% (jsQR read 10%).
  `regression.test.ts` guards that: eight real benchmark photos in
  `scan/fixtures/` (credited in its README; expected payloads and labelled
  corners in `manifest.json`) plus synthetic hard shots from `synth.ts`,
  each one step inside the severity where the decoders give up — two of
  them only the WeChat fallback reads; two photos only its retries read.
  The preview draws picture and outlines in one SVG `viewBox` so they
  cannot drift apart. `scan/parse.ts` reads payloads back into fields (the
  inverse of `payload.ts`, tested as a round trip); `toForm` fills the
  generator's form from a scanned code (Edit in generator, keeping its ECC
  level) and says when the form can't rebuild it byte for byte, offering
  Edit as text instead. Links only open on a
  click and show the punycode host first.
- `tools/exif/` — photo metadata viewer/stripper, hand-written (no exifr):
  `lib/exif.ts` is a bounds-checked TIFF reader (visited-offset set against
  IFD loops, capped chains and entry counts); one module per container
  (`jpeg`, `png`, `webp`, `gif`, `heif`) parses blocks and strips by
  **allow-list**: only what decoding needs is kept (JPEG SOF/DHT/DQT/DRI/SOS…,
  a 16-byte JFIF and 12-byte Adobe APP0/APP14; PNG critical chunks plus
  rendering ones like tRNS/gAMA/sRGB/pHYs and APNG; WebP VP8/VP8L/VP8X/ALPH/
  ANIM/ANMF; GIF image blocks, 4-byte graphic control, loop count), plus ICC
  or a minimal orientation EXIF when the user keeps them. Everything else —
  unknown chunks, C2PA, stray bytes, thumbnails — is dropped *and listed*, so
  analysis and stripper share one classification and nothing is re-encoded.
  HEIF/AVIF Exif/XMP items are zero-filled in place so `iloc` offsets stay
  valid; an item that can't be located or overwritten is `unremovable` and
  the verdict stays red. Each format
  also names its image-data ranges; `processImage` SHA-256s them before and
  after and re-parses the output, and the UI's "N found → M remain" comes from
  that re-parse, never the stripper's own list. Work runs in `exif.worker.ts`
  behind `runner.ts` (a queue plus the regex-style kill-on-deadline).
  `lib/testkit.ts` builds the synthetic fixtures for every format.
- `tools/markdown/` — marked → one HTML string → a sandboxed `srcdoc` frame
  with **no `allow-scripts`** (pasted `<script>`/`onerror` stay inert, so no
  sanitizer). The frame is the preview, the print source (PDF = the browser's
  print dialog) and, via `buildHtml`, the export — one stylesheet from
  `doc/docTheme.ts` for all three. marked runs in `render/render.worker.ts`
  behind `render/runner.ts` (regex-style deadline, `RENDER_TIMEOUT_MS`; a busy
  render finishes, only the latest waiting one runs next) — it is quadratic
  on some inputs and overflows its stack on deep nesting, and the saved
  document must never brick the tool. KaTeX and mermaid are `import()`-only
  (guarded by `lazy.test.ts`) and run in the parent, injecting markup; their
  placeholder regexes must stay linear. `doc/links.ts` disarms everything
  entering the frame or leaving the tool (external links → new tab,
  script/data URLs dropped, meta/base/form actions removed); `frame.ts`
  rebuilds the frame if it is ever navigated anyway. The
  frame pins `<base href="about:srcdoc">` or `#anchors` navigate it away.
  Remote images are blocked in preview/PDF by the site CSP; the exported file
  carries its own script-free CSP that allows them.
  Local images (`![](img/plot.png)`) resolve to attached files
  (`doc/files.ts`): dropped or picked files other than the first .md are
  held in memory as blob: URLs (never storage or the URL) and matched by
  path, then unique path suffix, then unique file name; the preview's `<img>`
  and `<a>` point at the blob, the export inlines images as data: URLs and
  leaves other links relative, Copy HTML keeps references as written.
  Unmatched relative images are listed. An image dropped into the editor
  that the document doesn't mention gets a reference at the drop point.
- `tools/csv/` — hand-written RFC 4180 parser that reports ragged rows and
  unterminated quotes rather than dropping them; `decode.ts` guesses UTF-8 /
  UTF-16 / Windows-1252 and shows the guess; `virtual.ts` windows the grid in
  both axes for very large files. "Query with SQL" re-serialises every row
  (edits included, filters/sort ignored) as comma CSV and `sendTo('sqlite')`s
  it, with the header choice as RFC 4180's `header=present|absent` MIME
  parameter. The text, the parsed rows with their cell edits and the view
  settings live in `session.ts`, a module-level store read with `useSession`
  (memory only), so they are still there after a visit to another tool;
  `parsedFrom` is what keeps the reopened tool from re-parsing the edits
  away. Its beforeunload prompt is registered at module level and asks while
  there are `unsaved` edits, whichever tool is showing: a download that holds
  every row clears that flag, a filtered download or a copy does not. Clear
  resets the whole store; its Undo puts the snapshot back (`restoreSession`).
  `edits` lists each changed cell with its old row, for Undo edit (⌘Z).
  Enter in the cell editor moves to the next row, found by row rather than
  position because the edit may re-sort or filter out its own.
- `tools/html-table/` — parses pasted HTML with `DOMParser` (inert: no scripts
  run, nothing touches the live document), expands colspan/rowspan into a
  grid, exports CSV, TSV, JSON or Markdown. A pasted table is added at the
  caret and selected; its toast carries Undo, because the paste sets the value
  itself and the browser's undo can't reach back past that.
- `tools/sqlite/` — SQLite viewer on `sql.js` (pinned; its wasm is a `?url`
  asset passed via `locateFile`, loaded inside `sqlite.worker.ts` only, so it
  is runtime-cached, never precached). `runner.ts` copies the regex runner's
  deadline pattern: requests are queued, each has a deadline
  (`QUERY_TIMEOUT_MS`), and a timed-out worker is terminated and the next call
  reopens the *original* bytes the runner keeps — edits are lost and the UI
  says so. `engine.ts` is plain functions over a `Database` (tested against
  the real wasm in Node); statements keep at most `ROW_CAP` rows. Identifiers
  are always double-quoted (`quoteIdent`); schema columns come from
  `pragma_table_xinfo(?)` with a bound name. `sqljs.d.ts` declares the API
  instead of `@types/sql.js`, which would drag `@types/node` into the app.
  `importer.ts` turns CSV/TSV/JSON/JSONL into tables (copies of the CSV
  tool's `parse.ts`/`decode.ts` live here as `csvparse.ts`/`decode.ts`): a
  column is INTEGER/REAL only if every value reads back as that number;
  leading zeros, integers past 2^53 (JSON too, via reviver source +
  `JSON.rawJSON` where the engine has them) and ISO dates stay TEXT with a
  note; nested JSON is stored as JSON text; ragged rows are padded/widened
  and counted. The worker's `analyze` plans a file, `import` runs all files
  in one SAVEPOINT with prepared inserts in ~100 ms slices, posting progress
  and yielding a macrotask so a `cancel` message can get in — cancel or any
  error rolls the batch back. Imports are exempt from `QUERY_TIMEOUT_MS`:
  the runner restarts their deadline on every progress report
  (`IMPORT_STALL_MS`). `/sqlite` takes a `takeHandoff('sqlite')` payload on
  mount and offers it as an import into the open database, or a new in-memory
  one when none is open. `session.ts` holds the runner (its worker, the open
  database) and all state about it at module level, read with `useSession`, so
  leaving the tool closes nothing: unsaved edits, a running query and a
  running import carry on, and the beforeunload prompt stays armed from any
  tool. Write such state through the store, never `useState` — the component
  may be gone when a request resolves. Close disposes the runner (requests
  then reject with `RunnerClosedError`, which is not shown), so it is disabled
  while the session is `exporting`, or it would drop the file unseen; leaving
  with
  nothing open stops an idle worker (`releaseIfIdle`). Browse exports cover
  the page on screen only, and the label and toast say so.
- `tools/hash/` — SHA-1/256/384/512 digests and HMACs via WebCrypto only
  (no MD5: `crypto.subtle` lacks it, so don't advertise it — Compare names it
  only to say it can't be checked). Files are read
  whole with `File.arrayBuffer` — no streaming. Compare (`compareDigest`)
  ignores whitespace, matches hex case-insensitively (also `AB:CD:…`
  fingerprints and a `0x` prefix) and accepts Base64 or Base64URL, padded or
  not. A checksum as long as no digest here (32 hex digits = MD5) is
  `unsupported`, a warning; red "no match" is only for lengths the tool
  computes. Results are tied to the input they came from, so a stale digest or
  match is never shown while new input hashes.
- `tools/uuid/` — UUID/ULID generator and inspector, hand-written (no
  libraries). `uuid.ts` parses every common UUID spelling, reads RFC 9562
  version/variant, v1/v6 timestamps (bigint 100-ns ticks, 7 fractional
  digits), clock sequence and node (multicast bit = random node), v7 ms, and
  generates v4 and v7 (monotonic random, §6.2 method 2). `ulid.ts` is Crockford
  base32 with I/L→1, O→0 and a monotonic generator. Randomness is only
  `crypto.getRandomValues`; tests hold the RFC 9562 Appendix A vectors.
  Both tabs stay mounted, so the batch survives a look at Inspect; it is not a
  draft, or IDs already used would come back looking new.
- `tools/convert/` — YAML ⇄ JSON ⇄ TOML. `yaml` (YAML 1.2, merge keys on)
  and `smol-toml` (TOML 1.0) are imported only here; JSON uses our own strict
  parser (`parseJson`) for exact big integers, duplicate-key errors and
  stable line/column. One value model: `bigint` = integer, `number` = float,
  so `1.0` and `2^53 + 1` survive. Everything the trip loses is a `Note`:
  TOML null keys are dropped and listed (null inside an array is refused —
  dropping it would shift indices), anchors/merge keys are expanded,
  comments and tags are not kept, TOML dates become strings, YAML 1.1
  readings (`no`, `0755`, `1:20`) are hinted and quoted on output.
- `tools/otp/` — TOTP & HOTP. HMAC is WebCrypto only (`otp.ts`; tests hold
  RFC 4226 Appendix D and RFC 6238 Appendix B). `base32.ts` forgives case,
  spaces and padding; `uri.ts` parses and builds otpauth:// URIs;
  `migration.ts` is a hand-written protobuf reader for Google
  Authenticator's `otpauth-migration://` payload (schema in its header;
  no period field, so exports are 30 s). QR images go through ZXing-C++ in
  `scan/scan.worker.ts` (same `locateFile` override as the QR tool, copied —
  not imported) under a deadline; re-import QR codes are drawn from `uqr`'s
  matrix as one SVG path. While a period is being typed the pasted secret's
  codes are hidden until Enter or blur applies it, never made from half a
  number. Secrets are hidden until revealed and nothing is
  persisted — no storage, no URL fragment.
- `tools/curl/` — cURL converter. `tokenize.ts` is a hand-written, linear
  word splitter for bash (quotes, `$'…'` with UTF-8 byte escapes read as
  Latin-1 when invalid, backslash-newline) and Windows cmd (caret layer, then
  argv; backslash pairs read the way Chrome/Firefox's escapeStringWin wrote
  them). Shell constructs are notes, never run. `parse.ts` applies curl's
  rules (method inference, -d joining, -H precedence over -A/-e/-b/-u) and
  records each value's token + offset, which `secrets.ts` uses to rewrite
  only the words holding a secret, re-quoted for the same shell. Generators
  (`generate.ts`) keep bodies byte-exact (`exactJsonValue` gates JSON
  literals). Nothing executes the request (and connect-src would block any
  other origin).
- `tools/cidr/` — IPv4/IPv6 CIDR calculator, hand-written, every address a
  `bigint` (`ip.ts`). Parsing is strict and says why: leading-zero octets
  (inet_aton reads `010` as octal 8), shorthand (`10.1`), hex octets, bare
  numbers, a second `::`, a dotted IPv4 anywhere but the last 32 bits; zone
  ids are IPv6-only. `formatIPv6` is RFC 5952 (longest zero run, first on a
  tie, never a lone zero group; mixed notation only for `::ffff:0:0/96`).
  `cidr.ts`: masks are netmask or wildcard by contiguity (all-zeros/all-ones
  read as netmasks, with a note); usable hosts follow RFC 3021 (/31), /32,
  and IPv6's Subnet-Router anycast (skipped except /127 per RFC 6164 and
  /128). Nothing is sized by an address count: Split computes each page by
  index (`subnetAt`, `SPLIT_PAGE` rows), range → CIDR is at most 2·bits−2
  blocks, and Summarise merges sorted ranges then runs range → CIDR (its
  redundant-input sweep relies on CIDRs being nested or disjoint).
  `special.ts` is a hand transcription of the IANA special-purpose (and
  multicast / IPv6 address-space) registries — sources in its header; it
  also decodes 6to4, Teredo, NAT64 and mapped IPv4 and the multicast scope.
  Fragment: `#t=<tab>&…` with only the open tab's fields (`share.ts`), read
  over the draft so the other tabs keep theirs. A Summarise list over
  `LIST_MAX` is not in it, so Back can't restore one: a link that replaces it
  offers Undo.
- `tools/json-types/` — JSON to types, hand-written (no quicktype).
  `parse.ts` splits the input into top-level documents (one JSON value,
  JSON Lines, or pretty-printed documents back to back) and reads each with
  JSON.parse; where the engine passes `{ source }` to the reviver
  (feature-detected; Node 22 has it) a float literal with an integer value
  becomes `FLOAT_LITERAL` and an integer past 2^53 a `BigLiteral`. Without
  it — or when the reviver's recursion runs out of stack — numbers are read
  plain and the notes say the reading is approximate. A cheap regex skips the
  reviver when no literal could need it. `infer.ts` folds every value at a
  position into one `Shape` of counts (keys in first-seen order, string
  values up to `ENUM_TRACK`, per-format match counts) and stops descending at
  `MAX_DEPTH` (64), so deep input costs a note, not a stack overflow.
  `model.ts` makes the decisions: key missing in some objects → optional,
  null → nullable, several JSON types → union (int + float = number), all
  objects at a position → one declaration named from its key (singular for
  array items, `naming.ts`), de-duplicated (`Address`, `OfficeAddress`,
  `Address2`) and shared when an identical shape asks for the same name;
  names that would shadow a target's imports (`Date`, `List`, `Field`…) get
  `Type`. Formats (RFC 3339 date-time, date, RFC 9562 UUID, dot-atom email,
  http(s) URL — each a subset of what Zod 4 and JSON Schema accept) and
  enums (≤ N distinct values, each seen twice on average) apply only when
  switched on and are listed either way. Emitters in `emit/`: TypeScript
  (interface/type, `?` / `?: T | undefined` / `: T | undefined`, readonly;
  empty objects are `Record<string, never>`), Zod 4 (`__proto__` keys are
  computed so they don't set the prototype), JSON Schema 2020-12 (`$defs`,
  built with defineProperty for the same reason), Go (`json.Number` for big
  integers, pointers for nullable/optional, keys a struct tag can't hold are
  left out and reported), Python TypedDict (functional form when a key isn't
  an identifier) and pydantic v2 (aliases for keywords, `_x`, BaseModel
  attributes and names the annotations use — a defaulted `list` field would
  rebind `list` for later annotations). Everything runs in
  `json-types.worker.ts` behind `runner.ts` (the regex runner's
  kill-on-deadline, `INFER_TIMEOUT_MS`); `engine.ts` caches the last input's
  Shape so option changes don't re-parse. `compile.test.ts` compiles every
  corpus case (`testkit.ts`) with the repo's tsc 7 under --strict
  --exactOptionalPropertyTypes and assigns every sample to the root type,
  runs the Zod output against `zodlite.ts` (a structural stand-in — zod is not
  a dependency), and, when installed, builds the Go structs and decodes the
  samples with unknown fields disallowed, and compiles the Python (executing
  TypedDict on 3.11+, validating with pydantic when importable).
- `tools/binary/` — schemaless Protobuf / CBOR / MessagePack decoder, no
  libraries. `input.ts` reads hex (spaces, commas, `0x`, `\x`) or
  Base64/Base64URL; auto prefers hex. Each decoder (`protobuf.ts`,
  `cbor.ts`, `msgpack.ts`) returns one `DNode` tree with absolute byte
  ranges (`start..head` is the header, `head..end` the content) and never
  throws on bad bytes: errors come back as `{offset, message}` and the
  partial tree is kept (`closeOpen` ends unfinished containers — with a
  loop, since `push(...children)` overflows a worker's stack). Every length
  is compared with the bytes left before anything is sliced or looped (a
  CBOR length of 2^64 is an error, not an allocation); nesting is capped at
  `MAX_DEPTH` and items at `Budget` (`MAX_NODES`, the tree is then marked
  `truncated`). Protobuf length-delimited fields carry `views` (message,
  text, packed varint/fixed32/fixed64 when asked or declared, bytes); the
  default is printable text, then message, then packed. Failed nested-message
  attempts refund the Budget, `MAX_WORK` field reads bound nested attempts,
  and schemaless packed views share `PACKED_TOTAL` element nodes.
  `proto-schema.ts` is a small .proto reader (messages, enums, map, oneof,
  labels; imports not followed, proto2 groups and extensions skipped, with
  notes). CBOR reports §4.2.1 deterministic-encoding breaks and MessagePack
  non-shortest formats as warnings. `detect.ts` decodes as all three and
  ranks (whole input read, one item over a sequence, field-number sanity,
  the 0xd9d9f7 magic). Everything runs in `binary.worker.ts` behind
  `runner.ts` (the regex runner, copied; `DECODE_TIMEOUT_MS`). The UI tree
  (`ui/Tree.tsx`) and hex view (`ui/HexView.tsx`) are windowed —
  `ui/model.ts` flattens with per-node reading choices in the ids and scales
  the hex scroll range past the browser's element-height limit. Tests:
  RFC 8949 Appendix A, msgpack spec formats, protobuf encoding-guide
  examples, and seeded fuzzing (`fuzz.test.ts`).
- `tools/kml/` — KML/KMZ ⇄ DXF, no GIS libraries. `proj/` is a small
  PROJ: `parseProj` reads the PROJ-string subset epsg.io prints (longlat,
  utm, tmerc/etmerc, lcc 1SP/2SP, merc; `+ellps`/`+a`/`+rf`/`+R`, `+datum`
  WGS84/NAD83/OSGB36, 3- or 7-parameter `+towgs84` as PROJ's
  position-vector Helmert through ECEF, `+units`/`+to_meter`, `+pm`) and
  refuses anything else by name — grids (`+nadgrids`) included. Without a
  datum shift lat/lon pass through unchanged (PROJ's legacy rule; it is what
  makes Web Mercator line up) and a non-WGS84 ellipsoid gets a warning.
  Transverse Mercator is Krüger's 6th-order series (Karney 2011);
  `proj/reference.json` holds pyproj 9.3 outputs both ways and
  `crs.test.ts` holds every case to 1 mm / 1e-9°. KML is read by our own
  non-validating XML reader (`kml/xml.ts`: DOMParser is missing in workers;
  DTDs are skipped, never expanded): folders → layers, styleUrl/StyleMap/
  inline styles, Point/LineString/LinearRing/Polygon with holes/
  MultiGeometry/gx:Track/Model; overlays and network links are counted, not
  fetched. KMZ goes through jszip (lazy). DXF out is ASCII R12 (`dxf/write.ts`:
  POLYLINE/VERTEX/SEQEND, POINT, TEXT; nearest ACI from `dxf/aci.ts`, which
  generates the palette; R12 layer names, cleaned and made unique, renames
  noted) with `999` comments naming the CRS — `dxf/read.ts` reads that back
  as the suggested CRS. The header always sets `$LUNITS` 2 (decimal),
  `$INSUNITS` and `$MEASUREMENT`: without them AutoCAD opens the file in
  imperial architectural units, where one unit is an inch (a 9,000 m² plot
  reported as 62 ft²). Output can be rescaled to m/ft/US ft/mm; a rescaled
  file omits the `CRS:` comment, since its coordinates are no longer the
  grid's. Reading, `$LUNITS` 3/4 without `$INSUNITS` means inches.
  `local-tm` is a tmerc with k = 1 centred on the data (`localGridProj`):
  CAD then measures ground distances (UTM's k0 = 0.9996 and growth away
  from the meridian make a UTM drawing's areas ~0.05–0.1% off, which users
  notice against Google Earth or /land). `areaScale` reports any projected
  grid's area factor at the data by central differences against M and N.
  Nepal's MUTM is not in EPSG, so `mutmProj` builds its PROJ string (Everest
  1830, k = 0.9999, EPSG:6208 as `+towgs84`; parameters copied from
  tools/nepal-coords) for 81/84/87° E, and `parseProj` names that string.
  `utm-auto` / `mutm-auto` take the zone from a KML's data; a DXF can't say
  where it is, so its zone or meridian starts empty and nothing is converted
  until one is picked. A grid picked for a KML, or before Close, is dropped
  too; only DXFs opened one after another keep it. A `CRS:` comment is applied
  only while the user has picked no grid (one taken from the previous file's
  comment doesn't count; a longitude/latitude comment waits for a click);
  otherwise a comment naming another grid is pointed out with a button.
  `gridsDiffer` compares the two by where they put the drawing (1 mm), never
  by their PROJ text. DXF in (`dxf/read.ts`) walks the text with a cursor
  (no line array): R12–2018, $DWGCODEPAGE before 2007, LAYER table
  (off/frozen skipped unless asked), BLOCKS with nested and MINSERT
  inserts (layer 0 and BYBLOCK inherited, depth and cycle bounded), OCS via
  the arbitrary axis algorithm, bulges, NURBS by de Boor (`dxf/curves.ts`),
  HATCH boundaries with holes by nesting; everything skipped is tallied in
  the notes. `fixtures/generate.py` (ezdxf) writes `entities.dxf` and the
  per-layer extents ezdxf computes, which `read.test.ts` must match. DXF →
  KML needs a CRS and drawing units (`$INSUNITS` or chosen); a vertex is
  kept only if it round-trips through the projection, since inverses outside
  a projection's domain return plausible garbage. DWG and binary DXF are
  recognised and refused with what to do instead. Conversion runs in
  `kml.worker.ts` behind `runner.ts` (json-types' runner, copied;
  `CONVERT_TIMEOUT_MS`); the parsed DXF is cached per file between option
  changes.
- `tools/land/` — Nepal's land units. `units.ts` holds every unit as an
  exact bigint fraction of a square metre (both systems are defined in feet:
  ropani = 74 ft × 74 ft = 16 aana = 64 paisa = 256 dam; bigha = 20 kattha =
  400 dhur, dhur = 13.5 ft × 13.5 ft; foot = 0.3048 m exactly), so nesting
  is exact. `toCompound` rounds only the smallest part and lets the rounding
  carry upward (never "4 dam"); `parseCompound` reads land-record notation
  (`0-4-2-1`, `/` or spaces, short forms fill from the left, Devanagari
  digits). Add a unit only with a definition that has a single settled
  value — regional variants are why the tool is scoped to Nepal. The form
  starts empty (blank = 0); the example is a placeholder until something is
  typed, never a value. "Sketch a
  plot" (`plot/`): the SVG sketch (`PlotEditor.tsx`, aria-hidden — every
  measurement is also a labelled field) gives only corner order and
  handedness; lengths come from the fields. Sides alone don't fix a shape,
  so `solve.ts` needs diagonals or corner angles (an angle becomes the
  distance between its neighbours by the law of cosines), places corners by
  two-circle intersection on the sketch's side, takes the shoelace area
  (concave plots work), reports what is missing, and checks every
  measurement against the result (`TOLERANCE`, 0.2°) and the outline for
  self-crossing. Its area is a double, kept to 1e-8 m². Clear, "Start from"
  and "Edit as sketch" keep the plot they replace, with its length unit, so
  Undo can bring both back (`undoStep`; memory only). "From Google
  Earth" (`earth/`): `xml.ts` is a copy of tools/kml's reader; `kml.ts`
  keeps closed shapes (Polygon with holes, closed LineString, LinearRing)
  and names open paths as skipped; `load.ts` takes KML or KMZ (jszip, lazy;
  file and inner-KML sizes capped before inflating). `geodesy.ts` measures
  area with the ellipsoidal Lambert azimuthal equal-area projection centred
  on the outline (shoelace in that plane) and sides with Vincenty's
  inverse; `reference.json` is pyproj's Karney polygon area and inverse
  distances (`geodesy.test.ts`: 1e-7 relative at plot scale, 1 mm on
  sides). `sketch.ts` turns an outline into a plot with sides and fan
  diagonals from A. The dropped file never enters the fragment. Fragment:
  `#m=<mode>&v=<a_b_c>&u=<unit>`, or for a plot `p`/`c`/`s`/`d`/`g`/`u`
  (`share.ts`); a link to the other modes leaves the sketch alone.
- `tools/nepal-coords/` — Nepal's MUTM grid ⇄ latitude/longitude, no
  libraries. `proj.ts` is a copy of tools/kml's Krüger Transverse Mercator
  and ECEF/translation code (its header says so). `mutm.ts`: Everest 1830
  (a = 6377276.345, 1/f = 300.8017), k0 0.9999, false easting 500 000,
  zones 81/84/87° E; `nearestZone` rounds to the nearest meridian (ties go
  east). `SHIFTS` holds only shifts with a single published value and a
  named source: EPSG:6208 "Nepal 1981 to WGS 84 (1)" (translations 293.17,
  726.18, 245.36 m; EPSG accuracy 0.3 m, 0.26 m 1-sigma from 11 points;
  information source Nepalese Journal on Geoinformatics, June 2011) and
  "none", labelled as Nepal 1981 latitude/longitude, not GPS (the UI says
  how far EPSG:6208 would move the point). ESRI's 108015/108016 have no
  named source and Manandhar (2015) gives three sets, so neither is
  offered; add a shift only on the same terms. MUTM is not in EPSG:
  `reference.py` builds each zone on EPSG:6207 with pyproj, refuses to
  write unless PROJ picks EPSG:6208, and writes `reference.json` (eight
  towns in every zone within 4° of them, round grid values, both shifts,
  both directions); `mutm.test.ts` holds every case to 1 mm / 1e-9°. A 2D
  shift takes height 0 on the side it starts from (as PROJ does), so a
  round trip drifts ~2 mm. `angle.ts` reads decimal or DMS (° ' " ′ ″,
  colons, d/m/s, N/S/E/W or a sign, Devanagari digits) and writes DMS with
  rounding carried; a pasted pair without letters takes the larger number
  as longitude, like batch's 'auto'. `batch.ts` splits a line on tabs, else commas/semicolons
  (quote-aware), else spaces; a leading point id is recognised by which
  pair is plausible in Nepal, a first line of words is a header, columns
  after the coordinates go to the CSV untouched; 'auto' order takes the
  larger number as northing/longitude (true across Nepal); bad lines get a
  line number and a reason that clips any quoted text; at most `MAX_LINES`.
  `detectInput` tells which kind a list holds; when that is not what the
  toggle says the UI offers the switch, never makes it. Points outside Nepal
  are counted apart from the converted ones.
  Fragment: the single point only, `#i=grid|geo&z=…&e=…&n=…` or
  `&lat=…&lon=…`, then `&s=<shift>` (`share.ts`); batch text never enters
  the URL.
- `tools/nepali-date/` — Bikram Sambat ⇄ AD, no library. BS months have
  no rule a program can follow (each runs sankranti to sankranti and the
  Nepal Panchanga Nirnayak Bikas Samiti fixes the year), so `calendar.ts`
  is a month-length table walked from 1 Baisakh 2000 = 1943-04-14, covering
  2000–2083 BS only. Converters disagree: the `bikram-sambat` and
  `nepali-datetime` Python packages match this table; three npm converters
  and the `nepali` Python package have Baisakh 2062 = 30, and
  `ad-bs-converter` differs in 2081–2083; Hamro
  Patro's month pages side with the table every time (`calendar.test.ts`
  holds those month starts). From 2084 the sources split and no approved
  calendar was found, so a later year is added only once it is published —
  never guessed. Everything counts day numbers since 1970, so adding days
  works past the table (the result is then AD only); BS months/years need
  both ends in it (`math.ts`, clamped to a shorter month's end). `parse.ts`
  reads year-first numbers and month names in any order (English spellings
  and Devanagari, Nepali digits) and refuses day-first numbers as
  ambiguous. Fiscal year = 1 Shrawan to end of Asar. Saturdays are counted
  and marked; public holidays are not known. `DateField.tsx` keeps the text
  of both boxes apart from the date: a date input reports every step of a
  typed year (`0001-06-24` … `1995-06-24`), so a date is taken only when the
  table covers it and the range error waits for a four-digit year or blur.
  Until then `onValid(false)` makes the parent dim the older results, say
  which date they are for and disable their copy buttons. When today is past
  the table a note at the top says so (the tool opens on the last covered
  day). Fragment: `#d=<BS>` or
  `#t=math&a=&b=&s=&o=&n=&u=` (`share.ts`). Classes use `ndate-`.
- `tools/driving-test/` — Nepal's written driving license exam (Category B and
  A & K). The questions are content, not code: `data/category-<id>.json` (one
  bank per category: sections with the weightage table's pool / questions per
  exam / marks each, the pass mark and duration, and every question with its
  options and the index of the ticked answer) and `data/signs/<id>/<n>.webp`,
  all written by `data/extract.py` from the Department of Transport
  Management's PDFs (see `data/README.md`; it refuses to write unless every
  question has options A–D, one tick, and the section sizes match the table).
  Edit the JSON to fix a question or add an `explanation`; the collections
  have none. `bank.ts` validates a bank on load and names the first problem.
  `data/signs-<id>.ts` globs the pictures, loaded with the bank (small ones
  inline), so a started exam needs no further requests. `exam.ts`:
  `drawExam` takes each section's count without repetition (partial
  Fisher–Yates on `crypto.getRandomValues` with rejection sampling), sections
  in table order; options are never shuffled — answers like "Both A and B"
  refer to their order. `scoreExam` gives marks, per-section marks and pass
  (marks ≥ `passMarks`); unanswered questions score 0. Two exam styles
  (`attempt.ts`): `real` — `Paper.tsx`, the whole paper at once, nothing
  marked until it is submitted — and `instant` — `Flashcards.tsx`, a deck
  of cards: picking an option answers the card (`answerCard`, once) and
  flips it to show the verdict and the correct answer; arrows, 1–4/A–D,
  F, Enter and a touch swipe drive it, `streaks` counts correct answers
  in the order given, and only answered cards count (`countedAnswers`).
  `Browse.tsx`
  lists the bank with answers (`filter.ts`: topic, every word, or a question
  number). Category A & K is the default (first in `CATEGORIES`). Nothing is
  stored; the fragment is `#c=ak|b[&m=browse]`. Classes use `dtest-`.
