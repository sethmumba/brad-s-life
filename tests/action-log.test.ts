// The bounded action log (instruction.md step 13.1, long-run stability).
//
// The log is read by the life log, the memory watcher and the relationship
// book, all of which only care about the NEWEST records. It is bounded so a
// long game does not grow the sim's memory or the state posted to the client
// every tick — but trimming must not make a consumer replay old records or
// miss new ones.

import { describe, expect, it } from 'vitest';
import { ActionLog, MAX_HISTORY } from '../sim/action-log.ts';

function record(at: string): { at: string; kind: 'eat'; targetId?: string } {
  return { at, kind: 'eat' };
}

describe('the action log', () => {
  it('keeps every record until it is full', () => {
    const log = new ActionLog(10);
    for (let i = 0; i < 10; i += 1) log.push(record(`0${i}`));
    expect(log.size).toBe(10);
    expect(log.count).toBe(10);
    expect(log.oldestIndex).toBe(0);
    expect(log.all().map((r) => r.at)).toEqual([
      '00', '01', '02', '03', '04', '05', '06', '07', '08', '09',
    ]);
  });

  it('keeps only the newest records once it is full', () => {
    const log = new ActionLog(3);
    for (let i = 0; i < 10; i += 1) log.push(record(`0${i}`));
    expect(log.size).toBe(3);
    expect(log.count).toBe(10);
    // The oldest two fell off, so the base moved on by two.
    expect(log.oldestIndex).toBe(7);
    expect(log.all().map((r) => r.at)).toEqual(['07', '08', '09']);
  });

  it('hands a consumer exactly the records it has not seen', () => {
    const log = new ActionLog(5);
    for (let i = 0; i < 3; i += 1) log.push(record(`0${i}`));
    const first = log.since(0);
    expect(first.records.map((r) => r.at)).toEqual(['00', '01', '02']);
    expect(first.from).toBe(0);
    // Asking again gives nothing: the consumer has seen them all.
    expect(log.since(first.from + first.records.length).records).toEqual([]);
  });

  it('does not replay a trimmed record to a consumer that fell behind', () => {
    const log = new ActionLog(3);
    for (let i = 0; i < 8; i += 1) log.push(record(`0${i}`));
    // The consumer has read up to index 5; the log now holds 5, 6, 7.
    const next = log.since(5);
    expect(next.records.map((r) => r.at)).toEqual(['05', '06', '07']);
    expect(next.from).toBe(5);
  });

  it('starts a consumer that fell out of the window at the oldest record', () => {
    const log = new ActionLog(3);
    for (let i = 0; i < 8; i += 1) log.push(record(`0${i}`));
    // The consumer has read up to index 1, but those records are long gone.
    const next = log.since(1);
    expect(next.from).toBe(5);
    expect(next.records.map((r) => r.at)).toEqual(['05', '06', '07']);
  });

  it('gives a consumer that is ahead of the log nothing', () => {
    const log = new ActionLog(3);
    log.push(record('00'));
    expect(log.since(99).records).toEqual([]);
  });

  it('restores the absolute counters with the records (a save load)', () => {
    const log = new ActionLog(3);
    for (let i = 0; i < 8; i += 1) log.push(record(`0${i}`));
    const restored = new ActionLog(3);
    restored.reset(
      log.all().map((r) => ({ ...r })),
      log.oldestIndex,
      log.count,
    );
    expect(restored.oldestIndex).toBe(5);
    expect(restored.count).toBe(8);
    // The restored log carries on from where the original was.
    restored.push(record('08'));
    expect(restored.all().map((r) => r.at)).toEqual(['06', '07', '08']);
    expect(restored.count).toBe(9);
    expect(restored.oldestIndex).toBe(6);
  });

  it('refuses counters that do not make sense', () => {
    const log = new ActionLog(3);
    expect(() => log.reset([], -1, 0)).toThrow(/whole number/);
    expect(() => log.reset([], 2, 1)).toThrow(/at least the base/);
    expect(() => new ActionLog(0)).toThrow(/positive integer/);
  });

  it('keeps only the newest records when a save carries more than the window', () => {
    // The save validator allows up to 5000 records; the window is 1000.
    const log = new ActionLog(3);
    const records = Array.from({ length: 10 }, (_, i) => record(`0${i}`));
    // The save's base says the log's whole life had 10 records.
    log.reset(records, 0, 10);
    expect(log.size).toBe(3);
    expect(log.all().map((r) => r.at)).toEqual(['07', '08', '09']);
    // The base moved on by the seven records that fell off, so a consumer
    // counting in absolute terms knows the older ones are gone.
    expect(log.oldestIndex).toBe(7);
    expect(log.count).toBe(10);
    expect(log.since(7).records.map((r) => r.at)).toEqual(['07', '08', '09']);
  });

  it('has a limit that keeps a save well under the byte cap', () => {
    // 1000 records is about fifty days of context, and a save of them is
    // around 54 KB of the 128 KB the server allows.
    expect(MAX_HISTORY).toBe(1000);
  });
});
