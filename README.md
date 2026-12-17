# Ember Budget

[Device sync and self-hosting](docs/PHASE_18.md) · [Budget and savings guide](docs/PHASES_14_17.md) · Back up your ledger before upgrading. Older versions cannot open new saves.

[Open Ember](https://ember-budget.pages.dev/app/) · [Try a sample month](https://ember-budget.pages.dev/app/?demo=1) · [Phase 10 guide and verification](PHASE-10.md)

Free, open-source budgeting for people who want to keep their records on their own devices. Plan a month, record purchases, review statement imports and reconcile accounts. The app includes an illustrated walkthrough and fictional examples.

## Run locally

With Node.js 24 installed, run `npm start` and open [Ember](http://127.0.0.1:4173/). The local app uses only built-in Node modules. The Windows installer can be built using [these instructions](desktop/README.md).

## Lock your ledger

Read the [master passphrase and safety pass guide](ENCRYPTION.md).

## Back up your data

Budgets live in the browser profile for the address you opened. In Settings choose **Download JSON backup** and store the file privately. **Restore from JSON** replaces the collection on the receiving device. Use the encrypted file export if you need a passphrase. Always export before clearing browser data or changing hosts.

## Standalone ledger

Use this option when you want to run just the app under your own control. Ember needs no database, API key, cloud account, analytics service or marketing site. The host delivers app files. Your records stay in the browser profile for that address. Static hosting alone leaves sync unavailable. Choose **Set master passphrase** on Home before entering private data.

1. Start from a clean Community source checkout. Install Node.js 24. For one computer, run `npm start` and open http://127.0.0.1:4173/. This address is local to that computer. Use the same port next time.
2. For an independent static deployment, run `npm run build:ledger`. This command uses only built-in Node modules. It prints a fresh folder under `output/ledger-…`. Inspect it before publishing. It includes blank categories, a fictional sample month, Help images and license notices. Never serve your repository, Downloads, backups or a private workbook build.
3. Serve only that folder at the root of a dedicated HTTPS address you control. Serve .mjs as JavaScript and .webmanifest as application/manifest+json. Apply the included `_headers` rules in your server configuration if your host does not read them. Keep the worker URL uncached. Keep other apps, scripts and analytics off this address. Restrict access at your host if the app itself should be private.
4. Open the address, try the fictional month, and check Settings for offline readiness. Disconnect and reload before depending on offline access. On a phone, install first and open the new icon. Enter real records only in the regular ledger.
5. Before an upgrade or move, export an encrypted copy and keep its passphrase separately. Try loading it in a fresh browser profile you control and compare your balances. Restore replaces all budgets there. Keep the original until verified. For upgrades, replace the served files together at the same address. Keep the previous app files separately. An older release may not read newer backup fields.

### Ownership and privacy

The MIT license applies to the Community software. Preserve it and the bundled font notices when redistributing. Your records are separate. Anyone using an unlocked ledger can read it. Until you turn encryption on, data is also readable in browser storage. A host can change the code delivered to your browser. Review updates and control who can write to the host. If you publish for others, document your own logs, retention, operators and contact details. The public website's Cloudflare notice describes that site only.

## Develop and host the full website

Run `npm ci`, then `npm test`. For the browser journey, install Chromium with `npx playwright install chromium` and run `npm run test:browser` with the CI environment variable set to true. On Windows the default test uses Microsoft Edge.

Run `npm ci --prefix site` and `npm run build`. Serve only `output/cloudflare` at the root of a dedicated HTTPS domain. The marketing site lives at the root and the offline app at `/app/`. The files work on a static web host. For Cloudflare Pages use the build commands above and set the output directory to `output/cloudflare`. Configure JavaScript MIME types for .mjs files.

For mobile use, open the hosted app in Safari or Chrome and choose **Add to Home Screen**. Open the installed icon before entering your first budget. Devices have independent storage.

## License

The original application and website source are available under the [MIT license](LICENSE). You may use, modify, redistribute and self-host them. The website build includes Three.js under MIT and Inter and Instrument Serif under the SIL Open Font License. Their notices ship alongside the built assets. Dependency licenses remain with their respective authors.

Please use fictional records in issues, screenshots and tests. Keep personal statements, backups and credentials out of version control.
