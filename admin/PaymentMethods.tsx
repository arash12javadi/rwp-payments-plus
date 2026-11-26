import { useEffect, useState } from 'react';
import { describeDbError, getOption, updateOption } from '../../../src/lib/db';
import {
  CHOICE_OPTION, PAYMENTS_PLUS_CATALOG, STRIPE_METHODS, STRIPE_METHODS_URL, STRIPE_WEBHOOK_EVENTS, chosenGatewayIds,
} from '../lib/catalog.mjs';
import styles from './paymentMethods.module.css';

/** Where each shop saves the credentials of a chosen method. Only shops that are installed show these screens. */
const WHERE = [
  { shop: 'Shop (rwp-shop)', steps: 'Settings → Integrations → "Shop payments" card for the credentials, then Shop → Settings → Payments to switch the method on for checkout.', href: '/admin?section=settings&tab=integrations' },
  { shop: 'Developers (rwp-developers)', steps: 'Developers → Payments & key: switch the method on and save its credentials.', href: '/admin?section=rwp-developers&tab=payments' },
  { shop: 'Marketplace (react-wp.com only)', steps: 'Marketplace → Repository & settings: switch the method on and save its credentials. Plugin gateways sell lifetime licences only.', href: '/admin?section=rwp-plugin-marketplace&tab=settings' },
];

/**
 * Payment methods: which of this plugin's gateways the site offers. The choice is a list of ids in the public `options` table
 * (nothing secret), read by the server on every checkout. A chosen method still starts switched off in every shop.
 */
