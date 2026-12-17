# Phase 18 · One ledger on two devices

Version 2.3. Hosted sync is in beta. Pairing requires a host running the sync service. A static site can still run Ember locally.

## Everyday use

Start on Home to see where the month stands. In Budget, compare the plan with actual spending and open a row for details. Use Activity to find or change an entry. Open Bills for upcoming payments and Savings for pots. Less frequent actions live in More or inside the relevant section.

## Link a PC and an iPhone

1. Save an encrypted .ember backup on each device that has records you want to keep. Keep the passphrase and recovery information somewhere safe. A JSON export is readable by anyone with the file.
2. On the PC with the budget, open Settings and set up protection. Choose **Create pairing code**. This shares all budgets together. Keep Ember open.
3. On the iPhone, open the matching Ember site in Safari. Choose **Link another device** or open Settings. Set up a master passphrase on the phone. It can differ from the PC passphrase.
4. Only use a code you generated on your own device. Everyone linked can read and edit future entries. Enter the four groups of five characters and tap **Connect**. Keep the code private. It works once for five minutes. If it expires, choose **Link another device** on the PC.
5. Check the months and entry counts before accepting. Joining replaces the phone's budgets and saves a local recovery copy. Check a familiar amount on both devices.

Wait for **Synced** before switching. Open and unlock Ember on both devices to see changes. After an edit Ember waits about 1.4 seconds before sending changes. While visible it checks for updates about every 15 seconds. Finish any form in progress, then use **Sync now** in Settings if needed.

### If you edited both copies offline

Open **Review sync**. For example, if this phone shows $380 and the shared budget shows $410, check which entries explain the difference. **Use this device** replaces the shared version. **Use shared copy** replaces this device's version. The choice applies to the whole ledger. Ember saves the other version in local recovery history. Enter any missing changes by hand. Keep independent backups.

### Stop sharing

Under **Disconnect or delete**, choose **Disconnect here** to leave the other devices linked. Online disconnect cancels pending invitations. If you explicitly disconnect offline or forget an unreadable link, an existing code may still work for five minutes. To stop the group, choose **Delete shared copy** before disconnecting the last device. This cancels pending codes. Other devices keep their local data. If a device goes missing, delete the shared copy from a trusted device and start a new group. Changing a local passphrase alone does not revoke another device.

## Running your own service

Use the same private HTTPS site in both browsers, including when installing the site as a web app. The packaged Windows app targets the Ember Pages service. For your own host on Windows, use the browser version.

* With a Node runtime supporting node:sqlite, set EMBER_SYNC_DB to an absolute writable SQLite path outside the web root and EMBER_SYNC_ORIGIN to the exact HTTPS origin without a trailing slash. Run node server.mjs behind an HTTPS reverse proxy to loopback port 4173 or the configured PORT. Restrict access to your own devices. Protect the database and its backups.
* For Pages, import relay/schema.sql, relay/pages.sql and relay/admission.sql into D1 and [bind the database](https://developers.cloudflare.com/pages/functions/bindings/) as EMBER_SYNC. Package functions/sync.js from the repository root with the site. Test /sync on a staging deployment before distributing a matching installer.
* Before exposing a service, enforce access, request limits, rate limits and storage quotas at the host. Origin checks alone cannot prevent storage abuse. Disable request body logging. Encrypted snapshots are limited to 1,800,000 encoded characters. New group attempts from one IP are limited to three per UTC hour and six per UTC day. A daily HMAC tag counts these attempts separately from ledger records. Subsequent signups remove past days’ tags and keys. The hosted beta admits at most five still-active new ledgers per rolling hour and ten per rolling day. These database limits apply across the service. Deleting a shared copy releases its slot. A busy service can temporarily block new groups while existing groups continue. The hosted beta caps storage at 100 shared ledgers and limits bursts to 120 requests per minute per IP per running worker instance. This local counter can reset and is not a global quota. Static output from npm run build:ledger contains no relay.

## Privacy boundaries

Sync is optional. Each client encrypts the snapshot with XChaCha20-Poly1305 using fresh nonces and binds it to the revision. A random 256-bit secret supplies separate encryption and access credentials. The pairing code protects the secret in transit. The local link is wrapped under the device lock and rewrapped on a passphrase change. Backups exclude the link.

The service stores encrypted data, revision numbers, hashed access credentials and temporary encrypted invitations. It sees bearer credentials during requests, timing, connection details and sizes. A compromised app host could serve altered code. Trust the host and protect the device. Removing shared data cannot wipe existing downloads or host backups. Two independent AI reviews covered the 2.3.1 changes. No external professional audit has been performed.

## Reproducing the checks

* npm test covers authenticated snapshots, pairing, revision decisions and the static host boundary. A failing static build check caught a hardcoded hosted address. Only desktop packaging now inserts it.
* npm run test:sync runs the relay and two-device exercises. Check both directions, offline differences, recovery, relocking, passphrase rotation and deletion. Rotation initially lost the link. The test now requires the same shared budget after rotation.
* npm run test:layout checks 11 views at widths of 320, 390 and 1440 pixels. npm run test:lock exercises protected storage and recovery. npm run test:browser runs the existing user journeys.

These checks use fictional data, local services, Edge and simulated iPhone WebKit. Before release test an installed Windows build against a physical iPhone on a secured deployment, including reconnection after sleep.
