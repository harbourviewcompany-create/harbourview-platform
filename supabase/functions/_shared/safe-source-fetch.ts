/** Bounded public-source capture. DNS is validated before every request, but
 * Deno fetch resolves again: this is NOT DNS pinning and cannot eliminate a
 * malicious DNS rebinding race. Enforce public-only egress at the network layer
 * when sources or their DNS operators are untrusted. */
export interface SourceFetchRuntime {
  resolve: (hostname: string) => Promise<string[]>;
  fetch: typeof fetch;
}
const MAX_BYTES = 2 * 1024 * 1024;

export function isPublicSourceAddress(address: string): boolean {
  const ip = address.toLowerCase().replace(/^\[|\]$/g, '');
  if (ip.includes(':')) {
    // Permit only ordinary global-unicast IPv6. This rejects mapped IPv4,
    // loopback, ULA, link-local, multicast, NAT64 and transition mechanisms.
    if (!/^[0-9a-f:]+$/.test(ip)) return false;
    const halves = ip.split('::');
    if (halves.length > 2) return false;
    const left = halves[0] ? halves[0].split(':') : [];
    const right = halves[1] ? halves[1].split(':') : [];
    const missing = 8 - left.length - right.length;
    if (halves.length === 1 ? missing !== 0 : missing < 1) return false;
    const groups = [...left, ...Array(halves.length === 2 ? missing : 0).fill('0'), ...right];
    if (groups.some(g => !/^[0-9a-f]{1,4}$/.test(g))) return false;
    const numbers = groups.map(g => parseInt(g, 16));
    if (numbers[0] < 0x2000 || numbers[0] > 0x3fff) return false;
    if (numbers[0] === 0x2001 && (numbers[1] < 0x200 || numbers[1] === 0xdb8)) return false;
    if (numbers[0] === 0x2002 || numbers[0] === 0x3fff) return false;
    return true;
  }
  if (!/^\d+\.\d+\.\d+\.\d+$/.test(ip)) return false;
  const parts = ip.split('.').map(Number);
  if (parts.some(n => n > 255)) return false;
  const [a,b,c] = parts;
  return !(a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && (b === 0 || b === 168 || (b === 88 && c === 99))) ||
    (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) ||
    (a === 203 && b === 0 && c === 113));
}

async function denoResolve(hostname: string): Promise<string[]> {
  const deno = (globalThis as unknown as { Deno?: { resolveDns: (host: string, type: 'A' | 'AAAA') => Promise<string[]> } }).Deno;
  if (!deno?.resolveDns) throw new Error('Trustworthy DNS resolution unavailable');
  const results = await Promise.all((['A', 'AAAA'] as const).map(async type => {
    try { return await deno.resolveDns(hostname, type); }
    catch (error) {
      if (error instanceof Error && error.name === 'NotFound') return [];
      throw error;
    }
  }));
  return results.flat();
}

function validatedUrl(value: string): URL {
  const url = new URL(value);
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.port) {
    throw new Error('Source URL scheme, credentials or port rejected');
  }
  const host = url.hostname.toLowerCase();
  if (!host || host.endsWith('.') || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new Error('Non-public source hostname');
  }
  return url;
}

export async function fetchPublicSource(value: string, runtime: SourceFetchRuntime = { resolve: denoResolve, fetch }, timeoutMs = 20_000) {
  const controller = new AbortController();
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  const aborted = new Promise<never>((_, reject) => {
    controller.signal.addEventListener('abort', () => reject(new Error('Source fetch timed out')), { once: true });
  });
  // Validation may fail before the first race subscribes to this promise.
  void aborted.catch(() => undefined);
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  const bounded = <T>(operation: Promise<T>) => Promise.race([operation, aborted]);
  try {
    let url = validatedUrl(value);
    for (let redirects = 0; ; redirects++) {
      const host = url.hostname.replace(/^\[|\]$/g, '');
      const addresses = host.includes(':') || /^\d+\.\d+\.\d+\.\d+$/.test(host)
        ? [host] : await bounded(runtime.resolve(host));
      if (!addresses.length || !addresses.every(isPublicSourceAddress)) throw new Error('Source DNS resolved to a non-public address');
      if (controller.signal.aborted) throw new Error('Source fetch timed out');
      const response = await bounded(runtime.fetch(url.href, {
        redirect: 'manual', signal: controller.signal,
        headers: { 'User-Agent': 'Harbourview-Regulatory-Source-Capture/1.0', Accept: 'text/html,application/xhtml+xml' },
      }).then(response => {
        if (controller.signal.aborted) {
          void response.body?.cancel().catch(() => undefined);
          throw new Error('Source fetch timed out');
        }
        return response;
      }));
      if ([301,302,303,307,308].includes(response.status)) {
        void response.body?.cancel().catch(() => undefined);
        if (redirects >= 5) throw new Error('Too many source redirects');
        const location = response.headers.get('location');
        if (!location) throw new Error('Source redirect missing location');
        url = validatedUrl(new URL(location, url).href);
        continue;
      }
      const declared = response.headers.get('content-length');
      if (declared && Number(declared) > MAX_BYTES) {
        void response.body?.cancel().catch(() => undefined);
        throw new Error('Source response exceeds byte limit');
      }
      reader = response.body?.getReader();
      const chunks: Uint8Array[] = [];
      let size = 0;
      while (reader) {
        const chunk = await bounded(reader.read());
        if (chunk.done) break;
        size += chunk.value.byteLength;
        if (size > MAX_BYTES) throw new Error('Source response exceeds byte limit');
        chunks.push(chunk.value);
      }
      const bytes = new Uint8Array(size);
      let offset = 0;
      for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
      return { ok: response.ok, status: response.status, text: new TextDecoder().decode(bytes), finalUrl: url.href };
    }
  } finally {
    clearTimeout(timeout);
    controller.abort();
    if (reader) void reader.cancel().catch(() => undefined);
  }
}

export function sourceHtmlToText(html: string): string {
  return html.replace(/<(script|style|noscript)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<[^>]+>/g, ' ').replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&#39;/gi, "'")
    .replace(/&quot;/gi, '"').replace(/\s+/g, ' ').trim();
}
