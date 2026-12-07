import { describe, expect, test } from 'bun:test';
import { widgetKeyAction, grabbableKeyAction, isDirectTarget } from '../renderer/interactions.mjs';

describe('widgetKeyAction', () => {
  test('ArrowLeft moves left by step', () => {
    const r = widgetKeyAction('ArrowLeft', false, 10, 20);
    expect(r.moved).toBe(true);
    expect(r.newX).toBe(0);
    expect(r.newY).toBe(20);
    expect(r.reset).toBe(false);
  });

  test('ArrowRight moves right by step', () => {
    const r = widgetKeyAction('ArrowRight', false, 10, 20);
    expect(r.moved).toBe(true);
    expect(r.newX).toBe(20);
    expect(r.newY).toBe(20);
  });

  test('ArrowUp moves up by step', () => {
    const r = widgetKeyAction('ArrowUp', false, 10, 20);
    expect(r.moved).toBe(true);
    expect(r.newX).toBe(10);
    expect(r.newY).toBe(10);
  });

  test('ArrowDown moves down by step', () => {
    const r = widgetKeyAction('ArrowDown', false, 10, 20);
    expect(r.moved).toBe(true);
    expect(r.newX).toBe(10);
    expect(r.newY).toBe(30);
  });

  test('Shift increases step size', () => {
    const r = widgetKeyAction('ArrowRight', true, 0, 0, 10, 50);
    expect(r.newX).toBe(50);
  });

  test('Escape resets to origin', () => {
    const r = widgetKeyAction('Escape', false, 100, 200);
    expect(r.moved).toBe(true);
    expect(r.newX).toBe(0);
    expect(r.newY).toBe(0);
    expect(r.reset).toBe(true);
  });

  test('unknown key returns moved=false', () => {
    const r = widgetKeyAction('a', false, 5, 5);
    expect(r.moved).toBe(false);
    expect(r.newX).toBe(5);
    expect(r.newY).toBe(5);
  });
});

describe('grabbableKeyAction', () => {
  test('ArrowLeft decreases ry', () => {
    const r = grabbableKeyAction('ArrowLeft', false, 0, 10, 30);
    expect(r.rotated).toBe(true);
    expect(r.newRx).toBe(0);
    expect(r.newRy).toBe(7);
    expect(r.reset).toBe(false);
  });

  test('ArrowRight increases ry', () => {
    const r = grabbableKeyAction('ArrowRight', false, 0, 10, 30);
    expect(r.rotated).toBe(true);
    expect(r.newRy).toBe(13);
  });

  test('ArrowUp decreases rx', () => {
    const r = grabbableKeyAction('ArrowUp', false, 10, 0, 30);
    expect(r.rotated).toBe(true);
    expect(r.newRx).toBe(7);
    expect(r.newRy).toBe(0);
  });

  test('ArrowDown increases rx', () => {
    const r = grabbableKeyAction('ArrowDown', false, 10, 0, 30);
    expect(r.rotated).toBe(true);
    expect(r.newRx).toBe(13);
  });

  test('clamps to maxRotate', () => {
    const r = grabbableKeyAction('ArrowRight', false, 0, 29, 30);
    expect(r.newRy).toBe(30);
  });

  test('clamps negative to -maxRotate', () => {
    const r = grabbableKeyAction('ArrowLeft', false, 0, -29, 30);
    expect(r.newRy).toBe(-30);
  });

  test('Shift increases step', () => {
    const r = grabbableKeyAction('ArrowRight', true, 0, 0, 30, 3, 10);
    expect(r.newRy).toBe(10);
  });

  test('Enter resets to 0', () => {
    const r = grabbableKeyAction('Enter', false, 15, 20, 30);
    expect(r.rotated).toBe(true);
    expect(r.newRx).toBe(0);
    expect(r.newRy).toBe(0);
    expect(r.reset).toBe(true);
  });

  test('Space resets to 0', () => {
    const r = grabbableKeyAction(' ', false, 15, 20, 30);
    expect(r.rotated).toBe(true);
    expect(r.newRx).toBe(0);
    expect(r.newRy).toBe(0);
    expect(r.reset).toBe(true);
  });

  test('unknown key returns rotated=false', () => {
    const r = grabbableKeyAction('x', false, 5, 5, 30);
    expect(r.rotated).toBe(false);
    expect(r.newRx).toBe(5);
    expect(r.newRy).toBe(5);
  });
});

describe('isDirectTarget', () => {
  test('returns true when target === element', () => {
    const el = { id: 'x' };
    expect(isDirectTarget(el, el)).toBe(true);
  });

  test('returns false when target !== element', () => {
    const a = { id: 'a' };
    const b = { id: 'b' };
    expect(isDirectTarget(a, b)).toBe(false);
  });
});