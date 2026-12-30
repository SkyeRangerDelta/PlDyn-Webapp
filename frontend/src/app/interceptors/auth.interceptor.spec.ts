import { HTTP_INTERCEPTORS, HttpClient, provideHttpClient, withInterceptorsFromDi } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';

import { AuthInterceptor } from './auth.interceptor';
import { AuthService } from '../services/auth.service';
import { NotificationService } from '../services/notification.service';

describe('AuthInterceptor', () => {
  let http: HttpClient;
  let httpMock: HttpTestingController;
  let auth: jasmine.SpyObj<AuthService>;
  let notifications: jasmine.SpyObj<NotificationService>;
  let router: { url: string; navigate: jasmine.Spy };

  beforeEach(() => {
    localStorage.setItem('pldyn-session', 'active');
    auth = jasmine.createSpyObj('AuthService', ['logout']);
    notifications = jasmine.createSpyObj('NotificationService', ['showError']);
    router = { url: '/media', navigate: jasmine.createSpy('navigate') };

    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
        { provide: HTTP_INTERCEPTORS, useClass: AuthInterceptor, multi: true },
        { provide: AuthService, useValue: auth },
        { provide: NotificationService, useValue: notifications },
        { provide: Router, useValue: router }
      ]
    });
    http = TestBed.inject(HttpClient);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => localStorage.removeItem('pldyn-session'));

  function fail401(url: string): number | undefined {
    let status: number | undefined;
    http.post(url, {}).subscribe({ error: err => status = err.status });
    httpMock.expectOne(url).flush({}, { status: 401, statusText: 'Unauthorized' });
    return status;
  }

  it('should not report an expired session when login is rejected', () => {
    expect(fail401('/api/v1/jellyfin/authenticate')).toBe(401);
    expect(notifications.showError).not.toHaveBeenCalled();
    expect(auth.logout).not.toHaveBeenCalled();
    expect(router.navigate).not.toHaveBeenCalled();
  });

  it('should log out when a protected endpoint returns 401', () => {
    expect(fail401('/api/v1/GetSettings')).toBe(401);
    expect(notifications.showError).toHaveBeenCalledOnceWith('Session expired. Please log in again.');
    expect(auth.logout).toHaveBeenCalledTimes(1);
    expect(router.navigate).toHaveBeenCalledOnceWith(['/login']);
  });
});
