/**
 * Embeds an ID3v2.3 tag (text fields and cover art) in a WAV file.
 *
 * WAV holds a single audio stream, so ffmpeg cannot attach a cover to it, and
 * its native INFO tags have no field for album artist, composer or disc.
 * Media servers read those from an "id3 " RIFF chunk instead.
 */

import { AudioFile } from "../Types/API_ObjectTypes.ts";

const ascii = (text: string) => new TextEncoder().encode(text);

function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

/** UTF-16LE with a byte order mark, the only Unicode encoding in ID3v2.3. */
function utf16(text: string): Uint8Array {
  const out = new Uint8Array(2 + text.length * 2);
  const view = new DataView(out.buffer);
  view.setUint16(0, 0xfeff, true);
  for (let i = 0; i < text.length; i++) view.setUint16(2 + i * 2, text.charCodeAt(i), true);
  return out;
}

function frame(id: string, body: Uint8Array): Uint8Array {
  const header = new Uint8Array(10);
  header.set(ascii(id));
  new DataView(header.buffer).setUint32(4, body.length);
  return concat(header, body);
}

export function buildId3Tag(song: AudioFile, cover: { mimeType: string; data: Uint8Array }): Uint8Array {
  const textFields: [string, string][] = [
    ['TIT2', song.title],
    ['TPE1', song.artist],
    ['TALB', song.album],
    ['TPE2', song.albumArtist],
    ['TCON', song.genre.join(';')],
    ['TCOM', song.composer.join(';')],
    ['TYER', String(song.year)],
    ['TRCK', String(song.track)],
    ['TPOS', String(song.discNumber)],
  ];

  const frames = textFields
    .filter(([, value]) => value)
    .map(([id, value]) => frame(id, concat(Uint8Array.of(1), utf16(value))));

  // Encoding 0 (Latin-1), MIME type, picture type 3 (front cover), empty description
  frames.push(frame('APIC', concat(
    Uint8Array.of(0), ascii(cover.mimeType), Uint8Array.of(0, 3, 0), cover.data
  )));

  const body = concat(...frames);
  const size = body.length;
  return concat(
    ascii('ID3'),
    Uint8Array.of(3, 0, 0, (size >> 21) & 0x7f, (size >> 14) & 0x7f, (size >> 7) & 0x7f, size & 0x7f),
    body
  );
}

/**
 * Write every byte at the current position; a single write() may be partial.
 * Avoid file.writable here: under Deno 2.9.10 its data silently never reached the file.
 */
async function writeAll(file: Deno.FsFile, data: Uint8Array): Promise<void> {
  let written = 0;
  while (written < data.length) written += await file.write(data.subarray(written));
}

/** Append an ID3 tag to a WAV file in place, without loading the audio into memory. */
export async function appendId3Chunk(wavPath: string, tag: Uint8Array): Promise<void> {
  using file = await Deno.open(wavPath, { read: true, write: true });

  const header = new Uint8Array(12);
  await file.read(header);
  const magic = new TextDecoder().decode(header);
  if (!magic.startsWith('RIFF') || !magic.endsWith('WAVE')) {
    throw new Error('Not a RIFF/WAVE file.');
  }

  // Chunks start on even offsets, so pad the existing data and the tag if needed
  const end = await file.seek(0, Deno.SeekMode.End);
  const chunkHeader = new Uint8Array(8);
  chunkHeader.set(ascii('id3 '));
  new DataView(chunkHeader.buffer).setUint32(4, tag.length, true);
  const chunk = concat(new Uint8Array(end % 2), chunkHeader, tag, new Uint8Array(tag.length % 2));

  const riffSize = end + chunk.length - 8;
  if (riffSize > 0xffffffff) throw new Error('WAV file is too large to tag.');

  await writeAll(file, chunk);

  const sizeField = new Uint8Array(4);
  new DataView(sizeField.buffer).setUint32(0, riffSize, true);
  await file.seek(4, Deno.SeekMode.Start);
  await writeAll(file, sizeField);
}
