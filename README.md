# DevDukaan.in Visit

DevDukaan.in is a responsive agency website built with React and Vite. Its shared enquiry form submits to a small Express API, which forwards enquiries to the configured Telegram chat without exposing the bot token to the browser.

## Local development

Copy `.env.example` to `.env` and set your Telegram bot token and chat ID. Then install dependencies. Start the frontend and CareerPilot API in separate terminals:

```sh
npm install
npm run dev
```

In a second terminal run:

```sh
npm run dev:api
```

Vite runs at `http://localhost:5173` and proxies CareerPilot requests to the ASP.NET Core API at `http://localhost:5181`. The existing enquiry endpoint continues to use its separate Express/Netlify API. The CareerPilot API reads its database and JWT settings from ASP.NET Core configuration. Keep production secrets in the API host's environment settings.

The form calls `POST /api/enquiry`. To find the correct chat ID, start a conversation with [@DevdukaanAdmin_bot](https://t.me/DevdukaanAdmin_bot), send the bot a message, then inspect the `chat.id` in the bot's `getUpdates` response. For a group, add the bot, send a message in the group, and use that group's `chat.id` (usually a negative number). Never put the bot token in frontend code or publish it.

## Test an enquiry locally

1. Copy `.env.example` to `.env` and set valid `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` values.
2. Run `npm run dev`.
3. Open `http://localhost:5173`, submit the contact form, and confirm the message arrives in the configured Telegram chat.

The API validates all four form fields, limits request size, times out Telegram requests, and limits each client IP to three requests per minute in the running process.

## Deployment

Deploy the Vite frontend as a static site and deploy the `server` API as a Node.js service. On the API host, install dependencies with `npm ci` and start it with `npm start`; configure `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` as private server environment variables. Set `ALLOWED_ORIGIN` to the exact deployed website origin. If the API is behind a trusted reverse proxy, set `TRUST_PROXY=true` only when appropriate for that host.

Set `VITE_API_URL` to the public API endpoint (for example, `https://api.example.com/api/enquiry`) when building the frontend for deployment. This URL is public configuration; it must not contain credentials. The frontend and API can also share an origin if the hosting platform proxies `/api` to the Node service.

If a real Telegram bot token has ever been included in a source or example file, revoke it with BotFather and configure the replacement only in local/server environment variables.

## CareerPilot

CareerPilot is available as a separate product at `/careerpilot`. Create an account at `/careerpilot/signup`, sign in at `/careerpilot/login`, and access the authenticated account workspace at `/careerpilot/app`. The API stores password hashes (not plaintext passwords), issues a one-hour JWT in an HttpOnly, Secure, SameSite=Strict cookie, and stores CareerPilot accounts separately from DevDukaan admin accounts. Configure `JwtSettings__Key` with a private value of at least 32 bytes and `Frontend__AllowedOrigins__0` with the exact deployed frontend origin. Local development uses the Vite proxy and does not require `VITE_CAREERPILOT_API_URL`; when deploying the frontend and API on different origins, set that variable to the public API origin.

The authenticated workspace supports private PDF, DOC and DOCX resume uploads, profile extraction/editing, resume download and deletion. Files are stored outside `wwwroot` in `backend/DevDukaan.Api/App_Data/careerpilot-resumes` by default; set `CareerPilot__ResumeStoragePath` to choose another private storage directory. Uploads are limited to 10 MB, and scanned PDFs are not supported because OCR is not enabled. Profile extraction is deterministic text parsing and recognized-skill matching, not an AI model; review extracted fields before using them.

Job-provider integrations and matching, Excel import/export, application tracking, Gmail/Google OAuth, subscriptions, and an Android APK have not been implemented or released. In particular, LinkedIn access requires approved official API permissions; CareerPilot does not scrape LinkedIn. Email sending must remain a separate, explicitly authorized and user-confirmed integration. The Android route intentionally explains that no APK is currently available.

## Checks

```sh
npm run lint
npm run build
```

The first-visit enquiry popup is delayed by five seconds and records its shown state in browser `localStorage`. Scroll-triggered reveals and decorative motion respect the user's reduced-motion preference.
