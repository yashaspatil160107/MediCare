import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const app = readFileSync(new URL('../App.jsx', import.meta.url), 'utf8')
const page = readFileSync(new URL('../pages/NotFoundPage.jsx', import.meta.url), 'utf8')

test('the catch-all route renders NotFoundPage after the authentication routes', () => {
  const verifyRoute = app.indexOf('<Route path="/verify-email"')
  const resetRoute = app.indexOf('<Route path="/reset-password"')
  const catchAllRoute = app.indexOf('<Route path="*" element={<NotFoundPage />} />')

  assert.notEqual(verifyRoute, -1)
  assert.notEqual(resetRoute, -1)
  assert.notEqual(catchAllRoute, -1)
  assert.ok(verifyRoute < catchAllRoute)
  assert.ok(resetRoute < catchAllRoute)
})

test('the branded 404 includes its requested message and both destinations', () => {
  assert.match(page, /Oops! Page not found\./)
  assert.match(page, /The page you're looking for doesn't exist or may have been moved\./)
  assert.match(page, /to="\/"[^>]*>.*Back to Home/s)
  assert.match(page, /to="\/login"[^>]*>.*Go to Login/s)
  assert.match(page, /not-found-illustration/)
})
