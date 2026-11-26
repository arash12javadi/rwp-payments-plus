/**
 * GoCardless Instant Bank Pay (Open Banking), through Billing Requests (https://developer.gocardless.com/api-reference#billing-requests):
 * a billing request with a payment request is created, the buyer approves it in their bank on GoCardless's hosted flow, and the
 * resulting payment settles over Faster Payments (GBP) or SEPA Instant (EUR).
 *
 * How a payment is confirmed: a webhook signed with HMAC-SHA256 (`Webhook-Signature`, the endpoint's secret) or the buyer's return
 * (the return address names the billing request). Either way the billing request and the payment are read back from the GoCardless
 * API with the merchant's token, and an order counts as paid only once the payment is `confirmed` or `paid_out`.
 * Credentials: `access_token`, `webhook_secret` (optional: without it only the return confirms), `sandbox`. No API refunds: refund
 * in the GoCardless dashboard and record the refund by hand.
 */
import { createHmac } from 'node:crypto';
import { GatewayError, bodyText, fromMinorUnits, headerOf, sameHex, toMinorUnits } from '../../../server/payments/money.mjs';

export const GOCARDLESS_HOSTS = Object.freeze({ live: 'https://api.gocardless.com', sandbox: 'https://api-sandbox.gocardless.com' });
const BILLING_REQUEST = /^BRQ[0-9A-Z]{4,40}$/;
const PAYMENT = /^PM[0-9A-Z]{4,40}$/;
const CURRENCIES = ['GBP', 'EUR'];
const PAID = ['confirmed', 'paid_out'];
const FAILED = ['failed', 'cancelled', 'customer_approval_denied', 'charged_back'];

const isSandbox = (credentials) => String(credentials?.sandbox ?? 'true') !== 'false';
export const gocardlessHost = (credentials) => (isSandbox(credentials) ? GOCARDLESS_HOSTS.sandbox : GOCARDLESS_HOSTS.live);

/** One GoCardless API call. The token never appears in an error message. */
export async function gocardlessRequest(credentials, method, path, body, { idempotencyKey = '', fetchImpl = fetch } = {}) {
  const token = String(credentials?.access_token || '').trim();
  if (!token) throw new GatewayError(501, 'GoCardless is not set up: paste an access token from GoCardless → Developers.', 'not_configured');
  const response = await fetchImpl(`${gocardlessHost(credentials)}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`, 'GoCardless-Version': '2015-07-06', 'Content-Type': 'application/json', Accept: 'application/json',
      ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const reason = response.status === 401
      ? 'the access token was refused (check it, and that the sandbox switch matches it)'
      : (payload.error?.errors?.[0]?.message || payload.error?.message || `HTTP ${response.status}`);
    throw new GatewayError(502, `GoCardless: ${reason}.`);
  }
  return payload;
}

/** GoCardless signs the raw body: hex HMAC-SHA256 with the webhook endpoint's secret. */
export const verifyGocardlessSignature = (rawBody, signature, secret) => Boolean(secret)
  && sameHex(signature, createHmac('sha256', String(secret)).update(bodyText(rawBody)).digest());

/** The order's events, from a payment read back from GoCardless. */
function eventsFromPayment(payment, orderId, extra = {}) {
  const reference = String(payment?.id || '');
  if (!orderId || !PAYMENT.test(reference)) return [];
  const status = String(payment.status || '');
  const currency = String(payment.currency || '').toUpperCase();
  if (PAID.includes(status)) {
    return [{ type: 'paid', orderId, reference, amount: fromMinorUnits(payment.amount, currency), currency, metadata: { status, ...extra } }];
  }
  if (FAILED.includes(status)) return [{ type: 'failed', orderId, reference, metadata: { status, ...extra } }];
  return [];
}

const readPayment = async (credentials, id, fetchImpl) => (await gocardlessRequest(credentials, 'GET', `/payments/${encodeURIComponent(id)}`, null, { fetchImpl }))?.payments;

/** A billing request (with its order id) and the payment it produced, if any yet. */
async function billingRequestEvents(credentials, id, fetchImpl, expectedOrderId = '') {
  const request = (await gocardlessRequest(credentials, 'GET', `/billing_requests/${encodeURIComponent(id)}`, null, { fetchImpl }))?.billing_requests;
  const orderId = String(request?.metadata?.order_id || '');
  if (expectedOrderId && orderId !== String(expectedOrderId)) throw new GatewayError(400, 'This GoCardless payment belongs to a different order.');
  const paymentId = String(request?.links?.payment_request_payment || '');
  if (!PAYMENT.test(paymentId)) return { events: [], status: String(request?.status || '') };
  const payment = await readPayment(credentials, paymentId, fetchImpl);
  return { events: eventsFromPayment(payment, orderId, { billing_request: id }), status: String(payment?.status || '') };
}

