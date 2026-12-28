# Ember for Android and iOS · App flow

> Written before the build. See `6-IMPLEMENTATION-PLAN.md` for what changed.

## First launch

1. Open the app. With no ledger saved, show the current welcome screen.
2. Offer three choices: **Start a budget**, **Load a backup**, **Link another device**.
3. Under them: "Used Ember in a browser before? That budget is still there. Bring it over with a backup or a pairing code."
4. Install instructions never appear inside the app.

## Later launches

| Saved state | What opens |
|---|---|
| No lock | Home |
| Locked | Unlock screen. From Phase 4, biometric first if turned on, with the passphrase always available |
| Ledger missing, safety copy good | "Ember found a saved copy from [time]." **Restore it** or **Start fresh** |
| Ledger damaged, safety copy good | The same choice, and the damaged text is kept |
| Safety copy newer than the ledger | "Your last changes may be missing." **Use the newer copy** or **Keep this one**. Both are kept |
| Both unreadable | The existing recovery screen |

This check runs before unlocking and before anything is saved. Nothing is restored silently. If the device link was lost, say that the phone must be paired again. If the link survived, the restored budget must be reviewed before it can sync.

## Leaving and returning

- On leaving, cover the screen before the system takes its snapshot, if the ledger is protected.
- Within five minutes, return to the same screen. After five minutes, lock, as on the web.
- An unfinished form survives a short trip to another app, such as copying an amount from a bank app.

## Save a backup

1. Settings → **Save encrypted copy** → enter a passphrase.
2. The share sheet opens with the `.ember` file.
3. Shared: say "Backup shared. Check that it arrived." and record the time. Cancelled: record nothing and say "Backup not shared."

Today the backup time is recorded when a download is requested. On phones it must wait for the share result. A finished share still cannot prove that the other app kept the file.

## Load a backup

Settings → **Load encrypted copy** → system file picker → passphrase → comparison → confirm. A wrong file or passphrase leaves the current budget unchanged.

## Link with the PC

Same steps as `docs/PHASE_18.md`. The phone sends and checks for changes only while Ember is open and unlocked.

## Android Back

Dialog or sheet open: close it. Otherwise, previous screen. On Home: leave the app without closing it. On the unlock screen: leave. Back never discards a filled form without asking.

## Turn on biometric unlock (Phase 4)

Settings → **Unlock with fingerprint or face** → enter the passphrase → system prompt → on. If the phone's fingerprints or faces change, turn it off and ask for the passphrase.

## Turn on bill reminders (Phase 4)

Bills → **Remind me** → system permission → choose the day and time. If permission is refused, say how to turn it on in system settings. Lock screen text reads "A bill is due tomorrow", with no name or amount unless the person chooses to show them.
