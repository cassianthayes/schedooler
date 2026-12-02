# schedooler

Mirror schedule from MAX to Telegram.

## Setup

```bash
npx wrangler d1 create schedooler --location=eeur
npx wrangler d1 execute schedooler --file=schema.sql --remote
npx wrangler secret put TELEGRAM_BOT_TOKEN     # from @BotFather
npx wrangler secret put TELEGRAM_CHAT_ID       # target channel, e.g. @channel
npx wrangler secret put TELEGRAM_ALERT_USER_ID # optional user id for alerts
npx wrangler secret put MAX_CHANNEL_URL        # e.g. https://max.ru/<channel>
npx wrangler deploy
```

The bot must be able to send messages in the target channel.

## How it works

The Worker runs on a cron schedule, reads a public MAX channel's SvelteKit data
endpoint, selects new posts that match a keyword and contain exactly one photo,
and forwards the photo to Telegram with the post text as the caption. Posts are
deduplicated by URL in D1, so edits are ignored and the first run only records a
baseline.

## Local development

```bash
cp .env.example .env
npx wrangler d1 execute schedooler --file=schema.sql --local
npx wrangler dev --test-scheduled
curl "http://localhost:8787/__scheduled?cron=*+4-17+*+*+*"
```

`wrangler dev` reads `.env`, so local runs call the real MAX and Telegram APIs.
