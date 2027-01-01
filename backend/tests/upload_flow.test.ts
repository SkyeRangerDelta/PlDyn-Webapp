import { assert, assertEquals, assertStringIncludes } from '@std/assert';
import { Router } from '@oak/oak';
import uploadModule from '../Routes/v1/Jellyfin/upload.ts';
import clearModule from '../Routes/v1/Jellyfin/clear.ts';
import finalizeModule from '../Routes/v1/Jellyfin/finalize.ts';
import { AudioFile, JellyfinContribution } from '../Types/API_ObjectTypes.ts';
import { testRequest } from './test_helpers.ts';
import { ffmpeg, makeAudio, makeCover, makeSong } from './audio_helpers.ts';

const USER = 'flow-user';

/** In-memory stand-in for the UserContributions collection. */
class FakeMongo {
  contributions: JellyfinContribution[] = [];
  failing = false;

  selectOneByFilter() {
    if (this.failing) return Promise.reject(new Error('database offline'));
    return Promise.resolve({ jfId: USER, contributions: structuredClone(this.contributions) });
  }

  updateOne(_collection: string, _filter: object, update: { $set: { contributions: JellyfinContribution[] } }) {
    this.contributions = update.$set.contributions;
    return Promise.resolve();
  }
}

function makeRouter(mongo = new FakeMongo(), userId: string | undefined = USER): Router {
  const router = new Router();
  router.use(async (ctx, next) => {
    ctx.state.userId = userId;
    ctx.state.Mongo = mongo;
    await next();
  });
  for (const module of [uploadModule, clearModule, finalizeModule]) router.use(module.router.routes());
  return router;
}

/** The routes resolve temp/ and library/ from the working directory, so run each test in its own. */
function flowTest(name: string, fn: (dir: string) => Promise<void>) {
  Deno.test(name, async () => {
    const original = Deno.cwd();
    const dir = (await Deno.makeTempDir({ prefix: 'pldyn-flow-' })).replaceAll('\\', '/');
    Deno.chdir(dir);
    try {
      await fn(dir);
    } finally {
      Deno.chdir(original);
      await Deno.remove(dir, { recursive: true });
    }
  });
}

async function upload(name: string, data: Uint8Array, router = makeRouter()) {
  const form = new FormData();
  form.append('files', new File([new Uint8Array(data)], name));
  const res = await testRequest(router, '/upload', { method: 'POST', body: form });
  return { ...res, tracks: (res.body?.uploadData ?? []) as AudioFile[] };
}

