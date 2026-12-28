# Ember for Android and iOS · Data schema

## The ledger format does not change

The app reads and writes the same ledger as Ember 2.4.0. There is no migration, and backups move freely between phone, web and Windows. The relay tables do not change either.

## Existing storage, now inside the app

| Name | Kind | Holds |
|---|---|---|
| `ember-budget-v1` | localStorage | The ledger. Encrypted when the lock is on |
| `ember-linked-v1` | localStorage | Sync link, encrypted under the lock |
| `ember-*` | localStorage | Preferences and backup time |
| `ember-recovery` | IndexedDB | Automatic saves and named checkpoints |

## New: safety copy

One JSON file in the app's private data folder, and one localStorage number, `ember-save-seq`, that goes up with every ledger save.

| Field | Type | Meaning |
|---|---|---|
| `format` | `1` | Version of this wrapper |
| `seq` | integer | The value of `ember-save-seq` for this save |
| `savedAt` | integer | Milliseconds since 1970 |
| `sha256` | 64 hex characters | Hash of `raw`, to detect damage |
| `raw` | string | The exact text stored in `ember-budget-v1` |

### At every start, before anything is saved

`app.mjs:742` saves a blank ledger when storage is empty. Mirroring that save would destroy the good copy. So this check runs before `unlock()` and `loadState()`, and blocks all ledger and copy writes until it finishes.

| Ledger | Copy | Action |
|---|---|---|
| Encrypted | Readable, or locked with an older key | Finish the lock first: replace the copy and delete temporary files. If the copy may hold newer changes, encrypt it into recovery history after unlock before deleting it |
| Good | Same or older | Refresh the copy |
| Good | Newer | Ask. Keep both |
| Missing or damaged | Good | Ask. Keep the damaged text or the unused copy |
| Missing | Missing | New user. Continue |

### Rules

1. `raw` is copied as stored. If the ledger is locked, the copy is locked.
2. Every write to `ember-budget-v1` updates it. Those are in `secure-store.mjs`, `vault.mjs:235` and `lock-ui.mjs:337`. A test fails if a new direct write appears.
3. Write a temporary file, check it, then replace the old one. Writes run in order and the latest wins.
4. Turning on the lock or changing the passphrase waits for the copy to be replaced before `lock(true)` reloads the page (`lock-ui.mjs:346`). If the app is killed first, the start check finishes the job.
5. Start fresh archives the old copy. It is deleted only when the person asks.
6. A restore marks a linked phone "review required". The mark is applied after unlock and before any sync, using the same protection as `requireRestoreReview()` (`devices.mjs:35`). Otherwise an old copy could replace newer shared data.
7. If the copy cannot be written, the main save still counts and Settings shows a warning.
8. The demo never writes it.

It does not protect against uninstalling, a lost phone or clearing app data. The app must still ask for outside backups.

## New: biometric unlock (Phase 4)

One entry in the Android Keystore or iOS Keychain: a random 256-bit key, available only after a biometric check, on this device only, and removed when enrolled biometrics change. The lock record gains one optional encrypted envelope for the data key. The passphrase and safety pass are never stored.

The envelope is tied to the current lock identity and deleted whenever the passphrase or safety pass changes, because each change creates a new data key. Biometric unlock uses the same claim and completion steps as the passphrase. By reading, current code keeps an extra field in the lock record. Test that against older Ember versions before relying on it.

## New: reminders (Phase 4)

| Name | Holds |
|---|---|
| `ember-reminders-v1` | On or off, days before, time, whether to show details |

Scheduled notifications are held by the system outside Ember's encryption. By default they contain no bill name or amount. They are rebuilt when bills change and cancelled when reminders are turned off.

## Temporary export files

Kept in the app's private cache under the export's own name. Android can report a share as finished before the other app has read the file, so files are not deleted at once. Files older than 24 hours are removed at launch. Until then, a JSON or CSV export is readable text inside the app's storage, and the export warning says so.
