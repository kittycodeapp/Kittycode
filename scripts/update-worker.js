/**
 * update.kittycode.dev, a Cloudflare Worker: it says which version of KittyCode is the newest, by
 * handing on the manifest of the latest release. An update goes out when a release is published.
 */
const MANIFEST = 'https://github.com/kittycodeapp/Kittycode/releases/latest/download/latest.json';

export default {
  async fetch(request) {
    const { pathname } = new URL(request.url);
    if (request.method !== 'GET' && request.method !== 'HEAD')
      return new Response(null, { status: 405, headers: { allow: 'GET, HEAD' } });
    if (pathname !== '/' && pathname !== '/latest.json')
      return new Response('Not found', { status: 404 });
    const release = await fetch(MANIFEST, {
      cf: { cacheEverything: true, cacheTtlByStatus: { '200-299': 300, 404: 60, '500-599': 0 } },
    });
    // No release carries a manifest yet: the application reads this as "no update".
    if (release.status === 404) return new Response(null, { status: 204 });
    // Anything else wrong: the application then asks GitHub itself.
    if (!release.ok) return new Response(null, { status: 502 });
    return new Response(release.body, {
      headers: { 'content-type': 'application/json', 'cache-control': 'public, max-age=300' },
    });
  },
};
