# JS & SONS Management System

Management suite for the JS & SONS RO business: a PostgreSQL-backed API, an owner admin panel, and a mobile-first worker PWA.

## Requirements

- Node.js 20 or newer and npm
- PostgreSQL 14 or newer

## Setup

1. Create a PostgreSQL database and user.
2. Install each app's dependencies:

   ```powershell
   npm --prefix backend install
   npm --prefix admin-web install
   npm --prefix worker-web install
   ```

3. Copy `backend/.env.example` to `backend/.env` and set `DATABASE_URL`, a long random `SESSION_SECRET`, `ADMIN_USERNAME`, and `ADMIN_PASSWORD`. Set `CORS_ORIGINS` to `http://localhost:5173,http://localhost:5174`.
4. Copy `admin-web/.env.example` to `admin-web/.env` and `worker-web/.env.example` to `worker-web/.env`. Use `http://localhost:3000` for `VITE_API_URL` unless the backend port is changed.
5. Apply the database migration and seed the admin and sample catalog:

   ```powershell
   npm --prefix backend run prisma:migrate
   npm --prefix backend run seed
   ```

   The seed script creates the initial admin using the `ADMIN_USERNAME` and `ADMIN_PASSWORD` values from `backend/.env`; keep these credentials private.
6. Start the API and web apps in separate terminals:

   ```powershell
   npm run dev:api
   npm run dev:admin
   npm run dev:worker
   ```

   Admin app: `http://localhost:5173`
   Worker PWA: `http://localhost:5174`

For a prepared local environment, set the owner credentials in `backend/.env` before running the seed. For production, set `ADMIN_USERNAME` and `ADMIN_PASSWORD` in the hosting provider. Change the password from the Settings page after the first login; subsequent deployments preserve the changed password.

For production, build each app with `npm run build`, serve the two web app `dist` directories over HTTPS, and configure the API's CORS allow-list and secure cookie settings for the deployed origins. Camera access requires HTTPS in production; localhost is allowed for development.

## Worker PWA installation

Open the deployed worker app in Chrome on Android, sign in, then choose **⋮ > Add to Home screen** (or **Install app**). Grant camera access to scan QR labels. Location is optional; scans continue if permission is denied.

## API and data behavior

- The API stores timestamps in UTC (`timestamptz`); clients display them in `Asia/Kolkata`.
- Admin and worker authentication use HTTP-only cookies. Worker device tokens are revocable.
- Worker scan actions and inventory changes are recorded atomically. Offline event retries use a client event ID for deduplication and are revalidated when synchronized.
- Product, part, and accessory units use the `JS-XXXX-XXXX-XXXX` code format.
- Each unit QR can be sold successfully only once. Repeated sales are rejected and the original `soldAt`/warranty end date remains unchanged; offline retry deduplication also uses `clientEventId` and preserves the original scan timestamp.
- Use the API's cursor-based pagination for history and large tables; do not fetch entire tables into a client.

## Commands

Run one of the following from the project root:

```powershell
npm run dev:api
npm run dev:admin
npm run dev:worker
npm run build
npm test
```

See each app's README for its local configuration and feature-specific notes.

## Production deployment

The repository includes a Render Blueprint at `render.yaml`, a backend Dockerfile, and a GitHub Actions CI workflow.

### Render / free-tier deployment

1. Push this repository to GitHub.
2. In Render, choose **New > Blueprint** and select the repository. Render creates the PostgreSQL database plus API, admin, and worker services.
3. For `ADMIN_USERNAME` and `ADMIN_PASSWORD`, enter a private production username and a password of at least 12 characters. The password is stored only in Render environment variables and is never committed.
4. Set `CORS_ORIGINS` to the exact Render HTTPS URLs for the admin and worker services, for example:

   ```text
   https://js-sons-admin.onrender.com,https://js-sons-worker.onrender.com
   ```

5. Deploy the blueprint. The API pre-deploy step applies migrations and seeds the configured admin and catalog.
6. Redeploy the API after setting CORS. Redeploy static apps whenever `VITE_API_URL` or frontend code changes.

The blueprint's API URL is `https://js-sons-api.onrender.com`; if Render assigns a different service name, update `VITE_API_URL` in both static services and `CORS_ORIGINS` in the API.

### GitHub Actions

`.github/workflows/ci.yml` runs PostgreSQL migrations, backend integration tests, and all production builds on every push to `main` and every pull request.

### Required production variables

Backend:

- `DATABASE_URL` - PostgreSQL connection string with TLS enabled
- `SESSION_SECRET` - random 32+ character secret
- `ADMIN_USERNAME`
- `ADMIN_PASSWORD`
- `CORS_ORIGINS` - exact HTTPS admin and worker origins
- `COOKIE_SECURE=true`
- `COOKIE_SAME_SITE=none`
- `NODE_ENV=production`

Frontends:

- `VITE_API_URL` - exact HTTPS API origin, with no trailing slash

No database password or session secret should be committed. Use the hosting provider's secret/environment-variable settings.
