import { assertEquals } from '@std/assert';
import { Application } from '@oak/oak';
import { serveFrontend } from '../Utilities/StaticFiles.ts';

async function withFrontend(
  files: Record<string, string>,
  run: (request: (path: string, method?: string) => Promise<[number, string]>) => Promise<void>
) {
  const root = await Deno.makeTempDir({ prefix: 'pldyn-static-' });
  for (const [name, text] of Object.entries(files)) await Deno.writeTextFile(`${root}/${name}`, text);

  const app = new Application();
  app.use(serveFrontend(root));
  app.use((ctx) => {
    ctx.response.status = 404;
    ctx.response.body = 'not found';
  });

  try {
    await run(async (path, method = 'GET') => {
      const response = await app.handle(new Request(`http://localhost${path}`, { method }));
      return [response!.status, await response!.text()];
    });
  } finally {
    await Deno.remove(root, { recursive: true });
  }
}

const FILES = { 'index.html': 'the app', 'main.js': 'script' };

Deno.test('page addresses load the app when opened directly', async () => {
  await withFrontend(FILES, async (request) => {
    for (const path of ['/', '/login?returnUrl=%2Fmedia', '/music-editor', '/settings/', '/a/b']) {
      assertEquals(await request(path), [200, 'the app'], path);
    }
  });
});

Deno.test('real files are served as themselves', async () => {
  await withFrontend(FILES, async (request) => {
    assertEquals(await request('/main.js'), [200, 'script']);
  });
});

Deno.test('unknown API routes, missing files and other methods stay 404', async () => {
  await withFrontend(FILES, async (request) => {
    for (const path of ['/api', '/api/v1/unknown', '/missing.js', '/assets/missing.png']) {
      assertEquals(await request(path), [404, 'not found'], path);
    }
    assertEquals(await request('/music-editor', 'POST'), [404, 'not found']);
  });
});

Deno.test('a missing frontend build returns 404', async () => {
  await withFrontend({}, async (request) => {
    assertEquals(await request('/music-editor'), [404, 'not found']);
  });
});
