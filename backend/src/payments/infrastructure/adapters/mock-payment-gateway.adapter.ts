import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import {
  PaymentGatewayAdapter,
  PaymentGatewayResponse,
  type PaymentMethod,
} from '../../application/ports/payment-gateway.port';
import { PaymentMethod as DomainPaymentMethod } from '../../domain/value-objects/payment-types.vo';

@Injectable()
export class MockPaymentGatewayAdapter implements PaymentGatewayAdapter {
  initiatePayment(params: {
    amount: number;
    currency: string;
    description: string;
    customerName: string;
    customerEmail?: string;
    customerPhone?: string;
    callbackUrl?: string;
    successUrl?: string;
    cancelUrl?: string;
    metadata?: Record<string, unknown>;
    method: PaymentMethod;
  }): Promise<PaymentGatewayResponse> {
    const gatewayReference = randomUUID();
    const paymentUrl = this.getPaymentUrl(
      params.method,
      params.amount,
      gatewayReference,
    );
    return Promise.resolve({
      success: true,
      gatewayReference,
      paymentUrl,
      data: { reference: gatewayReference, status: 'PENDING' },
    });
  }

  /**
   * Stateless and deterministic (survives restarts, identical across
   * instances): the simulated provider always reports a captured payment, so
   * tests never flake on a random outcome. The real outcome of a simulated
   * payment is driven by the simulate endpoint / webhook, not by this call.
   */
  verifyPayment(gatewayReference: string): Promise<PaymentGatewayResponse> {
    return Promise.resolve({
      success: true,
      gatewayReference,
      data: { status: 'SUCCESS', simulated: true },
    });
  }

  processRefund(params: {
    gatewayReference: string;
    amount: number;
    reason: string;
  }): Promise<PaymentGatewayResponse> {
    return Promise.resolve({
      success: true,
      gatewayReference: params.gatewayReference,
      data: { refunded: true, amount: params.amount, simulated: true },
    });
  }

  getSupportedMethods(): PaymentMethod[] {
    return [
      DomainPaymentMethod.WAVE,
      DomainPaymentMethod.ORANGE_MONEY,
      DomainPaymentMethod.CARD,
    ];
  }

  supports(method: PaymentMethod): boolean {
    return this.getSupportedMethods().includes(method);
  }

  validateWebhookSignature(): boolean {
    return true;
  }

  private getPaymentUrl(
    method: PaymentMethod,
    amount: number,
    ref: string,
  ): string {
    switch (method) {
      case DomainPaymentMethod.WAVE:
        return `wave://pay?amount=${amount}&ref=${ref}`;
      case DomainPaymentMethod.ORANGE_MONEY:
        return `orangemoney://pay?amount=${amount}&ref=${ref}`;
      case DomainPaymentMethod.CARD:
        return `https://jokko.sn/pay-card?amount=${amount}&ref=${ref}`;
    }
  }
}
