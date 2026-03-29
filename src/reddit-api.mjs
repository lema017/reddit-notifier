/**
 * Reddit OAuth2 + Data API helpers (user context).
 */

const TOKEN_URL = 'https://www.reddit.com/api/v1/access_token'
const OAUTH_BASE = 'https://oauth.reddit.com'

export function getEnv(name, fallback = '') {
  const v = process.env[name]
  return v != null && v !== '' ? v : fallback
}

export async function refreshAccessToken({ clientId, clientSecret, refreshToken, userAgent }) {
  const auth = Buffer.from(`${clientId}:${clientSecret}`, 'utf8').toString('base64')
  const body = new URLSearchParams({
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
  })
  const res = await fetch(TOKEN_URL, {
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
    throw new Error(`Token refresh failed ${res.status}: ${t}`)
  }
  return res.json()
}

export async function redditGet(path, accessToken, userAgent) {
  const url = path.startsWith('http') ? path : `${OAUTH_BASE}${path}`
  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'User-Agent': userAgent,
    },
  })
  if (!res.ok) {
    const t = await res.text()
    throw new Error(`Reddit GET ${path} → ${res.status}: ${t.slice(0, 500)}`)
  }
  return res.json()
}

export function formatPostsHot(data) {
  const children = data?.data?.children ?? []
  return children.map((c) => c.data).filter(Boolean)
}

export function formatCommentsListing(data) {
  /** Reddit returns [post, comments]; we want the comments listing */
  if (!Array.isArray(data) || data.length < 2) return []
  const children = data[1]?.data?.children ?? []
  const out = []
  for (const c of children) {
    if (c.kind !== 't1') continue
    const b = c.data?.body
    if (b && b !== '[removed]' && b !== '[deleted]') out.push(c.data)
  }
  return out
}
