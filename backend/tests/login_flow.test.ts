import { assert, assertEquals, assertStringIncludes } from '@std/assert';
import { Router } from '@oak/oak';
import authenticate from '../Routes/v1/Jellyfin/authenticate.ts';
import jellyfinStatus from '../Routes/v1/Jellyfin/status.ts';
import { extractJellyfinToken, triggerMusicLibraryRefresh } from '../Utilities/JellyfinLibrary.ts';
import { testRequest, TEST_SECRET } from './test_helpers.ts';
import { withEnv, withFetch } from './fetch_stub.ts';

const ENV = { JELLYFIN_HOST: 'https://jellyfin.test', JWT_SECRET: TEST_SECRET };
const jellyfinUser = () => Response.json({ User: { Id: 'uid', Name: 'Tester' }, AccessToken: 'jf-token' });

function login(mongo: object, headers: Record<string, string> = {}) {
  const router = new Router();
  router.use(async (ctx, next) => {
    ctx.state.Mongo = mongo;
    await next();
  });
  router.use(authenticate.router.routes());
  return testRequest(router, '/authenticate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify({ user: 'Tester', pass: 'test' }),
  });
}

Deno.test('first login creates the user records and sets a session cookie', async () => {
  const inserted: string[] = [];
  const mongo = {
    selectOneByFilter: () => Promise.resolve(undefined),
    insertOne: (collection: string) => Promise.resolve(inserted.push(collection)),
  };
  await withEnv(ENV, () => withFetch(jellyfinUser, async () => {
    const { status, headers, body } = await login(mongo);
    assertEquals([status, body?.username], [200, 'Tester']);
    assertEquals(inserted, ['UserMap', 'UserSettings', 'UserContributions']);

    const cookie = headers.get('set-cookie') ?? '';
    assertStringIncludes(cookie, 'HttpOnly');
    assert(!cookie.includes('Secure'), 'plain HTTP on localhost must not use a Secure cookie');
    assertEquals(await extractJellyfinToken(cookie.split(/[=;]/)[1]), 'jf-token');
  }));
});

Deno.test('returning login updates the user and is Secure behind an HTTPS proxy', async () => {
  const updated: string[] = [];
  const mongo = {
    selectOneByFilter: () => Promise.resolve({ jfId: 'uid' }),
    updateOne: (collection: string) => Promise.resolve(updated.push(collection)),
  };
  await withEnv(ENV, () => withFetch(jellyfinUser, async () => {
    const { headers } = await login(mongo, { 'X-Forwarded-Proto': 'https' });
    assertEquals(updated, ['UserMap']);
    assertStringIncludes(headers.get('set-cookie') ?? '', '; Secure');
  }));
});

Deno.test('login failures set no cookie', async () => {
  const offlineDb = { selectOneByFilter: () => Promise.reject(new Error('offline')) };
  const cases: [Record<string, string>, () => Response, number][] = [
    [ENV, () => new Response(null, { status: 401 }), 401],
    [ENV, () => new Response(null, { status: 400 }), 500],
    [ENV, jellyfinUser, 500],
    [{ ...ENV, JELLYFIN_HOST: 'http://remote.test' }, jellyfinUser, 500],
  ];
  for (const [env, respond, expected] of cases) {
    await withEnv(env, () => withFetch(respond, async () => {
      const { status, headers } = await login(offlineDb);
      assertEquals([status, headers.get('set-cookie')], [expected, null]);
    }));
  }
});

Deno.test('Jellyfin status reports online, error and offline', async () => {
  const cases: [() => Response, string][] = [
    [() => new Response('ok'), 'online'],
    [() => new Response(null, { status: 503 }), 'error'],
    [() => { throw new Error('offline'); }, 'offline'],
  ];
  for (const [respond, expected] of cases) {
    await withFetch(respond, async () => {
      assertEquals((await testRequest(jellyfinStatus.router, '/status')).body?.jellyfin, expected);
    });
  }
});

Deno.test('a library refresh that cannot run reports why', async () => {
  const music = [{ ItemId: '1', CollectionType: 'music', Name: 'Music' }];
  const cases: [(url: string) => Response, string][] = [
    [() => new Response(null, { status: 403 }), 'HTTP 403'],
    [() => { throw new Error('offline'); }, 'offline'],
    [() => Response.json([]), 'No music library'],
    [(url) => url.includes('/Refresh') ? new Response(null, { status: 500 }) : Response.json(music), 'HTTP 500'],
  ];
  // A successful refresh earlier in this process would debounce these, so start an hour later
  const realNow = Date.now;
  Date.now = () => realNow() + 3_600_000;
  try {
    for (const [respond, reason] of cases) {
      await withEnv(ENV, () => withFetch(respond, async () => {
        const result = await triggerMusicLibraryRefresh('token');
        assertEquals(result.triggered, false);
        assertStringIncludes(result.reason ?? '', reason);
      }));
    }
  } finally {
    Date.now = realNow;
  }
});
