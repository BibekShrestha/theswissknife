/**
 * One-line description per tool, keyed by registry slug, and below it the
 * search keywords. Kept out of registry.ts so the entry chunk stays small:
 * only the search (./search.ts, lazy) needs these, plus the build's SEO
 * metadata (scripts/tool-meta.ts), which reads the taglines as text.
 *
 * Say only what the tool does — this is the copy users and search engines see.
 */
export const taglines: Record<string, string> = {
  jq: 'Run real jq 1.8.2 on your JSON — every flag, autocomplete, all in your browser',
  jwt: 'Decode, verify, generate and sign JSON Web Tokens — keys never leave your machine',
  ssl: 'Inspect certificates, CSRs and keys: expiry, hostnames, chain and CSR signatures, fingerprints and key matching',
  hash: 'SHA-1, SHA-256, SHA-384 and SHA-512 digests and HMACs of text or files, with checksum compare',
  regex: 'Test JavaScript regex with highlighted groups, test cases, plain-language explanations and share links — in a worker that stops runaway patterns',
  redact: 'Black out text with block characters — the shape stays, the words are gone for good',
  codec: 'Encode and decode Base64, URLs, HTML entities and UTF-8 hex without uploads',
  unicode: 'See every character in your text — code points, names, bytes and escapes — and catch zero-width, bidi, tag and look-alike characters, with normalise, strip and reveal',
  diff: 'Compare text or JSON line by line with word highlights, and export text diffs as a unified patch',
  markdown: 'Live Markdown preview with math and diagrams — export one self-contained HTML file or a PDF',
  time: 'Convert seconds through nanoseconds into precise local, UTC and zoned time',
  cron: 'Read a cron expression in plain English and see its next run times in any time zone',
  dates: 'Convert a date and time between time zones, DST-aware, and do date differences and ISO 8601 duration math',
  pdf: 'Merge, split, convert, compress, watermark, fill and sign, protect, unlock, and strip metadata from PDFs — all client-side',
  image: 'Convert, resize, crop and compress JPEG, PNG, WebP and GIF — batch, with a size target',
  qr: 'Make QR codes for links, Wi-Fi, contacts and events, or read one from an image or paste — all offline',
  exif: 'See the EXIF, GPS, XMP and IPTC hidden in your photos, then strip them without re-encoding — checked by re-reading the output',
  csv: 'Paste or drop a CSV and read it as a real table — sort, search, filter, group, edit and export offline',
  'html-table': 'Pull any HTML table into CSV, JSON or Markdown — colspan and rowspan handled',
  uuid: 'Generate v4, v7 and ULID batches, or inspect any UUID or ULID — version, variant, embedded time, and conversions to ULID, hex and base64url',
  convert: 'Convert between YAML, JSON and TOML with exact big integers, line-and-column errors and a warning for anything lost',
  otp: 'Generate and check TOTP and HOTP codes from a Base32 secret, an otpauth URI, a Google Authenticator export or its QR images — nothing is stored',
  sqlite: 'Open a SQLite file in your browser — browse tables, run SQL, export CSV, JSON or the edited database',
  cidr: 'IPv4 and IPv6 subnet calculator — network, hosts, masks, reverse DNS and IANA special-purpose blocks, plus split, summarise, overlap and range to CIDR',
  binary: 'Decode Protobuf, CBOR and MessagePack from hex, Base64 or a file without a schema — a tree with byte offsets and a linked hex view',
  curl: 'Turn a browser’s Copy as cURL into fetch, Python, Go or raw HTTP — secrets flagged and swapped for placeholders, nothing sent',
  kml: 'Convert Google Earth KML or KMZ to AutoCAD DXF and back — through UTM, Nepal’s MUTM or a Transverse Mercator, Lambert or Mercator grid, with folders as layers',
  land: 'Convert land area between Ropani-Aana-Paisa-Dam, Bigha-Kattha-Dhur, square feet, square metres, hectares and acres — sketch a plot from its measured sides, diagonals and angles, or drop a polygon drawn in Google Earth',
  'nepali-date': 'Convert Bikram Sambat (BS) dates to AD and back for 2000–2083 BS, with a month calendar, the fiscal year and Nepali digits — count the days between two dates or add days, weeks, months and years',
  'json-types': 'Paste JSON samples or JSON Lines and get TypeScript, Zod, JSON Schema, Go or Python types — optional keys, nullables and unions merged from every sample',
  'nepal-coords': 'Convert points between Nepal’s MUTM grid (zones 81°, 84°, 87° E) and GPS latitude/longitude through EPSG:6208 — decimal or DMS, one point or a pasted list exported as CSV',
  'driving-test': 'Practice Nepal’s written driving license exam for Category A & K or B — random 25-question papers weighted like the official one, taken as the real exam or as flashcards that show each answer at once and marked against the 60-mark pass line, or browse all 500 official questions with their answers',
}

