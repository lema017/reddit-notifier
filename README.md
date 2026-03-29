# reddit-notifier

Scan Reddit subreddits you subscribe to (OAuth), score threads where you might add value, and get macOS notifications.

## Setup

1. Copy `.env.example` to `.env` and fill in Reddit app credentials (`https://www.reddit.com/prefs/apps`). Redirect URI must be `http://127.0.0.1:3456/callback`.
2. `npm install`
3. `npm run auth` — complete login in the browser
4. `npm run scan`

Optional: set `OPENAI_API_KEY` in `.env` for smarter scoring; tune `INTEREST_KEYWORDS` and limits in `.env`.

## Scripts

- `npm run auth` — save OAuth tokens to `.token.json`
- `npm run scan` — fetch hot posts, analyze, notify

Requires Node 18+.
