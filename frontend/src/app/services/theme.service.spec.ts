import { TestBed } from '@angular/core/testing';
import { ThemeService } from './theme.service';
import { THEME_STORAGE_KEY } from './theme.types';

describe('ThemeService', () => {
  const themeClasses = () => [...document.body.classList].filter(c => c.startsWith('theme-'));
  const create = () => TestBed.inject(ThemeService);

  beforeEach(() => localStorage.removeItem(THEME_STORAGE_KEY));

  afterEach(() => {
    localStorage.removeItem(THEME_STORAGE_KEY);
    document.body.classList.remove('theme-default', 'theme-lcars47');
    document.documentElement.removeAttribute('data-theme');
  });

  it('should start with the default theme', () => {
    expect(create().getTheme()).toBe('default');
    expect(themeClasses()).toEqual(['theme-default']);
  });

  it('should restore the stored theme', () => {
    localStorage.setItem(THEME_STORAGE_KEY, 'lcars47');
    expect(create().getTheme()).toBe('lcars47');
    expect(document.documentElement.getAttribute('data-theme')).toBe('lcars47');
  });

  it('should ignore an unknown stored theme', () => {
    localStorage.setItem(THEME_STORAGE_KEY, 'nonsense');
    expect(create().getTheme()).toBe('default');
  });

  it('should switch, apply and remember a theme', () => {
    const service = create();
    const seen: string[] = [];
    service.theme$.subscribe(t => seen.push(t));

    service.setTheme('lcars47');
    service.setTheme('lcars47');
    service.setTheme('nonsense' as never);

    expect(seen).toEqual(['default', 'lcars47']);
    expect(themeClasses()).toEqual(['theme-lcars47']);
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('lcars47');
  });
});
