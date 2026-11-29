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

For the prepared local environment, the seeded owner login is `admin` with password `ChangeMeNow123!`. Change this password from the Settings page after the first login.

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
