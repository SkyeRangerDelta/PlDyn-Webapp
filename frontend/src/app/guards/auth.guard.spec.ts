import { ActivatedRouteSnapshot, provideRouter, Router, RouterStateSnapshot, UrlTree } from '@angular/router';
import { TestBed } from '@angular/core/testing';
import { AuthGuard } from './auth.guard';
import { AuthService } from '../services/auth.service';

describe('AuthGuard', () => {
  const check = (isAuthenticated: boolean) => {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: AuthService, useValue: { isAuthenticated } }],
    });
    return TestBed.inject(AuthGuard)
      .canActivate({} as ActivatedRouteSnapshot, { url: '/music-editor' } as RouterStateSnapshot);
  };

  it('should allow signed-in users', () => {
    expect(check(true)).toBe(true);
  });

  it('should send others to the login page and remember where they were going', () => {
    const target = check(false) as UrlTree;
    expect(TestBed.inject(Router).serializeUrl(target)).toBe('/login?returnUrl=%2Fmusic-editor');
  });
});
