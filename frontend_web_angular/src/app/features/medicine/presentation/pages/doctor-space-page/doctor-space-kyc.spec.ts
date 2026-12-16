import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { appConfig } from '../../../../../app.config';
import { DoctorSpacePageComponent } from './doctor-space-page.component';

describe('DoctorSpacePageComponent identity verification', () => {
  async function render(statutKyc: string, raisonRejetKyc: string | null = null) {
    await TestBed.configureTestingModule({
      imports: [DoctorSpacePageComponent],
      providers: [
        ...appConfig.providers,
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(DoctorSpacePageComponent);
    const component = fixture.componentInstance as unknown as {
      isLoading: { set(value: boolean): void };
      errorMessage: { set(value: string): void };
      professionalProfile: { set(value: unknown): void };
      professionalProfileId: { set(value: string): void };
    };
    fixture.detectChanges();
    component.isLoading.set(false);
    component.errorMessage.set('');
    component.professionalProfileId.set('pro-1');
    component.professionalProfile.set({
      id: 'pro-1',
      statutKyc,
      raisonRejetKyc,
      categories: [],
    });
    fixture.detectChanges();
    return (fixture.nativeElement as HTMLElement).querySelector('.doctor-space__kyc');
  }

  it.each(['NON_SOUMIS', 'REJETE'])('offers the upload form when %s', async (status) => {
    const section = await render(status);
    expect(section?.querySelectorAll('input[type="file"]')).toHaveLength(2);
    expect(section?.querySelector('button[type="submit"]')).not.toBeNull();
  });

  it('shows the rejection reason', async () => {
    const section = await render('REJETE', 'Photo illisible');
    expect(section?.textContent).toContain('Photo illisible');
  });

  it('only informs while the file is being reviewed', async () => {
    const section = await render('EN_ATTENTE');
    expect(section?.textContent).toContain('en cours de vérification');
    expect(section?.querySelector('form')).toBeNull();
  });

  it('disappears once verified', async () => {
    expect(await render('VERIFIE')).toBeNull();
  });
});
