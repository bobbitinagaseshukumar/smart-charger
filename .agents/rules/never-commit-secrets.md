---
trigger: always_on
---

# Never Commit or Push Secrets to GitHub

1. **Zero secrets in Git or GitHub:** Never write, stage, commit, or push real API keys, tokens, passwords, connection strings with passwords, HMAC secrets, private keys, service-account JSONs, `.env` files, or private cloud/Firebase/Supabase project credentials into any tracked repository file (including `.env.example`, tests, workflows, `render.yaml`, or `supabase/config.toml`).
2. **Environment-only injection:** All secrets and API keys (Supabase keys, `DATABASE_URL`, Firebase config keys, Brevo API keys, `DEVICE_COMMAND_HMAC_SECRET`, MQTT credentials) must read strictly from environment variables (`process.env.*` / `import.meta.env.*`) with empty or non-secret synthetic defaults in code. Keep real local credentials only in gitignored `.env` files and production credentials only in Render / Vercel dashboards.
3. **Secret guard enforcement:** Before any commit or push, `npm run check:secrets` and `.githooks/pre-commit` / `.githooks/pre-push` must pass cleanly. Never bypass hooks with `--no-verify`.
