/**
 * Heuristic + optional OpenAI: does this thread look like somewhere you could add value?
 */

const QUESTION_RE =
  /\?|\bhow (do|can|should|would|to)\b|\bwhat (is|'s|are|should)\b|\bany (tips|advice|ideas)\b|\bstuck\b|\bhelp (me|a brother)\b|\brecommend\b|\bvs\.?\b|\bbest \w+ for\b/i

export function parseInterestKeywords(raw) {
  if (!raw || typeof raw !== 'string') return []
  return raw
    .split(/[,|]/)
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
}

export function heuristicScore({ title, selftext, comments, interests }) {
  const text = [title, selftext, ...comments.map((c) => c.body)].join('\n').toLowerCase()
  let score = 0
  const reasons = []

  if (QUESTION_RE.test(title + ' ' + selftext)) {
    score += 3
    reasons.push('question_or_advice_shape')
  }

  for (const kw of interests) {
    if (kw && text.includes(kw)) {
      score += 2
      reasons.push(`interest:${kw}`)
    }
  }

  const n = comments.length
  if (n >= 1 && n <= 20) {
    score += 1
    reasons.push('thread_not_saturated')
  }

  return { score, reasons }
}

export async function openAiValueScore({ title, selftext, commentSample, model, apiKey }) {
  const sys =
    'You judge if a knowledgeable Reddit user could leave a helpful, non-spam comment. ' +
    'Reply with JSON only: {"score":0-10,"one_line_reason":string}'

  const user = `Title: ${title}\nPost:\n${(selftext || '').slice(0, 2000)}\n\nTop comments (sample):\n${commentSample.slice(0, 4000)}`

  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: model || 'gpt-4o-mini',
      messages: [
        { role: 'system', content: sys },
        { role: 'user', content: user },
      ],
      temperature: 0.2,
      max_tokens: 120,
    }),
  })

  if (!res.ok) {
    const t = await res.text()
    throw new Error(`OpenAI ${res.status}: ${t.slice(0, 400)}`)
  }
  const data = await res.json()
  const raw = data?.choices?.[0]?.message?.content?.trim() || '{}'
  const json = JSON.parse(raw.replace(/^```json\s*|\s*```$/g, ''))
  return {
    score: Number(json.score) || 0,
    reason: String(json.one_line_reason || ''),
  }
}
