import { describe, expect, it } from 'vitest'
import { carriesSecret, holdsSecret } from './secret'

// Made-up values throughout.
const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ0ZXN0In0.c2lnbmF0dXJlLW1hZGUtdXA'

describe('holdsSecret', () => {
  it.each([
    '-----BEGIN PRIVATE KEY-----\nMADEUP\n-----END PRIVATE KEY-----',
    'before\n-----BEGIN RSA PRIVATE KEY-----\nMADEUP',
    '-----BEGIN OPENSSH PRIVATE KEY-----\nMADEUP',
    '-----BEGIN PGP PRIVATE KEY BLOCK-----\nMADEUP',
    `client-key-data: ${btoa('-----BEGIN PRIVATE KEY-----\nMADEUP')}`,
    btoa('-----BEGIN RSA PRIVATE KEY-----\nMADEUP'),
    btoa('-----BEGIN EC PRIVATE KEY-----\nMADEUP'),
    btoa('-----BEGIN DSA PRIVATE KEY-----\nMADEUP'),
    btoa('-----BEGIN ENCRYPTED PRIVATE KEY-----\nMADEUP'),
    btoa('-----BEGIN OPENSSH PRIVATE KEY-----\nMADEUP'),
    '[Interface]\nPrivateKey = bWFkZXVw=\nAddress = 10.0.0.2/32',
    'PresharedKey=bWFkZXVw=',
    'otpauth://totp/Test:a?secret=MADEUP',
    'OTPAUTH-MIGRATION://offline?data=MADEUP',
    'https://example.com/qr?text=otpauth%3A%2F%2Ftotp%2FTest%3Fsecret%3DMADEUP',
    jwt,
    `"${jwt}"`,
    `https://example.com/?x=${jwt}`,
    'Authorization: Bearer madeupvalue',
    'Bearer m4deupm4deup',
    `Authorization: Basic ${btoa('user:madeup')}`,
    `Basic ${btoa('user:madeup')}`,
    'WIFI:T:WPA;S:Home;P:madeup;;',
    'wifi:p:madeup;s:Home;;',
    'https://user:madeup@example.com/',
    'postgres://app:madeup@db:5432/x',
    'https://m4deupm4deupm4deupm4deup@example.com/repo.git',
    'password=madeup',
    'DB_PASSWORD=madeup',
    'export POSTGRES_PASSWORD="madeup"',
    'aws_secret_access_key = madeup',
    'passwd: madeup',
    '"pwd": "madeup"',
    'secret: madeup',
    '{"token":"madeup"}',
    '{"access_token": "madeup"}',
    '"accessToken" : "madeup"',
    "apiKey: 'madeup'",
    '"password": "(madeup"',
    '{\\"client_secret\\":\\"madeup\\"}',
    'private_key: madeup',
    'https://example.com/?a=1&api_key=madeup',
    'https://example.com/?pwd=madeup',
    'https://example.com/#access_token=madeup',
    'kind: Secret\ndata:\n  password: bWFkZXVw',
    'PWD=/home/me\nDB_PASSWORD=madeup',
  ])('finds %s', (text) => {
    expect(holdsSecret(text)).toBe(true)
    expect(holdsSecret(`${'line of text\n'.repeat(50)}${text}`)).toBe(true)
  })

  it.each([
    '',
    'https://example.com/menu?ref=table#top',
    'Ask for the key at the desk: WIFI: free',
    'WIFI:T:nopass;S:Cafe;;',
    'me@example.com https://medium.com/@me ssh://git@example.com/repo',
    '-----BEGIN PUBLIC KEY-----\nMADEUP',
    '-----BEGIN CERTIFICATE-----\nMADEUP',
    btoa('-----BEGIN RSA PUBLIC KEY-----\nMADEUP'),
    btoa('-----BEGIN CERTIFICATE-----\nMADEUP'),
    'Basic information about the Bearer authentication scheme',
    'eyJhbGciOiJIUzI1NiJ9',
    'password=',
    'password=&user=me',
    '{"password": "", "token": null, "secret": {"name": "x"}, "tokens": 512}',
    'interface Login { password: string; token?: string }',
    'secret:\n  secretName: web-tls',
    'secretName: web-tls',
    'const token = await getToken()\nconst secret = readSecret(name)\nconst pwd = req.body.pwd',
    'token === other && password == other',
    'PASSWORD=${PASSWORD} token={{ token }} password=<your password> secret=***',
    'password=[^&]*|token=(?<value>\\w+)|secret=.+',
    'PWD=/home/me\nOLDPWD=/tmp',
  ])('leaves %s', (text) => expect(holdsSecret(text)).toBe(false))

  // Quadratic patterns would take minutes here; the limit leaves room for a slow runner.
  it.each(['eyJ', '-eyJ-', 'WIFI:;', '://a:', 'basic aaaaaaaa ', 'bearer aaaaaaaaaaaa', 'password: ', 'token=a.a.a.a.a(', '-----BEGIN A', '%41%2', 'a', ' '])('reads a megabyte of %j in time', (unit) => {
    const text = unit.repeat(Math.ceil(1e6 / unit.length))
    const start = performance.now()
    holdsSecret(text)
    holdsSecret(`password${text}`)
    expect(performance.now() - start).toBeLessThan(3000)
  }, 60_000)
})

describe('carriesSecret', () => {
  it('looks into objects, lists and file bytes', () => {
    const bytes = (text: string) => new TextEncoder().encode(text)
    expect(carriesSecret({ left: 'a', right: 'password=madeup' })).toBe(true)
    expect(carriesSecret([{ text: 'a' }, { text: jwt }])).toBe(true)
    expect(carriesSecret({ name: 'id', bytes: bytes('-----BEGIN PRIVATE KEY-----') })).toBe(true)
    expect(carriesSecret(new Uint8Array([0xff, 0xfe, ...[...'password=madeup'].flatMap((c) => [c.charCodeAt(0), 0])]))).toBe(true)
    expect(carriesSecret({ password: 'a field name is not text', count: 3, file: null, on: true })).toBe(false)
    expect(carriesSecret(bytes('plain'))).toBe(false)
  })
})