function post(path: string, body: unknown, router = makeRouter()) {
  return testRequest(router, path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

async function audioBytes(dir: string, ext: string, ...args: string[]) {
  const path = `${dir}/source.${ext}`;
  await makeAudio(path, ...args);
  const bytes = await Deno.readFile(path);
  await Deno.remove(path);
  return bytes;
}

function exists(path: string): boolean {
  try {
    Deno.statSync(path);
    return true;
  } catch {
    return false;
  }
}

// ── Upload ───────────────────────────────────────────────────────────────────

flowTest('upload returns empty fields for an untagged WAV', async (dir) => {
  const { status, tracks } = await upload('song.wav', await audioBytes(dir, 'wav'));

  assertEquals(status, 200);
  assertEquals(tracks.length, 1);
  assertEquals(tracks[0].fileName, 'song.wav');
  assertEquals(tracks[0].title, '');
  assertEquals(tracks[0].year, 0);
  assertEquals(tracks[0].cover, { format: null, data: null });
});

flowTest('upload reads existing tags', async (dir) => {
  const bytes = await audioBytes(
    dir, 'flac', '-metadata', 'title=Tagged', '-metadata', 'date=1998', '-metadata', 'album_artist=Band'
  );
  const { tracks } = await upload('song.flac', bytes);

  assertEquals(tracks[0].title, 'Tagged');
  assertEquals(tracks[0].year, 1998);
  assertEquals(tracks[0].albumArtist, 'Band');
});

flowTest('uploads with URL characters in the name can be read and cleared', async (dir) => {
  const bytes = await audioBytes(dir, 'wav');
  for (const name of ['Track #1.wav', '100%.wav', '50%20 off.wav']) {
    const { status, tracks } = await upload(name, bytes);
    assertEquals(status, 200, name);
    assertEquals(tracks[0].fileName, name);

    assertEquals((await post('/clear', { fileName: name })).status, 200, name);
    assertEquals(exists(`${dir}/temp/audio-uploads/${USER}/${name}`), false, name);
  }
});

flowTest('upload rejects bad requests', async () => {
  const text = new TextEncoder().encode('not audio');
  assertEquals((await post('/upload', {})).status, 400);
  assertEquals((await upload('..', text)).status, 400);
  assertEquals((await upload('a.wav', text, makeRouter(undefined, ''))).status, 401);
});

// ── Finalize ─────────────────────────────────────────────────────────────────

flowTest('an untagged WAV can be uploaded, edited and finalized', async (dir) => {
  const mongo = new FakeMongo();
  const router = makeRouter(mongo);
  const { tracks } = await upload('song.wav', await audioBytes(dir, 'wav'), router);

  // The editor sends genre and composer back as comma-separated text
  const edited = {
    ...makeSong({ ...tracks[0], title: 'Song', album: 'Album', artist: 'Artist', albumArtist: 'Band' }),
    year: 2019, track: 1, discNumber: 1, genre: 'Rock, Ambient', composer: '',
    cover: await makeCover(dir, 'jpeg'),
  };
  const { status, body } = await post('/finalize', { songs: [edited] }, router);

  assertEquals(status, 200);
  assertEquals(body?.processedCount, 1);
  const output = `${dir}/library/music/Band/Album (2019)/01. Song.wav`;
  const tags = new TextDecoder().decode(await ffmpeg('-i', output, '-f', 'ffmetadata', '-'));
  assertStringIncludes(tags, 'Rock\\;Ambient');
  assertEquals(mongo.contributions.map((c) => [c.album, c.albumArtist, c.year, c.songCount]), [
    ['Album', 'Band', 2019, 1],
  ]);
});

flowTest('finalize reports partial success and keeps the failed upload', async (dir) => {
  const mongo = new FakeMongo();
  const router = makeRouter(mongo);
  await upload('good.wav', await audioBytes(dir, 'wav'), router);
  const tempDir = `${dir}/temp/audio-uploads/${USER}`;
  await Deno.writeTextFile(`${tempDir}/bad.wav`, 'not audio');
  const cover = await makeCover(dir, 'png');

  const { status, body } = await post('/finalize', {
    songs: [makeSong({ fileName: 'good.wav', cover }), makeSong({ fileName: 'bad.wav', cover })],
  }, router);

  assertEquals(status, 207);
  assertEquals(body?.processedCount, 1);
  assertEquals(body?.failedFiles, [
    { fileName: 'bad.wav', errorType: 'metadata_write', errorMessage: 'Processing failed.' },
  ]);
  assert(exists(`${tempDir}/bad.wav`));
  assertEquals(mongo.contributions[0].songCount, 1);
});

flowTest('finalize adds to an existing album contribution', async (dir) => {
  const mongo = new FakeMongo();
  const router = makeRouter(mongo);
  const bytes = await audioBytes(dir, 'wav');
  const cover = await makeCover(dir, 'png');

  for (const [fileName, album] of [['1.wav', 'One'], ['2.wav', 'One'], ['3.wav', 'Two']]) {
    await upload(fileName, bytes, router);
    await post('/finalize', { songs: [makeSong({ fileName, album, title: fileName, cover })] }, router);
  }

  assertEquals(mongo.contributions.map((c) => [c.album, c.songCount]), [['One', 2], ['Two', 1]]);
});

flowTest('finalize still succeeds when contributions cannot be recorded', async (dir) => {
  const mongo = new FakeMongo();
  mongo.failing = true;
  const router = makeRouter(mongo);
  await upload('song.wav', await audioBytes(dir, 'wav'), router);

  const cover = await makeCover(dir, 'png');
  const { status } = await post('/finalize', { songs: [makeSong({ fileName: 'song.wav', cover })] }, router);
  assertEquals(status, 200);
});

flowTest('finalize returns 500 when every file fails', async () => {
  const { status, body } = await post('/finalize', { songs: [makeSong({ fileName: 'missing.wav' })] });
  assertEquals(status, 500);
  assertEquals(body?.processedCount, 0);
  assertEquals((body?.failedFiles as unknown[]).length, 1);
});

flowTest('finalize rejects bad requests', async () => {
  assertEquals((await post('/finalize', { songs: [] })).status, 400);
  assertEquals((await post('/finalize', {})).status, 400);
  assertEquals((await testRequest(makeRouter(), '/finalize', { method: 'POST', body: 'text' })).status, 400);
  assertEquals((await post('/finalize', { songs: [makeSong()] }, makeRouter(undefined, ''))).status, 401);
});