export const gocardlessGateway = {
  id: 'gocardless',
  label: 'GoCardless (Instant Bank Pay)',
  buyerLabel: 'Pay by bank',
  description: 'Choose your bank and approve the payment in your banking app. No card needed.',
  credentialFields: [
    { name: 'access_token', label: 'Access token', type: 'secret', required: true, help: 'GoCardless → Developers → Create → Access token (read-write).' },
    { name: 'webhook_secret', label: 'Webhook endpoint secret', type: 'secret', required: false, help: 'GoCardless → Developers → Create → Webhook endpoint, with the callback address shown here. Without it, payments are confirmed only when the buyer comes back.' },
    { name: 'sandbox', label: 'Use the sandbox', type: 'boolean', required: false, help: 'Sandbox tokens only work with the sandbox switched on.' },
  ],
  currencies: CURRENCIES,

  async createCheckout({ credentials, order, urls, fetchImpl = fetch }) {
    const currency = String(order.currency || '').toUpperCase();
    if (!CURRENCIES.includes(currency)) throw new GatewayError(409, 'GoCardless Instant Bank Pay takes GBP or EUR only.');
    const orderId = String(order.id);
    const created = await gocardlessRequest(credentials, 'POST', '/billing_requests', {
      billing_requests: {
        payment_request: {
          description: String(order.title || `Order ${orderId}`).slice(0, 140),
          amount: toMinorUnits(order.amount, currency),
          currency,
          metadata: { order_id: orderId },
        },
        metadata: { order_id: orderId },
      },
    }, { fetchImpl });
    const requestId = String(created?.billing_requests?.id || '');
    if (!BILLING_REQUEST.test(requestId)) throw new GatewayError(502, 'GoCardless did not return a billing request.');
    const back = new URL(urls.success);
    back.searchParams.set('gc_billing_request', requestId);
    const flow = await gocardlessRequest(credentials, 'POST', '/billing_request_flows', {
      billing_request_flows: { redirect_uri: back.toString(), exit_uri: urls.cancel, links: { billing_request: requestId } },
    }, { fetchImpl });
    const url = String(flow?.billing_request_flows?.authorisation_url || '');
    if (!/^https:\/\//i.test(url)) throw new GatewayError(502, 'GoCardless did not return a payment page.');
    return { url, reference: requestId };
  },

  /** Back from GoCardless: `gc_billing_request` names the request; the payment is read from GoCardless. */
  async confirmReturn({ credentials, query, expectedOrderId = '', fetchImpl = fetch }) {
    const id = String(query?.gc_billing_request || '');
    if (!BILLING_REQUEST.test(id)) return { events: [], pending: true, status: 'unknown' };
    const { events, status } = await billingRequestEvents(credentials, id, fetchImpl, expectedOrderId);
    return { events, pending: !events.some((event) => event.type === 'paid'), status };
  },

  async parseWebhook({ rawBody, headers, credentials, fetchImpl = fetch }) {
    if (!credentials?.webhook_secret) return { verified: false, reason: 'The GoCardless webhook secret is not saved.' };
    if (!verifyGocardlessSignature(rawBody, headerOf(headers, 'webhook-signature'), credentials.webhook_secret)) {
      return { verified: false, reason: 'Invalid GoCardless signature.' };
    }
    let payload;
    try {
      payload = JSON.parse(bodyText(rawBody));
    } catch {
      return { verified: false, reason: 'The GoCardless webhook body is not JSON.' };
    }
    const events = [];
    const seen = new Set();
    for (const event of Array.isArray(payload?.events) ? payload.events.slice(0, 50) : []) {
      const type = String(event?.resource_type || '');
      const action = String(event?.action || '');
      try {
        if (type === 'billing_requests' && action === 'fulfilled' && BILLING_REQUEST.test(String(event.links?.billing_request || ''))) {
          events.push(...(await billingRequestEvents(credentials, event.links.billing_request, fetchImpl)).events);
        } else if (type === 'payments' && [...PAID, ...FAILED].includes(action) && PAYMENT.test(String(event.links?.payment || ''))) {
          // A payment made by a billing request carries the payment request's metadata, so it names its order.
          const payment = await readPayment(credentials, event.links.payment, fetchImpl);
          events.push(...eventsFromPayment(payment, String(payment?.metadata?.order_id || '')));
        }
      } catch (error) {
        // One unreadable resource must not hide the rest; GoCardless retries the whole delivery on a non-2xx answer.
        console.warn(`[rwp-payments-plus] a GoCardless event could not be read back: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    // One delivery often names the same payment twice (the request was fulfilled, the payment confirmed): report it once.
    const unique = events.filter((entry) => {
      const key = `${entry.type}:${entry.reference}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    return { verified: true, events: unique, raw: { count: unique.length } };
  },

  async probe({ credentials, fetchImpl = fetch }) {
    const payload = await gocardlessRequest(credentials, 'GET', '/creditors?limit=1', null, { fetchImpl });
    const creditor = payload?.creditors?.[0];
    return { ok: true, detail: `GoCardless answered (${isSandbox(credentials) ? 'sandbox' : 'live'})${creditor?.name ? `: ${creditor.name}` : ''}.` };
  },
};
