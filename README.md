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

The repository includes a Render Blueprint at `render.yaml`, a backend Dockerfile, and a GitHub Actions CI workflow. GitHub Pages is not used to host either application: its current project page renders this README, and GitHub Pages cannot host the PostgreSQL-backed API.

### Render + Neon deployment

1. Push this repository to GitHub.
2. Create a PostgreSQL project in [Neon](https://console.neon.tech/). Select a region close to Render's Oregon region, run Neon’s supplied connection string as the `DATABASE_URL` secret, and require TLS (`sslmode=require`).
3. In Render, choose **New > Blueprint** and select this repository. The Blueprint creates the API, admin, and worker services. It generates an admin password and API session secret in Render; neither is stored in GitHub. The API service uses Render's paid Starter plan so migrations can run before deploy and the API does not sleep between requests.
4. Set `CORS_ORIGINS` to the exact Render HTTPS URLs for the admin and worker services, for example:

   ```text
   https://js-sons-admin.onrender.com,https://js-sons-worker.onrender.com
   ```

5. Set the API's `DATABASE_URL` in Render to the Neon connection string, then deploy the Blueprint. The API pre-deploy step applies migrations and seeds the initial admin and catalog.
6. After the first successful deployment, retrieve the generated `ADMIN_PASSWORD` from the API service's environment settings and sign in at the admin URL. Change it in Settings and save the new password securely. The seed does not overwrite that changed password on later deploys.

The expected URLs are `https://js-sons-api.onrender.com`, `https://js-sons-admin.onrender.com`, and `https://js-sons-worker.onrender.com`. If Render assigns different URLs, update both static services' `VITE_API_URL` and the API's `CORS_ORIGINS`, then redeploy.

Static sites can be hosted free. A production API and durable managed database are not reliably free: Render's free web services sleep while idle, and Render's free PostgreSQL expires after 30 days. Neon Free is suitable for evaluation, but use an appropriate paid Neon plan and backups for production customer/inventory data. Review current provider pricing before deployment.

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

### GitHub Pages URL

The repository name uses three ASCII hyphens. Its Pages URL is `https://danish0283.github.io/JS---SONS/`; a URL containing an em dash (`JS—SONS`) is a different path and returns 404. Pages currently presents repository documentation only; deploy the two application frontends and API using the steps above.
