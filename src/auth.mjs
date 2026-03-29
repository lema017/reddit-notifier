/**
 * One-time (or occasional) OAuth login: opens browser, saves refresh token to .token.json
 */
import 'dotenv/config'
import http from 'node:http'
import { randomBytes } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawn } from 'node:child_process'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.join(__dirname, '..')
const TOKEN_FILE = path.join(ROOT, '.token.json')

const clientId = process.env.REDDIT_CLIENT_ID
const clientSecret = process.env.REDDIT_CLIENT_SECRET
const redirectUri = process.env.REDDIT_REDIRECT_URI || 'http://127.0.0.1:3456/callback'
const userAgent = process.env.REDDIT_USER_AGENT || 'reddit-value-scout/0.1'

const SCOPES = ['identity', 'read', 'mysubreddits'].join(' ')

if (!clientId || !clientSecret) {
  console.error('Set REDDIT_CLIENT_ID and REDDIT_CLIENT_SECRET in .env (see .env.example)')
  process.exit(1)
}

const state = randomBytes(16).toString('hex')

function parseQuery(url) {
  const u = new URL(url, 'http://127.0.0.1')
  const q = Object.fromEntries(u.searchParams.entries())
  return q
}

async function exchangeCode(code) {
  const auth = Buffer.from(`${clientId}:${clientSecret}`, 'utf8').toString('base64')
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    code,
    redirect_uri: redirectUri,
  })
  const res = await fetch('https://www.reddit.com/api/v1/access_token', {
    method: 'POST',
    headers: {
      Authorization: `Basic ${auth}`,
      'Content-Type': 'application/x-www-form-urlencoded',
      'User-Agent': userAgent,
    },
    body: body.toString(),
  })
  if (!res.ok) {
    const t = await res.text()
    throw new Error(`exchange failed ${res.status}: ${t}`)
  }
  return res.json()
}

function openBrowser(url) {
  const cmd =
    process.platform === 'darwin' ? ['open', url] : process.platform === 'win32' ? ['cmd', '/c', 'start', url] : ['xdg-open', url]
  spawn(cmd[0], cmd.slice(1), { detached: true, stdio: 'ignore' }).unref?.()
}

const authUrl =
  `https://www.reddit.com/api/v1/authorize?` +
  new URLSearchParams({
    client_id: clientId,
    response_type: 'code',
    state,
    redirect_uri: redirectUri,
    duration: 'permanent',
    scope: SCOPES,
  }).toString()

const server = http.createServer(async (req, res) => {
  if (!req.url?.startsWith('/callback')) {
    res.writeHead(404)
    res.end()
    return
  }
  const q = parseQuery(req.url)
  if (q.state !== state) {
    res.writeHead(400)
    res.end('Invalid state')
    return
  }
  if (q.error) {
    res.writeHead(400)
    res.end(`OAuth error: ${q.error}`)
    server.close()
    return
  }
  try {
    const token = await exchangeCode(q.code)
    await fs.writeFile(
      TOKEN_FILE,
      JSON.stringify(
        {
          access_token: token.access_token,
          refresh_token: token.refresh_token,
          expires_at: Date.now() + (token.expires_in || 3600) * 1000,
        },
        null,
        2
      ),
      'utf8'
    )
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    res.end('<p>Reddit linked. You can close this tab and return to the terminal.</p>')
    console.log('Saved tokens to .token.json')
  } catch (e) {
    res.writeHead(500)
    res.end(String(e.message))
    console.error(e)
  }
  server.close()
})

server.listen(3456, '127.0.0.1', () => {
  console.log('Listening on http://127.0.0.1:3456/callback')
  console.log('Opening browser. Log in and approve the app.\n')
  console.log('If the browser does not open, visit:\n', authUrl, '\n')
  openBrowser(authUrl)
})
