# WhatsApp Auto Responder

A WhatsApp auto-responder that texts like you, only in the chats or groups you connect, and gives you an end-of-day summary with your to-dos. A React Native app controls it.

## Start the server

Use Node.js 22 or later and npm. Run one server process per WhatsApp session, on a persistent local filesystem.

```sh
npm ci
cp .env.example .env
```

If `.env` already exists, update it instead of replacing it. Set `GROQ_API_KEY` to your Groq key and `CONTROL_API_KEY` to a private random token. Generate a token with:

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

```sh
npm start
```

Scan the terminal QR code from WhatsApp → Linked devices. The server reuses the private `auth_info/` session on future starts. Keep that directory and `.env` out of source control and restrict access to the server account.

The API listens on `127.0.0.1:3000` by default. To use a physical phone on a trusted local network, explicitly set `HOST=0.0.0.0`, allow the port through your firewall, and use your computer's LAN address in the app. For release builds and remote access, put the server behind HTTPS; keep its unencrypted port private. CORS is disabled unless `CONTROL_ALLOWED_ORIGINS` contains a comma-separated list of allowed browser origins. The native app does not need CORS.

| Environment variable | Default | Purpose |
| --- | --- | --- |
| `GROQ_API_KEY` | Required | Groq inference credential |
| `CONTROL_API_KEY` | Required | Shared app authentication token |
| `GROQ_MODEL` | `openai/gpt-oss-20b` | Groq chat model |
| `HOST` | `127.0.0.1` | Bind address |
| `PORT` | `3000` | Control API port |
| `LOG_LEVEL` | `info` | Pino logging level |
| `CONTROL_ALLOWED_ORIGINS` | Empty | Optional browser CORS allowlist |
| `SUMMARY_TIME` | `21:00` | Local time (24-hour) for the daily summary |

