# bmrgd-server

Express 5, TypeScript and MongoDB API for BMRGD-Biomedical Journal, adapted from ubjh-server. The site is bmrgd-client.

## Read only what the task needs
- `docs/PROJECT.md`: facts, decisions and open items. Read before changing any rule or email.
- `docs/BACKEND-CHANGES.md`: what must differ from UBJH, by phase, with a status box for each.
- `docs/API-CONTRACT.md`: endpoints the public site is built against. Don't change them without saying so.
- `docs/DASHBOARD-CONTRACT.md`: what the dashboards must know. Update it whenever a route or field they use changes.

## Commands
`npm run dev`, `npm run worker` (background jobs), `npm run build`, `npm run lint`, `npm run seed:admin`.
`npm test` runs `tests/` against an in-memory MongoDB. Its error handler only replies when `NODE_ENV` is
`development` or `production`.
The code started with 168 lint errors. Add none, and don't fix old ones in unrelated work.

## Layout
- `Manuscript_Submission`, `Review_System`, `Publication`, `authors`, `Reviewers`, `Articles`: one folder per area, each
  with its models, controllers and routes. `controllers/` holds admin, auth and override. Routes mount in `routes/index.ts`
  under `/api/v1`.
- Emails: `services/email.service.ts` sends, `templates/emails/` holds the text, `styles.ts` holds the look.

## Rules
- Responses are `{ success, message?, data? }`. Throw the classes in `utils/customErrors.ts`.
- A rate limit answers 429, never 401. The client reads 401 as an expired token and starts a refresh.
- Nothing sent to a reviewer may name or identify the author: no name, email, original file or file name.
- The admin can bypass any review or payment rule. Each bypass needs a reason and is kept in the history.
- Secrets and bank details live in `.env` only. Never put them in code, docs, logs or commits.
- `src/uploads` stays out of git.
