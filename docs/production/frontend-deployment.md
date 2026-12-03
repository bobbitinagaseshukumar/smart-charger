# Web Frontend Deployment Guide (Vercel)

## 1. Vercel Configuration (`apps/web/vercel.json`)

- **Framework Preset:** Vite
- **Root Directory:** `apps/web`
- **Build Command:** `npm run build` (`tsc -b && vite build`)
- **Output Directory:** `dist`
- **SPA Routing:** Rewrites `/(.*)` -> `/index.html` so deep links (`/app/devices/:id`, `/app/history`, `/app/notifications`) work on hard page refresh.

## 2. Required Public Environment Variables

Configure cleanly in Vercel Project Settings (`apps/web/.env.example`):
- `VITE_API_BASE_URL=https://<your-render-backend>.onrender.com`
- `VITE_WS_URL=wss://<your-render-backend>.onrender.com`
- `VITE_SUPABASE_URL=https://<your-project>.supabase.co`
- `VITE_SUPABASE_ANON_KEY=<public-supabase-anon-key>`

Verify `VITE_API_BASE_URL` matches an origin included in backend `CORS_ALLOWED_ORIGINS`. Never inject `SUPABASE_SERVICE_ROLE_KEY` into Vercel client builds.
