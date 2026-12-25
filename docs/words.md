# Word list

> Every technical word used in these docs, in plain English. Add a word here
> the first time a doc uses it.

| Word | What it means |
|---|---|
| **AAL1 / AAL2** | Supabase's "assurance level" for a login. AAL1: the password was right. AAL2: the password and a second code were right |
| **Account kind** | Whether an account is a **customer** (signs up in the app) or **staff** (made by an admin). Each kind is refused on the other's pages and routes (`profiles.account_kind`, migration 8) |
| **Account enumeration** | Finding out who has an account by watching how a site answers ("no such email"). We answer the same way either way |
| **AML** | Anti-money laundering: the rules (Ghana's AML Act) that make financial companies know their customers and keep records, so criminal money can't be hidden |
| **APP_ENV** | Our setting that says which copy of the app is running: `local`, `staging` or `production`. Production is the strictest |
| **API** | A set of addresses on our server that the app calls to ask for something or to do something, e.g. `POST /api/withdrawals` |
| **API route** | One of those addresses, written as a small function in `src/app/api/` |
| **Argon2id / bcrypt** | Slow, salted hashing methods made for passwords and PINs. Slow on purpose, so guessing takes too long |
| **ASVS** | OWASP's Application Security Verification Standard: a detailed checklist of security requirements, in levels 1 to 3 |
| **Audit log** | A record of every important action (who, what, when, where) that is never edited |
| **Authentication** | Proving who you are (password, code, PIN) |
| **Authenticator app** | An app such as Google Authenticator that shows a new 6-digit code every 30 seconds, used for two-step login (see TOTP) |
| **Authorization** | Deciding what you're allowed to do once we know who you are |
| **Backend** | The part of the app that runs on our server: data, rules, money |
| **Base64** | A way to write a picture (or any file) as plain letters and digits, so it can travel inside JSON. About a third bigger than the file |
| **bigint** | A database column type for very large whole numbers. We store pesewas in it |
| **Bucket** | A folder in Supabase Storage with its own access rules |
| **Captured job** | What Smile ID's camera hands back after the selfie: the selfie, the liveness frames and a sealed package, which our server forwards to Smile ID unchanged |
| **CODEOWNERS** | A GitHub file that names who must review changes to each folder |
| **Clickjacking** | Showing our page invisibly inside another site so the user clicks our buttons without knowing |
| **Consent screen** | The screen where the customer agrees to the ID check before the camera opens. The time they agreed is sent to Smile ID and kept |
| **Contract test** | A test that checks two things that must agree still agree. Ours fails if a route exists without API docs, or the docs describe a route that doesn't exist |
| **Cookie** | A small piece of data the browser keeps and sends back to our server with each request |
| **CSP (Content Security Policy)** | A header that tells the browser which scripts and sources a page may use |
| **CSRF** | Cross-site request forgery: a fake website making your browser send a request to our site as you |
| **Custodian** | A bank that holds investors' money and assets, kept apart from the company's own money |
| **Database transaction** | A group of database changes that all happen, or none do. Money never half-moves |
| **Decision record** | A short file saying what was decided, when, and why, kept in `docs/decisions/` |
| **Defence in depth** | Several layers of protection, so one failure doesn't open everything |
| **Demo mode** | The switch that makes the app work with no server, keeping pretend accounts in the browser |
| **Double entry** | Writing every money movement twice: out of one account, into another. Debits always equal credits |
| **Endpoint** | Same as API route: one address on the server |
| **ESLint** | A tool that reads the code and flags mistakes or broken house rules, such as an import across a module border |
| **Environment variable (env)** | A setting kept outside the code, like a key or a URL, in `.env.local` or on Vercel |
| **Fail closed** | When something is unclear or breaks, the answer is "no" rather than "yes" |
| **Fingerprint (of an email)** | A short scrambled version (SHA-256) of an email address, used to count tries without storing the address itself |
| **Frontend** | The part of the app on the phone: screens and buttons |
| **Hash** | A one-way scramble of a password. The server can check a password against it but can't turn it back |
| **HMAC** | A seal made from a message and a secret key. Anyone can read the message, but only someone with the key can make a seal that matches, so a changed or forged message is caught |
| **HSTS** | A header telling browsers to use only HTTPS for our site |
| **HTTPS** | The encrypted version of web traffic. Nobody between the phone and the server can read it |
| **httpOnly cookie** | A cookie that JavaScript on the page can't read, so a bad script can't steal it |
| **Idempotency** | Doing the same request twice has the same effect as doing it once. Stops double credits |
| **Instrumentation** | A Next.js file (`src/instrumentation.ts`) whose `register` function runs once when the server starts. We use it for the settings check |
| **Injection** | Tricking a server into running typed text as a command |
| **JWT** | "JSON Web Token": a signed pass with an expiry time inside, e.g. Smile ID's 15-minute camera-session token |
| **KYC** | "Know your customer": checking a person's identity (Ghana Card, selfie) before they invest |
| **KYC_PROVIDER** | Our setting that says who checks IDs: `manual` (a person on staff, the default) or `smileid` |
| **Ledger** | The list of every money movement. Balances are added up from it |
| **Liveness check** | Proof that a selfie is a real person in front of the camera, not a photo of a photo or a mask |
| **localStorage** | Storage inside the browser on one device. Anyone using that device can read and change it |
| **Magic bytes** | The first few bytes of a file, which are always the same for each file type. We read them to know a photo is really a photo, whatever its name says |
| **Maker-checker** | One person prepares a money action, a different person approves it |
| **Layer** | One level inside a module with one job: routes, schema, service, rules, repository |
| **MFA** | Multi-factor authentication: Supabase's name for two-step login. A "factor" is one way of proving it's you, such as an authenticator app |
| **Microservices** | Splitting an app into many small apps that call each other over the network. Powerful for big companies, heavy for small teams |
| **Modular monolith** | One app, deployed as one, but split inside into modules with strict borders |
| **Module** | One "room" of the backend that owns one part of the business, e.g. `withdrawals` |
| **Middleware / proxy** | Code that runs before every page or request. Next.js 16 calls it `proxy.ts` |
| **Migration** | A dated SQL file that creates or changes database tables, kept in the code so every copy of the database matches |
| **Multipart form** | The way a browser sends a file together with text fields in one request (`multipart/form-data`) |
| **NAV (net asset value)** | The price of one share (unit) of a fund, worked out every day. GH₵ 1,000 at GH₵ 10 a unit buys 100 units |
| **OpenAPI** | A standard way to write down an API (every route, input and answer) in a file that tools can read: Swagger UI shows it as a web page, Postman imports it. Ours is `docs/api/openapi.yaml` |
| **Origin header** | A line the browser adds to each request saying which website sent it. Other websites can't fake it, so we use it to block CSRF |
| **OWASP** | The Open Worldwide Application Security Project, a non-profit that publishes web security guidance |
| **Parameterised query** | Sending values to the database separately from the command, so they can never be run as code |
| **PBKDF2** | A hashing method (used in demo mode) that repeats a hash many times to make guessing slow |
| **PEP** | Politically exposed person: someone with a public role (or their family). AML rules ask for extra care with them |
| **pesewa** | One hundredth of a cedi. GH₵ 1.00 = 100 pesewas |
| **pg_cron** | A Postgres add-on that runs jobs on a schedule, e.g. calculating returns |
| **pgTAP** | A tool for writing tests inside Postgres, e.g. "Kofi can't read Ama's row". Our tests are in `supabase/tests/` |
| **Postgres** | The database Supabase uses. Trusted for decades by banks and big companies |
| **PWA** | Progressive web app: a website that installs on a phone like an app |
| **Rate limit** | A cap on tries in a time, e.g. 5 log-ins a minute |
| **Reconciliation** | Comparing our records with the bank's or provider's every day to catch any difference |
| **Remembered device** | A browser where two-step was passed with "Remember this device" ticked: it skips the code for 30 days, thanks to a sealed cookie |
| **Replay** | Sending a real message again later to make it count twice. Stopped with timestamps that expire and "each message only once" |
| **RLS (row-level security)** | Rules inside Postgres that decide which rows each user can see or change |
| **Route group** | A Next.js folder in brackets, like `(auth)`, that groups pages without appearing in the URL |
| **Repository (code)** | The one file in a module that reads and writes its database tables. (Not the same as a GitHub repository) |
| **Salt** | Random data added to a password before hashing, so two equal passwords get different hashes |
| **Salt** | Random data added to each PIN or password before hashing, so two people with the same PIN get different hashes |
| **SameSite** | A cookie setting that stops other websites from sending our cookie with their requests |
| **Sandbox** | A provider's test system with test keys and test identities. Nothing real happens and nothing is paid |
| **Secure by default** | The safe choice is what you get without asking. A route has to opt out of a check, never opt in |
| **Service file** | A `…Service.ts` file: the only place screens ask for data |
| **Service role** | Supabase's name for our server's secret key. It skips row-level security, so it gets only the table rights its code needs |
| **Service role key** | Supabase's master key that skips RLS. Server only, never in the phone |
| **Session** | The "you're logged in" pass a server gives after a correct login |
| **Signed URL** | A link to a private file that works only for a few minutes |
| **Smile ID** | The company that checks our customers' IDs and selfies (decision 17) |
| **Supabase** | A hosted service that gives us Postgres, login (Auth) and file storage |
| **Supply chain (software)** | The libraries and tools our app depends on. If one is hacked, we can be too |
| **TOTP** | Time-based one-time password: the 6-digit codes an authenticator app shows, changing every 30 seconds |
| **TOTP** | Time-based one-time password: the 6-digit code an authenticator app makes from a shared secret and the time |
| **Trigger (database)** | A rule inside Postgres that runs automatically when a row is added, changed or deleted. Ours refuses any change to the audit log |
| **Verdict** | Smile ID's answer for a job: `clear`, `attention`, `block` or `error`. Our staff still make the decision |
| **Idle time-out** | Logging someone out after a while without activity. Staff: 15 minutes, checked by the server |
| **TOTP / authenticator app** | A phone app (Google Authenticator, Microsoft Authenticator, 1Password) that shows a new 6-digit code every 30 seconds, worked out from a secret shared once by QR code |
| **vitest** | The tool that runs our automatic tests (`npm test`) |
| **Webhook** | A provider calling our server to tell us something happened, e.g. "payment paid" |
| **WebAuthn** | The web standard for fingerprint and Face ID login using a key pair |
| **XSS** | Cross-site scripting: getting script code to run in another person's browser |
| **zod** | A library that checks data has the right shape before we use it |
