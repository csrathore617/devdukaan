# DevDukaan.in Visit

DevDukaan.in is a responsive agency website built with React and Vite. Its shared enquiry form submits to a Netlify Function, which forwards enquiries to the configured Telegram chat without exposing the bot token to the browser.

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

Vite runs at `http://localhost:5173` and proxies CareerPilot and restaurant requests to the ASP.NET Core API at `http://localhost:5181`. The enquiry endpoint is a Netlify Function in production. The .NET API reads its database and JWT settings from ASP.NET Core configuration. Keep production secrets in the API host's environment settings.

The form calls `POST /api/enquiry`. To find the correct chat ID, start a conversation with [@DevdukaanAdmin_bot](https://t.me/DevdukaanAdmin_bot), send the bot a message, then inspect the `chat.id` in the bot's `getUpdates` response. For a group, add the bot, send a message in the group, and use that group's `chat.id` (usually a negative number). Never put the bot token in frontend code or publish it.

## Test an enquiry locally

1. Copy `.env.example` to `.env` and set valid `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` values.
2. Run `npm run dev`.
3. Open `http://localhost:5173`, submit the contact form, and confirm the message arrives in the configured Telegram chat.

The API validates all four form fields, limits request size, times out Telegram requests, and limits each client IP to three requests per minute in the running process.

## Deployment

Deploy the Vite frontend and Netlify Functions together. `netlify.toml` builds the frontend into `dist`, publishes it, and deploys functions from `netlify/functions`. Set `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` as private Netlify environment variables for the enquiry function.

Set `VITE_API_URL` to the public API endpoint (for example, `https://api.example.com/api/enquiry`) when building the frontend for deployment. This URL is public configuration; it must not contain credentials. The frontend and API can also share an origin if the hosting platform proxies `/api` to the Node service.

If a real Telegram bot token has ever been included in a source or example file, revoke it with BotFather and configure the replacement only in local/server environment variables.

## CareerPilot

CareerPilot is available as a separate product at `/careerpilot`. Create an account at `/careerpilot/signup`, sign in at `/careerpilot/login`, and access the authenticated account workspace at `/careerpilot/app`. The API stores password hashes (not plaintext passwords), issues a one-hour JWT in an HttpOnly, Secure, SameSite=Strict cookie, and stores CareerPilot accounts separately from DevDukaan admin accounts. Configure `JwtSettings__Key` with a private value of at least 32 bytes and `Frontend__AllowedOrigins__0` with the exact deployed frontend origin. Local development uses the Vite proxy and does not require `VITE_CAREERPILOT_API_URL`; when deploying the frontend and API on different origins, set that variable to the public API origin.

The authenticated workspace supports private PDF, DOC and DOCX resume uploads, profile extraction/editing, resume download and deletion. Files are stored outside `wwwroot` in `backend/DevDukaan.Api/App_Data/careerpilot-resumes` by default; set `CareerPilot__ResumeStoragePath` to choose another private storage directory. Uploads are limited to 10 MB, and scanned PDFs are not supported because OCR is not enabled. Profile extraction is deterministic text parsing and recognized-skill matching, not an AI model; review extracted fields before using them.

CareerPilot can optionally connect a user's own LinkedIn account through LinkedIn OpenID Connect (`openid profile email`). Enable LinkedIn's “Sign In with LinkedIn using OpenID Connect” product for the LinkedIn developer app, register the exact redirect URI, and configure these API-host environment variables:

- `LinkedIn__ClientId`
- `LinkedIn__ClientSecret`
- `LinkedIn__RedirectUri` (for example, `https://api.example.com/api/careerpilot/linkedin/callback`)
- `Frontend__CareerPilotUrl` (for example, `https://devdukaan.in/careerpilot/app`)
- `CareerPilot__DataProtectionKeysPath` (optional durable private directory for protected OAuth state keys)

For local OAuth testing, register `https://localhost:7151/api/careerpilot/linkedin/callback` in the LinkedIn app, configure `LinkedIn__RedirectUri` to that exact value, and start the API using `dotnet run --project backend/DevDukaan.Api/DevDukaan.Api.csproj --launch-profile https`. Set `Frontend__CareerPilotUrl` to `http://localhost:5173/careerpilot/app`. Keep the API's HTTPS certificate trusted by the local browser. The OAuth `state` is protected in a short-lived, HTTP-only cookie and bound to the CareerPilot user who initiated the link. The access token is used only to request LinkedIn's OIDC `userinfo` endpoint; it is not saved. CareerPilot stores only that user's LinkedIn subject, display name, email and connection timestamp, and provides a disconnect action. The information is kept separate from resume-extracted profile fields.

ASP.NET Core Data Protection keys must persist across API restarts and be shared by API instances so an OAuth callback can validate its protected state cookie. Configure `CareerPilot__DataProtectionKeysPath` as a durable, private key-ring location for the deployment platform and protect its filesystem permissions.

This connection does not provide LinkedIn job search, other members' profiles, recruiter details or HR email discovery. CareerPilot does not scrape LinkedIn or automate searches inside a LinkedIn account. Excel import/export, application tracking, Gmail authorization/sending, subscriptions, and an Android APK have not been implemented or released. Email sending must remain a separate, explicitly authorized and user-confirmed integration. The Android route intentionally explains that no APK is currently available.

### Job discovery and company email lookup

The workspace has an Adzuna job-search connector and Hunter domain-search connector. Configure credentials only on the API host:

- `Adzuna__AppId`
- `Adzuna__AppKey`
- `Adzuna__Country` (optional two-letter code; defaults to `in`)
- `Hunter__ApiKey`

Upload and review a resume first, then use **Find matching jobs** to search Adzuna using the saved profile's keywords and skills plus an optional location. Results are saved per CareerPilot account, de-duplicated by provider job ID, and include a transparent heuristic keyword/experience match score. Experience requirements are only compared when explicitly identifiable in the listing text; Adzuna does not provide a universal structured experience filter.

Hunter enrichment requires the user to enter a verified company domain. CareerPilot requests only generic, role-based hiring/recruitment inboxes that Hunter lists with source URLs. It does not infer a company's domain from its name, harvest personal emails/phone numbers, or claim these are a specific person's HR/recruiter contacts. Both provider keys are required for live results; without them the UI reports that provider setup is pending. Review provider terms, quotas, and applicable privacy rules before production use.

This integration currently covers Adzuna search, per-user job saving, match scoring, and source-backed generic Hunter email lookup. Excel import/export, application tracking, Gmail authorization/sending, subscriptions, and an Android APK have not been implemented or released. Email sending must remain a separate, explicitly authorized and user-confirmed integration.

## Restaurant workspace, accounts, and Android wrapper

The root route (`/`) is the restaurant sign-in page. The DevDukaan agency website is available at `/website`. Restaurant users can create an account with a 14-day trial, sign in at `/`, and use the mobile-friendly POS, menu/stock, kitchen, expense, and browser-print features. Local .NET development uses SQLite; the Netlify deployment stores restaurant accounts and branch/settings metadata in Supabase PostgreSQL. Workspace orders and settings still live in user-specific browser storage; this is a demo, not a production POS. It does not provide cloud-syncing restaurant data, verified payments, online ordering, recipe inventory, or Bluetooth ESC/POS integration. Do not store real customer or payment data in the demo.

Administrators sign in at `/restaurant/admin`. To provision the first administrator, configure all three environment variables on the API host before its first startup with an empty admin table:

- `InitialAdmin__UserName`
- `InitialAdmin__Email`
- `InitialAdmin__Password` (at least 12 characters)

No default administrator password is created. The admin panel can review restaurant accounts, change expiry dates, and enable/disable access. Expired and disabled accounts cannot sign in; active sessions are revalidated periodically. The public registration endpoint should be disabled or gated before a paid production launch if open trials are not intended.

For local development, Vite proxies restaurant and admin API requests to the ASP.NET Core API at port `5181`.

The restaurant API also provides a persistent data foundation for products, branch inventory, and orders. Authenticated restaurant routes are scoped to the owner in the access token and verify branch ownership:

- `GET` / `POST` `/api/restaurant/branches/{branchId}/products`
- `PUT` `/api/restaurant/branches/{branchId}/products/{productId}` for menu details and price
- `PUT` `/api/restaurant/branches/{branchId}/products/{productId}/inventory`
- `PUT` `/api/restaurant/branches/{branchId}/products/{productId}/availability`
- `GET` / `POST` `/api/restaurant/branches/{branchId}/orders`
- `PATCH` `/api/restaurant/branches/{branchId}/orders/{orderId}/status`
- `GET` / `PUT` `/api/restaurant/settings` for the persisted restaurant tax rate and AI opt-in setting

Order prices and totals are calculated by the API from the saved menu and restaurant tax setting, stock deduction is atomic, and cancelling an order restores its stock in the same transaction. Order items keep a price/name snapshot for history. The current POS screen still uses browser-local state; it has not yet been switched to these persistent endpoints. The API does not yet model ingredient recipes or raw-ingredient stock.

### Deploying the restaurant API on Netlify

Netlify runs the restaurant endpoints as Functions at the same `/api/restaurant/*` paths used by the frontend. The frontend can keep `VITE_RESTAURANT_API_URL` empty. This function covers restaurant accounts, branches, settings, audits, and restaurant-admin login/user management. The ASP.NET Core API remains the local development backend. CareerPilot and the general admin dashboard still require the .NET API to be hosted separately.

For a PostgreSQL database that does not already have these tables, run `supabase/migrations/20261229000000_restaurant_api.sql` once in the database's SQL console. It uses `CREATE TABLE IF NOT EXISTS` so it can also be applied to an existing app database. Then add these private Netlify environment variables with Functions scope:

- `DATABASE_URL`: PostgreSQL connection string for the database owner. For Supabase, use its connection pooler connection string; do not use the public/anonymous API key.
- `JWT_SETTINGS_KEY`: the same private JWT key used by the .NET API, at least 32 UTF-8 bytes. Keep the existing key if users already have active sessions.
- `JWT_SETTINGS_ISSUER` and `JWT_SETTINGS_AUDIENCE`: optional; defaults are `DevDukaan.Api` and `DevDukaan.Web`.
- `RESTAURANT_TRIAL_DAYS`: optional; defaults to `14`.

The database must already contain an active `AdminUsers` account for `/restaurant/admin` sign-in. If it does not, create the first admin once from a trusted local shell with `DATABASE_URL`, `INITIAL_ADMIN_USERNAME`, `INITIAL_ADMIN_EMAIL`, and `INITIAL_ADMIN_PASSWORD` set, then run `npm run seed:restaurant-admin`. The script refuses to add an admin if one already exists. Keep database credentials and JWT keys in Netlify's server-side environment settings; never use `VITE_` variables for them. After deployment, `https://<your-domain>/api/admin/health` checks the database connection and required tables.

The Capacitor Android project is in `android/`. To build a local debug APK, install JDK 21 and Android Studio with the Android SDK/platform tools configured, then run:

```sh
npm ci
npm run android:debug
```

The debug APK is written to `android/app/build/outputs/apk/debug/app-debug.apk`. A distributable release requires a signed release build and a privately managed signing key; never commit a keystore. To show a published APK download button on the sign-in page, set `VITE_RESTAURANT_APK_URL` to the verified APK URL at frontend build time. An APK has not been built or released from this environment because the Android SDK is not installed and the Gradle distribution download timed out.

## Checks

```sh
npm run lint
npm run build
```

The first-visit enquiry popup is delayed by five seconds and records its shown state in browser `localStorage`. Scroll-triggered reveals and decorative motion respect the user's reduced-motion preference.
