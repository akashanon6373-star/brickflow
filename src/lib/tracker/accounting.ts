/**
 * The accounting engine. Pure functions over the ledger in `ProjectLedger`;
 * no I/O. All figures are Money (fixed-point bigint) — no floating point.
 *
 * Invariants this module enforces (see the spec's accounting section):
 *  - GROSS method: commission = eligible gross * pct.
 *  - NET method:    commission = max(0, gross - expenses) * pct.
 *  - Personal expenses and withdrawals are NEVER part of the commission base.
 *  - Withdrawals reduce the *available personal balance* only, never profit.
 *  - Actual commission received is tracked separately from the computed share.
 */
import {
  addMoney,
  maxMoney,
  mulPercent,
  subMoney,
  zeroMoney,
} from "./decimal";
import type { Money } from "./decimal";
import type {
  AccountingSummary,
  CommissionSettings,
  ProjectLedger,
} from "./types";

/** An empty ledger. Build your own when starting a real project. */
export function emptyLedger(): ProjectLedger {
  return {
    gross: zeroMoney(),
    expenses: zeroMoney(),
    customIncome: zeroMoney(),
    personalExpenses: zeroMoney(),
    withdrawals: zeroMoney(),
    actualCommissionReceived: zeroMoney(),
  };
}

/**
 * Compute the commission and available balance for a project.
 *
 * The `method` on the settings selects which of the two commission figures is
 * the "official" one; both are always returned so the UI can label them and
 * never mix estimated with realized.
 */
export function computeAccounting(
  ledger: ProjectLedger,
  settings: CommissionSettings,
): AccountingSummary {
  const commissionGross = mulPercent(ledger.gross, settings.commissionPercent);
  const netBase = maxMoney(zeroMoney(), subMoney(ledger.gross, ledger.expenses));
  const commissionNet = mulPercent(netBase, settings.commissionPercent);
  const commission = settings.method === "GROSS" ? commissionGross : commissionNet;

  // Available personal balance: earned commission + custom personal income,
  // minus personal expenses, minus withdrawals. (Deliberately NOT the project
  // profit and NOT the project expenses.)
  let available = commission;
  available = addMoney(available, ledger.customIncome);
  available = subMoney(available, ledger.personalExpenses);
  available = subMoney(available, ledger.withdrawals);

  const netProject = maxMoney(zeroMoney(), subMoney(ledger.gross, ledger.expenses));

  return { commissionGross, commissionNet, commission, availableBalance: available, netProject };
}

/**
 * Reconcile the *computed* commission against the *actual* commission the user
 * has received, returning the difference. Positive = still owed; negative =
 * over-received relative to the computed share.
 */
export function commissionDelta(
  ledger: ProjectLedger,
  settings: CommissionSettings,
): Money {
  const summary = computeAccounting(ledger, settings);
  return subMoney(summary.commission, ledger.actualCommissionReceived);
}

/**
 * Immutably add an amount to a ledger field. Returns a new ledger; the input
 * is never mutated.
 */
export function addLedgerMoney(
  ledger: ProjectLedger,
  field: keyof ProjectLedger,
  amount: Money,
): ProjectLedger {
  return { ...ledger, [field]: addMoney(ledger[field], amount) };
}
