import { assertEquals } from '@std/assert';
import { Router } from '@oak/oak';
import authenticate from '../Routes/v1/Jellyfin/authenticate.ts';
import { triggerMusicLibraryRefresh } from '../Utilities/JellyfinLibrary.ts';
import { testRequest } from './test_helpers.ts';

// Jellyfin 12 rejects the legacy X-Emby-* headers by default, so every call
// must use the standard Authorization header.

const JELLYFIN_HOST = 'https://jellyfin.test';

/** Intercept Jellyfin calls and pass everything else (the test server) through. */
async function withJellyfinStub(
  respond: (url: string) => Response,
  run: () => Promise<void>
): Promise<Headers[]> {
  const realFetch = globalThis.fetch;
  const previousHost = Deno.env.get('JELLYFIN_HOST');
  const seen: Headers[] = [];

  Deno.env.set('JELLYFIN_HOST', JELLYFIN_HOST);
  globalThis.fetch = (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    if (!url.startsWith(JELLYFIN_HOST)) return realFetch(input, init);
    seen.push(new Headers((init as { headers?: HeadersInit } | undefined)?.headers));
    return Promise.resolve(respond(url));
  };

  try {
    await run();
  } finally {
    globalThis.fetch = realFetch;
    if (previousHost === undefined) Deno.env.delete('JELLYFIN_HOST');
    else Deno.env.set('JELLYFIN_HOST', previousHost);
  }
  return seen;
}

for (const [upstream, expected] of [[401, 401], [400, 500]]) {
  Deno.test(`login sends the Authorization header and maps Jellyfin ${upstream} to ${expected}`, async () => {
    const router = new Router();
    router.use(authenticate.router.routes());

    const seen = await withJellyfinStub(() => new Response(null, { status: upstream }), async () => {
      const { status } = await testRequest(router, '/authenticate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user: 'someone', pass: 'secret' }),
      });
      assertEquals(status, expected);
    });

    assertEquals(seen.length, 1);
    assertEquals(seen[0].get('Authorization')?.startsWith('MediaBrowser Client="PlDyn-Webapp"'), true);
    assertEquals(seen[0].has('X-Emby-Authorization'), false);
  });
}

Deno.test('library refresh sends the token in the Authorization header', async () => {
  const seen = await withJellyfinStub(
    (url) => url.endsWith('/Library/VirtualFolders')
      ? Response.json([{ ItemId: 'music-id', CollectionType: 'music', Name: 'Music' }])
      : new Response(null, { status: 204 }),
    async () => assertEquals(await triggerMusicLibraryRefresh('jf-token'), { triggered: true })
  );

  assertEquals(seen.length, 2);
  for (const headers of seen) {
    assertEquals(headers.get('Authorization'), 'MediaBrowser Token="jf-token"');
    assertEquals(headers.has('X-Emby-Token'), false);
  }
});
