import { Injectable, Injector } from '@angular/core';
import {
  HttpRequest,
  HttpHandler,
  HttpEvent,
  HttpInterceptor,
  HttpErrorResponse
} from '@angular/common/http';
import { Observable, throwError } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { Router } from '@angular/router';
import { AuthService } from '../services/auth.service';
import { NotificationService } from '../services/notification.service';

@Injectable()
export class AuthInterceptor implements HttpInterceptor {

  private excludedUrls = [
    '/api/v1/jellyfin/authenticate',
    '/api/v1/jellyfin/logout',
    '/api/v1/jellyfin/status',
    '/api/v1/status'
  ];

  private authService: AuthService | null = null;

  constructor(
    private router: Router,
    private injector: Injector,
    private notificationService: NotificationService
  ) {}

  intercept(request: HttpRequest<unknown>, next: HttpHandler): Observable<HttpEvent<unknown>> {
    // Check if this is a protected endpoint
    const isProtectedEndpoint = !this.excludedUrls.some(url => request.url.includes(url));

    if (isProtectedEndpoint) {
      // Verify session flag exists before making the request
      const hasSession = localStorage.getItem('pldyn-session') === 'active';

      if (!hasSession) {
        console.warn('No active session - logging out user');
        this.notificationService.showError('Authentication required.');
        this.getAuthService().logout();
        if (this.router.url !== '/') {
          this.router.navigate(['/login']);
        }

        // Return an error observable to prevent the request
        return throwError(() => new HttpErrorResponse({
          error: 'No active session',
          status: 401,
          statusText: 'Unauthorized'
        }));
      }
    }

    // Cookie is sent automatically by the browser — no header injection needed
    return next.handle(request).pipe(
      catchError((error: HttpErrorResponse) => {
        // A 401 from a public endpoint (e.g. a wrong password) is not an expired session
        if (isProtectedEndpoint && error.status === 401) {
          // Token is invalid or expired - logout and redirect
          console.warn('401 Unauthorized - logging out user');
          this.notificationService.showError('Session expired. Please log in again.');
          this.getAuthService().logout();
          if (this.router.url !== '/') {
            this.router.navigate(['/login']);
          }
        }

        // Re-throw the error so services can still handle it if needed
        return throwError(() => error);
      })
    );
  }

  private getAuthService(): AuthService {
    if (!this.authService) {
      this.authService = this.injector.get(AuthService);
    }
    return this.authService;
  }
}
