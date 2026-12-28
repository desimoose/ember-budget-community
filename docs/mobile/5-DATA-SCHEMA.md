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

`decideCopy()` in `secure-store.mjs` makes this choice, and `tests/mobile.test.mjs` covers each row.

| Ledger | Copy | Action |
|---|---|---|
| Good | Missing, older or unreadable | Write the copy again. An unreadable one is kept aside |
| Good | Higher number | Use the copy. It is simply a later save that Android dropped |
| Good | Same number, different text | Ask. The one not chosen is set aside |
| Missing or cut off | Good | Ask: restore, or start fresh and set the copy aside |
| Missing | Unreadable | Say so and offer to try again. Never treated as a new phone |
| Missing | Missing | New person |

### Rules

1. Only an encrypted ledger is copied. The native side refuses anything else.
2. Every ledger write goes through `storeLedger()`. A test fails if a direct write appears.
3. The number is saved before the ledger, so an older save can never look newer.
4. Each copy is written to a new file, swapped in and read back.
5. A passphrase change waits for the copy before recovery history is re-encrypted.
6. Budgets set aside are listed in Settings and on the lock screen, and none is deleted until its replacement has been read back.
7. If the copy cannot be written, the save still counts and the header says so.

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

Android writes straight to the chosen place, so there is none. iPhone needs a temporary file while its save screen is open. It is deleted when that screen closes, and any left behind is removed at the next launch.
