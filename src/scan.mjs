/**
 * Scan subscribed subreddits for threads where you might add value; notify (macOS Notification Center + console).
 */
import 'dotenv/config'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  getEnv,
  refreshAccessToken,
  redditGet,
  formatPostsHot,
  formatCommentsListing,
} from './reddit-api.mjs'
import { parseInterestKeywords, heuristicScore, openAiValueScore } from './analyze.mjs'
import { notify } from './notify.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.join(__dirname, '..')
const TOKEN_FILE = path.join(ROOT, '.token.json')
const SEEN_FILE = path.join(ROOT, '.seen.json')

const clientId = process.env.REDDIT_CLIENT_ID
const clientSecret = process.env.REDDIT_CLIENT_SECRET
const userAgent = getEnv('REDDIT_USER_AGENT', 'reddit-value-scout/0.1')

const maxSubs = Number(getEnv('MAX_SUBREDDITS', '8'))
const postsPerSub = Number(getEnv('POSTS_PER_SUB', '5'))
const topComments = Number(getEnv('TOP_COMMENTS_PER_POST', '12'))
const interests = parseInterestKeywords(getEnv('INTEREST_KEYWORDS', ''))

const openaiKey = process.env.OPENAI_API_KEY
const openaiModel = getEnv('OPENAI_MODEL', 'gpt-4o-mini')

const OPENAI_NOTIFY_MIN = 7

async function loadSeen() {
  try {
    const raw = await fs.readFile(SEEN_FILE, 'utf8')
    const arr = JSON.parse(raw)
    return new Set(Array.isArray(arr) ? arr : [])
  } catch {
    return new Set()
  }
}

async function saveSeen(set) {
  const arr = [...set].slice(-800)
  await fs.writeFile(SEEN_FILE, JSON.stringify(arr), 'utf8')
}

async function getValidAccessToken() {
  let raw
  try {
    raw = await fs.readFile(TOKEN_FILE, 'utf8')
  } catch {
    console.error('No .token.json — run: npm run auth')
    process.exit(1)
  }
  const t = JSON.parse(raw)
  if (!t.refresh_token) {
    console.error('.token.json missing refresh_token — run npm run auth again')
    process.exit(1)
  }
  if (t.expires_at > Date.now() + 60_000) {
    return t.access_token
  }
  const refreshed = await refreshAccessToken({
    clientId,
    clientSecret,
    refreshToken: t.refresh_token,
    userAgent,
  })
  const next = {
    access_token: refreshed.access_token,
    refresh_token: refreshed.refresh_token || t.refresh_token,
    expires_at: Date.now() + (refreshed.expires_in || 3600) * 1000,
  }
  await fs.writeFile(TOKEN_FILE, JSON.stringify(next, null, 2), 'utf8')
  return next.access_token
}

async function main() {
  if (!clientId || !clientSecret) {
    console.error('Set REDDIT_CLIENT_ID and REDDIT_CLIENT_SECRET in .env')
    process.exit(1)
  }

  const token = await getValidAccessToken()
  const seen = await loadSeen()
  let newHits = 0

  const me = await redditGet('/api/v1/me', token, userAgent)
  console.log(`Signed in as /u/${me.name}`)

  const subsData = await redditGet(
    `/subreddits/mine/subscriber?limit=100&raw_json=1`,
    token,
    userAgent
  )
  const subs = (subsData?.data?.children ?? [])
    .map((c) => c.data?.display_name)
    .filter(Boolean)
    .slice(0, maxSubs)

  if (!subs.length) {
    console.log('No subscribed subreddits returned (check scopes: read, mysubreddits).')
    return
  }

  console.log(`Scanning ${subs.length} subreddits…`, subs.join(', '))

  for (const sub of subs) {
    const hot = await redditGet(
      `/r/${encodeURIComponent(sub)}/hot?limit=${postsPerSub}&raw_json=1`,
      token,
      userAgent
    )
    const posts = formatPostsHot(hot)

    for (const post of posts) {
      if (post.stickied) continue
      const fullname = post.name
      if (seen.has(fullname)) continue

      let commentBodies = []
      try {
        if ((post.num_comments || 0) > 0) {
          const listing = await redditGet(
            `/r/${encodeURIComponent(sub)}/comments/${post.id}?limit=${topComments}&depth=1&sort=confidence&raw_json=1`,
            token,
            userAgent
          )
          const comments = formatCommentsListing(listing)
          commentBodies = comments.slice(0, topComments)
        }
      } catch (e) {
        console.warn(`  comments ${sub}/${post.id}:`, e.message)
      }

      const { score: hScore, reasons } = heuristicScore({
        title: post.title || '',
        selftext: post.selftext || '',
        comments: commentBodies,
        interests,
      })

      let detail = `heuristic=${hScore} [${reasons.join(', ')}]`
      let gptScore = null
      let gptReason = ''

      if (openaiKey && hScore >= 4) {
        try {
          const sample = commentBodies.map((c) => `- ${(c.body || '').slice(0, 400)}`).join('\n')
          const gpt = await openAiValueScore({
            title: post.title,
            selftext: post.selftext || '',
            commentSample: sample,
            model: openaiModel,
            apiKey: openaiKey,
          })
          gptScore = gpt.score
          gptReason = gpt.reason
          detail += ` | gpt=${gptScore} "${gptReason}"`
        } catch (e) {
          console.warn('OpenAI skip:', e.message)
        }
      }

      const url = `https://www.reddit.com${post.permalink || `/r/${sub}/comments/${post.id}/`}`
      // Notify if strong heuristic match, or (optional) OpenAI thinks it's high-value
      const notifyOk =
        hScore >= 6 || (gptScore != null && gptScore >= OPENAI_NOTIFY_MIN)

      if (notifyOk) {
        seen.add(fullname)
        newHits += 1
        notify(`r/${sub} — worth a look`, `${post.title}\n${detail}\n${url}`)
      }
    }
  }

  await saveSeen(seen)
  console.log(`Done. ${newHits} notification(s). Tracked ${seen.size} seen threads in .seen.json`)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
