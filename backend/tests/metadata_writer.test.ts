import { assert, assertEquals, assertRejects } from '@std/assert';
import { parseFile, selectCover } from 'music-metadata';
import { writeMetadataToFile } from '../Utilities/MetadataWriter.ts';
import { appendId3Chunk } from '../Utilities/WavTagger.ts';
import { decodedAudioHash, ffmpeg, makeAudio, makeCover, makeSong } from './audio_helpers.ts';

const dir = await Deno.makeTempDir({ prefix: 'pldyn-writer-' });
const library = `${dir}/library`;

async function setup(name: string) {
  const temp = `${dir}/${name}`;
  await Deno.mkdir(temp, { recursive: true });
  return temp;
}

function listFiles(path: string): string[] {
  return [...Deno.readDirSync(path)].map((e) => e.name).sort();
}

for (const ext of ['wav', 'mp3', 'flac']) {
  for (const image of ['jpeg', 'png', 'gif', 'webp']) {
    Deno.test(`writes tags and cover to ${ext} with a ${image} cover, keeping the audio intact`, async () => {
      const temp = await setup(`${ext}-${image}`);
      await makeAudio(`${temp}/song.${ext}`);
      const before = await decodedAudioHash(`${temp}/song.${ext}`);
      const song = makeSong({
        fileName: `song.${ext}`, album: `${ext} ${image}`, cover: await makeCover(temp, image),
      });

      await writeMetadataToFile(song, temp, library);

      const albumDir = `${library}/Bänd/${ext} ${image} (2019)`;
      assertEquals(listFiles(albumDir), [`03. Tïtle.${ext}`, `cover.${image}`]);
      assertEquals(listFiles(temp), [], 'temporary files should be removed');

      const output = `${albumDir}/03. Tïtle.${ext}`;
      assertEquals(await decodedAudioHash(output), before);

      const { common } = await parseFile(output);
      assertEquals(common.title, 'Tïtle');
      assertEquals(common.artist, 'Artist');
      assertEquals(common.album, `${ext} ${image}`);
      assertEquals(common.albumartist, 'Bänd');
      assertEquals(common.composer, ['Composer']);
      assertEquals(common.genre, ['Ambient']);
      assertEquals(common.year, 2019);
      assertEquals(common.track.no, 3);
      assertEquals(common.disk.no, 2);
      const cover = selectCover(common.picture);
      assert(cover && cover.data.length > 0, 'cover should be embedded');
      assertEquals(cover.format, image === 'jpeg' ? 'image/jpeg' : 'image/png');
    });
  }
}

Deno.test('a failed conversion keeps the upload for a retry and leaves nothing else behind', async () => {
  const temp = await setup('broken');
  await Deno.writeTextFile(`${temp}/song.wav`, 'not audio');
  const song = makeSong({ fileName: 'song.wav', album: 'Broken', cover: await makeCover(temp, 'webp') });

  await assertRejects(() => writeMetadataToFile(song, temp, library), Error, 'ffmpeg processing failed.');

  assertEquals(listFiles(temp), ['song.wav']);
  assertEquals(listFiles(`${library}/Bänd/Broken (2019)`), []);
});

Deno.test('rejects unsafe filenames and missing covers', async () => {
  const temp = await setup('invalid');
  await assertRejects(
    () => writeMetadataToFile(makeSong({ fileName: '../song.wav' }), temp, library), Error, 'Invalid filename.'
  );
  await assertRejects(
    () => writeMetadataToFile(makeSong({ cover: { format: null, data: null } }), temp, library),
    Error, 'No cover art data provided'
  );
});

Deno.test('appendId3Chunk pads odd-length data and keeps the RIFF size correct', async () => {
  const path = `${dir}/odd.wav`;
  await ffmpeg('-f', 'lavfi', '-i', 'sine=440:d=0.1:r=8000', '-c:a', 'pcm_u8', path);
  await Deno.writeFile(path, Uint8Array.of(0), { append: true });
  const start = (await Deno.stat(path)).size;
  assertEquals(start % 2, 1);

  await appendId3Chunk(path, new TextEncoder().encode('odd'));

  const bytes = await Deno.readFile(path);
  assertEquals(bytes.length % 2, 0);
  assertEquals(new DataView(bytes.buffer).getUint32(4, true), bytes.length - 8);
  assertEquals(new TextDecoder().decode(bytes.slice(start + 1, start + 5)), 'id3 ');
});

Deno.test('appendId3Chunk refuses files that are not WAV', async () => {
  const path = `${dir}/fake.wav`;
  await Deno.writeTextFile(path, 'definitely not a wav file');
  await assertRejects(() => appendId3Chunk(path, new Uint8Array(4)), Error, 'Not a RIFF/WAVE file.');
  assertEquals(await Deno.readTextFile(path), 'definitely not a wav file');
});

Deno.test('cleanup: remove writer test files', async () => {
  await Deno.remove(dir, { recursive: true });
});
