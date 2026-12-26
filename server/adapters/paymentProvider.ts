/**
 * Payment Provider Abstraction Layer.
 *
 * Designed so a real payment gateway (e.g. Razorpay or Stripe) can be wired in
 * via server-side secrets without changing application controllers or database schema.
 *
 * STRICT HONESTY & SECURITY GUARANTEES:
 * - Never stores card numbers, CVVs, UPI PINs, or payment secrets.
 * - Never fabricates a successful live payment when no provider credentials exist.
 * - Sandbox test mode is clearly labelled (`sandbox-test` / `isTestEntitlement: true`),
 *   only available outside production unless explicitly enabled, and CANNOT grant
 *   real production entitlements.
 */

export type PaymentProviderName = 'unconfigured' | 'sandbox-test' | 'razorpay' | 'stripe';

export interface PaymentProviderStatus {
  provider: PaymentProviderName;
  liveConfigured: boolean;
  sandboxTestEnabled: boolean;
  message: string;
}

export interface CheckoutSessionResult {
  provider: PaymentProviderName;
  sessionId: string;
  isTest: boolean;
  status: 'test_sandbox' | 'pending';
  checkoutUrl: string | null;
  note: string;
}

export function inspectPaymentProvider(): PaymentProviderStatus {
  const requested = (process.env.PAYMENT_PROVIDER || '').toLowerCase().trim();
  const hasRazorpay = Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET);
  const hasStripe = Boolean(process.env.STRIPE_SECRET_KEY && process.env.STRIPE_WEBHOOK_SECRET);

  const isProduction = process.env.NODE_ENV === 'production';
  const sandboxFlag = (process.env.ALLOW_TEST_PAYMENTS || '').toLowerCase().trim();
  const sandboxTestEnabled = sandboxFlag === 'true' || (!isProduction && sandboxFlag !== 'false');

  if (requested === 'razorpay' && hasRazorpay) {
    return {
      provider: 'razorpay',
      liveConfigured: true,
      sandboxTestEnabled: false,
      message: 'Razorpay credentials detected.',
    };
  }
  if (requested === 'stripe' && hasStripe) {
    return {
      provider: 'stripe',
      liveConfigured: true,
      sandboxTestEnabled: false,
      message: 'Stripe credentials detected.',
    };
  }

  return {
    provider: sandboxTestEnabled ? 'sandbox-test' : 'unconfigured',
    liveConfigured: false,
    sandboxTestEnabled,
    message: sandboxTestEnabled
      ? 'No live payment gateway is configured. Sandbox test mode is active for non-production verification only.'
      : 'No payment gateway is configured on this server.',
  };
}

export function createSandboxCheckoutSession(params: {
  orderId: string;
  productId: string;
  amountMinor: number;
  currency: string;
}): CheckoutSessionResult {
  const status = inspectPaymentProvider();
  if (!status.sandboxTestEnabled) {
    throw new Error('Sandbox test payments are disabled on this server.');
  }
  return {
    provider: 'sandbox-test',
    sessionId: `sandbox_${params.orderId}`,
    isTest: true,
    status: 'test_sandbox',
    checkoutUrl: null,
    note: `TEST MODE ONLY — No real ${params.currency} ${(params.amountMinor / 100).toFixed(2)} charge was processed. This grants a sandbox preview entitlement only.`,
  };
}
