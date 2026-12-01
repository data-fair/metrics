import { resolve } from 'node:path'
import express from 'express'
import { errorHandler, createSiteMiddleware, createSpaMiddleware, createPingHandler } from '@data-fair/lib-express/index.js'
import dailyApiMetricsRouter from './daily-api-metrics/router.ts'
import adminRouter from './admin.ts'
import { ownChecks } from './health.ts'
import apiDocs from '../contract/api-docs.ts'
import { readAgentSkill } from '../contract/skills.ts'
import config, { uiConfig } from '#config'

export const app = express()

// no fancy embedded arrays, just string and arrays of strings in req.query
app.set('query parser', 'simple')

app.use(createSiteMiddleware('metrics'))

// no global session middleware: the routes that read the session do it themselves (session.req* or
// requireScope), so the public ones do not depend on the caller's credentials

// public, read by data-fair (private url, no forwarded headers) to merge it into its platform document
app.get('/api/api-docs.json', (req, res) => {
  res.set('Cache-Control', 'public, max-age=300')
  res.vary('Accept-Language')
  res.json(apiDocs(req.acceptsLanguages('fr', 'en') === 'en' ? 'en' : 'fr'))
})

// the bodies of the document's skills, linked from its x-agent.skills; public like the document
app.get('/api/agents/skills/:file', (req, res) => {
  const body = req.params.file.endsWith('.md') ? readAgentSkill(req.params.file.slice(0, -3)) : undefined
  if (!body) return res.status(404).send('unknown skill')
  res.set('Cache-Control', 'public, max-age=300')
  res.type('text/markdown').send(body)
})

app.get('/api/ping', createPingHandler(ownChecks))

app.use('/api/daily-api-metrics', dailyApiMetricsRouter)
app.use('/api/admin', adminRouter)

if (process.env.NODE_ENV === 'development') {
  app.use('/api/test-env', (await import('./test-env/router.ts')).default)
}

app.use(await createSpaMiddleware(resolve(import.meta.dirname, '../../ui/dist'), uiConfig, {
  csp: {
    nonce: true,
    header: true
  },
  privateDirectoryUrl: config.privateDirectoryUrl
}))

app.use(errorHandler)
