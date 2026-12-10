import { describe, expect, it } from 'vitest';
import {
  DAYS_PER_MONTH,
  LOW_CASH,
  MONTHLY_SALARY,
  RENT_PER_MONTH,
  SALARY_PER_GAME_HOUR,
  chargeRent,
  createLedger,
  earnSalary,
  isFirstOfMonth,
  moneyStressDelta,
  payFor,
  rentDue,
  securityFrom,
} from '../sim/money.ts';

describe('ledger', () => {
  it('starts with cash, a debt and a security need below full', () => {
    const ledger = createLedger();
    expect(ledger.cash).toBeGreaterThan(0);
    expect(ledger.debt).toBeGreaterThan(0);
    expect(securityFrom(ledger)).toBeGreaterThan(0);
    expect(securityFrom(ledger)).toBeLessThanOrEqual(100);
  });

  it('credits salary and moves the security need up', () => {
    const ledger = createLedger();
    const before = securityFrom(ledger);
    const event = earnSalary(ledger, 60);
    expect(event.kind).toBe('salary');
    expect(event.amount).toBeCloseTo(SALARY_PER_GAME_HOUR);
    expect(ledger.cash).toBeGreaterThan(0);
    expect(securityFrom(ledger)).toBeGreaterThanOrEqual(before);
  });

  it('pays a grocery bill from cash and never goes below zero', () => {
    const ledger = createLedger();
    payFor(ledger, 'groceries', ledger.cash + 50);
    expect(ledger.cash).toBe(0);
    expect(ledger.debt).toBeGreaterThan(0); // the shortfall became debt
  });

  it('charges rent exactly once on the 1st of the month', () => {
    const ledger = createLedger();
    const cashBefore = ledger.cash;
    const first = chargeRent(ledger, { dayOfYear: 1 });
    expect(first?.kind).toBe('rent');
    expect(first?.amount).toBe(-RENT_PER_MONTH);
    expect(ledger.cash).toBe(cashBefore - RENT_PER_MONTH);
    // A second tick on the same day charges nothing.
    expect(chargeRent(ledger, { dayOfYear: 1 })).toBeNull();
    // And a mid-month day charges nothing either.
    expect(chargeRent(ledger, { dayOfYear: 2 })).toBeNull();
  });

  it('charges rent again on the next month and rolls unpaid rent into debt', () => {
    const ledger = createLedger();
    chargeRent(ledger, { dayOfYear: 1 });
    // Drain the wallet so rent cannot be paid, then roll to next month.
    ledger.cash = 10;
    const event = chargeRent(ledger, { dayOfYear: 1 + DAYS_PER_MONTH });
    expect(event?.kind).toBe('rent');
    expect(ledger.cash).toBe(0);
    expect(ledger.debt).toBeGreaterThan(0);
  });

  it('knows the first of the month on a fixed 28-day calendar', () => {
    expect(isFirstOfMonth(1)).toBe(true);
    expect(isFirstOfMonth(1 + DAYS_PER_MONTH)).toBe(true);
    expect(isFirstOfMonth(2)).toBe(false);
    expect(rentDue({ dayOfYear: 1 })).toBe(true);
    expect(rentDue({ dayOfYear: 5 })).toBe(false);
  });

  it('raises stress while broke and lowers it while comfortable', () => {
    const broke = createLedger();
    broke.cash = LOW_CASH / 2;
    const rich = createLedger();
    rich.cash = LOW_CASH * 5;
    expect(moneyStressDelta(broke, 1)).toBeGreaterThan(0);
    expect(moneyStressDelta(rich, 1)).toBeLessThanOrEqual(0);
  });

  it('rejects a bad payment', () => {
    const ledger = createLedger();
    expect(() => payFor(ledger, 'groceries', Number.NaN)).toThrow();
    expect(() => payFor(ledger, 'groceries', 0)).toThrow();
  });

  it('pays a month of salary and covers the rent over a month of work', () => {
    const ledger = createLedger();
    // 20 paid workdays × 8 h each = the monthly salary.
    earnSalary(ledger, 20 * 8 * 60);
    expect(ledger.cash).toBeGreaterThan(MONTHLY_SALARY * 0.9);
    chargeRent(ledger, { dayOfYear: DAYS_PER_MONTH + 1 });
    expect(ledger.cash).toBeGreaterThan(0); // salary covers rent
  });
});
