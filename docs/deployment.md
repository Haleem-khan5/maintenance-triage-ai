# Deploy to Supabase and Vercel

Order matters: **database first, then data, then GitHub, then Vercel.** Never paste a password, key or connection
string into a chat, an issue or a commit.

## 1. Create the database (Supabase, free plan)

1. Sign in at [supabase.com](https://supabase.com) and create a project. Pick a **West US** region.
2. Save the database password in a password manager. Letters and numbers only avoids URL-encoding problems. In
   particular, write a `$` as `%24` in the connection string: the app expands `$` in `.env`, the scripts do not, so
   scripts work while the app is refused. Repeated refusals make Supabase block logins for a while.
3. Click **Connect** and keep two connection strings handy:

| String | Port | Use it for |
|---|---|---|
| Session pooler | 5432 | `.env` on your computer (migrations and pipeline) |
| Transaction pooler | 6543 | Vercel |

Optional but recommended: download the CA certificate from the database settings and set `DATABASE_CA_CERT`, so
the server's identity is verified.

## 2. Load the real data (from your computer)

1. Put the four raw files in `data/`.
2. In `.env`, set `DATABASE_URL` (Session pooler) and `OPENAI_API_KEY`.
3. Run:

```bash
npm run pipeline
```

4. Read `docs/data_problems.md` and check **all 36 rows** of `triage_output.csv` against the messages.

To see the app on your computer against that database (actions you take are permanent):

```bash
npm run app:hosted
```

Do not load the synthetic data into this database. The loader refuses to mix data sets.

## 3. Push to GitHub

Your repository is public. Before pushing, run the checks:

```bash
npm run check
```

```bash
npm run deploy:check
```

Changes reach `main` through `development` (see **Branches** in the README). Push both, then open the
repository's **Actions** tab and confirm the runs on `development` and `main` are green.

## 4. Create the Vercel project

1. Sign in at [vercel.com](https://vercel.com) with GitHub.
2. **Add New → Project**, import `maintenance-triage-ai`. The framework is detected as Next.js. Leave the build
   settings as they are.
3. Before the first deploy, add these **Environment Variables** for **Production**:

| Name | Value | Required |
|---|---|---|
| `DATABASE_URL` | Supabase **Transaction pooler** string (port 6543) | Yes |
| `APP_USER` | A reviewer user name, for example `reviewer` | Yes |
| `APP_PASSWORD` | A long random password made only for this review | Yes |
| `DATABASE_CA_CERT` | Contents of the Supabase CA certificate | Recommended |

Do **not** add `OPENAI_API_KEY`: the app never calls a model. Do **not** add `DATA_LABEL`; it is only for the
synthetic-data banner.

4. Click **Deploy**.

Vercel's **Production Branch** must be `main` (Settings → Git). It also builds a preview for every other branch
you push. With the variables set for Production only, a preview shows "Set APP_PASSWORD" and cannot read your
data, which is intended. Do not give previews the production database.

[`vercel.json`](../vercel.json) runs the server in `sfo1` (San Francisco), next to a West US database. If your
database is elsewhere, change the region to the nearest one.

The deployment does not run migrations. They are applied from your computer in step 2, so a build can never change
the database. After adding a migration, run `npm run db:migrate` **before** deploying code that needs it.

## 5. Verify

1. Open the **production** URL in a private window. It must ask for the login. Preview URLs may also require a
   Vercel account, so share the production one.
2. Open `/api/health`. Expect `"ready": true` with 36 requests and 36 triaged.
3. Check the queue, one item, the filters, **Data problems** and **Replies & alerts**.
4. Open one item on a phone.
5. Actions you take here are permanent in the history. Test sparingly, with a note saying it is a test.

## 6. Finish the submission

1. In `README.md`, replace the live app line with exactly: `Live app: https://your-project.vercel.app`
2. Put the reviewer login **in the submission form, not in the repository**.
3. Commit `triage_output.csv`, `docs/data_problems.md` and the README on a feature branch, merge it into
   `development` and then `main`, and push. Vercel redeploys when `main` changes.
4. Run `npm run deploy:check` again.

## Troubleshooting

| You see | Likely cause and fix |
|---|---|
| `Set APP_PASSWORD on this deployment.` | The variable is missing. Add it and redeploy |
| "The queue could not be loaded" | Wrong `DATABASE_URL`, or the Supabase project is paused. Check `/api/health` and the Vercel function logs |
| `/api/health` shows `"database": "unreachable"` | Wrong string or password, or special characters not URL-encoded |
| `ECIRCUITBREAKER` in the logs | Too many wrong-password attempts. Fix the string, wait several minutes, try once |
| `/api/health` shows 0 triaged | The pipeline has not been run against this database |
| A variable change has no effect | Redeploy: variables apply to new deployments only |
| Build fails | Run `npm ci` then `npm run build` locally and read the first error |

Free Supabase projects can pause when unused. Open the app shortly before submitting and keep the project active
during the review.

To roll back, open **Deployments** in Vercel and promote an earlier one. This does not roll back the database.