export default function PaymentMethods() {
  const [saved, setSaved] = useState<string[] | null>(null);
  const [chosen, setChosen] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [firstVisit, setFirstVisit] = useState(false);

  useEffect(() => {
    let active = true;
    getOption<unknown>(CHOICE_OPTION, null)
      .then((value) => {
        if (!active) return;
        const ids = chosenGatewayIds(value);
        setFirstVisit(!Array.isArray(value));
        setSaved(ids);
        setChosen(ids);
      })
      .catch((loadError: unknown) => {
        if (!active) return;
        setError(`The saved choice could not be read: ${describeDbError(loadError)}`);
        setSaved([]);
      });
    return () => { active = false; };
  }, []);

  const toggle = (id: string, on: boolean) => {
    setNotice('');
    setChosen((current) => (on ? [...new Set([...current, id])] : current.filter((entry) => entry !== id)));
  };

  const save = async () => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      // Saved in the catalogue's order, so the shops list them the same way every time.
      const next = PAYMENTS_PLUS_CATALOG.map((entry) => entry.id).filter((id) => chosen.includes(id));
      if (!(await updateOption(CHOICE_OPTION, next))) throw new Error('the database did not accept the change');
      setSaved(next);
      setChosen(next);
      setFirstVisit(false);
      setNotice(next.length
        ? 'Saved. The chosen methods now appear, switched off, in each shop’s payment settings (within about 15 seconds).'
        : 'Saved. No method from this plugin is offered now; Stripe and the shops’ own methods are not affected.');
    } catch (saveError) {
      setError(`Not saved: ${describeDbError(saveError)}. Only an administrator can change this.`);
    } finally {
      setBusy(false);
    }
  };

  const changed = saved !== null && (saved.length !== chosen.length || saved.some((id) => !chosen.includes(id)));

  return (
    <div className={styles.wrap}>
      <h1 className={styles.title}>Payment methods</h1>
      <p className={styles.subtitle}>
        Choose which extra payment methods this site can offer. A chosen method appears in every shop&rsquo;s payment settings,
        switched off, until you switch it on there and save its credentials. Buyers never see a method you have not finished
        setting up.
      </p>

      {error && <div className={styles.error} role="alert">{error}</div>}
      {notice && <div className={styles.notice} role="status">{notice}</div>}
      {firstVisit && !error && (
        <div className={styles.notice}>
          Nothing has been chosen yet, so only PayPal is offered (it was part of the shop before this plugin existed). Pick the
          methods you want and save.
        </div>
      )}

      {saved === null ? <p className={styles.muted} role="status">Reading the saved choice…</p> : (
        <section aria-labelledby="pp-choose">
          <h2 id="pp-choose" className={styles.sectionTitle}>Methods this plugin adds</h2>
          <ul className={styles.cards}>
            {PAYMENTS_PLUS_CATALOG.map((entry) => {
              const on = chosen.includes(entry.id);
              const inputId = `pp-${entry.id}`;
              return (
                <li key={entry.id} className={`${styles.card} ${on ? styles.cardOn : ''}`}>
                  <label className={styles.cardHead} htmlFor={inputId}>
                    <input id={inputId} type="checkbox" checked={on} disabled={busy} onChange={(event) => toggle(entry.id, event.target.checked)} />
                    <span className={styles.cardTitle}>{entry.label}</span>
                    <span className={on ? styles.badgeOn : styles.badge}>{on ? 'Offered' : 'Not offered'}</span>
                  </label>
                  <p className={styles.summary}>{entry.summary}</p>
                  <dl className={styles.facts}>
                    <dt>Buyers can pay with</dt><dd>{entry.methods.join(', ')}</dd>
                    <dt>Where</dt><dd>{entry.regions}</dd>
                    <dt>Currencies</dt><dd>{entry.currencies}</dd>
                    <dt>Payment confirmed</dt><dd>{entry.confirms}</dd>
                    <dt>Refunds from the shop</dt><dd>{entry.refunds ? 'Yes, through the provider' : 'No: refund in the provider’s dashboard, then record it by hand'}</dd>
                  </dl>
                  <details className={styles.details}>
                    <summary>How to set it up</summary>
                    <ol className={styles.steps}>
                      {entry.setup.map((step) => <li key={step}>{step}</li>)}
                    </ol>
                    <a href={entry.signup} target="_blank" rel="noreferrer noopener">Open {entry.label.split(' (')[0]} for developers ↗</a>
                  </details>
                </li>
              );
            })}
          </ul>
          <div className={styles.actions}>
            <button type="button" className={styles.button} onClick={() => void save()} disabled={busy || !changed}>
              {busy ? 'Saving…' : 'Save choice'}
            </button>
            {!changed && !busy && <span className={styles.muted}>No unsaved changes.</span>}
          </div>
        </section>
      )}

      <section className={styles.panel} aria-labelledby="pp-where">
        <h2 id="pp-where" className={styles.sectionTitle}>Then switch them on in each shop</h2>
        <ul className={styles.where}>
          {WHERE.map((entry) => (
            <li key={entry.shop}><strong>{entry.shop}</strong>: {entry.steps} <a href={entry.href}>Open</a></li>
          ))}
        </ul>
        <p className={styles.muted}>
          Credentials are sealed on the server (<code>RWP_SECRET_BOX_KEY</code>) and never shown again. Each shop also shows the
          callback address to give the provider.
        </p>
      </section>

      <section className={styles.panel} aria-labelledby="pp-stripe">
        <h2 id="pp-stripe" className={styles.sectionTitle}>Already included through Stripe</h2>
        <p className={styles.muted}>
          These need no plugin. Switch them on in the Stripe dashboard; Stripe&rsquo;s checkout page shows each one when the
          buyer&rsquo;s device, country and the order&rsquo;s currency allow it.
        </p>
        <ul className={styles.stripeList}>
          {STRIPE_METHODS.map((method) => <li key={method.name}><strong>{method.name}</strong>: {method.note}</li>)}
        </ul>
        <p className={styles.muted}>
          Some of them (SEPA Direct Debit, bank debits) settle a few days later. For those, the Stripe webhook must send
          {' '}{STRIPE_WEBHOOK_EVENTS.map((name, index) => <span key={name}>{index ? ', ' : ''}<code>{name}</code></span>)}.
        </p>
        <a className={styles.linkButton} href={STRIPE_METHODS_URL} target="_blank" rel="noreferrer noopener">Open Stripe payment methods ↗</a>
      </section>
    </div>
  );
}
