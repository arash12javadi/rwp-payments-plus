/**
 * Mollie (https://docs.mollie.com/reference/create-payment): one hosted Mollie page that offers every method the merchant switched
 * on in the Mollie dashboard (iDEAL, Bancontact, cards, Apple Pay, SEPA transfer, Klarna, EPS, Przelewy24, TWINT and more).
 *
 * How a payment is confirmed: Mollie's webhook carries only a payment id and no signature, by design. The payment is read back
 * from the Mollie API with the merchant's own key, so a forged call can name a payment but never change what it says. The return
 * address also names the payment (set right after it is created), so a site Mollie cannot reach (localhost) still confirms when
 * the buyer comes back. Credentials: `api_key` (test_… or live_…). Refunds go through the API.
 */
import { GatewayError, bodyText, currencyExponent } from '../../../server/payments/money.mjs';

const API = 'https://api.mollie.com/v2';
const PAYMENT_ID = /^tr_[A-Za-z0-9]{4,40}$/;
const API_KEY = /^(test|live)_[A-Za-z0-9]{20,}$/;

/** Mollie wants the amount as a string with exactly the currency's decimals ("10.00", "1000" for JPY). */
export const mollieValue = (amount, currency) => Number(amount).toFixed(currencyExponent(currency));

const keyOf = (credentials) => String(credentials?.api_key || '').trim();
export const mollieMode = (credentials) => (keyOf(credentials).startsWith('live_') ? 'live' : 'test');

/** Mollie refuses a webhook address it cannot reach, so a development site sends none and relies on the return. */
export const reachableWebhook = (url) => {
  try {
    const host = new URL(String(url)).hostname.replace(/^\[|\]$/g, '');
    if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.test') || host === '::1') return false;
    return !/^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|0\.)/.test(host);
  } catch {
    return false;
  }
};

