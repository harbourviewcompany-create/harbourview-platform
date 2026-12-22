import { describe, expect, it, vi } from 'vitest'
import { fetchPublicSource, isPublicSourceAddress, sourceHtmlToText } from '../../supabase/functions/_shared/safe-source-fetch'

function runtime() {
  return { resolve: vi.fn<(hostname: string) => Promise<string[]>>(async () => ['93.184.216.34']), fetch: vi.fn<typeof fetch>() }
}
describe('bounded public source capture', () => {
  it.each(['127.0.0.1','10.0.0.1','0.0.0.0','100.64.0.1','169.254.169.254','172.16.0.1','192.168.0.1','198.18.0.1','198.51.100.4','203.0.113.1','224.0.0.1','255.255.255.255','::1','::ffff:127.0.0.1','::ffff:7f00:1','fc00::1','fe80::1','2001:db8::1','2002:7f00:1::','64:ff9b::7f00:1'])('blocks reserved address %s', ip => {
    expect(isPublicSourceAddress(ip)).toBe(false)
  })
  it.each(['93.184.216.34','8.8.8.8','2606:4700:4700::1111','2001:4860:4860::8888'])('accepts public address %s', ip => {
    expect(isPublicSourceAddress(ip)).toBe(true)
  })
  it.each(['file:///etc/passwd','ftp://example.org/data','https://user:pass@example.org','https://example.org:8443','http://127.1','http://2130706433','http://0x7f000001','http://[::ffff:7f00:1]','http://localhost','http://metadata.internal'])('rejects URL before fetching %s', async url => {
    const r = runtime()
    await expect(fetchPublicSource(url, r)).rejects.toThrow()
    expect(r.fetch).not.toHaveBeenCalled()
  })
  it('fails closed without DNS records or when any answer is private', async () => {
    for (const answers of [[], ['8.8.8.8','10.0.0.1']]) {
      const r = runtime(); r.resolve.mockResolvedValue(answers)
      await expect(fetchPublicSource('https://example.org', r)).rejects.toThrow('non-public')
      expect(r.fetch).not.toHaveBeenCalled()
    }
  })
  it('fails closed on DNS errors', async () => {
    const r = runtime(); r.resolve.mockRejectedValue(new Error('DNS failure'))
    await expect(fetchPublicSource('https://example.org', r)).rejects.toThrow('DNS failure')
    expect(r.fetch).not.toHaveBeenCalled()
  })
  it('revalidates DNS on redirects and cancels unread redirect bodies', async () => {
    const r = runtime(); const cancel = vi.fn()
    r.fetch.mockResolvedValue(new Response(new ReadableStream({ cancel }), { status: 302, headers: { location: 'https://redirect.org' } }))
    r.resolve.mockResolvedValueOnce(['8.8.8.8']).mockResolvedValueOnce(['10.0.0.1'])
    await expect(fetchPublicSource('https://example.org', r)).rejects.toThrow('non-public')
    expect(r.resolve.mock.calls.map(call => call[0])).toEqual(['example.org','redirect.org'])
    expect(r.fetch).toHaveBeenCalledTimes(1)
    expect(cancel).toHaveBeenCalledTimes(1)
  })
  it('bounds redirect loops to five followed redirects', async () => {
    const r = runtime()
    r.fetch.mockImplementation(async () => new Response(null, { status: 302, headers: { location: '/again' } }))
    await expect(fetchPublicSource('https://example.org', r)).rejects.toThrow('Too many')
    expect(r.fetch).toHaveBeenCalledTimes(6)
    expect(r.fetch.mock.calls.every(call => call[1]?.redirect === 'manual')).toBe(true)
  })
  it('caps streamed bytes even when content length is absent', async () => {
    const r = runtime(); const cancel = vi.fn()
    r.fetch.mockResolvedValue(new Response(new ReadableStream({ start(c) { c.enqueue(new Uint8Array(2 * 1024 * 1024)); c.enqueue(new Uint8Array(1)) }, cancel })))
    await expect(fetchPublicSource('https://example.org', r)).rejects.toThrow('byte limit')
    expect(cancel).toHaveBeenCalledTimes(1)
  })
  it('rejects a declared oversized response without consuming its body', async () => {
    const r = runtime(); const cancel = vi.fn()
    r.fetch.mockResolvedValue(new Response(new ReadableStream({ cancel }), { headers: { 'content-length': '2097153' } }))
    await expect(fetchPublicSource('https://example.org', r)).rejects.toThrow('byte limit')
    expect(cancel).toHaveBeenCalledTimes(1)
  })
  it('keeps the timeout active through a stalled body and cancels its reader', async () => {
    const r = runtime(); const cancel = vi.fn()
    r.fetch.mockResolvedValue(new Response(new ReadableStream({ cancel })))
    await expect(fetchPublicSource('https://example.org', r, 10)).rejects.toThrow('timed out')
    expect(cancel).toHaveBeenCalledTimes(1)
  })
  it('times out stalled DNS without starting a request later', async () => {
    const r = runtime(); let resolve!: (answers: string[]) => void
    r.resolve.mockImplementation(() => new Promise(done => { resolve = done }))
    await expect(fetchPublicSource('https://example.org', r, 10)).rejects.toThrow('timed out')
    resolve(['8.8.8.8']); await Promise.resolve()
    expect(r.fetch).not.toHaveBeenCalled()
  })
  it('fails closed when the platform DNS resolver is unavailable', async () => {
    vi.stubGlobal('Deno', undefined)
    try { await expect(fetchPublicSource('https://example.org')).rejects.toThrow('Trustworthy DNS') }
    finally { vi.unstubAllGlobals() }
  })
  it('cancels a response that arrives after the overall timeout', async () => {
    const r = runtime(); const cancel = vi.fn()
    let resolve!: (response: Response) => void
    r.fetch.mockImplementation(() => new Promise(done => { resolve = done }))
    await expect(fetchPublicSource('https://example.org', r, 10)).rejects.toThrow('timed out')
    resolve(new Response(new ReadableStream({ cancel })))
    await Promise.resolve(); await Promise.resolve()
    expect(cancel).toHaveBeenCalledTimes(1)
  })
  it('captures bounded text and preserves the final response status', async () => {
    const r = runtime(); r.fetch.mockResolvedValue(new Response('héllo', { status: 404 }))
    await expect(fetchPublicSource('https://example.org', r)).resolves.toMatchObject({ text: 'héllo', status: 404, ok: false })
  })
  it('removes multiline script/style/noscript content and normalizes actual whitespace', () => {
    expect(sourceHtmlToText('<script>secret\ncode</script><style>x\ny</style><noscript>hidden</noscript><p>Hello\n world &amp; you</p>')).toBe('Hello world & you')
  })
})
