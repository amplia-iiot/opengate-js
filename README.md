# OpenGate.js

JavaScript client for the [OpenGate](https://www.amplia-iiot.com/) IoT platform, by Amplía Soluciones.

It wraps both platform APIs behind a fluent, promise-based interface, and it is [isomorphic](http://isomorphic.net/): the same code runs in Node.js and in the browser.

**📖 [Full reference documentation](https://documentation.opengate.es/libs/ogapi-docs/index.html)**

- [OpenGate North API](https://www.amplia-iiot.com/documentation/latest/api-north/opengate-api-north.html) (NAPI) — provisioning, search, operations.
- [OpenGate South API](https://www.amplia-iiot.com/documentation/latest/api-south/opengate-api-south.html) (SAPI) — data collection.

```bash
npm install opengate-js
```

Installing straight from the repository (a git dependency, or `yarn link` against a clone) works
too: `dist/` and `types/` are not committed, so the `prepare` script builds them at install time.
That needs the dev dependencies, so `--ignore-scripts` leaves the package without an entry point.

## Quick start

```js
import OpenGateAPI from 'opengate-js';

const ogapi = new OpenGateAPI({
    url: 'https://opengate.example.com',
    apiKey: process.env.OPENGATE_API_KEY,
    timeout: 30000
});

const device = await ogapi.newDeviceFinder().findByOrganizationAndId('my-organization', 'my-device-id');
```

Every call returns a promise. A rejection carries the platform's own answer:

```js
try {
    await ogapi.newDeviceFinder().findByOrganizationAndId('my-organization', 'unknown');
} catch (error) {
    error.statusCode; // 404
    error.data; // the body OpenGate replied with
    error.headers;
}
```

Since 17.0.0 every rejection is an `OpenGateError`, a subclass of `Error`: it has a stack trace and passes
`instanceof Error`. It keeps the fields earlier versions rejected with as its own enumerable properties (`statusCode`,
`data`, `headers`, and wherever they were set, `errors`, `error`, `code`, `reason`, `cause`), so it serialises, spreads and
lists its keys exactly as the plain object did. Its `message` is readable, such as `HTTP 400: <the platform's first error>`,
and `toString()` returns that text alone. `message` is worked out from those fields and is not an own property, so a walk
over the object's own keys (a JSONPath `$..message`, say) finds only the platform's errors, as with 15.x:

```js
const OpenGateAPI = require('opengate-js'); // or: import OpenGateAPI, { OpenGateError } from 'opengate-js'

try {
    await ogapi.newDeviceFinder().findByOrganizationAndId('my-organization', 'unknown');
} catch (error) {
    error instanceof OpenGateAPI.OpenGateError; // true
    error.message; // 'HTTP 404: ...'
}
```

Upgrading from 16.x: code that told a platform failure from a JavaScript error with `instanceof Error`, `_.isError`,
`_.isPlainObject` or by the presence of `message` / `stack` now takes the other branch; check for
`instanceof OpenGateAPI.OpenGateError` (or `statusCode`) instead. A few rejections are still strings (some
operation and datastream checks): those are unchanged. Errors thrown synchronously by the builders were already `Error`s.

When no answer arrives at all, `statusCode` is `500` and `data` holds a generic message, as it always has. Two more fields say
what actually happened:

```js
try {
    await ogapi.Napi.get('provision/organizations');
} catch (error) {
    error.statusCode; // 500
    error.reason; // 'timeout', 'aborted', 'network' or 'unknown'
    error.cause; // the original Error
}
```

`network` covers a refused connection, a DNS failure and, in a browser, a CORS or CSP block: the browser reports all of them
the same way, so the library cannot tell them apart. `reason` and `cause` are absent whenever the platform did answer.

An answer whose body is not JSON, such as the HTML page a gateway returns with a `502`, keeps its real `statusCode`, and
`data` holds the same generic message, `{ errors: [{ code: 502, message: ... }] }`. Before 17.0.0 `data` was an empty object.

A path given to `ogapi.Napi` is relative to `north/v80/`. One that repeats it, such as `/north/v80/provision/...`, is
rejected before it is sent, with `statusCode` `400` and `reason: 'invalid-path'`.

## Configuration

| Option                     | Meaning                                                                                                                             |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `url`                      | Base URL of the North API. Required.                                                                                                |
| `apiKey`                   | Sent as `X-ApiKey`.                                                                                                                 |
| `jwt`                      | Sent as `Authorization: Bearer …`. **Takes precedence over `apiKey`** on North API calls.                                           |
| `timeout`                  | Milliseconds. Defaults to `5000`; `-1` disables the timeout entirely.                                                               |
| `south.url`                | Base URL of the South API. Only needed if you call it — omitting it and then calling south throws `OGAPI_SOUTH_URL_NOT_CONFIGURED`. |
| `hooks.beforeStart`        | Called with each request just before it leaves — see [Transport](#transport).                                                       |
| `mocks`                    | Answers matching requests locally instead of calling OpenGate — see [Transport](#transport).                                        |
| `_internalCountriesFilter` | Required by `newCountriesCatalog()`; see its JSDoc. `{ organization, identifier, ds }`.                                             |
| `logger`                   | Where the library's own messages go. `false` silences it, `true` reports everything — see [Logging](#logging).                      |
| `readOnly`                 | `true` refuses every request but GET, HEAD and searches, before it leaves — see [Read-only clients](#read-only-clients).                  |

### Read-only clients

For code that should only look, such as a dashboard widget or code written by a model, pass `readOnly: true`. GET and HEAD requests and
searches go through: every search builder, and `ogapi.Napi.post` to a `search/...` path. So does the File Server
browser session, which reads and writes no data. Anything else, North or South, is
rejected before it is sent:

```js
const ogapi = new OpenGateAPI({ url: 'https://opengate.example.com', apiKey: process.env.OPENGATE_API_KEY, readOnly: true });

try {
    await ogapi.Napi.delete('provision/organizations/my-organization/devices/my-device');
} catch (error) {
    error.statusCode; // 403
    error.reason; // 'read-only'
}
```

It prevents mistakes, not misuse. Code that holds the client can still reach the network some other way, so the permissions
that actually protect the data belong to the key or token you hand it, and to the server or proxy in front of it.

### Cloning a client

`ogapi.clone(overrides)` returns a new client with the same options and the given ones on top. The usual case is handing a
widget a read-only copy of the client you already have, without repeating its configuration:

```js
const widgetApi = ogapi.clone({ readOnly: true });
```

A clone of a read-only client is read-only too, and `clone({ readOnly: false })` on it throws. The merge is shallow, so an
override of `south` replaces the whole object. `logger` and `hooks` are process-wide: overriding them in a clone changes them
for every client.

### Renewing a credential

When a token is renewed while the client lives, hand it the new one rather than building another client:

```js
ogapi.setCredentials({ apiKey: renewedToken }); // or { jwt: renewedJwt }
```

Only `apiKey` and `jwt` are accepted, so it cannot lift `readOnly` or point the client elsewhere. A key passed as `undefined`
removes that credential, and `jwt` keeps its precedence over `apiKey`. Clones made earlier keep the credential they were
given; later ones inherit the new one.

## What it covers

The entry point exposes 51 factories, plus `ogapi.operations`, `ogapi.alarms` and `ogapi.entityBuilder`. Broadly:

- **Provisioning** — organizations, devices, entities, subscribers, subscriptions, tickets, areas, channels, domains, workgroups, users, device and organization plans.
- **Catalogue** — manufacturers, models, software, bundles, datamodels, datasets, countries, operation types.
- **Operations** — `ogapi.operations`, operation finders, periodicity actions, rule configuration.
- **Search** — `newFilterBuilder()` and `newSelectBuilder()` build the request body; `ogapi.EX` holds the expression helpers.
- **Time series** — finders, function catalogue and helpers.
- **Scheduling** — pipelines, REST requests, image executions and their history.
- **Bulk** — bulk builders, bulk executions, provision processors.
- **Security** — certificate finder and downloads.
- **Files** — `newFileServerFinder()` and `fileServerBuilder()` read and write the File Server (see below).

Filters compose:

```js
const { EX } = ogapi;

EX.and(EX.eq('provision.device.identifier', 'dev-01'), EX.like('provision.device.name', 'gateway'));
// { and: [ { eq: { 'provision.device.identifier': 'dev-01' } }, { like: { … } } ] }
```

### The File Server

The files of each organization live in the File Server, by section (`shared`, `ai`, `lib-fe`, `lib-be`), next to the
caller's Data Lab folder and the global spaces common to every organization. Choose the space, then pass the path, with `/`
between folders. Reads go through `newFileServerFinder()`, writes through `fileServerBuilder()`:

```js
const files = ogapi.fileServerBuilder().inOrganization('my-organization', 'shared');
await files.upload('reports/2026/q3.csv', 'month,total\n7,120\n', 'text/csv'); // 409 if it exists: replace() overwrites
await files.copy('reports/2026/q3.csv', { space: 'lab', path: 'data/q3.csv' });

const finder = ogapi.newFileServerFinder().inOrganization('my-organization', 'shared');
const { data: listing } = await finder.withSort('modified', 'desc').findFolder('reports/2026');
listing.entries; // [ { name: 'q3.csv', type: 'file', size: 18, modified: '…' } ]
const { data: bytes } = await finder.download('reports/2026/q3.csv'); // a Buffer in Node, a Blob in a browser
```

`inLab()` and `inGlobal(section)` pick the other spaces. Uploads take a string, a Blob or File, or bytes, and the
client's `timeout` applies unless you set `withTimeout(ms)`, which a large file usually needs.

In a browser, what loads by itself (an `img`, a JavaScript module) cannot carry the token. Open a session first: the
server answers with an `fs_session` cookie, which expires with the token, and the URLs of `urlOf` then work on their own.
It needs the `jwt` option, since an API key is never kept in a cookie; after `setCredentials({ jwt })`, open it again.

```js
await ogapi.fileServerBuilder().openSession();
img.src = ogapi.newFileServerFinder().inOrganization('my-organization', 'shared').urlOf('logos/acme.png');
// …
await ogapi.fileServerBuilder().closeSession();
```

Load modules with `<script type="module" crossorigin="use-credentials">`: a cross-origin `import()` does not send the cookie.

### The South API

`south.url` enables the collection endpoints that devices use to push data. Same client, same promise style:

```js
const ogapi = new OpenGateAPI({
    url: 'https://opengate.example.com',
    south: { url: 'https://opengate.example.com/south' },
    apiKey: process.env.OPENGATE_API_KEY
});
```

## In the browser

With a bundler (Vite, webpack, Rollup, Nuxt), import the package by name. Nothing else is needed —
the same entry point serves the browser and the server:

```js
import OpenGateAPI from 'opengate-js';

const ogapi = new OpenGateAPI({ url: 'https://opengate.example.com', apiKey: '…' });
```

An application that expects the library on the global object needs one more line, and every other
file can keep using `window.OpenGateAPI` unchanged:

```js
import OpenGateAPI from 'opengate-js';
window.OpenGateAPI = OpenGateAPI;
```

Prefer this over importing the browser bundle by path: it tree-shakes, and the path does not change
with every release.

Without a bundler, the package ships a self-contained bundle that defines `window.OpenGateAPI`:

```html
<script src="node_modules/opengate-js/dist/opengate-api-bower-16.0.0.min.js"></script>
<script>
    var ogapi = new OpenGateAPI({ url: 'https://opengate.example.com', apiKey: '…' });
</script>
```

The bundle carries the version in its filename, so this path changes with every release.

It is built for `<script src>` only. Being an IIFE it exports nothing, and importing it from a module
— `import 'opengate-js/dist/opengate-api-bower-16.0.0.js'` — throws `RangeError: Maximum call stack
size exceeded` as it evaluates: the bundle contains a `require.resolve` call that reaches esbuild's
`__require` helper, a self-referencing Proxy whose getter re-enters itself. Because `import` is
hoisted, this happens before any line of the importing file runs, so it looks as though nothing
executed at all. Use the bare `import OpenGateAPI from 'opengate-js'` above instead, which is the
supported way to reach the library from a bundler.

## Transport

Requests go over **`fetch`**, which every supported runtime provides natively: Node.js 20.19+, and
any browser the bundle targets. There is no HTTP client dependency to install, and none to keep
patched.

One exception, deliberately kept: **upload progress**. `fetch` reports none, in any browser, and
progress is public API on `ManufacturerMedia`, `ModelMedia` and `DeploymentElement`. So when a
progress callback is supplied, a multipart upload goes over `XMLHttpRequest` in the browser, and
over a counted stream in Node. Either way the callback receives `{ direction, loaded, total,
percent }`.

```js
ogapi.newManufacturerMediaBuilder().withProgressEvent(event => console.log(`${event.percent.toFixed(0)}%`));
```

### hooks.beforeStart

The callback is handed the request that is about to leave, and may still change it:

```js
new OpenGateAPI({
    url: '…',
    apiKey: '…',
    hooks: {
        beforeStart: request => {
            request.method; // 'GET'
            request.url; // the whole URL, query string included
            request.set('X-Correlation-Id', correlationId()); // takes effect
        }
    }
});
```

The hook is process-wide — one callback for every client, last registration wins — which is what it
has always been.

### Provisioning a device

A device needs six fields before the platform will accept it, and it reports an omission one at a
time. The full set, and why it is not validated client-side, is documented on
`entityBuilder.devicesBuilder()`; the short version:

```js
const builder = await ogapi.entityBuilder.devicesBuilder('myorg');
await builder
    .with('provision.device.identifier', 'my-device')
    .with('provision.administration.identifier', 'my-device')
    .with('provision.administration.organization', 'myorg')
    .with('provision.administration.channel', 'default_channel')
    .with('provision.administration.plan', 'dev__100_per_day')
    .with('provision.administration.serviceGroup', 'emptyServiceGroup')
    .create();
```

The identifier is the one field checked before sending, because the entity's URL is built from it:
without it `create()` throws an `Error` with message `OGAPI_ENTITY_KEY_REQUIRED` and
`parameter: 'provision.device.identifier'`, as `update()` and `delete()` already did.

`with()` warns and ignores a datastream the organization does not allow, so check the name if a value
does not arrive. `ogapi.newDevicePlansFinder().findByOrganization(org)` lists the valid plans.

## Logging

The library keeps quiet. Nothing reaches your console except a warning when a call has been misused —
a value outside an enum, a filter carrying both `and` and `or`, a response that would not parse.
Per-request logging exists but sits at `debug`/`info`, which are silent by default.

```js
new OpenGateAPI({ url, apiKey }); // warnings and errors only
new OpenGateAPI({ url, apiKey, logger: false }); // nothing at all
new OpenGateAPI({ url, apiKey, logger: true }); // everything, for debugging
new OpenGateAPI({ url, apiKey, logger: myLogger }); // { debug, info, warn, error }
```

A logger you supply is authoritative: levels it leaves out are silent rather than falling back to the
console. Like `hooks.beforeStart`, the setting is process-wide and the last one wins.

### mocks

`mocks` answers matching requests locally, which is how the acceptance suite covers paths a live
platform will not produce on demand. Handlers are keyed by verb and then by URL pattern, where
`:name` matches one path segment:

```js
new OpenGateAPI({
    url: 'https://opengate.example.com',
    mocks: {
        get: {
            '/north/v80/provision/organizations/:organization': request => ({
                statusCode: 200,
                body: { name: request.params.organization }
            })
        }
    }
});
```

**The pattern must spell out the whole path after the base URL**, `north/v80` included; it is
matched against the full URL, so a pattern that starts at `/provision/...` matches nothing and the
request reaches the platform. Like the hook, the registry is process-wide and routes accumulate for
the life of the process.

## TypeScript

Type declarations ship with the package and are generated from the JSDoc in `src/`, so they always describe the version you installed. No `@types/` package needed.

The constructor's options are typed as `OpenGateOptions`, the [Configuration](#configuration) table above:

```ts
import OpenGateAPI, { type OpenGateOptions } from 'opengate-js';

const options: OpenGateOptions = { url: 'https://opengate.example.com', apiKey: process.env.OPENGATE_API_KEY, timeout: 30000 };
const ogapi = new OpenGateAPI(options);
```

Keys the type does not list are still accepted, so code that passed extra options keeps compiling.

Chained builder methods keep the builder's own type, so methods that only one builder has stay available
after the inherited ones:

```ts
ogapi.entitiesSearchBuilder().filter({}).flattened().limit(10).build();
```

When you add a chainable method, document it with `@return {this}`, not with the class name. The class
name collapses the type to that class for every subclass. A regression test
(`test/unit/regressions/search-builder-chain-types.test.js`) compiles chains like this one.

## Documentation

The published reference lives at **[documentation.opengate.es/libs/ogapi-docs](https://documentation.opengate.es/libs/ogapi-docs/index.html)**, and the reference documentation **is** the JSDoc in `src/`. `tools/apidoc` turns it into a neutral API model and into the `.d.ts` files, so a wording fix belongs in `src/` and never downstream — see [tools/apidoc/README.md](tools/apidoc/README.md).

The pages themselves are rendered by the documentation site's own repository, from the JSDoc of the published `opengate-js` release it pins. Nothing here generates them, so a fix in `src/` reaches the site once it is released and the site moves its pin.

```bash
yarn apidoc          # build/api-model.json and types/
```

## Development

Requires **Node.js 20.19 or newer**. The package manager is pinned in `package.json`, so `corepack enable` gives you the same yarn CI uses.

```bash
corepack enable
yarn install --frozen-lockfile
yarn test
```

Dependencies come from the public npm registry. The repository deliberately ships no `.npmrc` or `.yarnrc`: if you want an internal mirror, configure it in your own `~/.npmrc` rather than committing it here.

| Command                   | What it does                                                               |
| ------------------------- | -------------------------------------------------------------------------- |
| `yarn test`               | Unit tests (vitest). No network, no OpenGate instance needed.              |
| `yarn test:watch`         | The same suite, in watch mode.                                             |
| `yarn test:coverage`      | Unit tests with a coverage report in `coverage/`.                          |
| `yarn lint`               | ESLint. Errors break the build; warnings are pre-existing debt.            |
| `yarn lint:fix`           | ESLint with autofix.                                                       |
| `yarn format`             | Prettier over the whole tree.                                              |
| `yarn format:check`       | Fails if anything is unformatted.                                          |
| `yarn apidoc`             | Regenerates the API model and the type declarations.                       |
| `yarn test:e2e`           | Cucumber acceptance suite; needs a real OpenGate. **Writes and deletes.**  |
| `yarn smoke`              | Read-only checks against a live OpenGate, under Node. Needs `yarn build`.  |
| `yarn smoke:browser`      | The same checks inside a real browser, via Lightpanda over CDP.            |
| `yarn verify:browser`     | Transport checks in a real browser: progress, Blob, cancellation, hooks.   |
| `yarn e2e:coverage`       | Walks the client API against a live platform from a real browser.          |
| `yarn e2e:coverage:serve` | Serves the same page so you can drive it yourself.                         |
| `yarn build`              | Builds `dist/`: the CommonJS tree, the ESM entry and both browser bundles. |

Every push and pull request runs lint, the unit tests and the API model generation on Node 20, 22 and 24.

### Proving it against a live platform

`yarn test:e2e` creates and deletes real entities, so it belongs on a test instance and must never be
pointed at production. The smoke suite exists for the case where the real thing is the only
convincing proof: every check in `test/smoke/checks.js` is a read, and nothing may be added there
that is not.

```bash
yarn build
OGAPI_URL=https://opengate.example.com OGAPI_USER=… OGAPI_PASSWORD=… OGAPI_ORG=… yarn smoke
OGAPI_URL=… OGAPI_USER=… OGAPI_PASSWORD=… OGAPI_ORG=… yarn smoke:browser
```

Both runs execute the same checks, one under Node and one inside a browser engine, because a
transport change is only proven when the two runtimes agree.

### Verifying the transport in a browser

This library is the core of the OpenGate web GUI, so anything the transport does differently in a
browser is a production problem. `yarn verify:browser` runs `test/browser/transport-checks.js` inside
a real engine and covers what only a browser can answer: upload progress over `XMLHttpRequest`,
`asBlob` returning a real `Blob`, cancellation, timeouts, and the object `hooks.beforeStart` hands to
application code. The local fixtures it serves make all of that testable without writing to a
platform; the four checks that do talk to OpenGate are reads, and run only when the `OGAPI_*`
variables are set.

```bash
yarn build
yarn verify:browser                                  # real Chrome
OGAPI_BROWSER=obscura     yarn verify:browser
OGAPI_BROWSER=lightpanda  yarn verify:browser
OGAPI_BUNDLE=/tmp/previous-bundle.js yarn verify:browser   # compare against another build
```

`OGAPI_BUNDLE` is what makes it more than a pass or a fail: point it at a bundle built from the
previous revision and run both in the same engine. A check that fails on both is a limitation of the
engine, not a regression. Measured that way, real Chrome passes every check, while Obscura 0.2.1 and
Lightpanda emit no XHR upload-progress events and fail that one check on **either** build.

### Walking the API surface from a browser

`yarn verify:browser` proves the transport. It says nothing about the 51 search builders, 40 finders
and 4 catalogues hanging off the client, which is what actually needs checking before a release.
`yarn e2e:coverage` walks all of it — 120 checks — against a live platform from a real browser.

```bash
yarn build
OGAPI_URL=… OGAPI_USER=… OGAPI_PASSWORD=… OGAPI_ORG=… yarn e2e:coverage
OGAPI_E2E_SERVE=1 yarn e2e:coverage      # serve the page and drive it yourself
```

It authenticates the way an application does: `usersBuilder().login(email, password)` POSTs to
`provision/users/login`, and the run then carries the `jwt` from the response as
`Authorization: Bearer …`. `OGAPI_AUTH=apikey` switches to the `apiKey` that the same login returns,
because on this platform the two are **not** interchangeable — `/planner` only accepts the JWT,
`/scheduler` only the api key — and being able to measure that is the point.

Factories are discovered from the client rather than listed, so a new one is covered the day it is
added. Reads are chained: identifiers harvested from the search lane feed the finders that need one,
so the second tier runs against real devices, channels and datamodels rather than invented ids.

**Everything it runs by default is a read**, and each search is capped at one row. Two write lanes
exist and are **off** unless `OGAPI_ALLOW_WRITES=1`:

- an **Area** — create, read, update, read, delete, confirm gone. Metadata only: no device, no
  datastream, no collection.
- a **device**, which is the round trip the platform exists to do: provision it, find it by id, find
  it through a filtered search, **feed it a datapoint over the south API**, poll the searches, then
  remove it and confirm it is gone. Removal has a fallback that does not go through the builder,
  because a stray device in a production organization is not acceptable.

The south lane is why the client is built with both credentials: the transport sends the JWT north and
never south, so the api key from the same login is what makes `collect/iot` reachable.

Outcomes are finer than pass/fail on purpose, because "the platform has nothing there" and "the
library is broken" are different facts: `pass`, `empty` (204, or a 404 saying so), `denied` (401/403),
`absent` (endpoint not served here), `blocked`, `fail` and `skip`. Only `fail` is a defect.

`blocked` means the request never left the browser, which in practice is the CORS preflight. Several
OpenGate service paths — `north/v80/timeseries`, `north/v80/datasets`, `/scheduler`, `/planner` —
answer `OPTIONS` with 401 or 403, and a preflight carries no credentials by design, so **no browser
can reach them cross-origin**. Same-origin callers, which is how the web GUI is served, are
unaffected. To keep that separate from a real defect the runner then runs the identical suite under
Node, where there is no preflight, and reports only the checks where the two runtimes disagree.

### Layout

- `src/` — the library, one directory per domain.
- `test/unit/` — unit tests, including `regressions/`, which pins defects that already shipped.
- `features/` — Cucumber acceptance suite, run against a live OpenGate.
- `tools/apidoc/` — generates the API model and the declarations from the JSDoc.
- `dist/` — build output. **Not in the repository**: run `yarn build`, and `prepare` produces it on install and on publish.

## Testing

```bash
yarn test
```

Unit tests run in milliseconds and are what CI gates on. New behaviour should arrive with them.

The Cucumber suite talks to a real OpenGate instance and reads `API_NORTH_INTERNAL`, `API_SOUTH_INTERNAL`, `API_KEY`, `YOUR_EMAIL` and `YOUR_PASSWORD` from the environment. Never commit those values.

```bash
yarn build && yarn test:e2e [--tags @tag]
```

Certificate verification is disabled for that run, because test instances tend to carry self-signed
certificates. Set `OGAPI_E2E_STRICT_TLS=1` to keep it on.

## Branching and releasing

Work happens on a branch off `develop`, named after its ticket (`OUW-4887`) or its intent
(`docs/release-flow`), and reaches `develop` through a pull request. CI lints and runs the unit suite
on Node 20, 22 and 24 — on the pull request, and again on the merge. `develop` is where a change is
proven; nothing is released from a red `develop`.

Every pull request also gets a **Package diff** comment: the package is built from the base branch and
from the pull request, and `dist/`, `types/` and the API model are compared. That is the question a
dependency bump raises. "No change" means it cannot reach consumers, and a green CI is enough to merge
it. Otherwise the comment names the files, and the packages inlined in the browser bundle, that moved.
`node scripts/package-diff.mjs <base-dir> <head-dir>` runs the same comparison locally.

A release is cut from `master`, which is only ever fast-forwarded to a green `develop`:

1. Bump `version` in `package.json` on `develop`, commit, push, and wait for CI. This bump is the
   one commit that goes straight onto `develop` rather than through a pull request.
2. Fast-forward `master` onto `develop`.
3. Tag that commit `vX.Y.Z`, matching the version exactly, and push the tag by name.

```bash
git checkout develop && git pull
npm version minor --no-git-tag-version
git commit -am "release minor version:16.2.0"
git push origin develop

# once develop is green
git checkout master && git pull && git merge --ff-only develop
git push origin master
git tag -a v16.2.0 -m "release 16.2.0"
git push origin v16.2.0
```

**Pushing the tag is what publishes, and nothing else is.** Nobody runs `npm publish` by hand. Push it
by name: `--follow-tags` skips lightweight tags without a word, which leaves the tag on your machine
and nothing published.

[docs/RELEASING.md](docs/RELEASING.md) walks through each step, how to check that the release shipped,
and what to do when the Release workflow fails.

Keep the `--ff-only`, and never commit to `master` directly. The moment `master` carries a commit
`develop` does not, the two diverge and every later release needs a merge by hand. Tags up to
`v16.0.0` predate this rule and point at `develop` commits, from a period when `master` had been left
behind at `14.15.0`.

There is no `bower.json` any more, despite the name of the browser bundle.

`.github/workflows/release.yml` refuses to continue if the tag and `package.json` disagree, then lints, tests, regenerates the declarations through `prepare`, publishes with [provenance](https://docs.npmjs.com/generating-provenance-statements), and opens a GitHub release carrying `api-model.json`. It fires on any `v*` tag, whatever branch it sits on — the discipline above is what keeps that meaningful.

It needs one repository secret, `NPM_TOKEN`: an npm automation token with publish rights.

## Contributing

[AGENTS.md](AGENTS.md) carries the conventions: linting policy, commit format, and what a pull request should include.

## License

Apache License 2.0. See [LICENSE](LICENSE).
