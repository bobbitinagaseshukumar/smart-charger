# Reporting & Data Export Specification

## 1. Authorized Report Endpoints (`apps/backend/src/routes/analytics.routes.ts`)

- `GET /api/reports/charging-history?format=csv|json&deviceId=&from=&to=&timezone=&limit=`
- `GET /api/reports/fault-history?format=csv|json&deviceId=&from=&to=&timezone=&limit=`

## 2. Security, Privacy & Format Rules

1. **Strict Ownership & RLS:** All exports query through `auth.supabase` scoped by `auth.uid() = owner_id`. Cross-user requests return empty/403 and can never read another user's records.
2. **CSV Safety (`buildCsvDocument`):** RFC 4180 escaping on cells containing commas, quotes, CR, or LF; includes explicit measurement units (`seconds`, `%`, `Wh - Estimated`, `UTC` timestamps) in column headers.
3. **JSON Metadata:** Includes `generatedAt`, `timezone`, `dateRange`, `rowCount`, `cappedAt`, `units`, and explicit disclaimer separating estimated output Wh from stored battery energy.
4. **Bounded Synchronous Size (`MAX_EXPORT_ROWS = 2000`):** Caps per-request row limits so synchronous HTTP exports cannot exhaust Render worker memory. Larger multi-month archives use paginated `from`/`to` date slices.
