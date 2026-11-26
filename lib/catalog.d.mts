export interface PaymentsPlusEntry {
  readonly id: string;
  readonly label: string;
  readonly summary: string;
  readonly methods: readonly string[];
  readonly regions: string;
  readonly currencies: string;
  readonly confirms: string;
  readonly refunds: boolean;
  readonly signup: string;
  readonly setup: readonly string[];
}

export interface StripeMethod {
  readonly name: string;
  readonly note: string;
}

export const CHOICE_OPTION: string;
export const PAYMENTS_PLUS_CATALOG: readonly PaymentsPlusEntry[];
export const PAYMENTS_PLUS_IDS: readonly string[];
export const DEFAULT_CHOICE: readonly string[];
export function chosenGatewayIds(value: unknown): string[];
export const STRIPE_METHODS: readonly StripeMethod[];
export const STRIPE_METHODS_URL: string;
export const STRIPE_WEBHOOK_EVENTS: readonly string[];
