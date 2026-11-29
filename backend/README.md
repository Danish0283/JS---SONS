# Backend API

Node.js, Express, TypeScript, PostgreSQL and Prisma API for the admin and worker applications.

## Setup

1. Copy `.env.example` to `.env`. Configure `DATABASE_URL`, a random `SESSION_SECRET` (32+ characters), `ADMIN_USERNAME`, and `ADMIN_PASSWORD`.
2. Install dependencies with `npm install`.
3. Apply the migration and seed the admin plus eight catalog items with `npm run prisma:migrate` and `npm run seed`.
4. Start the server with `npm run dev`. The default port is 3000.

`npm run build` generates the Prisma client and compiles TypeScript. `npm test` runs the API integration tests; they are skipped when `DATABASE_URL` is unset and require the migrated database when it is configured.

## Response and security contract

Success responses use `{ "success": true, "data": ... }`; errors use `{ "success": false, "error": { "code": ..., "message": ... } }`. CORS allows only origins in `CORS_ORIGINS` and enables credentialed requests. Configure `COOKIE_SECURE=true` behind HTTPS in production. For frontends hosted cross-site from the API, use both `COOKIE_SAME_SITE=none` and `COOKIE_SECURE=true`.

Admin login accepts `POST /api/admin/login` with `{ "username", "password" }`; its IP limiter counts failed attempts only. Admins can update their password through `PATCH /api/admin/password` with the current password and a new password of at least 12 characters. Worker login accepts `{ "name", "phone" }` for a worker provisioned by an administrator. Ten-digit Indian worker numbers are normalized to `+91` E.164 before matching and persistence. Admin sessions and worker device credentials are random, HTTP-only cookies; only keyed hashes are persisted. Worker devices expire after 30 days and can be revoked through `DELETE /api/admin/workers/:workerId/devices/:deviceId`.

All well-formed worker scan requests persist a scan log, including business-rule failures. Scan inventory changes, claims, scan logs and audit records share a transaction. Offline retries are deduplicated per worker using `clientEventId`; `occurredAt` is retained as event time while the current inventory state is checked during processing. A rejected business action returns HTTP 422 with a consistent error envelope and the persisted `scanLogId` in `error.details`; malformed requests and authentication failures use normal error responses.

Supported worker scan actions accept lower- or upper-case `CHECK`, `SELL`, `CLAIM`, `REPLACE`, `RETURN` and `RESTOCK`. `CHECK` is read-only and records the scanned unit's current status. `RESTOCK` only transitions a returned unit to in-stock. `SELL` requires `customer: { name, phone, address }`. `CLAIM` applies to sold units and opens a claim while marking the unit defective. For `REPLACE`, the worker PWA's `code` is the defective original and `replacementForCode` is the in-stock replacement code; the replacement becomes sold, the original becomes returned, and its open claim is resolved. Warranty expiry uses the item's `warranty_months` from the event time. Claim resolution is also available to admins at `PATCH /api/admin/claims/:id/resolve`.

Items contain `type` (`product`, `part`, or `accessory`), `brand`, `price`, `warranty_months`, and `image_url` (camelCase aliases are accepted too). Worker catalog output includes these fields. Add batches of 1–500 generated unit codes using `POST /api/admin/units/batch` with `{ "itemId", "quantity" }`; generated codes follow `JS-XXXX-XXXX-XXXX`. Item deletion is blocked while sold units exist; units can be deleted only while in stock. Admin item, worker, unit, claim, device, and sale writes include audit rows in their mutation transactions.

Core routes:

- Admin: `/api/admin/dashboard`, `/api/admin/scans`, `/api/admin/scans/stream`, `/api/admin/units/:code/history`
- Worker: `/api/worker/scan`, `/api/worker/my-scans`, `/api/worker/catalog`
- Admin inventory: `/api/admin/items`, `/api/admin/workers`, `/api/admin/units` (create/list/update/archive), `/api/admin/units/batch`
- Sales: paginated `GET /api/admin/sales`, `POST /api/admin/sales`, streamed `GET /api/admin/sales/export.csv`
- Reports and account: `/api/admin/warranty/expiring`, `/api/admin/audit-logs`, `/api/admin/password`

List endpoints use `cursor` and a capped `limit` (1–100), including workers, items, units, catalog, scans, sales, claims, warranties, and audit logs. Scan lists also accept `action`, `success`, `from`, `to`, `workerId`, `itemId` and `code`. Dashboard data includes 7-/30-day scan and sale KPIs, sales by worker, daily chart data, stock by item type, low stock and expiring warranties. SSE pushes newly recorded scan rows. The database stores UTC `timestamptz`; timezone formatting is left to clients.

The worker login contract is identity verification by provisioned name and phone only; no OTP or second-factor provider was specified, so administrators must provision workers and protect the phone identity outside this API. The admin app supports manual sale customer name, phone, and address fields. The admin wallpaper is saved in browser storage and does not upload to the API. SSE currently polls the database every three seconds rather than using a message broker, which is suitable for a single API instance but not a cross-instance real-time bus.
