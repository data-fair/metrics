# metrics

Metrics is the service of Data Fair, the open source data platform developed by Koumoul, that monitors the HTTP requests of the platform: a daemon reads the access logs of the ingress and the api serves the daily metrics per account.

Quick start: `npm ci`, `npm run dev` (Docker required; the app is at `http://localhost:6150/metrics/dev`), then `npm test` in another terminal. Contribution guide, dev environment and tests: [CONTRIBUTING.md](CONTRIBUTING.md).

## Dev environment

Docker runs the containers (nginx, simple-directory, data-fair, elasticsearch, mongo); the api, the ui and the
daemon run as node processes. nginx sends the access logs of the data-fair requests that carry an `x-operation`
header to the daemon through a unix socket (`dev/data/metrics.log.sock`, `SOCKET_PATH`), as the production ingress
does.

- `npm run dev` — the containers (`npm run dev-deps`), then the api, the ui and the daemon in the terminal (Ctrl+C
  stops them), at `http://localhost:6150/metrics/dev`. Their logs are in `dev/logs/` (`DEV_LOG_DIR`,
  `DEV_LOG_PREFIX`).
- `npm run dev-deps` — the containers only, plus `npm run dev-setup`.
- `npm run dev-setup` — idempotent builds (types, ui), no container.
- `npm run dev:api`, `dev:ui`, `dev:daemon` — one process each, with the variables of `.env` exported.
- `npm run stop-dev-deps` — stops the containers.

Default ports (6150-6158) are in `dev/default.env`, copied to `.env` the first time: `.env` overrides it and is
never overwritten. Production names override the development configs: `PORT`, `PRIVATE_DIRECTORY_URL`,
`MONGO_URL`, `MONGO_OPTIONS`, `PROMETHEUS_ACTIVE` for the api, `SOCKET_PATH`, `MONGO_URL`, `MONGO_OPTIONS`,
`OBSERVER_ACTIVE` for the daemon.

- nodemon (api, daemon) and vite (ui) reload on file changes.
- The tests (`npm run test`, Playwright) run against the api, the daemon and (e2e) the ui, in the prefixed test
  sub-space `test_metrics_` (accounts seeded in simple-directory by `tests/support/sd-fixtures.ts`).
  `DELETE /metrics/api/test-env?prefix=` removes only the daily metrics of that prefix's accounts (400 without a
  valid `test_<suite>_` prefix). `npm run test-unit` needs no dev env.

Design specs and implementation plans are not kept in this repository.

## Logging

Server code logs through `import log from '@data-fair/lib-node/log.js'` (the "Logging" section of the
`@data-fair/lib-node` README); eslint `no-console` applies to the api and daemon code. `code` is a static string,
ids go in their own fields, the error in `err`; `error` is for internal failures only.
