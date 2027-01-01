/**
 * Utilities for writing audio file metadata using ffmpeg
 */

import { AudioFile } from "../Types/API_ObjectTypes.ts";
import { isSafeFileName } from "./IOUtilities.ts";
import { appendId3Chunk, buildId3Tag } from "./WavTagger.ts";

/**
 * Strip characters that are invalid in Windows and Unix path components,
 * collapse repeated whitespace, and trim trailing dots/spaces.
 */
export function sanitizePathComponent(name: string): string {
  return name
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/, '');
}

/**
 * Write cover art image to temporary file
 * @param cover - Cover art object with format and base64 data
 * @param tempDir - Temporary directory path
 * @returns Path to the written cover art file
 */
export async function writeCoverArt(
  cover: { format: string | null; data: string | null },
  tempDir: string
): Promise<string> {
  if (!cover.data || !cover.format) {
    throw new Error('No cover art data provided');
  }

  // Extract base64 data (remove data:image/jpeg;base64, prefix if present)
  const base64Data = cover.data.includes(',') ? cover.data.split(',')[1] : cover.data;

  // Decode base64 to binary data
  const binaryString = atob(base64Data);
  const imageData = new Uint8Array(binaryString.length);
  for (let i = 0; i < binaryString.length; i++) {
    imageData[i] = binaryString.charCodeAt(i);
  }

  // Determine file extension from MIME type
  const ext = cover.format.split('/')[1] || 'jpg'; // e.g., 'image/jpeg' -> 'jpeg'
  const coverFileName = `cover_${Date.now()}.${ext}`;
  const coverPath = `${tempDir}/${coverFileName}`;

  Deno.writeFileSync(coverPath, imageData);

  return coverPath;
}

/**
 * Build ffmpeg command arguments for writing metadata.
 * WAV output carries no cover, because the format allows only one audio stream.
 * @param song - Audio file with metadata
 * @param inputPath - Input file path
 * @param outputPath - Output file path
 * @param coverPath - Cover art image path
 * @returns Array of ffmpeg command arguments
 */
export function buildFfmpegCommand(
  song: AudioFile,
  inputPath: string,
  outputPath: string,
  coverPath: string
): string[] {
  // Determine file format from extension
  const fileExt = song.fileName.split('.').pop()?.toLowerCase() || 'mp3';

  // Genre and composer should already be normalized to arrays
  const genreValue = song.genre.join(';');
  const composerValue = song.composer.join(';');

  const embedCover = fileExt !== 'wav';

  const args: string[] = [
    '-i', inputPath,
    ...(embedCover ? ['-i', coverPath] : []),
    '-metadata', `title=${song.title}`,
    '-metadata', `artist=${song.artist}`,
    '-metadata', `album=${song.album}`,
    '-metadata', `genre=${genreValue}`,
    '-metadata', `date=${song.year}`,
    '-metadata', `album_artist=${song.albumArtist}`,
    '-metadata', `composer=${composerValue}`
  ];

  // Format-specific metadata
  if (fileExt === 'mp3') {
    args.push(
      '-metadata', `track=${song.track}`,
      '-metadata', `disc=${song.discNumber}`,
      '-id3v2_version', '3'
    );
  } else if (fileExt === 'flac') {
    args.push(
      '-metadata', `tracknumber=${song.track}`,
      '-metadata', `discnumber=${song.discNumber}`
    );
  } else {
    // Default for other formats (wav, etc.)
    args.push(
      '-metadata', `track=${song.track}`,
      '-metadata', `disc=${song.discNumber}`
    );
  }

  // Copy the audio without re-encoding
  args.push('-map', '0:a', '-c:a', 'copy');

  if (embedCover) {
    args.push(
      '-map', '1:0',
      '-c:v', 'copy',
      '-disposition:v', 'attached_pic',   // FLAC drops the image without this
      '-metadata:s:v', 'title=Album cover',
      '-metadata:s:v', 'comment=Cover (front)'
    );
  }

  args.push('-y', outputPath);

  return args;
}

async function runFfmpeg(args: string[], fileName: string): Promise<void> {
  const { code, stderr } = await new Deno.Command('ffmpeg', {
    args,
    stdout: 'null',
    stderr: 'piped'
  }).output();

  if (code !== 0) {
    console.error(`[MetadataWriter] ffmpeg failed for ${fileName}:`, new TextDecoder().decode(stderr));
    throw new Error('ffmpeg processing failed.');
  }
}

