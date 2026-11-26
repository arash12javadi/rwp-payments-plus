import { lazy, Suspense } from 'react';
import { defineRwpPlugin, type RwpAdminPageProps } from '../../src/lib/plugin-api';
import manifest from './manifest.json';

/**
 * RWP Payments Plus.
 *
 * Adds PayPal, Mollie and GoCardless Instant Bank Pay to every shop on the site, through core's payment-gateway registry (the
 * gateways themselves are in `server.mjs`). The one screen, Payment methods, is where the site owner chooses which of them this
 * site offers; each shop then switches a chosen method on and saves its credentials in its own payment settings.
 *
 * The screen is a lazy chunk, so a visitor to the public site downloads nothing from this plugin.
 */

const PaymentMethods = lazy(() => import('./admin/PaymentMethods'));

const loading = <div style={{ padding: 40, font: '500 15px system-ui', color: '#475569' }} role="status">Loading…</div>;

function AdminScreen(props: RwpAdminPageProps) {
  return <Suspense fallback={loading}><PaymentMethods {...props} /></Suspense>;
}

export const paymentsPlusCleanup = defineRwpPlugin(manifest, ({ admin }) => {
  const cleanups = [
    admin.registerPage({
      id: 'rwp-payments-plus',
      label: 'Payment methods',
      icon: '💳',
      // The choice decides what every shop on the site may offer, so it takes the site owner's capability.
      capability: 'manage_options',
      component: AdminScreen,
    }),
  ];
  return () => cleanups.forEach((cleanup) => cleanup());
});

if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    paymentsPlusCleanup();
  });
}
