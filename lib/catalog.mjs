/**
 * What rwp-payments-plus offers, written once for the server (`server.mjs`) and the admin screen (`admin/PaymentMethods.tsx`).
 *
 * Plain ESM with no imports, so the browser can read it without pulling any server code. Nothing here is secret: the site owner's
 * choice is stored in the public `options` table (`CHOICE_OPTION`) and is a list of gateway ids, nothing more. Credentials are
 * saved in each shop's own payment settings, sealed.
 */

/** The option that holds the site owner's choice: a JSON array of gateway ids. */
export const CHOICE_OPTION = 'rwp_payments_plus_gateways';

/** The gateways this plugin can add, in the order the screen shows them. */
export const PAYMENTS_PLUS_CATALOG = Object.freeze([
  Object.freeze({
    id: 'paypal',
    label: 'PayPal',
    summary: 'PayPal balance, PayPal Pay Later and the cards PayPal accepts. The buyer approves the payment on PayPal and comes back.',
    methods: Object.freeze(['PayPal balance', 'Pay Later', 'Cards through PayPal']),
    regions: 'Worldwide (200+ markets)',
    currencies: 'Most currencies PayPal supports',
    confirms: 'When the buyer returns (no webhook to set up)',
    refunds: true,
    signup: 'https://developer.paypal.com/dashboard/applications',
    setup: Object.freeze([
      'PayPal Developer → Apps & Credentials → create an app (Sandbox first, then Live).',
      'Copy the Client ID and Secret into the shop’s payment settings, and leave "Use the sandbox" on while testing.',
    ]),
  }),
  Object.freeze({
    id: 'mollie',
    label: 'Mollie',
    summary: 'One hosted Mollie page with every method you switch on in the Mollie dashboard. Strong in the Netherlands, Belgium, Germany and the rest of Europe.',
    methods: Object.freeze(['iDEAL', 'Bancontact', 'Cards', 'Apple Pay', 'SEPA bank transfer', 'Klarna', 'EPS', 'Przelewy24', 'TWINT', 'Bank links']),
    regions: 'Europe (EEA, UK, Switzerland)',
    currencies: 'EUR for most local methods; cards also take GBP, USD, CHF and more',
    confirms: 'Webhook, and when the buyer returns',
    refunds: true,
    signup: 'https://my.mollie.com/dashboard/developers/api-keys',
    setup: Object.freeze([
      'Mollie → Developers → API keys: copy the Test key (test_…) while testing, the Live key (live_…) for real payments.',
      'Paste it in the shop’s payment settings. The callback address shown there is sent to Mollie with each payment; nothing to set in Mollie.',
      'Switch payment methods on in Mollie → Settings → Payment methods. Mollie shows the buyer only those.',
    ]),
  }),
  Object.freeze({
    id: 'gocardless',
    label: 'GoCardless (Instant Bank Pay)',
    summary: 'Open Banking: the buyer picks their bank and approves the payment in their banking app. No card, low fees.',
    methods: Object.freeze(['Instant Bank Pay (Open Banking)']),
    regions: 'United Kingdom and the EU (Germany, France, Ireland, Netherlands, Spain and more)',
    currencies: 'GBP and EUR',
    confirms: 'Webhook, and when the buyer returns',
    refunds: false,
    signup: 'https://manage-sandbox.gocardless.com/developers/access-tokens/create',
    setup: Object.freeze([
      'GoCardless → Developers → Create → Access token (read-write). Use the sandbox dashboard while testing.',
      'GoCardless → Developers → Create → Webhook endpoint, with the callback address the shop’s payment settings show; copy its secret.',
      'Paste the token and the webhook secret in the shop’s payment settings. Refunds are made in the GoCardless dashboard, then recorded in the shop by hand.',
    ]),
  }),
]);

export const PAYMENTS_PLUS_IDS = Object.freeze(PAYMENTS_PLUS_CATALOG.map((entry) => entry.id));

/**
 * What a site gets before its owner has chosen anything: PayPal, which was built into the shop until 20261126, so a shop that
 * already took PayPal keeps it. Every other method waits until the owner picks it.
 */
export const DEFAULT_CHOICE = Object.freeze(['paypal']);

/** The stored choice, cleaned: known ids only, no duplicates. Anything that is not an array is "not chosen yet". */
export const chosenGatewayIds = (value) => {
  if (!Array.isArray(value)) return [...DEFAULT_CHOICE];
  return [...new Set(value.map(String).filter((id) => PAYMENTS_PLUS_IDS.includes(id)))];
};

/**
 * Methods the site already has through Stripe, which stays in core. They need no plugin and no code: they are switched on in the
 * Stripe dashboard, and Stripe Checkout shows each one when the buyer's device, country and the order's currency allow it.
 */
export const STRIPE_METHODS = Object.freeze([
  Object.freeze({ name: 'Apple Pay', note: 'Safari on Apple devices. Stripe Checkout needs no domain verification.' }),
  Object.freeze({ name: 'Google Pay', note: 'Chrome and Android with a saved card.' }),
  Object.freeze({ name: 'Link', note: 'Stripe’s saved-details checkout.' }),
  Object.freeze({ name: 'iDEAL', note: 'Netherlands, EUR only.' }),
  Object.freeze({ name: 'Bancontact', note: 'Belgium, EUR only.' }),
  Object.freeze({ name: 'Pay by Bank', note: 'Open Banking in the UK and parts of the EU.' }),
  Object.freeze({ name: 'Klarna, SEPA Direct Debit, EPS, Przelewy24 and more', note: 'By country and currency.' }),
]);

export const STRIPE_METHODS_URL = 'https://dashboard.stripe.com/settings/payment_methods';

/** The Stripe webhook events a shop needs, including the ones for methods that settle later (SEPA, bank debits). */
export const STRIPE_WEBHOOK_EVENTS = Object.freeze([
  'checkout.session.completed', 'checkout.session.async_payment_succeeded', 'checkout.session.async_payment_failed',
]);
