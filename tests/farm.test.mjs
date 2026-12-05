import { describe, expect, test } from 'bun:test';
import { MAX_TARGET_MINUTES, MIN_TARGET_MINUTES, parseTargetMinutes } from '../src/farm.mjs';

describe('parseTargetMinutes', () => {
  test('accepts unlimited and the documented range', () => {
    expect(parseTargetMinutes(0)).toBe(0);
    expect(parseTargetMinutes(MIN_TARGET_MINUTES)).toBe(MIN_TARGET_MINUTES);
    expect(parseTargetMinutes(MAX_TARGET_MINUTES)).toBe(MAX_TARGET_MINUTES);
    expect(parseTargetMinutes('60')).toBe(60);
    expect(parseTargetMinutes(60.4)).toBe(60);
    expect(parseTargetMinutes(undefined)).toBe(60);
  });

  test('rejects non-finite and out-of-range values', () => {
    for (const value of ['abc', NaN, Infinity, -1, 1, MIN_TARGET_MINUTES - 1, MAX_TARGET_MINUTES + 1]) {
      expect(() => parseTargetMinutes(value)).toThrow();
    }
  });

  test('throws a translatable badTarget error', () => {
    try {
      parseTargetMinutes('abc');
      throw new Error('should have thrown');
    } catch (err) {
      expect(err.code).toBe('badTarget');
      expect(err.vars).toEqual({ min: MIN_TARGET_MINUTES, max: MAX_TARGET_MINUTES });
    }
  });
});
