import { TestBed } from '@angular/core/testing';

import { AuthService } from './auth.service';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { AuthResult } from '../customTypes';

describe('AuthService', () => {
  let service: AuthService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    localStorage.removeItem('pldyn-session');
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting()
      ]
    });
    service = TestBed.inject(AuthService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  [
    { status: 401, message: 'Incorrect username or password' },
    { status: 429, message: 'Too many login attempts. Try again later.' },
    { status: 500, message: 'Internal server error' },
    { status: 502, message: 'Login failed (HTTP 502)' }
  ].forEach( ({ status, message }) => {
    it(`should report HTTP ${ status } login failures accurately`, () => {
      let result: AuthResult | undefined;
      service.authenticateUser( 'user', 'pass' ).subscribe( res => result = res );

      httpMock.expectOne( '/api/v1/jellyfin/authenticate' )
        .flush( { status }, { status, statusText: 'Error' } );

      expect( result ).toEqual( { status, message, success: false } );
    });
  });
});
