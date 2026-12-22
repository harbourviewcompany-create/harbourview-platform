import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import { describe, expect, it, vi } from 'vitest'

const source = readFileSync('public/sw.js', 'utf8')
function worker() {
  const handlers: Record<string, (event: any) => void> = {}
  const fetch = vi.fn().mockRejectedValue(new Error('offline'))
  const shell = new Response('<html>offline shell</html>')
  const caches = { match: vi.fn(async (key: unknown) => key === '/' ? shell : undefined) }
  vm.runInNewContext(source, {
    URL, self: { location: { origin: 'https://example.test' }, addEventListener: (name: string, fn: any) => { handlers[name] = fn } },
    fetch, caches,
  })
  return { handle: handlers.fetch, fetch, caches, shell }
}
describe('service worker offline response boundaries', () => {
  it.each([
    ['/admin', 'navigate', 'document', {}], ['/login', 'navigate', 'document', {}],
    ['/auth/callback', 'navigate', 'document', {}], ['/dashboard', 'navigate', 'document', {}],
    ['/api/globe', 'cors', '', {}], ['/_next/static/chunk.js', 'no-cors', 'script', {}],
    ['/styles.css', 'no-cors', 'style', {}], ['/marketplace?_rsc=abc', 'cors', '', {}],
    ['/marketplace', 'navigate', 'document', { RSC: '1' }],
    ['/marketplace', 'navigate', 'document', { 'Next-Router-State-Tree': '[]' }],
  ])('preserves network failure for %s', (path, mode, destination, headers) => {
    const w = worker()
    const respondWith = vi.fn()
    w.handle({ request: { method: 'GET', url: `https://example.test${path}`, mode, destination, headers: new Headers(headers) }, respondWith })
    expect(respondWith).not.toHaveBeenCalled()
    expect(w.caches.match).not.toHaveBeenCalled()
  })
  it('returns the offline shell for a public document navigation', async () => {
    const w = worker()
    let result!: Promise<Response>
    w.handle({ request: { method: 'GET', url: 'https://example.test/marketplace', mode: 'navigate', destination: 'document', headers: new Headers() }, respondWith: (response: Promise<Response>) => { result = response } })
    expect(await result).toBe(w.shell)
  })
  it('does not substitute HTML for an uncached icon', async () => {
    const w = worker()
    let result!: Promise<Response>
    w.handle({ request: { method: 'GET', url: 'https://example.test/icons/missing.svg', mode: 'no-cors', destination: 'image', headers: new Headers() }, respondWith: (response: Promise<Response>) => { result = response } })
    await expect(result).rejects.toThrow('offline')
  })
})
