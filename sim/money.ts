// Money and bills for the running life (instruction.md step 4.5).
//
// One real currency (`Ledger.cash` and `Ledger.debt`) drives everything:
//  - salary is credited as weekday work is done,
//  - groceries are paid at the shop,
//  - rent is charged on the 1st of each month, unpaid rent becoming debt,
//  - `Needs.money` is the 0..100 "financial security" view of the ledger, so
//    the brain and the HUD keep their existing scale.
//
// Plain arithmetic with rollover guards, so it runs the same headless, in the
// worker and in the tests. No DOM, no Three.js.

import type { ClockState } from './clock.ts';

export const CURRENCY = '¤';

/** Monthly take-home pay, earned across the paid weekday window. */
export const MONTHLY_SALARY = 1800;
/** Paid hours in a month. The routine actually works about 2 paid hours a
 * workday (it wakes around 14:00), so 20 workdays ≈ 40 paid hours. */
export const PAID_HOURS_PER_MONTH = 40;
/** Money earned per paid game hour worked. */
export const SALARY_PER_GAME_HOUR = MONTHLY_SALARY / PAID_HOURS_PER_MONTH;
/** Days in a fixed-28-day month. */
export const DAYS_PER_MONTH = 28;
/** Rent charged on the 1st of each month: a third of the monthly salary. */
export const RENT_PER_MONTH = 600;
/** Starting cash and starting debt. Cash covers the first rent and leaves a
 * little over, so the game opens mid-month rather than at zero. */
export const START_CASH = 900;
export const START_DEBT = 900;
/** Below this much cash the character starts worrying. */
export const LOW_CASH = 80;
/** Extra stress per game hour while broke (scales with how broke). */
export const BROKE_STRESS_PER_HOUR = 1.5;
/** Stress relief per game hour while comfortable. */
export const COMFORT_STRESS_RELIEF_PER_HOUR = 0.05;
/** Cash at which the security need reads 100. */
export const CASH_FOR_FULL_SECURITY = 600;
/** Debt that costs one point of security. */
export const DEBT_PER_SECURITY_POINT = 90;
/** A return air ticket, paid when the character reaches the gate (step 10.3). */
export const TICKET_COST = 120;

export interface Ledger {
  cash: number;
  debt: number;
  /** Day-of-year rent was last charged, so it is charged once per month. */
  rentDay?: number;
}

export function createLedger(): Ledger {
  return { cash: START_CASH, debt: START_DEBT };
}

/** Security 0..100 from the ledger: cash fills it, debt eats into it. */
export function securityFrom(ledger: Ledger): number {
  const raw =
    (ledger.cash / CASH_FOR_FULL_SECURITY) * 100 -
    ledger.debt / DEBT_PER_SECURITY_POINT;
  return Math.max(0, Math.min(100, Math.round(raw)));
}

/** Is this the first day of a calendar month? Months are a fixed 28 days. */
export function isFirstOfMonth(dayOfYear: number): boolean {
  return (dayOfYear - 1) % DAYS_PER_MONTH === 0;
}

/** Rent is due on the 1st of each month. */
export function rentDue(clock: Pick<ClockState, 'dayOfYear'>): boolean {
  return isFirstOfMonth(clock.dayOfYear);
}

export type LedgerEventKind = 'salary' | 'groceries' | 'rent' | 'ticket' | 'bills';

export interface LedgerEvent {
  kind: LedgerEventKind;
  /** Positive = money in, negative = money out. */
  amount: number;
  label: string;
}

/** Salary for `gameMinutes` of paid work; 0 for bad durations. */
export function salaryForWork(gameMinutes: number): number {
  if (!Number.isFinite(gameMinutes) || gameMinutes <= 0) return 0;
  return (SALARY_PER_GAME_HOUR * gameMinutes) / 60;
}

/** Salary credited for a stretch of work. */
export function earnSalary(ledger: Ledger, gameMinutes: number): LedgerEvent {
  const amount = salaryForWork(gameMinutes);
  ledger.cash += amount;
  return { kind: 'salary', amount, label: 'salary' };
}

/**
 * Pay for a purchase. Cash covers what it can; the rest becomes debt rather
 * than negative cash, so the ledger never runs below zero.
 */
export function payFor(
  ledger: Ledger,
  kind: Exclude<LedgerEventKind, 'salary'>,
  amount: number,
): LedgerEvent {
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error(`invalid payment: ${amount}`);
  }
  ledger.cash -= amount;
  if (ledger.cash < 0) {
    ledger.debt += -ledger.cash;
    ledger.cash = 0;
  }
  return { kind, amount: -amount, label: kind };
}

/**
 * Pay down the debt with whatever cash is spare (the bank/post office errand,
 * step 10.4). Returns null when there is nothing to pay, so a pointless visit
 * charges nothing.
 */
export function payDebt(ledger: Ledger): LedgerEvent | null {
  const amount = Math.min(ledger.cash, ledger.debt);
  if (amount <= 0) return null;
  ledger.cash -= amount;
  ledger.debt -= amount;
  return { kind: 'bills', amount: -amount, label: 'bills' };
}

/**
 * Charge the rent once on the 1st of the month. Returns the event when charged
 * this tick, or null when it is not due or was already charged today.
 */
export function chargeRent(
  ledger: Ledger,
  clock: Pick<ClockState, 'dayOfYear'>,
): LedgerEvent | null {
  if (!rentDue(clock)) return null;
  if (ledger.rentDay === clock.dayOfYear) return null;
  ledger.rentDay = clock.dayOfYear;
  return payFor(ledger, 'rent', RENT_PER_MONTH);
}

/** Stress change for this stretch of time, from being broke or comfortable. */
export function moneyStressDelta(ledger: Ledger, gameHours: number): number {
  if (ledger.cash < LOW_CASH) {
    const shortfall = Math.min(1, (LOW_CASH - ledger.cash) / LOW_CASH);
    return BROKE_STRESS_PER_HOUR * (1 + shortfall) * gameHours;
  }
  return -COMFORT_STRESS_RELIEF_PER_HOUR * gameHours;
}
