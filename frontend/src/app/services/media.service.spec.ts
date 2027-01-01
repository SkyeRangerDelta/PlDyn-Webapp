import { HttpEventType } from '@angular/common/http';
import { DeleteResponse, FinalizeUploadResponse } from '../customTypes';
import { TestBed } from '@angular/core/testing';
import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { MediaService } from './media.service';

describe('MediaService', () => {
  let service: MediaService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule],
      providers: [MediaService],
    });
    service = TestBed.inject(MediaService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  describe('uploading', () => {
    it('should send the file as form data and report progress events', () => {
      const types: number[] = [];
      service.uploadSingleFile(new File(['x'], 'a.wav')).subscribe(e => types.push(e.type));

      const req = httpMock.expectOne('/api/v1/jellyfin/upload');
      expect((req.request.body as FormData).get('files')).toEqual(jasmine.any(File));
      req.event({ type: HttpEventType.UploadProgress, loaded: 1, total: 2 });
      req.flush({ status: 200, uploadData: [] });
      expect(types).toContain(HttpEventType.UploadProgress);
      expect(types).toContain(HttpEventType.Response);
    });

    it('should report a failed clear instead of throwing', () => {
      let result: DeleteResponse | undefined;
      service.clearMedia('a.wav').subscribe(r => (result = r));

      const req = httpMock.expectOne('/api/v1/jellyfin/clear');
      expect(req.request.body).toEqual({ fileName: 'a.wav' });
      req.flush({ message: 'Error removing temp file.' }, { status: 500, statusText: 'Error' });
      expect(result).toEqual({ status: 500, message: 'Error removing temp file.', error: true });
    });

    it('should pass through a partially successful finalize', () => {
      const response = {
        status: 207, message: 'Processed 1/2', error: false, processedCount: 1,
        failedFiles: [{ fileName: 'b.wav', errorType: 'metadata_write', errorMessage: 'Processing failed.' }],
      };
      let result: FinalizeUploadResponse | undefined;
      service.finalizeUpload([]).subscribe(r => (result = r));

      httpMock.expectOne('/api/v1/jellyfin/finalize').flush(response, { status: 207, statusText: 'Multi-Status' });
      expect(result).toEqual(response as FinalizeUploadResponse);
    });

    it('should surface the server message when finalize fails', () => {
      let result: FinalizeUploadResponse | undefined;
      service.finalizeUpload([]).subscribe(r => (result = r));

      httpMock.expectOne('/api/v1/jellyfin/finalize')
        .flush({ message: 'All files failed to process' }, { status: 500, statusText: 'Error' });
      expect(result?.error).toBeTrue();
      expect(result?.message).toBe('All files failed to process');
    });
  });

  describe('searchCoverArt', () => {
    it('should send GET request with artist and album params', () => {
      service.searchCoverArt('Artist', 'Album').subscribe(res => {
        expect(res.status).toBe(200);
        expect(res.results.length).toBe(0);
      });

      const req = httpMock.expectOne(r =>
        r.url === '/api/v1/jellyfin/cover-search' &&
        r.params.get('artist') === 'Artist' &&
        r.params.get('album') === 'Album'
      );
      expect(req.request.method).toBe('GET');
      req.flush({ status: 200, message: 'OK', results: [] });
    });

    it('should return fallback response on error', () => {
      service.searchCoverArt('Artist', 'Album').subscribe(res => {
        expect(res.results).toEqual([]);
      });

      const req = httpMock.expectOne(r => r.url === '/api/v1/jellyfin/cover-search');
      req.error(new ProgressEvent('error'));
    });
  });

  describe('fetchCoverArt', () => {
    it('should send POST request with url in body', () => {
      const testUrl = 'https://coverartarchive.org/release/abc/front.jpg';
      service.fetchCoverArt(testUrl).subscribe(res => {
        expect(res.status).toBe(200);
        expect(res.cover).toBeTruthy();
      });

      const req = httpMock.expectOne('/api/v1/jellyfin/cover-fetch');
      expect(req.request.method).toBe('POST');
      expect(req.request.body).toEqual({ url: testUrl });
      req.flush({ status: 200, message: 'OK', cover: { format: 'image/jpeg', data: 'data:...' } });
    });

    it('should return fallback response on error', () => {
      service.fetchCoverArt('https://example.com/img.jpg').subscribe(res => {
        expect(res.cover).toBeNull();
      });

      const req = httpMock.expectOne('/api/v1/jellyfin/cover-fetch');
      req.error(new ProgressEvent('error'));
    });
  });
});
