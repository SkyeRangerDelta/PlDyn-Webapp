import { assert, assertEquals } from '@std/assert';
import { Router } from '@oak/oak';
import updateSettings from '../Routes/v1/API/UpdateSettings.ts';
import albumCover from '../Routes/v1/API/AlbumCover.ts';
import appStatus from '../Routes/v1/API/status.ts';
import watchTicket from '../Routes/v1/Jellyfin/watch-ticket.ts';
import watch from '../Routes/v1/Jellyfin/watch.ts';
import { detectContentType, findAlbumCover, getAlbumDir } from '../Utilities/CoverStorage.ts';
import { buildImgB64, humanizeBytes } from '../Utilities/Formatters.ts';
import { checkFfmpegAvailable, cleanTempFolders } from '../Utilities/IOUtilities.ts';
import { TempFileWatcher } from '../Utilities/TempFileWatcher.ts';
import { TicketStore } from '../Utilities/TicketStore.ts';
import { testRequest } from './test_helpers.ts';

function withState(module: { router: Router }, state: Record<string, unknown>): Router {
  const router = new Router();
  router.use(async (ctx, next) => {
    Object.assign(ctx.state, state);
    await next();
  });
  router.use(module.router.routes());
  return router;
}

const json = (body: unknown) => ({
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
});

Deno.test('UpdateSettings stores only known fields for the signed-in user', async () => {
  const calls: unknown[][] = [];
  const Mongo = { updateOne: (...args: unknown[]) => Promise.resolve(calls.push(args)) };
  const router = withState(updateSettings, { Mongo, userId: 'u1' });

  const body = { clientSettings: { lastUsedEditor: 'Music', isAdmin: true } };
  assertEquals((await testRequest(router, '/UpdateSettings', json(body))).status, 200);
  assertEquals(calls, [
    ['UserSettings', { jfId: 'u1' }, { $set: { clientSettings: { lastUsedEditor: 'Music' } } }],
  ]);

  assertEquals((await testRequest(router, '/UpdateSettings', json({ clientSettings: 'x' }))).status, 400);
  assertEquals((await testRequest(withState(updateSettings, { Mongo }), '/UpdateSettings', json(body))).status, 401);
  assertEquals(calls.length, 1);
});

Deno.test('albumcover validates input and returns 404 for unknown albums', async () => {
  const get = async (query: string) => (await testRequest(albumCover.router, `/albumcover?${query}`)).status;
  assertEquals(await get('artist=a&album=b'), 400);
  assertEquals(await get('artist=a&album=b&year=x'), 400);
  assertEquals(await get('artist=no-such-artist&album=b&year=2019'), 404);
});

Deno.test('albumcover serves the stored image', async () => {
  const artist = `cover-test-${crypto.randomUUID()}`;
  const albumDir = getAlbumDir(artist, 'Album', 2019);
  const artistDir = albumDir.slice(0, albumDir.lastIndexOf('/'));
  await Deno.mkdir(albumDir, { recursive: true });
  try {
    await Deno.writeFile(`${albumDir}/cover.png`, Uint8Array.of(0x89, 0x50, 0x4e, 0x47));
    assertEquals(findAlbumCover(albumDir), `${albumDir}/cover.png`);

    const { status, headers } = await testRequest(
      albumCover.router, `/albumcover?artist=${artist}&album=Album&year=2019`
    );
    assertEquals([status, headers.get('content-type')], [200, 'image/png']);
  } finally {
    await Deno.remove(artistDir, { recursive: true });
  }
});

Deno.test('album directories cannot escape the library', () => {
  const dir = getAlbumDir('../..', '../etc', 2019);
  assert(!dir.split('/').includes('..'), dir);
});

Deno.test('image types are detected from their contents', () => {
  const cases: [number[], string][] = [
    [[0xff, 0xd8, 0xff, 0], 'image/jpeg'],
    [[0x89, 0x50, 0x4e, 0x47], 'image/png'],
    [[0x47, 0x49, 0x46, 0x38], 'image/gif'],
    [[0x52, 0x49, 0x46, 0x46], 'image/webp'],
    [[0, 0, 0, 0], 'image/jpeg'],
  ];
  for (const [bytes, type] of cases) assertEquals(detectContentType(Uint8Array.from(bytes)), type);
});

Deno.test('status reports memory and uptime', async () => {
  const { status, body } = await testRequest(appStatus.router, '/status');
  assertEquals(status, 200);
  assert((body?.osUptimeSeconds as number) > 0);
});

Deno.test('formatters', () => {
  assertEquals(humanizeBytes(512), '512.00B');
  assertEquals(humanizeBytes(1536), '1.50KB');
  assertEquals(buildImgB64(Uint8Array.of(1, 2, 3), 'image/png'), 'data:image/png;base64,AQID');
});

Deno.test('watch tickets are issued to signed-in users and work once', async () => {
  const ticketStore = new TicketStore();
  const issue = (state: Record<string, unknown>) =>
    testRequest(withState(watchTicket, state), '/watch-ticket', { method: 'POST' });

  const { body } = await issue({ ticketStore, userId: 'u1' });
  assertEquals(ticketStore.validate(body?.ticket as string), 'u1');
  assertEquals((await issue({ ticketStore })).status, 401);
  assertEquals((await issue({})).status, 500);

  const router = withState(watch, { ticketStore });
  assertEquals((await testRequest(router, '/watch')).status, 401);
  assertEquals((await testRequest(router, `/watch?ticket=${body?.ticket}`)).status, 401, 'already used');
});

Deno.test('the temp watcher reports removed uploads but not ffmpeg output', async () => {
  const dir = await Deno.makeTempDir({ prefix: 'pldyn-watch-' });
  await Deno.mkdir(`${dir}/u1`);
  for (const name of ['processed_a.wav', 'a.wav']) await Deno.writeTextFile(`${dir}/u1/${name}`, '');

  const realWatch = Deno.watchFs;
  let fsWatcher: Deno.FsWatcher | undefined;
  Deno.watchFs = (...args) => (fsWatcher = realWatch(...args));
  try {
    const watcher = new TempFileWatcher(dir);
    const removed: string[] = [];
    const first = new Promise<void>((resolve) => {
      watcher.addListener((user, file) => {
        removed.push(`${user}/${file}`);
        resolve();
      });
    });
    const running = watcher.start();
    await Deno.remove(`${dir}/u1/processed_a.wav`);
    await Deno.remove(`${dir}/u1/a.wav`);
    await first;
    assertEquals(removed[0], 'u1/a.wav');
    fsWatcher!.close();
    await running;
  } finally {
    Deno.watchFs = realWatch;
    await Deno.remove(dir, { recursive: true });
  }
});

Deno.test('startup cleanup empties the temp folder, or creates it', async () => {
  const original = Deno.cwd();
  const dir = await Deno.makeTempDir({ prefix: 'pldyn-clean-' });
  Deno.chdir(dir);
  try {
    const temp = `${dir}/temp/audio-uploads`;
    cleanTempFolders();
    await Deno.mkdir(`${temp}/u1`);
    await Deno.writeTextFile(`${temp}/u1/a.wav`, '');
    cleanTempFolders();
    assertEquals([...Deno.readDirSync(temp)], []);
  } finally {
    Deno.chdir(original);
    await Deno.remove(dir, { recursive: true });
  }
});

Deno.test('ffmpeg is available', async () => {
  assertEquals(await checkFfmpegAvailable(), true);
});
