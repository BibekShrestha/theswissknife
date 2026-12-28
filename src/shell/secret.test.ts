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
    '[Interface]\nPrivateKey = bTRkZXV3wOQ=\nAddress = 10.0.0.2/32',
    'PresharedKey=bTRkZXV3wOQ=',
    'otpauth://totp/Test:a?secret=MADEUP',
    'OTPAUTH-MIGRATION://offline?data=MADEUP',
    'https://example.com/qr?text=otpauth%3A%2F%2Ftotp%2FTest%3Fsecret%3DMADEUP',
    jwt,
    `"${jwt}"`,
    `https://example.com/?x=${jwt}`,
    'Bearer m4deupm4deup',
    `Authorization: Basic ${btoa('user:madeup')}`,
    `Basic ${btoa('user:madeup')}`,
    'WIFI:T:WPA;S:Home;P:madeup;;',
    'wifi:p:madeup;s:Home;;',
    'https://user:madeup@example.com/',
    'postgres://app:madeup@db:5432/x',
    'https://m4deupm4deupm4deupm4deup@example.com/repo.git',
    'password=m4deup9',
    'DB_PASSWORD=m4deup9',
    'export POSTGRES_PASSWORD="m4deup9"',
    'aws_secret_access_key = m4deup/x',
    'passwd: m4deup9',
    '"pwd": "m4deup9"',
    'secret: m4deup9',
    '{"token":"m4deup9"}',
    '{"access_token": "m4deup9"}',
    '"accessToken" : "m4deup9"',
    "apiKey: 'm4deup9'",
    '{\\"client_secret\\":\\"m4deup9\\"}',
    'private_key: m4deup9',
    'https://example.com/?a=1&api_key=m4deup9',
    'https://example.com/?pwd=m4deup9',
    'https://example.com/#access_token=m4deup9',
    'kind: Secret\ndata:\n  password: bTRkZXV3wOQ=',
    'PWD=/home/me\nDB_PASSWORD=m4deup9',
    'postgres://app:ab%2Fcd12Q9@db.example.com:5432/x',
    'https://user:p%23cd12Q9@example.com/',
    'https://example.com/?password=%26abc9def',
    'db:\n  password: |\n    m4deup9',
    'stringData:\n  password: >-\n    m4deup9',
    '{"password":\n  "m4deup9"}',
    'mysql -u me --password=m4deup9 db',
    'login: {user: me, password: m4deup9}',
    '+  password: m4deup9',
    'Password: m4deup9',
    'DISCORD_TOKEN=MTk4NjIyNDgzNDcx.Cl2FMQ.madeup_madeup',
    'VAULT_TOKEN=madeup',
    'Password:\u00a0m4deup9',
    'const password: string = "x"\nconst apiKey = "m4deup9"',
    "$config['password'] = 'm4deup9'",
    '{"url":"mysql:\\/\\/root:madeup@db\\/x"}',
    `ghp_${'m4deup'.repeat(6)}`,
    `AKIA${'M4DEUP99'.repeat(2)}`,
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
    'PWD=/home/me2/x1\nOLDPWD=/tmp',
    'const names = tokens.map(token => token.text)',
    'const token = tokens[i]\nconst token = next\n  token = next',
    'function f(token: IToken) {}\nclass A {\n  password: Password\n  token: IToken;\n}',
    "Uncaught SyntaxError: Unexpected token: '}'\nUnexpected token: 'export'",
    '<td>Forgot your password: ask IT</td>\nPassword: ask the IT desk',
    '{"next_page_token": "abc", "nextPageToken": "abc"}',
    '{"password": "Password", "token": "Token"}',
    'login({\n  password: password,\n  token: user.token,\n  secret: secret\n})',
    'permissions:\n  id-token: write',
    // kept on purpose: too often a label, a message or a word of code
    'password: madeup',
    '{"password": "Enter your password", "token": "Mot de passe", "secret": "Passwort"}',
    "errors.password = 'Password is required'\n'password' => 'required|min:8'",
    "{ token: 'keyword', foreground: '0000ff' }",
    'raise ValueError("Invalid token: " + repr(tok2))\nconsole.log("token: " + token2)\ngetpass(prompt="Password: ", stream=None)',
    'DATABASE_URL=postgres://${DB_USER}:${DB_PASSWORD}@db:5432/app',
    '"postgres://%s:%s@%s/%s" https://oauth2:$TOKEN@gitlab.com/x.git f"postgresql://{user}:{password}@{host}"',
    'TOKEN="$1"\nexport TOKEN="$GITHUB_TOKEN"\nPASSWORD=%PASSWORD%\nMAX_TOKENS=4096\nTOKEN_TTL=3600',
    'Send `Authorization: Bearer token` with it',
    '  token = 0;\n  token: u32,\n  secret: Uint8Array\nINVALID_TOKEN: 498,\npassword = sha256(value)',
    '.show-password:focus{outline:0}',
    "busy ? 'Working' : hmac ? 'Random secret' : 'Generate keypair'",
    'function a(e,t){this.token=e;t.password=n.password;return t.token=e.x}',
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
    expect(carriesSecret({ left: 'a', right: 'password=m4deup9' })).toBe(true)
    expect(carriesSecret([{ text: 'a' }, { text: jwt }])).toBe(true)
    expect(carriesSecret({ name: 'id', bytes: bytes('-----BEGIN PRIVATE KEY-----') })).toBe(true)
    expect(carriesSecret(new Uint8Array([0xff, 0xfe, ...[...'password=m4deup9'].flatMap((c) => [c.charCodeAt(0), 0])]))).toBe(true)
    expect(carriesSecret({ password: 'a field name is not text', count: 3, file: null, on: true })).toBe(false)
    expect(carriesSecret(bytes('plain'))).toBe(false)
  })

  it('looks in binary files only for what cannot be chance', () => {
    const binary = (text: string) => new Uint8Array([0x50, 0x4b, 3, 4, 0, 0, ...new TextEncoder().encode(`\n${text}`)])
    expect(carriesSecret(binary('pwd=9x9x9x9x'))).toBe(false)
    expect(carriesSecret(binary('-----BEGIN PRIVATE KEY-----'))).toBe(true)
  })
})
