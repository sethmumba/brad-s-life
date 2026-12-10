import { describe, expect, it } from 'vitest';
import {
  ALWAYS_OPEN,
  LocationRegistry,
  assertOpeningHours,
  dailyHours,
  isOpen,
  minutesIntoWeek,
  weekdayHours,
} from '../sim/location.ts';
import type { ClockTime, DayHours, Location, OpeningHours } from '../sim/location.ts';
import { SmartObjectRegistry } from '../sim/smart-objects.ts';

function at(weekday: number, hour: number, minute = 0): ClockTime {
  return { weekday, hour, minute };
}

function week(...days: (DayHours | null)[]): OpeningHours {
  return { week: days };
}

function location(overrides: Partial<Location> = {}): Location {
  return {
    id: 'shop_main',
    name: 'Main Street Shop',
    type: 'shop',
    openingHours: dailyHours([540, 1020]), // 09:00–17:00
    roles: [],
    entrances: [{ id: 'front', x: 0, z: 0, nodeId: '0,0' }],
    smartObjectIds: [],
    ...overrides,
  };
}

describe('opening hours', () => {
  it('is open inside the window and closed outside it', () => {
    expect(isOpen(ALWAYS_OPEN, at(0, 0))).toBe(true);
    const hours = dailyHours([540, 1020]);
    expect(isOpen(hours, at(2, 8, 59))).toBe(false);
    expect(isOpen(hours, at(2, 9, 0))).toBe(true);
    expect(isOpen(hours, at(2, 16, 59))).toBe(true);
    expect(isOpen(hours, at(2, 17, 0))).toBe(false); // close is exclusive
  });

  it('handles a window that runs past midnight', () => {
    const bar = dailyHours([1080, 1560]); // 18:00–02:00
    expect(isOpen(bar, at(3, 23))).toBe(true);
    expect(isOpen(bar, at(4, 0, 30))).toBe(true); // next calendar day, same window
    expect(isOpen(bar, at(4, 3))).toBe(false);
  });

  it('handles a Saturday-night window spilling into Sunday', () => {
    const hours = week(null, null, null, null, null, [1200, 1620], null); // Sat 20:00–03:00
    expect(isOpen(hours, at(5, 21))).toBe(true);
    expect(isOpen(hours, at(6, 2))).toBe(true);
    expect(isOpen(hours, at(6, 4))).toBe(false);
  });

  it('handles the Sunday-night window wrapping into the next week', () => {
    const hours = week(null, null, null, null, null, null, [1320, 1560]); // Sun 22:00–02:00
    expect(isOpen(hours, at(6, 23))).toBe(true);
    expect(isOpen(hours, at(0, 1))).toBe(true); // Monday 01:00 belongs to Sunday's window
  });

  it('is closed at weekends for a weekday-only location', () => {
    const office = weekdayHours([540, 1020]);
    expect(isOpen(office, at(4, 12))).toBe(true); // Friday
    expect(isOpen(office, at(5, 12))).toBe(false); // Saturday
    expect(isOpen(office, at(6, 12))).toBe(false); // Sunday
  });

  it('is closed all day when the window is null', () => {
    expect(isOpen(week(null, null, null, null, null, null, null), at(0, 12))).toBe(
      false,
    );
  });

  it('maps weekday to minutes into the week (Monday 00:00 = 0)', () => {
    expect(minutesIntoWeek(at(0, 0))).toBe(0);
    expect(minutesIntoWeek(at(6, 23, 59))).toBe(7 * 24 * 60 - 1);
  });

  it('rejects malformed opening hours', () => {
    expect(() =>
      assertOpeningHours({ week: dailyHours([540, 1020]).week.slice(0, 6) }),
    ).toThrow(/7 weekdays/);
    expect(() => assertOpeningHours(dailyHours([-1, 600]))).toThrow(/opening/);
    expect(() => assertOpeningHours(dailyHours([600, 1440]))).not.toThrow();
    expect(() => assertOpeningHours(dailyHours([600, 600]))).toThrow(/closing/);
    expect(() => assertOpeningHours(dailyHours([600, 3000]))).toThrow(/closing/);
  });
});

describe('location registry', () => {
  it('adds and reads locations', () => {
    const registry = new LocationRegistry();
    registry.add(location());
    expect(registry.get('shop_main')?.type).toBe('shop');
    expect(registry.require('shop_main').name).toBe('Main Street Shop');
    expect(registry.all()).toHaveLength(1);
  });

  it('rejects duplicates, bad entrances and unknown ids', () => {
    const registry = new LocationRegistry();
    registry.add(location());
    expect(() => registry.add(location())).toThrow(/duplicate/);
    expect(() => registry.add(location({ id: 'x', entrances: [] }))).not.toThrow();
    expect(() =>
      registry.add(
        location({ id: 'y', entrances: [{ id: 'a', x: 0, z: 0, nodeId: '' }] }),
      ),
    ).toThrow(/no graph node/);
    expect(() =>
      registry.add(
        location({
          id: 'z',
          entrances: [
            { id: 'a', x: 0, z: 0, nodeId: 'n' },
            { id: 'a', x: 1, z: 0, nodeId: 'n' },
          ],
        }),
      ),
    ).toThrow(/duplicate entrance/);
    expect(() => registry.require('nope')).toThrow(/unknown location/);
  });

  it('answers isOpen by id and finds locations by role', () => {
    const registry = new LocationRegistry();
    registry.add(location({ roles: ['clerk'] }));
    registry.add(location({ id: 'clinic', roles: ['doctor'] }));
    expect(registry.isOpen('shop_main', at(1, 12))).toBe(true);
    expect(registry.isOpen('shop_main', at(1, 20))).toBe(false);
    expect(registry.byRole('doctor').map((l) => l.id)).toEqual(['clinic']);
  });

  it('lists the smart objects that belong to a location', () => {
    const locations = new LocationRegistry();
    locations.add(location({ smartObjectIds: ['shelf'] }));
    const objects = new SmartObjectRegistry();
    objects.add({
      id: 'shelf',
      type: 'shelf',
      location: 'shop_main',
      position: { x: 0, z: 0 },
      offers: ['buy'],
      useTime: 10,
      effects: {},
      capacity: 2,
    });
    objects.add({
      id: 'fridge_home',
      type: 'fridge',
      location: 'home_alex',
      position: { x: 0, z: 0 },
      offers: ['eat'],
      useTime: 10,
      effects: {},
      capacity: 1,
    });
    expect(locations.objectsAt('shop_main', objects).map((o) => o.id)).toEqual([
      'shelf',
    ]);
  });

  it('copies the week so a caller cannot mutate registry state', () => {
    const registry = new LocationRegistry();
    const hours = dailyHours([540, 1020]);
    registry.add(location({ openingHours: hours }));
    (hours.week[0] as [number, number])[0] = 0;
    expect(registry.isOpen('shop_main', at(0, 8))).toBe(false);
  });
});
