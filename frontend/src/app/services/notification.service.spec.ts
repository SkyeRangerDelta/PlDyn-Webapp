import { MatSnackBar } from '@angular/material/snack-bar';
import { NotificationService } from './notification.service';

describe('NotificationService', () => {
  it('should style errors and successes differently, and make errors dismissible', () => {
    const snackBar = jasmine.createSpyObj<MatSnackBar>('MatSnackBar', ['open']);
    const service = new NotificationService(snackBar);

    service.showError('Failed');
    service.showSuccess('Saved');

    expect(snackBar.open.calls.allArgs()).toEqual([
      ['Failed', 'Dismiss', jasmine.objectContaining({ duration: 5000, panelClass: ['snack-error'] })],
      ['Saved', undefined, jasmine.objectContaining({ duration: 3000, panelClass: ['snack-success'] })],
    ]);
  });
});
