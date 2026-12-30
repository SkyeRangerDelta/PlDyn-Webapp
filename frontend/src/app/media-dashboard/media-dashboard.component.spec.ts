import { ComponentFixture, TestBed } from '@angular/core/testing';

import { MediaDashboardComponent } from './media-dashboard.component';
import { LcarsBracketComponent } from '../lcars-bracket/lcars-bracket.component';
import { MaterialModule } from '../material_module';
import { HttpClientTestingModule } from '@angular/common/http/testing';

describe('MediaDashboardComponent', () => {
  let component: MediaDashboardComponent;
  let fixture: ComponentFixture<MediaDashboardComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      declarations: [MediaDashboardComponent, LcarsBracketComponent],
      imports: [
        MaterialModule,
        HttpClientTestingModule
      ]
    })
    .compileComponents();

    fixture = TestBed.createComponent(MediaDashboardComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
