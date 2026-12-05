import { expect, test } from 'bun:test';
import { DEFAULT_LANGUAGE, LANGUAGES, dictionaries } from '../src/i18n.mjs';

test('every language has exactly the keys of the default language', () => {
  const tables = dictionaries();
  const base = Object.keys(tables[DEFAULT_LANGUAGE]).sort();

  for (const { code } of LANGUAGES) {
    expect(tables[code]).toBeDefined();
    expect(Object.keys(tables[code]).sort()).toEqual(base);
  }
});
