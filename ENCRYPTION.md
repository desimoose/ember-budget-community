# Lock your Ember ledger

## Before you enter private information

Open **Overview → Set master passphrase**. You can also start in Settings. Protection is optional and applies to this browser profile at this address. Until you enable it, the local ledger is unencrypted. If you have existing records, first save an encrypted backup in Settings, verify it in a separate browser profile and close other Ember tabs.

1. Use a unique passphrase of at least 15 characters. A password manager can generate and save it for you.
2. Save the 64 hexadecimal digits of the safety pass separately, such as on paper in a locked place. The hyphens are for readability. Never share the pass or put it in a feature request. A person with this pass and the stored ledger can reset your lock.
3. Enter the safety pass again and choose **Encrypt and lock**. Keep the page open while Ember converts local history. After an interruption, unlock again to finish. If storage is full, free space elsewhere without clearing Ember data.
4. Unlock and check a familiar balance and a previous save. Select **Lock now** before stepping away. Only one tab can edit an encrypted ledger at a time. Lock now also signals other open Ember tabs at this address. Each unlocked tab locks after five minutes without input or on reload.

## If recovery history is damaged

After you authenticate, Ember may offer **Save a rescue copy**. If the primary ledger is readable the file contains that ledger. If the primary is damaged, check the date of the newest readable encrypted checkpoint. Newer changes may be missing. Choose a separate backup passphrase. Verify the .ember file using **Load encrypted copy** in a fresh browser profile before changing the original. Rescue leaves the original untouched.

## Change a forgotten passphrase

On the unlock screen choose **Use safety pass**. Enter the current safety pass, then choose a new master passphrase and save the newly issued safety pass. If you still know your master passphrase, **Settings → Change master passphrase** also rotates both keys. Check the new unlock before discarding the old recovery details. Rotation protects the current ledger. Older copies can still be opened with the credentials they used.

Ember has no administrator reset. If you lose both secrets, use a separate backup in a fresh browser profile. Do not clear the original. A safety pass cannot recover a deleted ledger or decrypt an exported file. Your encrypted .ember backup has its own passphrase. A restored ledger uses the destination's lock settings. Enable the lock there first.

## What the lock covers

All budgets, transactions, imported ledger records and checkpoint contents including labels are encrypted in browser storage. Appearance preferences, reminder preferences, export timestamps, public templates and offline app files remain outside the lock. The original workbook, source files, screenshots, browser history and older downloads remain unchanged. JSON and CSV exports are readable. Choose **Save encrypted copy** for a portable protected backup.

Anyone who can use the unlocked session can read or export its contents. Browser extensions, software on your device or a compromised host could read the ledger or capture your passphrase while you use it. Use a trusted device, disk encryption, a separate browser profile and a host you control. Browser storage cannot guarantee forensic erasure of previous plaintext or protection against restoring an earlier disk snapshot.

## Implementation and verification

The local vault uses a random 256-bit data key and XChaCha20-Poly1305 with independent random 192-bit nonces. Argon2id derives the master wrapping key with 64 MiB of memory, three iterations, one lane and a 128-bit random salt. The safety pass is an independently generated 256-bit wrapping key. The app stores authenticated encrypted key envelopes. Credentials are never sent to Ember. Changing the master passphrase creates a fresh data key, salt and safety pass and re-encrypts the ledger and local history.

The Community source pins @noble/ciphers and hash-wasm. Their production bundle and notices ship locally under vendor. Run npm ci followed by npm run build:crypto in the Community checkout to reproduce it. The self-hosted app needs a secure context (HTTPS or loopback) and permission for local WebAssembly. Apply the bundled _headers rules, including script-src 'self' 'wasm-unsafe-eval'. No external script or cryptography service is needed.

Run npm test and npm run test:lock. The browser proof uses fictional data. Set EMBER_DEVICE to iphone or android for browser emulation. Testing cannot substitute for an independent cryptographic audit.