/**
 * Write metadata to audio file and move it to library.
 *
 * Output structure:
 *   libraryDir/<AlbumArtist>/<Album> (<Year>)/<Track>. <Title>.<ext>
 */
export async function writeMetadataToFile(
  song: AudioFile,
  tempDir: string,
  libraryDir: string
): Promise<void> {
  // 0. Validate song.fileName to prevent path traversal
  if (!isSafeFileName(song.fileName)) {
    throw new Error('Invalid filename.');
  }

  // 1. Write cover art to temporary file
  const coverPath = await writeCoverArt(song.cover, tempDir);

  // 2. Build destination directory: Artist / Album (Year)
  const ext = song.fileName.split('.').pop()?.toLowerCase() || 'mp3';
  const artistDir = `${libraryDir}/${sanitizePathComponent(song.albumArtist || song.artist)}`;
  const albumDir  = `${artistDir}/${sanitizePathComponent(song.album)} (${song.year})`;

  try {
    Deno.mkdirSync(albumDir, { recursive: true });
  } catch (error) {
    if (!(error instanceof Deno.errors.AlreadyExists)) {
      console.error('[MetadataWriter] Failed to create directory:', (error as Error).message);
      throw new Error('Failed to create directory structure.');
    }
  }

  // 3. Build output filename: "01. Title.ext"
  const trackNum = String(song.track).padStart(2, '0');
  const outputFileName = `${trackNum}. ${sanitizePathComponent(song.title)}.${ext}`;
  const finalOutputPath = `${albumDir}/${outputFileName}`;

  // 4. Define temp paths
  const inputPath = `${tempDir}/${song.fileName}`;
  const tempOutputPath = `${tempDir}/processed_${song.fileName}`;

  const pngCoverPath = `${coverPath}.png`;

  // 5. Build and execute ffmpeg command
  try {
    // JPEG and PNG can be embedded in every tag format; convert anything else (WebP, GIF)
    let embedPath = coverPath;
    let mimeType = song.cover.format!;
    if (!/^image\/(jpe?g|png)$/i.test(mimeType)) {
      embedPath = pngCoverPath;
      mimeType = 'image/png';
      await runFfmpeg(['-i', coverPath, '-frames:v', '1', '-y', embedPath], song.fileName);
    }

    await runFfmpeg(buildFfmpegCommand(song, inputPath, tempOutputPath, embedPath), song.fileName);

    if (ext === 'wav') {
      const cover = { mimeType, data: Deno.readFileSync(embedPath) };
      await appendId3Chunk(tempOutputPath, buildId3Tag(song, cover));
    }
  } catch (error) {
    for (const path of [coverPath, tempOutputPath]) {
      try { Deno.removeSync(path); } catch { /* ignore */ }
    }
    throw error;
  } finally {
    try { Deno.removeSync(pngCoverPath); } catch { /* only exists for converted covers */ }
  }

  // 6. Move processed file to library (fall back to copy+delete across device boundaries)
  try {
    Deno.renameSync(tempOutputPath, finalOutputPath);
  } catch (renameError) {
    const msg = (renameError as Error).message ?? '';
    if (msg.includes('os error 18') || msg.toLowerCase().includes('cross-device')) {
      try {
        Deno.copyFileSync(tempOutputPath, finalOutputPath);
        Deno.removeSync(tempOutputPath);
      } catch (copyError) {
        console.error('[MetadataWriter] File copy failed:', (copyError as Error).message);
        throw new Error('Failed to move file to library.');
      }
    } else {
      console.error('[MetadataWriter] File rename failed:', msg);
      throw new Error('Failed to move file to library.');
    }
  }

  // 6b. Save cover art to album directory (once per album)
  const coverExt = coverPath.split('.').pop() || 'jpg';
  const albumCoverPath = `${albumDir}/cover.${coverExt}`;
  try {
    Deno.lstatSync(albumCoverPath);
  } catch {
    try {
      Deno.copyFileSync(coverPath, albumCoverPath);
    } catch (e) {
      console.warn(`[MetadataWriter] Failed to save album cover: ${(e as Error).message}`);
    }
  }

  // 7. Clean up temporary files
  try { Deno.removeSync(inputPath); } catch (error) {
    console.warn(`Failed to remove temp input file: ${(error as Error).message}`);
  }
  try { Deno.removeSync(coverPath); } catch (error) {
    console.warn(`Failed to remove temp cover file: ${(error as Error).message}`);
  }

  console.log(`Successfully processed: ${artistDir.split('/').pop()}/${albumDir.split('/').pop()}/${outputFileName}`);
}
