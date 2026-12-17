export interface PayPalConfigStatus {
  configured: boolean;
  mode: 'sandbox' | 'live';
  webhookConfigured: boolean;
}

export function getPayPalConfigStatus(): PayPalConfigStatus {
  const clientId = process.env.PAYPAL_CLIENT_ID?.trim() || '';
  const clientSecret = process.env.PAYPAL_CLIENT_SECRET?.trim() || '';
  const webhookId = process.env.PAYPAL_WEBHOOK_ID?.trim() || '';
  const mode = process.env.PAYPAL_MODE?.trim().toLowerCase() === 'live' ? 'live' : 'sandbox';
  return {
    configured: clientId.length > 0 && clientSecret.length > 0,
    mode,
    webhookConfigured: webhookId.length > 0,
  };
}

function getPayPalBaseUrl(): string {
  const status = getPayPalConfigStatus();
  return status.mode === 'live'
    ? 'https://api-m.paypal.com'
    : 'https://api-m.sandbox.paypal.com';
}

async function getPayPalAccessToken(): Promise<string> {
  const clientId = process.env.PAYPAL_CLIENT_ID?.trim();
  const clientSecret = process.env.PAYPAL_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) {
    throw new Error('PAYPAL_NOT_CONFIGURED');
  }
  const auth = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
  const res = await fetch(`${getPayPalBaseUrl()}/v1/oauth2/token`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${auth}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: 'grant_type=client_credentials',
  });
  if (!res.ok) {
    throw new Error(`PAYPAL_AUTH_FAILED:${res.status}`);
  }
  const data = (await res.json()) as { access_token?: string };
  if (!data.access_token) {
    throw new Error('PAYPAL_NO_TOKEN');
  }
  return data.access_token;
}

/**
 * Creates a real PayPal v2 Checkout Order using server-computed plan amounts.
 * Never simulates payment if credentials are missing.
 */
export async function createPayPalOrder(params: {
  planName: string;
  amountMad: number;
  subscriptionId: string;
  sellerId: string;
  returnUrl: string;
  cancelUrl: string;
}): Promise<{ paypalOrderId: string; approvalUrl: string; amountUsd: string }> {
  const token = await getPayPalAccessToken();
  // PayPal does not settle MAD directly for all merchant accounts; convert MAD to USD cleanly at standard reference rate while preserving MAD invoice record
  const usdValue = (params.amountMad / 10).toFixed(2);

  const res = await fetch(`${getPayPalBaseUrl()}/v2/checkout/orders`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      intent: 'CAPTURE',
      purchase_units: [
        {
          reference_id: params.subscriptionId,
          custom_id: `${params.subscriptionId}:${params.sellerId}`,
          description: `BAZAROOO Subscription — ${params.planName} (${params.amountMad} MAD)`,
          amount: {
            currency_code: 'USD',
            value: usdValue,
          },
        },
      ],
      application_context: {
        brand_name: 'BAZAROOO',
        user_action: 'PAY_NOW',
        return_url: params.returnUrl,
        cancel_url: params.cancelUrl,
      },
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`PAYPAL_CREATE_ORDER_FAILED:${res.status}:${errText}`);
  }

  const order = (await res.json()) as {
    id: string;
    links?: Array<{ rel: string; href: string }>;
  };
  const approvalUrl =
    order.links?.find((l) => l.rel === 'approve')?.href || '';

  return {
    paypalOrderId: order.id,
    approvalUrl,
    amountUsd: usdValue,
  };
}

export async function capturePayPalOrder(paypalOrderId: string): Promise<{
  status: string;
  captureId: string | null;
  customId: string | null;
}> {
  const token = await getPayPalAccessToken();
  const res = await fetch(
    `${getPayPalBaseUrl()}/v2/checkout/orders/${encodeURIComponent(paypalOrderId)}/capture`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
    }
  );
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`PAYPAL_CAPTURE_FAILED:${res.status}:${errText}`);
  }
  const data = (await res.json()) as {
    status: string;
    purchase_units?: Array<{
      payments?: {
        captures?: Array<{ id: string; status: string; custom_id?: string }>;
      };
    }>;
  };
  const capture = data.purchase_units?.[0]?.payments?.captures?.[0];
  return {
    status: data.status,
    captureId: capture?.id || null,
    customId: capture?.custom_id || null,
  };
}

export async function verifyPayPalWebhookSignature(params: {
  headers: Record<string, string | string[] | undefined>;
  webhookEvent: unknown;
}): Promise<boolean> {
  const webhookId = process.env.PAYPAL_WEBHOOK_ID?.trim();
  if (!webhookId) {
    return false;
  }
  const token = await getPayPalAccessToken();

  const getHeader = (name: string) => {
    const val = params.headers[name.toLowerCase()];
    return Array.isArray(val) ? val[0] : val || '';
  };

  const res = await fetch(
    `${getPayPalBaseUrl()}/v1/notifications/verify-webhook-signature`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        auth_algo: getHeader('paypal-auth-algo'),
        cert_url: getHeader('paypal-cert-url'),
        transmission_id: getHeader('paypal-transmission-id'),
        transmission_sig: getHeader('paypal-transmission-sig'),
        transmission_time: getHeader('paypal-transmission-time'),
        webhook_id: webhookId,
        webhook_event: params.webhookEvent,
      }),
    }
  );
  if (!res.ok) return false;
  const data = (await res.json()) as { verification_status?: string };
  return data.verification_status === 'SUCCESS';
}