The previous default, `llama-3.1-8b-instant`, was [retired for free and developer accounts](https://console.groq.com/docs/deprecations). The new default uses Groq's recommended replacement. Model availability depends on your account; override it when necessary.

## Start the app

The control app is a React Native (Expo Router) app in `Whatsapp-bot/`. Use Node.js 22 or later:

```sh
cd Whatsapp-bot
npm ci
npm start
```

Scan the QR code with **Expo Go** on your phone (or press `a` for an Android emulator / `i` for the iOS simulator). On first launch, enter the server address reachable from the phone and your `CONTROL_API_KEY`; they are stored in the device's secure keychain. A physical phone needs the computer's LAN address (for example `http://192.168.1.20:3000`) and the server started with `HOST=0.0.0.0`; an Android emulator reaches the host at `http://10.0.2.2:3000`. For standalone builds, use `npx expo prebuild` or EAS Build, set your own app identifier, and serve the API over HTTPS.

1. Check **WhatsApp connected** at the top of the app.
2. Open **Chats → Connect a chat** and pick a group or a person. Your groups, your contacts, and people you chat with are listed; contacts and chats come from WhatsApp's sync when you link the server, plus anyone who messages you later. You can also enter a chat ID (`…@s.whatsapp.net`, `…@lid`, or `…@g.us`).
3. Under **Your voice**, describe anything your texts don't show: who you are, what it may agree to, topics to avoid.
4. Turn on **Auto-reply** on the Home tab. It only ever texts in connected chats.
5. Each evening, open **Summary** (or your WhatsApp “Message yourself” chat) for the recap and to-do list. Tick to-dos off as you finish them.

## How replies sound like you

- Each reply reads the other person's **last three texts**, plus whatever you said in between, so it answers the conversation rather than one message.
- It copies your texting style from up to 15 of **your own recent messages** in connected chats, preferring the current chat. Its own auto-replies are never used as examples. Until you have sent some messages in a connected chat, it falls back to short, casual replies.
- If the person sends several messages quickly, it sends one reply to all of them. If you start typing and send a message yourself, its pending reply is dropped.
- Typing time scales with reply length. In groups it quotes the message it answers; in one-to-one chats it doesn't.

## Daily summary

At `SUMMARY_TIME` (default `21:00`, server local time) the server summarizes the day's conversations in connected chats, lists your to-dos (promises, unanswered questions, plans), saves them, and sends them to your own WhatsApp “Message yourself” chat if anything was said. You can regenerate today's summary or view the last 30 days in the app; ticks are kept when you regenerate.

## Reliability behavior

- Only live `notify` messages in connected chats can trigger replies. Own messages, history batches, non-text content, empty text, oversized text, and messages older than two minutes never trigger replies. A newer message from the person, or one from you, supersedes a pending reply.
- Duplicate message IDs are suppressed for ten minutes within a running process, using a bounded cache. Group participant IDs are included in the key.
- Messages run sequentially per chat, with up to three chats processing concurrently and at most 100 queued or running replies. Excess work is dropped and counted as skipped. Work older than two minutes expires.
- Pending replies are checked again after inference and typing delay. Pausing, changing settings, removing access, replacing a connection, or shutting down cancels pending sends. A send already handed to WhatsApp cannot be recalled.
- AI requests have a 30-second timeout, one SDK retry, and a 2048-token output cap. Empty or failed completions send nothing. Presence failures do not prevent a valid reply. Uncertain WhatsApp sends are not automatically retried, to avoid duplicate deliveries.
- Configuration changes are validated, serialized, written to a private temporary file, flushed, and atomically renamed before success is returned. Failed saves keep the previous in-memory settings. Invalid existing configuration fails startup with a repair instruction; it is never silently replaced. Missing configuration starts paused with no allowed chats.
- Connections retry with exponential backoff up to 30 seconds. Logout, replacement by another session, invalid credentials, and forbidden sessions require operator attention instead of an endless reconnect loop. Termination signals cancel reconnects and pending sends.

`config.json` stores your settings and survives restarts. Back it up along with your session, and do not edit it while the server is running. Runtime settings are excluded from Git; keep private prompts and chat IDs in this local file. A fresh checkout starts paused with no allowed chats and creates the file when settings are saved. Counters and duplicate suppression are in memory and reset on restart.

Text messages in **connected chats only** (yours, theirs, and auto-replies) are kept in `data/chats/` as one private JSONL file per day for 7 days, and summaries in `data/summaries/` for 30 days. They are logged while auto-reply is paused too, so summaries and voice learning stay complete. Messages in other chats are never stored. For the chat picker, the server keeps a directory of contact names, IDs, and last-activity times (no message content) in `data/chats/directory.json`. `data/` is excluded from Git. Recent messages from the chat and your recent texts are sent to Groq with each reply, and the day's connected-chat log is sent when a summary is generated.

## Control API

All routes require `x-api-key: <CONTROL_API_KEY>`. Responses are JSON and must not be cached. Mutations return success only after persistence.

| Method | Route | JSON body |
| --- | --- | --- |
| GET | `/status` | None; returns settings and `runtime` |
| POST | `/toggle` | `{"isActive": true}` (explicit, idempotent state) |
| POST | `/prompt` | `{"newPrompt": "Be concise and helpful."}` |
| POST | `/chats/add` | `{"jid": "15551234567@s.whatsapp.net", "name": "Ann"}` (`name` optional) |
| POST | `/chats/remove` | `{"jid": "15551234567@s.whatsapp.net"}` |
| GET | `/chats/available` | None; your groups and recent contacts, each with `connected` |
| GET | `/summary?day=YYYY-MM-DD` | None; `{day, summary, days}` (`day` defaults to today) |
| POST | `/summary/generate` | `{"day": "2026-11-24"}` (optional `day`) |
| POST | `/summary/todo` | `{"day": "2026-11-24", "index": 0, "done": true}` |

`/status` also returns `chatNames`. `runtime` includes `connection`, `reconnectAttempts`, `received`, `sent`, `failed`, `skipped`, `pending`, and `styleSamples`. Errors use `{"error":"..."}` with 400 for validation, 401 for authentication, 404 for a missing to-do, 413 for size limits, 500 for storage errors, 502 when WhatsApp or the AI service fails, and 503 when WhatsApp is not connected. Prompt length is limited to 8000 characters and the allowlist to 1000 IDs. Clients using the old bodyless `/toggle` route must update to the explicit-state API.

## Verification

```sh
npm run check
npm test
npm audit --omit=dev
cd Whatsapp-bot
npm run typecheck
npx expo lint
npm test
```

Backend tests use temporary settings and logs, fake WhatsApp sockets and inference, and a real loopback HTTP API. App tests cover authenticated requests, timeouts, error recovery, first-run setup, control locking, the chat picker, to-do ticking, and preserving draft instructions. They do not send real WhatsApp messages or spend inference credits. GitHub Actions runs both suites.

## Operational limits

Baileys is an unofficial WhatsApp Web client; WhatsApp changes, account restrictions, session invalidation, network outages, and Groq rate limits can interrupt service. This project cannot promise uninterrupted operation, exactly-once delivery across crashes, or correct AI responses in every case. Use an account and contacts appropriate for automated replies, and validate generated answers for your intended use. Incoming text and your reply instructions are sent to Groq.

For a logged-out or invalid session, stop the server, back up `auth_info/`, move the old session aside, restart, and scan a new QR code. If a connection was replaced, stop the competing process before restarting. Protect the QR code and session files as account credentials.
