// ═══════════════════════════════════════════════════════════════
// STANDARD.Rent — Double-Entry Ledger Service
// P1 Fix: Every financial operation creates at least 2 balanced entries
// (debit + credit) for audit trail and reconciliation
// ═══════════════════════════════════════════════════════════════

import { db } from './db';
import { logger } from './logger';

export type AccountType =
  | 'wallet'        // User wallet
  | 'platform'     // Platform revenue
  | 'vendor'       // Vendor earnings (pending payout)
  | 'escrow'       // Escrow held
  | 'user'         // User's general account
  | 'bank'         // Bank/settlement account
  | 'insurance';    // Insurance pool

export type EntryType = 'debit' | 'credit';

export interface LedgerEntryData {
  accountId: string;
  entryType: EntryType;
  amount: number;
  balanceAfter: number;
  referenceId?: string;
  referenceType?: string;
  description?: string;
}

export interface CreateLedgerEntriesParams {
  transactionId?: string;
  entries: LedgerEntryData[];
}

/**
 * Create a balanced set of ledger entries.
 * Validates that total debits = total credits before writing.
 */
export async function createLedgerEntries(params: CreateLedgerEntriesParams): Promise<void> {
  const { transactionId, entries } = params;

  // Validate balance: sum of debits must equal sum of credits
  const totalDebits = entries
    .filter((e) => e.entryType === 'debit')
    .reduce((sum, e) => sum + e.amount, 0);
  const totalCredits = entries
    .filter((e) => e.entryType === 'credit')
    .reduce((sum, e) => sum + e.amount, 0);

  if (totalDebits !== totalCredits) {
    throw new Error(
      `Ledger imbalance: debits (${totalDebits}) ≠ credits (${totalCredits})`
    );
  }

  // Write all entries in a single transaction
  await db.$transaction(
    entries.map((entry) =>
      db.ledgerEntry.create({
        data: {
          transactionId: transactionId ?? null,
          accountId: entry.accountId,
          entryType: entry.entryType,
          amount: entry.amount,
          balanceAfter: entry.balanceAfter,
          referenceId: entry.referenceId ?? null,
          referenceType: entry.referenceType ?? null,
          description: entry.description ?? null,
        },
      })
    )
  );

  logger.info('Ledger', `Created ${entries.length} balanced entries (debit=${totalDebits}, credit=${totalCredits})`, {
    transactionId,
    referenceId: entries[0]?.referenceId,
  });
}

/**
 * Reconcile a user's wallet balance against ledger entries.
 * Returns { expected, actual, discrepancy } for audit.
 */
export async function reconcileWalletBalance(userId: string): Promise<{
  expected: number;
  actual: number;
  discrepancy: number;
  balanced: boolean;
}> {
  const user = await db.user.findUnique({
    where: { id: userId },
    select: { walletBalance: true },
  });

  const actual = user?.walletBalance ?? 0;

  // Sum all credits to wallet account, subtract all debits
  const entries = await db.ledgerEntry.findMany({
    where: { accountId: `wallet:${userId}` },
  });

  const totalCredits = entries
    .filter((e) => e.entryType === 'credit')
    .reduce((sum, e) => sum + e.amount, 0);
  const totalDebits = entries
    .filter((e) => e.entryType === 'debit')
    .reduce((sum, e) => sum + e.amount, 0);

  const expected = totalCredits - totalDebits;

  return {
    expected,
    actual,
    discrepancy: expected - actual,
    balanced: expected === actual,
  };
}
