import { AudioFile } from '../Types/API_ObjectTypes.ts';
import { buildImgB64 } from '../Utilities/Formatters.ts';

/** Run ffmpeg and return its output. These tests need ffmpeg installed, as the app does. */
export async function ffmpeg(...args: string[]): Promise<Uint8Array> {
  const { code, stdout, stderr } = await new Deno.Command('ffmpeg', {
    args: ['-v', 'error', '-y', ...args], stdout: 'piped', stderr: 'piped',
  }).output();
  if (code !== 0) throw new Error(new TextDecoder().decode(stderr));
  return stdout;
}

/** A short untagged audio file; the codec follows the extension. */
export async function makeAudio(path: string, ...args: string[]): Promise<void> {
  await ffmpeg('-f', 'lavfi', '-i', 'sine=440:d=1', ...args, path);
}

/** Hash of the decoded samples, to prove the audio itself was not altered. */
export async function decodedAudioHash(path: string): Promise<string> {
  return new TextDecoder().decode(await ffmpeg('-i', path, '-map', '0:a', '-f', 'md5', '-'));
}

export async function makeCover(dir: string, image: string): Promise<AudioFile['cover']> {
  const path = `${dir}/source.${image}`;
  await ffmpeg('-f', 'lavfi', '-i', 'color=teal:s=32x32', '-frames:v', '1', path);
  const data = await Deno.readFile(path);
  await Deno.remove(path);
  return { format: `image/${image}`, data: buildImgB64(data, `image/${image}`) };
}

export function makeSong(overrides: Partial<AudioFile> = {}): AudioFile {
  return {
    filePath: '', fileName: 'song.mp3', title: 'Tïtle', artist: 'Artist', album: 'Album',
    genre: ['Ambient'], year: 2019, track: 3, albumArtist: 'Bänd', composer: ['Composer'],
    discNumber: 2, cover: { format: 'image/png', data: 'AAAA' }, ...overrides,
  };
}
