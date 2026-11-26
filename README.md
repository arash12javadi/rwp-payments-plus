# RWP Payments Plus

More ways to pay, in every shop on the site: the plugin shop (`rwp-shop`), the developer shop (`rwp-developers`) and, on
react-wp.com, the marketplace. Free plugin, public edition.

| Method | Buyers pay with | Where | Confirmed by | Refund from the shop |
|---|---|---|---|---|
| **PayPal** | PayPal balance, Pay Later, cards through PayPal | Worldwide | The buyer's return (no webhook) | Yes |
| **Mollie** | iDEAL, Bancontact, cards, Apple Pay, SEPA transfer, Klarna, EPS, Przelewy24, TWINT… (what you switch on in Mollie) | Europe | Webhook and the buyer's return | Yes |
| **GoCardless Instant Bank Pay** | Open Banking: the buyer approves in their bank app | UK and EU, GBP and EUR | Signed webhook and the buyer's return | No (refund in GoCardless, record it by hand) |

## Already in core through Stripe (no plugin needed)

Core keeps **Stripe** and **NOWPayments** (crypto), because licence sales depend on them. Stripe Checkout already offers
**Apple Pay, Google Pay, Link, iDEAL, Bancontact, Pay by Bank, Klarna, SEPA Direct Debit** and more: switch them on in
[Stripe → Settings → Payment methods](https://dashboard.stripe.com/settings/payment_methods). Stripe shows each one when the
buyer's device, country and the order's currency allow it (iDEAL and Bancontact: EUR only; Apple Pay: Safari on Apple devices).

Methods that settle later (SEPA Direct Debit, bank debits) need the Stripe webhook to send
`checkout.session.completed`, `checkout.session.async_payment_succeeded` and `checkout.session.async_payment_failed`.

## Setup (site owner)

1. **Plugins** → activate **RWP Payments Plus**.
2. **Payment methods** (admin menu) → tick the methods this site should offer → **Save choice**. Before you save anything, only
   PayPal is offered, so a shop that took PayPal before this plugin existed keeps it.
3. In each shop, switch the method on and save its credentials. They are sealed with `RWP_SECRET_BOX_KEY` and never shown again:
   - **Shop:** Settings → Integrations → **Shop payments** (credentials), then Shop → Settings → **Payments** (switch on, title).
   - **Developers:** Developers → **Payments & key**.
   - **Marketplace** (react-wp.com): Marketplace → **Repository & settings**. A plugin gateway sells lifetime licences only.
4. Give the provider the **callback address** the shop's settings show (Mollie gets it with each payment automatically; for
   GoCardless create a webhook endpoint with it and paste its secret).
5. Test in the provider's test mode first: PayPal sandbox, a Mollie `test_…` key, the GoCardless sandbox.

### Credentials per method

| Method | Fields | Where to get them |
|---|---|---|
| PayPal | Client ID, Secret, "Use the sandbox" | PayPal Developer → Apps & Credentials |
| Mollie | API key (`test_…` / `live_…`) | Mollie → Developers → API keys |
| GoCardless | Access token, Webhook endpoint secret (optional), "Use the sandbox" | GoCardless → Developers → Create |

## How it is safe

- **Hosted pages only.** Buyers pay on PayPal's, Mollie's or GoCardless's own page. No card or bank detail reaches this site.
- **The amount comes from the shop's database.** A gateway is handed the order total the shop stored; each shop's SQL checks the
  amount and currency the gateway reports and completes the order once. Nothing here decides a price or marks an order paid.
- **Every confirmation is checked with the provider.** PayPal: the order is read and captured with the API on return. Mollie: its
  webhook carries only a payment id (Mollie does not sign it, by design), so the payment is read back from Mollie with the shop's
  key. GoCardless: the webhook's HMAC-SHA256 signature is checked in constant time, then the billing request and payment are read
  back, and only a `confirmed` or `paid_out` payment counts.
- **The choice is not a secret.** "Which methods this site offers" is a list of ids in the public `options` table
  (`rwp_payments_plus_gateways`). Credentials stay in each shop's sealed settings.
- **Only this plugin may use the id `paypal`** (`PLUGIN_OWNED_GATEWAY_IDS` in core), because shops hold PayPal orders, settings
  and refunds under it.

## Works with any core

It needs no particular core release (core v3.3.1 and later have the payment-gateway registry it plugs into). On a core from before
20261126, PayPal is still built into core: that core refuses this plugin's PayPal, so PayPal stays core's own (same fields, same
behaviour) while Mollie and GoCardless are added. Such a core also cannot read the choice on **Payment methods**, so every method of
this plugin is offered there (each still switched off in each shop until it is set up).

## Moving from the built-in PayPal (before 20261126)

- PayPal credentials saved on the Shop payments card before the move **keep working**: they are read as PayPal's fields until
  you save new ones, and the card then removes the old copy.
- The shop's PayPal title and switch are kept. If RWP Payments Plus is not active, or PayPal is not chosen on Payment methods,
  checkout hides PayPal and Shop → Settings → Payments says why.
- A PayPal payment started before the move confirms through the same route when the buyer comes back.
- Refunds of PayPal orders go through the plugin (same capture id, same idempotency key).

## Limits

- Not tested against live PayPal, Mollie or GoCardless accounts yet: the tests answer for the providers
  (`tests/paymentsPlus.test.mjs`). Run a sandbox payment end to end before going live.
- Mollie and GoCardless webhooks need a public address. On `localhost` Mollie gets no webhook address and the payment is
  confirmed when the buyer returns; GoCardless needs its webhook or the return.
- Refunds reported by a provider's webhook are not recorded automatically (core limit); refunds made from the shop are.
- GoCardless refunds are made in the GoCardless dashboard, then recorded with "Refund manually".
- In the marketplace, a plugin gateway sells lifetime licences only (subscriptions stay on Stripe).

## Files

| File | What it is |
|---|---|
| `server.mjs` | Registers the three gateways with core's registry and filters the shops' list to the owner's choice. No routes. |
| `gateways/paypal.mjs` | PayPal (moved from `server/payments/gateways/paypal.mjs`). |
| `gateways/mollie.mjs` | Mollie Payments API v2. |
| `gateways/gocardless.mjs` | GoCardless Billing Requests (Instant Bank Pay). |
| `lib/catalog.mjs` | What the screen shows and the server filters by; no imports, shared by both. |
| `admin/PaymentMethods.tsx` | The Payment methods screen (`manage_options`). |
| `uninstall.sql` | "Wipe data" removes the saved choice. Credentials stay in each shop's settings. |
