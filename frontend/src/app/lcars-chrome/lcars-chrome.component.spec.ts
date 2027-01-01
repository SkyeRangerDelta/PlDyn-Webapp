import { NO_ERRORS_SCHEMA } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatMenuModule } from '@angular/material/menu';
import { provideRouter, Router, RouterModule } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { AuthService } from '../services/auth.service';
import { ThemeService } from '../services/theme.service';
import { ThemeId, THEMES } from '../services/theme.types';
import { LcarsChromeComponent } from './lcars-chrome.component';

describe('LcarsChromeComponent', () => {
  let fixture: ComponentFixture<LcarsChromeComponent>;
  let theme$: BehaviorSubject<ThemeId>;
  let authState$: BehaviorSubject<boolean>;
  let logout: jasmine.Spy;
  const text = () => (fixture.nativeElement as HTMLElement).textContent ?? '';
  const refresh = () => {
    fixture.changeDetectorRef.markForCheck();
    fixture.detectChanges();
  };

  beforeEach(() => {
    theme$ = new BehaviorSubject<ThemeId>('lcars47');
    authState$ = new BehaviorSubject(true);
    logout = jasmine.createSpy('logout');
    const route = { component: LcarsChromeComponent };
    TestBed.configureTestingModule({
      declarations: [LcarsChromeComponent],
      imports: [MatMenuModule, RouterModule],
      providers: [
        provideRouter([{ path: 'login', ...route }, { path: 'music-editor', ...route }, { path: '**', ...route }]),
        { provide: ThemeService, useValue: { theme$, themes: THEMES, setTheme: () => {} } },
        { provide: AuthService, useValue: {
          authState$, uname$: new BehaviorSubject('Tester'), isAuthenticated: true, getUsername: 'Tester', logout,
        } },
      ],
      schemas: [NO_ERRORS_SCHEMA],
    });
    fixture = TestBed.createComponent(LcarsChromeComponent);
    fixture.detectChanges();
  });

  it('should only render in the LCARS theme', () => {
    expect(text()).toContain('LCARS 47');
    theme$.next('default');
    refresh();
    expect(text().trim()).toBe('');
  });

  it('should show navigation and the username only when signed in', () => {
    expect(text()).toContain('EDITOR');
    expect(text()).toContain('Tester');
    authState$.next(false);
    refresh();
    expect(text()).not.toContain('EDITOR');
    expect(text()).toContain('LOGIN');
  });

  it('should label the current page', async () => {
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/music-editor');
    expect(fixture.componentInstance.pageLabel).toBe('MUSIC EDITOR');
    await router.navigateByUrl('/unknown');
    expect(fixture.componentInstance.pageLabel).toBe('MAIN');
  });

  it('should sign out and return to the login page', async () => {
    const navigate = spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
    fixture.componentInstance.logout();
    expect(logout).toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledWith(['/login']);
  });
});
