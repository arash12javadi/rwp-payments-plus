/**
 * RWP Payments Plus: the payment gateways that are not built into core, for every shop on the site (rwp-shop, rwp-developers and,
 * on react-wp.com, the marketplace). Core keeps Stripe (cards, Apple Pay, Google Pay, Link, iDEAL, Bancontact, Pay by Bank... all
 * switched on in the Stripe dashboard) and NOWPayments (crypto), because licence sales depend on them.
 *
 * What this module does: registers each gateway with core's registry (`server/payments/registry.mjs`), and filters the list the
 * shops read (`rwp_payment_gateways`) down to the ones the site owner chose on Payment methods (`CHOICE_OPTION`, a public list of
 * ids). A chosen gateway still starts OFF in every shop: the owner switches it on and saves its credentials there, sealed.
 *
 * What it never does: decide an amount, mark an order paid, or keep a credential. Each shop reads the price from its own database,
 * and its SQL re-checks the amount and currency a gateway reports, once. Every gateway verifies its own callbacks.
 *
 * There are no routes: the choice is an option the admin screen writes with the administrator's own session.
 */
import { paypalGateway } from './gateways/paypal.mjs';
import { mollieGateway } from './gateways/mollie.mjs';
import { gocardlessGateway } from './gateways/gocardless.mjs';
import { CHOICE_OPTION, chosenGatewayIds } from './lib/catalog.mjs';

export const PAYMENTS_PLUS_GATEWAYS = Object.freeze([paypalGateway, mollieGateway, gocardlessGateway]);
const OWN_IDS = new Set(PAYMENTS_PLUS_GATEWAYS.map((gateway) => gateway.id));

/** The shops' list, without this plugin's gateways the owner did not choose. Other plugins' gateways pass untouched. */
export const keepChosen = (gateways, chosen) => {
  const allowed = new Set(chosen);
  return (Array.isArray(gateways) ? gateways : []).filter((gateway) => !OWN_IDS.has(gateway?.id) || allowed.has(gateway.id));
};

export default {
  id: 'rwp-payments-plus',
  routes: {},

  /**
   * Works with any core that has the payment-gateway registry, whichever release it is. A core from before 20261126 still has
   * PayPal built in and refuses the id: PayPal then stays core's own, and Mollie and GoCardless are registered anyway. A core
   * without readPublicOption cannot read the owner's choice: every method of this plugin is then offered (each still starts
   * switched off in every shop until it is set up there).
   */
  register({ registerPaymentGateway, addFilter, readPublicOption }) {
    for (const gateway of PAYMENTS_PLUS_GATEWAYS) {
      try {
        registerPaymentGateway(gateway);
      } catch (error) {
        console.warn(`[rwp-payments-plus] ${gateway.label} is not added: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    if (typeof readPublicOption !== 'function') return;
    addFilter('rwp_payment_gateways', async (gateways) => keepChosen(gateways, chosenGatewayIds(await readPublicOption(CHOICE_OPTION))));
  },
};
