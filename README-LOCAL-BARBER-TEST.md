# Local-only barber booking test

This patch keeps the deployed website pointed at the existing production API, but makes pages served from Firebase Hosting Emulator on `localhost:5000` or `127.0.0.1:5000` use `127.0.0.1:3000`. On local origins only, the browser also connects Firebase Auth and Firestore to their emulators. The local API reports `localEmulators: true` only when it was started with both emulator hosts set.

## 1. Start only local emulators

Keep this terminal open:

```bash
cd ~/elawamy || exit 1
firebase emulators:start --project elawamy-8d7e9 --only auth,firestore,hosting
```

This starts local emulators only. Do not run `firebase deploy` during testing. The project ID matches the existing Firebase configuration, but Auth, Firestore and Hosting are directed to local emulator ports.

## 2. Start the local API

In another terminal, run this command. New salon bookings use the local points wallet; the integration test seeds test points in the Firestore Emulator only.

```bash
cd ~/elawamy/server || exit 1
NODE_ENV=development \
PAYMENTS_PROVIDER=unconfigured \
FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 \
FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 \
npm start
```

Keep this terminal open too. Do not paste any `.env` file or its contents into chat.

## 3. Run automated local API tests

In a third terminal:

```bash
cd ~/elawamy || exit 1
node scripts/check-barber-booking.cjs
node scripts/test-barber-whatsapp.cjs
node scripts/test-barber-finance.cjs
node --check server/server.js
node --check public/js/admin.js
node --check public/js/barbers.js
node scripts/test-barber-booking-local.cjs
```

Run `npm run check` too if the project-hygiene check can run without the local `server/.vercel/` metadata folder present; that checker intentionally flags `.vercel/` inside the source tree. Do not delete that metadata just to make the check pass.

The integration test first checks that the API explicitly reports both local emulators enabled and points-only salon payments. It stops before creating test data if either safety check fails. Then it creates a temporary Auth Emulator user and a test salon. The test verifies that the salon remains `pending`, is hidden from public list/details, and cannot be reviewed by a non-admin. It then assigns an `admin: true` custom claim through the local Auth Emulator only, signs in again to obtain a fresh token, approves the salon through the admin API, and continues with service/booking checks. It creates a separate linked barber/customer account and seeds 10,000 test points only after confirming `FIRESTORE_EMULATOR_HOST` explicitly targets localhost:8080. The test sends two simultaneous point-paid requests for the same slot (exactly one `201` and one `409`), validates the 100-point payment and 90/10 escrow split, reschedules without a second charge, cancels as the salon owner, and confirms the buyer's full 100-point refund.

## 4. Open the local page

Open `http://127.0.0.1:5000/barbers` in the same Android device's browser. Local page requests go to local port 3000, and local login goes to Auth Emulator on port 9099. The production website and production API are unchanged by this test. The local API must be started with both emulator host variables; no production wallet or booking records are used.

The temporary test users, local-only admin custom claim, seeded points wallet, and test salon are stored in the local emulators only. They are not production records. No deployment is performed by this patch or test script.

The owner schedule form also supports one-off salon closure dates, using the same `YYYY-MM-DD` validation and 120-date limit as barber holidays. A whole-salon closure hides every slot and is enforced by the booking API as well as the UI.
