import { test } from '@playwright/test'
import assert from 'node:assert/strict'
import { axios, axiosAuth } from '../../support/index.ts'

test.describe('health', () => {
  test('ping answers ok without cache', async () => {
    const res = await axios().get('/metrics/api/ping')
    assert.equal(res.status, 200)
    assert.equal(res.data, 'ok')
    assert.match(String(res.headers['cache-control']), /no-store/)
  })

  test('admin status lists the own dependencies of the service', async () => {
    await assert.rejects(axios().get('/metrics/api/admin/status'), (err: any) => err.status === 401)
    const superadmin = await axiosAuth({ email: 'test_metrics_superadmin@test.com', adminMode: true })
    const res = await superadmin.get('/metrics/api/admin/status')
    assert.equal(res.data.status, 'ok')
    assert.deepEqual(res.data.details.map((d: any) => d.name), ['mongodb'])
  })
})
