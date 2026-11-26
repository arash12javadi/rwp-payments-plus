-- rwp-payments-plus: this plugin owns no tables. "Wipe data" removes the site owner's choice of payment methods.
--
-- Run by POST /api/plugins/uninstall when the administrator chooses "wipe data". Safe to re-run.
-- Credentials stay in each shop's own payment settings; orders keep their payment method.

delete from public.options where option_name = 'rwp_payments_plus_gateways';
