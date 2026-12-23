import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import QRCode from 'qrcode';
import { AppointmentsService } from '../../../data-access/appointments.service';
import { ParcelPickupQrCardComponent } from './parcel-pickup-qr-card.component';
vi.mock('qrcode', () => ({ default: { toDataURL: vi.fn().mockResolvedValue('data:image/png;base64,test') } }));

function createCard(): ParcelPickupQrCardComponent {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({ providers: [
    { provide: AppointmentsService, useValue: { getParcelCodes: () => of({ pickupCode: '111111', dropoffCode: '222222' }) } },
  ] });
  return TestBed.runInInjectionContext(() => new ParcelPickupQrCardComponent());
}

describe('shared parcel QR checkpoints', () => {
  it.each([['RETRAIT', 'expediteur', '111111'], ['DEPOT', 'destinataire', '222222']] as const)('puts the server %s code in its QR', async (checkpoint, participant, code) => {
    const card = createCard();
    card.reservationId = 'reservation'; card.checkpoint = checkpoint;
    card.ngOnChanges();
    await vi.waitFor(() => expect(card['imageUrl']()).toBeTruthy());
    const url = new URL(vi.mocked(QRCode.toDataURL).mock.calls.at(-1)![0] as string);
    expect(url.pathname).toBe('/appointments/reservation/qr/' + participant);
    expect(url.searchParams.get('c')).toBe(checkpoint);
    expect(url.searchParams.get('code')).toBe(code);
    expect(card['manualCode']()).toBe(code);
  });
});

it('hides the used pickup QR while keeping the delivery QR available until completion', () => {
  const card = createCard();
  card.reservationStatus = 'EN_COURS';
  expect(card['isAvailable']).toBe(false);
  card.checkpoint = 'DEPOT';
  expect(card['isAvailable']).toBe(true);
  card.reservationStatus = 'TERMINEE';
  expect(card['isAvailable']).toBe(false);
});
