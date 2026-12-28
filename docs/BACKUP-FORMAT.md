# The .ember backup file

An `.ember` file is one encrypted copy of every budget. Ember on Android, iPhone, Windows and the web read and write the same file. It needs no Ember server, and this page is enough to open one without Ember.

It is UTF-8 JSON with four fields:

| Field | Meaning |
|---|---|
| `version` | `1` |
| `salt` | 16 random bytes, base64 |
| `iv` | 12 random bytes, base64 |
| `data` | The encrypted budgets followed by the 16 byte authentication tag, base64 |

To open it:

1. Derive a 256 bit key from the passphrase (UTF-8) with PBKDF2, HMAC-SHA-256, the salt and 600,000 rounds.
2. Decrypt `data` with AES-256-GCM, the key and the `iv`. There is no associated data.
3. The result is the same JSON that Ember exports as a readable file. A wrong passphrase or a changed file fails the authentication check, so nothing is returned.

A new salt and iv are made for every file. The passphrase is never stored, so nobody can reset it. Its strength decides how safe the file is if someone else gets it: use several unrelated words.

## Open one without Ember

`scripts/open-backup.mjs` does this with Node.js and nothing else:

```
node scripts/open-backup.mjs Ember-2026-12-28.ember budgets.json
```

It asks for the passphrase and writes readable JSON. Delete that file when you are done.
