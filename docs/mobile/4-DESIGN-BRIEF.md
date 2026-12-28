# Ember for Android and iOS · Design brief

> Written before the build. See `6-IMPLEMENTATION-PLAN.md` for what changed.

`DESIGN.md` still applies. The app keeps Ember's type, colours, 12 pixel cards and plain words. This is a fit-to-phone pass, not a redesign.

## Changes

| Area | Requirement |
|---|---|
| Top bar | Its background runs behind the status bar. Its controls start below it |
| Bottom navigation | Stays above the home indicator or gesture bar, and hides while the keyboard is open |
| Height | Replace `100vh` in `styles.css:74` and `:160` with `100dvh`, keeping `100vh` as the fallback |
| Inputs | At least 16 pixels on touch screens, so iOS does not zoom. Measure every input first |
| Zoom | Pinch zoom and larger system text stay available |
| Touch | 44 pixel targets, a visible pressed state, no grey tap flash |
| Hover | Anything shown on hover is always reachable on touch |
| Overscroll | No pull-to-refresh, which could reload over an unfinished form |
| Progress | Unlocking and preparing a file show progress at once |

## App icon and launch screen

- The current icon is a 512 pixel image. The App Store needs 1024 pixels, so redraw it from the folded-stack mark rather than enlarging it.
- Android also needs separate foreground and background layers and a one-colour version.
- The launch screen is the mark on the app's background, with no text or animation.

## Store screenshots

Real screens with the fictional sample month: Home, Budget, adding a purchase, Bills, and the lock. No real records and no invented reviews.

## Words

Use "this phone" or "this device" inside the app where the web says "this browser". `tests/plain-words.test.mjs` gains a check for mobile builds.

## Review

Run the `unslop` checklist, then inspect 320, 390 and 430 pixel widths, landscape, the largest system text size and the open keyboard. Notch, keyboard, tap and scroll behaviour count as checked only on physical phones.