/**
 * What people type when they want the tool but its name doesn't say it:
 * comma-separated words and phrases, read by the search (./search.ts) and
 * never shown. Only what the tool really does (Hash has no MD5). The most
 * important come first, because earlier words rank higher, and a phrase of
 * several words lifts the tool for exactly that query.
 */
export const keywords: Record<string, string> = {
  jq: 'json query, json processor, filter json, format json, json formatter, json beautifier, pretty print json, minify json, compact json, json viewer, json to csv, json to tsv',
  jwt: 'json web token, decode token, bearer token, access token, claims, sign token, verify signature, decoder, generator, hs256, rs256, ps256, es256, eddsa, jwk',
  ssl: 'certificate, x509, pem, csr, tls, https, cert decoder, certificate checker, expiry, der, crt, private key, public key, ssh key, openssh, rsa, ecdsa, ed25519, fingerprint, san, chain, pkcs8, spki pin, certificate request',
  hash: 'sha256, checksum, sha1, sha384, sha512, digest, file checksum, verify checksum, sha256sum, hash generator, calculator, calculate sha256',
  regex: 'regexp, regular expression, regex tester, regex to english, explain regex, pattern, test regex, match, find and replace, javascript, checker, redos',
  redact: 'redaction, censor, hide text, mask, black out, anonymise, anonymize, sensitive, personal data, blackout',
  codec: 'base64, hex, base64 decode, base64 encode, url decode, url encode, urldecode, urlencode, base64url, percent encoding, uri, html entities, html escape, unescape, hexadecimal, text to hex, hex to text, encoder, decoder, utf8, text to base64, base64 to text, string to base64, string to hex',
  unicode: 'invisible characters, hidden characters, zero width space, emoji, special characters, character code, code point, remove invisible characters, utf8, utf16, homoglyph, bidi, trojan source, normalize, nfc, nfd, nfkc, nfkd, bom, non breaking space, unicode decoder',
  diff: 'compare, compare text, text diff, compare files, compare two files, compare json, json diff, difference, differences, changes, patch, comparison, diff checker, compare strings',
  markdown: 'md, readme, markdown editor, markdown viewer, markdown to pdf, markdown to html, md to pdf, md to html, latex, katex, math, mermaid, diagram, github flavored, gfm, html to pdf',
  time: 'timestamp, epoch, epoch converter, unix timestamp, posix, timestamp to date, epoch to date, date to timestamp, milliseconds, seconds, microseconds, nanoseconds, iso 8601, current time, now, ms',
  cron: 'crontab, cron job, cron expression, schedule, next run, crontab parser, reader, checker',
  dates: 'timezone, timezone converter, time zone converter, world clock, meeting time, meeting planner, utc, gmt, est, pst, cet, ist, offset, dst, daylight saving, date difference, date calculator, days between dates, days between two dates, days between 2 dates, add days, duration, business days, working days, subtract, weeks between dates, months between dates, add 90 days, utc to nepal time',
  pdf: 'merge pdf, split pdf, compress pdf, sign pdf, password, combine, join, extract pages, remove pages, delete pages, reorder pages, organize, rotate, reduce pdf size, pdf to image, pdf to png, image to pdf, jpg to pdf, png to pdf, pdf to text, extract text, page numbers, watermark, protect, encrypt, lock, unlock, decrypt, signature, fill form, pdf editor, pdf metadata, remove, document, jpeg to pdf, webp to pdf, photo to pdf, picture to pdf, pdf to jpg, pdf to jpeg, pdf converter, pdf merger, pdf compressor, shrink pdf, pdf password remover, electronic signature, e-signature',
  image: 'resize image, crop, compress image, convert image, picture, photo, jpg, jpeg, png, webp, gif, jpg to png, png to jpg, webp to jpg, webp to png, svg to png, avif, bmp, reduce image size, reduce file size, resizer, cropper, compressor, batch, aspect ratio, shrink, optimize',
  qr: 'barcode, wifi qr, wifi, vcard, contact card, url to qr, text to qr, link, scan qr, qr reader, read qr, decode qr, maker, logo, sms, email, phone, location, event, generate qr code, url to qr code, text to qr code',
  exif: 'gps, heic, remove metadata, image metadata, remove exif, strip exif, photo location, remove location, geotag, image, picture, remover, privacy, xmp, iptc, icc, avif, date taken',
  csv: 'excel, spreadsheet, tsv, table, csv editor, convert csv, csv to json, csv to markdown, tsv to csv, open csv, comma separated, tab separated, delimiter, cells, rows, columns, csv reader',
  'html-table': 'html to csv, html table to csv, html table to json, html table to markdown, web table, website, scrape, tsv, colspan',
  uuid: 'guid, uuid generator, guid generator, unique id, random id, identifier, generator, validator, decode uuid, uuid to ulid, ulid to uuid',
  convert: 'yaml to json, json to yaml, toml to json, json to toml, yaml to toml, toml to yaml, yml, yaml validator, json validator, validate json, validate yaml, json formatter, json beautifier, yaml formatter, format, beautify, sort keys, config',
  otp: '2fa, authenticator, google authenticator, mfa, two factor authentication, two step, one time password, verification code, 6 digit code, otpauth, secret, base32, codes, 2fa code generator',
  sqlite: 'sql, db, database, sqlite3, sql query, run sql, sql editor, sqlite browser, csv to sqlite, json to sqlite, csv to sql, json to sql, json to csv, import csv, query, open db, sqlite to csv',
  cidr: 'ip, ip address, ipv4, ipv6, subnet mask, netmask, network, wildcard mask, ip range, range to cidr, ip calculator, subnetting, supernet, summarize, broadcast, hosts, private ip, reverse dns, ptr, split, cidr to ip range, ip range to cidr, overlapping subnets',
  binary: 'protobuf, protocol buffers, cbor, msgpack, messagepack, decode protobuf, proto, hex viewer, hex dump, deserialize, protobuf to json, cbor to json, msgpack to json',
  curl: 'http, http request, curl to python, curl to fetch, curl to javascript, curl to go, python requests, golang, js, copy as curl, headers, curl to code',
  kml: 'google earth, autocad, kmz, cad, dxf to kml, kml to dxf, kmz to dxf, dxf to kmz, map, gis, utm, survey, drawing',
  land: 'ropani, bigha, aana, ana, paisa, dam, kattha, katha, dhur, square feet, sq ft, sqft, square meter, square metre, sqm, acre, hectare, plot area, area calculator, land measurement, google earth, terai',
  'nepali-date': 'bikram sambat, nepali calendar, bs to ad, ad to bs, calendar, patro, miti, vikram samvat, fiscal year, days between dates, nepal, english to nepali date, nepali date to english, nepali date today',
  'json-types': 'typescript, json to typescript, json to ts, zod, json to zod, json schema, json to go, json to python, interface, struct, golang, pydantic, typeddict, generate types, type generator, jsonl, json to json schema',
  'nepal-coords': 'gps, lat long, lat lon, latitude, longitude, coordinate converter, dms, dms to decimal, decimal degrees, easting, northing, survey, epsg 6208',
  'driving-test': 'driving licence, driving test, written test, likhit, mock test, practice test, quiz, traffic signs, road signs, motorcycle, bike, scooter, car, questions',
}

/**
 * Jobs no tool here does although some tool has every word of them ("one time
 * password" plus "code generator"). The search shows its closest tools for
 * exactly these, in any order, but doesn't call them a match. A list, because
 * asking for all words in one entry would doubt the right answer to one query in
 * nine ("base 64", "random uuid generator").
 */
export const notOffered =
  'password generator, generate password, image to text, extract text from image, read text from image, scan text from image, extract text from jpg, extract text from png, jpg to text, png to text, json to excel, csv to excel, ' +
  'protobuf to json, cbor to json, msgpack to json, png to svg, jpg to svg, image to svg, png to bmp, jpg to avif, pdf to html, pdf to markdown, html to markdown, csv to html, json to html, python to curl, fetch to curl, typescript to json, ' +
  'rotate image, merge images, combine images, join images, split image, watermark image, encrypt text, encrypt file, decrypt file, barcode generator, scan barcode, logo generator, what is my ip, excel viewer, excel editor, key generator, secret generator'
