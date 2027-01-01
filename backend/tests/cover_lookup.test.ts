import { assertEquals } from '@std/assert';
import coverSearch from '../Routes/v1/Jellyfin/coverSearch.ts';
import coverFetch from '../Routes/v1/Jellyfin/coverFetch.ts';
import { testRequest } from './test_helpers.ts';
import { withFetch } from './fetch_stub.ts';

const search = () => testRequest(coverSearch.router, '/cover-search?artist=Band&album=Album');
const fetchCover = (url = 'https://coverartarchive.org/a.jpg') => testRequest(coverFetch.router, '/cover-fetch', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ url }),
});
const isHost = (url: string, host: string) => new URL(url).hostname === host;

Deno.test('cover-search returns MusicBrainz releases that have art', async () => {
  await withFetch((url) => {
    if (isHost(url, 'musicbrainz.org')) {
      return Response.json({ releases: [
        { id: 'with-art', title: 'Album', date: '2019', 'artist-credit': [{ name: 'Band' }, { name: 'Guest' }] },
        { id: 'no-art', title: 'Album' },
        { id: 'empty', title: 'Album' },
      ] });
    }
    if (url.includes('with-art')) {
      return Response.json({ images: [{ image: 'https://full', thumbnails: { 250: 'https://thumb' } }] });
    }
    return url.includes('empty') ? Response.json({ images: [] }) : new Response(null, { status: 404 });
  }, async () => {
    const { body } = await search();
    assertEquals(body?.results, [{
      releaseId: 'with-art', title: 'Album', artist: 'Band, Guest', date: '2019',
      thumbnailUrl: 'https://thumb', fullUrl: 'https://full', source: 'musicbrainz',
    }]);
  });
});

Deno.test('cover-search falls back to iTunes', async () => {
  await withFetch((url) => isHost(url, 'musicbrainz.org')
    ? new Response(null, { status: 503 })
    : Response.json({ results: [
      { collectionId: 7, collectionName: 'Album', artistName: 'Band', releaseDate: '2019', artworkUrl100: 'https://a/100x100bb.jpg' },
      { collectionId: 8 },
    ] }), async () => {
    const { body } = await search();
    assertEquals(body?.results, [{
      releaseId: '7', title: 'Album', artist: 'Band', date: '2019',
      thumbnailUrl: 'https://a/250x250bb.jpg', fullUrl: 'https://a/600x600bb.jpg', source: 'itunes',
    }]);
  });
});

Deno.test('cover-search returns no results when both services are unreachable', async () => {
  await withFetch(() => { throw new Error('offline'); }, async () => {
    const { status, body } = await search();
    assertEquals([status, body?.results], [200, []]);
  });
});

Deno.test('cover-fetch returns the image as a data URI, detecting a missing type', async () => {
  const png = Uint8Array.of(0x89, 0x50, 0x4e, 0x47);
  await withFetch(() => new Response(png), async () => {
    const { status, body } = await fetchCover();
    assertEquals(status, 200);
    assertEquals(body?.cover, { format: 'image/png', data: 'data:image/png;base64,iVBORw==' });
  });
});

Deno.test('cover-fetch reports upstream errors and oversized images', async () => {
  const oversized = new Response('x', { headers: { 'content-length': String(11 * 1024 * 1024) } });
  const cases: [() => Response, number][] = [
    [() => new Response(null, { status: 404 }), 502],
    [() => { throw new Error('offline'); }, 502],
    [() => oversized, 413],
    [() => new Response(new Uint8Array(10 * 1024 * 1024 + 1)), 413],
  ];
  for (const [respond, expected] of cases) {
    await withFetch(respond, async () => assertEquals((await fetchCover()).status, expected));
  }
});
