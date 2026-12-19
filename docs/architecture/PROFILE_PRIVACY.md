# Public and private profiles

DEV-9 keeps the existing data in private `profiles/{uid}` documents. Owners can read their document directly and update permitted fields through authenticated `PUT /api/profile`. Other profile writers use the Admin SDK. Public `public_profiles/{uid}` documents contain only the user ID, username, display name, bio, profile picture, and account creation date. Profile edits and photo changes update the projection alongside the private document. Account deletion removes both documents.

An explicit `userId` on `GET /api/profile` always returns the public projection, including during the backfill. The implicit-ID request uses the verified caller's UID. Both responses use `Cache-Control: private, no-store`. User search and listing cards can use the public collection. Chat creation uses the existing authenticated API and embeds public identity fields.

Web and mobile checkout send cart listing IDs to `POST /api/shipping/get-rates`. The server checks cart membership, resolves the seller and parcel dimensions from the current listings, and reads the seller's ZIP privately. The response contains shipment and rate identifiers and quotes. Older clients can still submit explicit origin ZIP and package dimensions. Checkout recalculates the quote on the server before payment.

## Backfill and rollout

Use the Admin SDK's Application Default Credentials for an explicitly named project. For local verification, start the emulators with `pnpm payments:emulators` and use `demo-allverse-sandbox`. The script uses the configured sandbox Firestore port unless you set `FIRESTORE_EMULATOR_HOST`. The default command counts documents. Pass `--apply` to write the public projection. Each write uses a transaction that reads the current private document and replaces the public document. The backfill can be rerun.

```sh
node scripts/profiles/backfill-public-profiles.mjs --project demo-allverse-sandbox
node scripts/profiles/backfill-public-profiles.mjs --project demo-allverse-sandbox --apply
```

In the target environment, backfill before switching public readers, then rerun after all legacy writers are retired to catch changes during rollout. Apply the Firestore rules through DEV-12 as part of cutover. Confirm profile routes serve the projected response with `no-store`, purge cached `/api/profile` responses and query variants at shared caches, and verify the deployed guest/owner permissions. The previous query response advertised 15 seconds of freshness and 30 seconds of stale-while-revalidate. Allow at least that full window after the last old response for client caches that cannot be purged centrally.

Run `pnpm payments:verify` against the demo emulator for the rules coverage and `pnpm --filter @marketplace/web test` for the API contracts.
