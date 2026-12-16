import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ChevronRight, LucideAngularModule, Package, Truck } from 'lucide-angular';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MaterialQuoteSummaryCardComponent } from './material-quote-summary-card.component';

describe('MaterialQuoteSummaryCardComponent', () => {
  let fixture: ComponentFixture<MaterialQuoteSummaryCardComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [
        MaterialQuoteSummaryCardComponent,
        LucideAngularModule.pick({ ChevronRight, Package, Truck }),
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(MaterialQuoteSummaryCardComponent);
  });

  afterEach(() => {
    fixture?.destroy();
    vi.useRealTimers();
    TestBed.resetTestingModule();
  });

  it('clears attention after the timeout without producing a change-detection error', () => {
    vi.useFakeTimers();
    fixture.componentRef.setInput('items', [{ designation: 'Masque de protection', quantity: 2 }]);

    fixture.detectChanges();
    expect(fixture.componentInstance['attentionActive']).toBe(true);

    vi.advanceTimersByTime(10_000);
    fixture.detectChanges();

    expect(() => fixture.checkNoChanges()).not.toThrow();
    expect(fixture.componentInstance['attentionActive']).toBe(false);
  });
});
