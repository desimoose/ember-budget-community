# Ember Budget

[Open Ember](https://ember-budget.pages.dev/app/) · [Try a sample month](https://ember-budget.pages.dev/app/?demo=1) · [Phase 10 guide and verification](PHASE-10.md)

Free, open-source budgeting for people who want to keep their records on their own devices. Plan a month, record purchases, review statement imports and reconcile accounts. The app includes an illustrated walkthrough and fictional examples.

## Run locally

With Node.js 24 installed, run `npm start` and open [Ember](http://127.0.0.1:4173/). The local app uses only built-in Node modules. The Windows installer can be built using [these instructions](desktop/README.md).

## Back up your data

Budgets live in the browser profile for the address you opened. In Settings choose **Download JSON backup** and store the file privately. **Restore from JSON** replaces the collection on the receiving device. Use the encrypted file export if you need a passphrase. Always export before clearing browser data or changing hosts.

## Develop and self-host

Run `npm ci`, then `npm test`. For the browser journey, install Chromium with `npx playwright install chromium` and run `npm run test:browser` with the CI environment variable set to true. On Windows the default test uses Microsoft Edge.

Run `npm ci --prefix site` and `npm run build`. Serve only `output/cloudflare` at the root of a dedicated HTTPS domain. The marketing site lives at the root and the offline app at `/app/`. The files work on a static web host. For Cloudflare Pages use the build commands above and set the output directory to `output/cloudflare`. Configure JavaScript MIME types for .mjs files.

For mobile use, open the hosted app in Safari or Chrome and choose **Add to Home Screen**. Open the installed icon before entering your first budget. Devices have independent storage.

## License

The original application and website source are available under the [MIT license](LICENSE). You may use, modify, redistribute and self-host them. The website build includes Three.js under MIT and Inter and Instrument Serif under the SIL Open Font License. Their notices ship alongside the built assets. Dependency licenses remain with their respective authors.

Please use fictional records in issues, screenshots and tests. Keep personal statements, backups and credentials out of version control.
