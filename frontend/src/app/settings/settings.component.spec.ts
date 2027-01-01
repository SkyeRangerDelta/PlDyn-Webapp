import { of, throwError } from 'rxjs';
import { ClientSettingsResult } from '../customTypes';
import { NotificationService } from '../services/notification.service';
import { SettingsService } from '../services/settings.service';
import { SettingsComponent } from './settings.component';

describe('SettingsComponent', () => {
  const result = (overrides: Partial<ClientSettingsResult> = {}): ClientSettingsResult => ({
    status: 200, message: '', settings: { lastUsedEditor: 'Music' }, success: true, ...overrides,
  });
  let service: jasmine.SpyObj<SettingsService>;
  let notify: jasmine.SpyObj<NotificationService>;
  let component: SettingsComponent;

  beforeEach(() => {
    service = jasmine.createSpyObj('SettingsService', ['getSettings', 'updateSettings']);
    notify = jasmine.createSpyObj('NotificationService', ['showError', 'showSuccess']);
    component = new SettingsComponent(service, notify);
  });

  it('should load the saved settings', () => {
    service.getSettings.and.returnValue(of(result()));
    component.ngOnInit();
    expect(component.isLoading).toBeFalse();
    expect(component.settings.lastUsedEditor).toBe('Music');
  });

  it('should keep working defaults when the user has no settings or loading fails', () => {
    service.getSettings.and.returnValue(of(result({ settings: null as never })));
    component.ngOnInit();
    expect(component.settings).toEqual({ lastUsedEditor: '' });

    service.getSettings.and.returnValue(throwError(() => new Error('offline')));
    component.ngOnInit();
    expect(component.isLoading).toBeFalse();
    expect(notify.showError).toHaveBeenCalledWith('Failed to load settings.');
  });

  it('should report whether saving worked', () => {
    service.updateSettings.and.returnValue(of(result()));
    component.saveSettings();
    expect(notify.showSuccess).toHaveBeenCalledWith('Settings saved.');

    service.updateSettings.and.returnValue(of(result({ success: false, message: 'Invalid settings' })));
    component.saveSettings();
    expect(notify.showError).toHaveBeenCalledWith('Invalid settings');

    service.updateSettings.and.returnValue(throwError(() => new Error('offline')));
    component.saveSettings();
    expect(notify.showError).toHaveBeenCalledWith('Failed to save settings.');
  });
});