/** One Mollie API call. The key never appears in an error message. */
export async function mollieRequest(credentials, method, path, body, { idempotencyKey = '', fetchImpl = fetch } = {}) {
  const key = keyOf(credentials);
  if (!API_KEY.test(key)) {
    throw new GatewayError(501, 'Mollie is not set up: paste the API key (test_… or live_…) from Mollie → Developers → API keys.', 'not_configured');
  }
  const response = await fetchImpl(`${API}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', Accept: 'application/json',
      ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const reason = response.status === 401 ? 'the API key was refused (check that it is the whole key, test_… or live_…)' : (payload.detail || payload.title || `HTTP ${response.status}`);
    throw new GatewayError(502, `Mollie: ${reason}.`);
  }
  return payload;
}

/** What a payment read from Mollie means for the order it was opened for. */
export function molliePaymentEvents(payment) {
  const orderId = String(payment?.metadata?.order_id || '');
  const reference = String(payment?.id || '');
  if (!orderId || !PAYMENT_ID.test(reference)) return [];
  const status = String(payment.status || '');
  if (status === 'paid') {
    return [{
      type: 'paid', orderId, reference, amount: Number(payment.amount?.value), currency: String(payment.amount?.currency || '').toUpperCase(),
      metadata: { method: String(payment.method || '') },
    }];
  }
  if (['failed', 'canceled', 'expired'].includes(status)) return [{ type: 'failed', orderId, reference, metadata: { status } }];
  return [];
}

const readPayment = (credentials, id, fetchImpl) => mollieRequest(credentials, 'GET', `/payments/${encodeURIComponent(id)}`, null, { fetchImpl });

export const mollieGateway = {
  id: 'mollie',
  label: 'Mollie',
  buyerLabel: 'iDEAL, Bancontact, card and more',
  description: 'Pay on a secure Mollie page with iDEAL, Bancontact, a card, Apple Pay or another method offered there.',
  credentialFields: [
    { name: 'api_key', label: 'API key', type: 'secret', required: true, help: 'Mollie → Developers → API keys. test_… while testing, live_… for real payments.' },
  ],
  currencies: ['*'],

  async createCheckout({ credentials, order, urls, fetchImpl = fetch }) {
    const currency = String(order.currency || 'EUR').toUpperCase();
    const body = {
      amount: { currency, value: mollieValue(order.amount, currency) },
      description: String(order.title || `Order ${order.id}`).slice(0, 255),
      redirectUrl: urls.success,
      cancelUrl: urls.cancel,
      metadata: { order_id: String(order.id) },
      ...(reachableWebhook(urls.webhook) ? { webhookUrl: urls.webhook } : {}),
    };
    // No idempotency key: the shops reuse one per order, and Mollie would answer a retry after a cancelled payment with that
    // cancelled payment. A second open payment is harmless: only one can complete the order (SQL applies it once).
    const payment = await mollieRequest(credentials, 'POST', '/payments', body, { fetchImpl });
    const url = String(payment?._links?.checkout?.href || '');
    if (!/^https:\/\//i.test(url) || !PAYMENT_ID.test(String(payment?.id || ''))) throw new GatewayError(502, 'Mollie did not return a payment page.');
    // The return address names the payment, so `confirmReturn` can read it back. Best effort: the webhook confirms anyway.
    try {
      const back = new URL(urls.success);
      back.searchParams.set('mollie_payment', payment.id);
      await mollieRequest(credentials, 'PATCH', `/payments/${encodeURIComponent(payment.id)}`, { redirectUrl: back.toString() }, { fetchImpl });
    } catch { /* the webhook still confirms the payment */ }
    return { url, reference: String(payment.id) };
  },

  /** Back from Mollie: `mollie_payment` names the payment; its state is read from Mollie, never from the address. */
  async confirmReturn({ credentials, query, expectedOrderId = '', fetchImpl = fetch }) {
    const id = String(query?.mollie_payment || '');
    if (!PAYMENT_ID.test(id)) return { events: [], pending: true, status: 'unknown' };
    const payment = await readPayment(credentials, id, fetchImpl);
    if (expectedOrderId && String(payment?.metadata?.order_id || '') !== String(expectedOrderId)) {
      throw new GatewayError(400, 'This Mollie payment belongs to a different order.');
    }
    const events = molliePaymentEvents(payment);
    return { events, pending: !events.some((event) => event.type === 'paid'), status: String(payment?.status || '') };
  },

  /** Mollie posts `id=tr_…`. Verified means: the payment was read back from Mollie with this shop's key. */
  async parseWebhook({ rawBody, credentials, fetchImpl = fetch }) {
    const id = new URLSearchParams(bodyText(rawBody)).get('id') || '';
    if (!PAYMENT_ID.test(id)) return { verified: false, reason: 'This is not a Mollie payment notification.' };
    if (!API_KEY.test(keyOf(credentials))) return { verified: false, reason: 'The Mollie API key is not saved.' };
    let payment;
    try {
      payment = await readPayment(credentials, id, fetchImpl);
    } catch {
      return { verified: false, reason: 'The payment could not be read back from Mollie with this shop’s key.' };
    }
    return { verified: true, events: molliePaymentEvents(payment), raw: { id } };
  },

  async refund({ credentials, reference, amount, currency, idempotencyKey = '', metadata = {}, fetchImpl = fetch }) {
    if (!PAYMENT_ID.test(String(reference || ''))) throw new GatewayError(409, 'This order has no Mollie payment that can be refunded from here.');
    const code = String(currency || 'EUR').toUpperCase();
    const payload = await mollieRequest(credentials, 'POST', `/payments/${encodeURIComponent(reference)}/refunds`, {
      amount: { currency: code, value: mollieValue(amount, code) },
      description: String(metadata?.reason || 'Refund').slice(0, 255) || 'Refund',
    }, { idempotencyKey, fetchImpl });
    if (['failed', 'canceled'].includes(String(payload.status || ''))) throw new GatewayError(502, `Mollie reports the refund as ${payload.status}.`);
    return { id: String(payload.id || ''), status: String(payload.status || ''), raw: payload };
  },

  async probe({ credentials, fetchImpl = fetch }) {
    const payload = await mollieRequest(credentials, 'GET', '/methods', null, { fetchImpl });
    const names = (payload?._embedded?.methods || []).map((method) => String(method.description || method.id)).filter(Boolean);
    return {
      ok: true,
      detail: `Mollie answered (${mollieMode(credentials)} key). ${names.length ? `Methods switched on: ${names.join(', ')}.` : 'No payment method is switched on yet in Mollie → Settings → Payment methods.'}`,
    };
  },
};
