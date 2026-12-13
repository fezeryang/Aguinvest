import test from 'node:test';
import assert from 'node:assert/strict';
import { getAShareSessionState, isAShareTradingDay } from './calendar.ts';

test('isAShareTradingDay detects weekdays, weekends, and 2026 holidays', () => {
  assert.equal(isAShareTradingDay('2026-12-07'), true); // Monday
  assert.equal(isAShareTradingDay('2026-12-06'), false); // Sunday
  assert.equal(isAShareTradingDay('2026-10-01'), false); // National Day
});

test('getAShareSessionState resolves Asia/Shanghai intraday phases accurately', () => {
  const morning = getAShareSessionState(new Date('2026-12-07T10:15:00+08:00'));
  assert.equal(morning.phase, 'MORNING_CONTINUOUS');
  assert.equal(morning.isTradingDay, true);

  const lunch = getAShareSessionState(new Date('2026-12-07T12:15:00+08:00'));
  assert.equal(lunch.phase, 'LUNCH_BREAK');

  const closeAuction = getAShareSessionState(new Date('2026-12-07T14:58:00+08:00'));
  assert.equal(closeAuction.phase, 'CLOSE_CALL_AUCTION');

  const postClose = getAShareSessionState(new Date('2026-12-07T15:30:00+08:00'));
  assert.equal(postClose.phase, 'POST_CLOSE');

  const weekend = getAShareSessionState(new Date('2026-12-06T10:30:00+08:00'));
  assert.equal(weekend.phase, 'CLOSED_NON_TRADING_DAY');
});

test('calendarOverride takes precedence over static weekday/holiday baseline', () => {
  assert.equal(isAShareTradingDay('2026-12-07', { isOpen: false }), false);
  const closedOverride = getAShareSessionState(new Date('2026-12-07T10:15:00+08:00'), {
    isOpen: false,
  });
  assert.equal(closedOverride.isTradingDay, false);
  assert.equal(closedOverride.phase, 'CLOSED_NON_TRADING_DAY');
});
