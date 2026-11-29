# JS & Sons Worker Saathi

Mobile-first installable PWA for worker product checks, sales, warranty claims, replacements, catalog lookup, and personal scan history.

## Run locally

1. Use Node.js 18 or newer.
2. Copy `.env.example` to `.env` and set `VITE_API_URL` to the backend origin (for example `https://api.example.com`). Leave it blank only when the API is served from the same origin.
3. Run `npm install`, then `npm run dev`.
4. Run `npm run build` to type-check and create the production bundle in `dist/`.

The app sends API requests with `credentials: 'include'`. The backend must set its worker authentication cookie with a 30-day lifetime and appropriate `Secure`, `HttpOnly`, and `SameSite` attributes. This frontend keeps only the worker display name locally; it does not persist the phone number or cookie.

## API contract

- `POST /api/worker/login` — `{ name, phone }` (the UI sends phone as `+91` plus 10 digits)
- `POST /api/worker/scan` — `{ code, action, latitude?, longitude?, replacementForCode?, clientEventId, occurredAt, note?, customer? }`
- `GET /api/worker/catalog`
- `GET /api/worker/my-scans?cursor=&limit=`

Sale customer details are sent as `{ name, phone, address }`. Claims require a note. Replacement submits the defective code as `code` and the in-stock replacement code as `replacementForCode`; any optional replacement context remains in `note`.

Offline actions are stored in IndexedDB with a stable event ID and original occurrence time. They replay when connectivity returns. A server rejection or network error stays in the queue with its latest outcome; only accepted events are removed. Review unresolved items using the pending-actions banner.

## Install on Android

Deploy over HTTPS (or use localhost for development), open the site in Chrome on Android, and choose **Install app** / **Add to Home screen** from the browser menu. Allow camera access to scan barcodes; manual code entry remains available if permission or camera access is unavailable. Geolocation is optional and a denied request does not block actions.
