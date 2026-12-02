import { test as base, expect } from '@playwright/test'
import { loginFixtures, type GoToWithAuth } from '@data-fair/lib-node/playwright-login.js'
import { processLogs } from '../support/process-logs.ts'

const baseUrl = `http://${process.env.DEV_HOST}:${process.env.NGINX_PORT}`

/**
 * The `test` of every e2e spec.
 *
 * - `goToWithAuth(url, user)`: lands on url logged in as user, by the shared login helper of
 *   @data-fair/lib-node (simple-directory's API, one session per user shared by the worker).
 * - `page` override: English, and no session keepalive.
 * - on a failure, the last lines of the api and daemon logs are attached to the report and the trace.
 */
export const test = base.extend<{
  goToWithAuth: GoToWithAuth,
  diagnostics: void
}>({
  ...loginFixtures({ baseUrl, redirect: `${baseUrl}/metrics/`, lang: 'en' }),

  // eslint-disable-next-line no-empty-pattern -- playwright requires a destructuring pattern here
  diagnostics: [async ({}, use, testInfo) => {
    await use()
    if (testInfo.status === testInfo.expectedStatus) return
    for (const name of ['api', 'daemon']) {
      const logs = processLogs(name)
      if (logs) await testInfo.attach(`${name}.log`, { body: logs, contentType: 'text/plain' })
    }
  }, { auto: true }]
})

export { expect }
