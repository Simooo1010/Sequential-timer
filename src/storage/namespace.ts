/**
 * Local data namespaces (docs/SPEC.md section 5.4, "Local data, backup and
 * sync"). Guest data and each account's cached data are kept apart. Accounts
 * arrive in step 5; the namespace argument exists now so no data mixes later.
 */
export type Namespace = 'guest' | `account:${string}`;

export const GUEST: Namespace = 'guest';

const ACCOUNT_ID = /^[A-Za-z0-9_-]{1,128}$/;

export function accountNamespace(accountId: string): Namespace {
  if (!ACCOUNT_ID.test(accountId)) throw new Error('Invalid account ID for a namespace');
  return `account:${accountId}`;
}

export function isNamespace(value: unknown): value is Namespace {
  if (value === GUEST) return true;
  return typeof value === 'string' && value.startsWith('account:') && ACCOUNT_ID.test(value.slice('account:'.length));
}
