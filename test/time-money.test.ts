import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { formatMoney, parseMoney, toMoneyInput } from '../src/domain/money.ts';
import { formatDateTime, parseLocalDateTime, toIso, toLocalInput } from '../src/domain/time.ts';

describe('dinheiro', () => {
  test('interpreta os formatos aceitos em centavos', () => {
    for (const [text, cents] of [
      ['100', 10000],
      ['100,00', 10000],
      ['100.00', 10000],
      [' 0,5 ', 50],
      ['19.99', 1999],
      ['0', 0],
    ] as const) {
      assert.equal(parseMoney(text), cents, text);
    }
  });

  test('recusa os demais', () => {
    for (const text of ['', '-1', '+1', '1.234,56', '1,234', '10,', ',50', '1e3', 'abc', 'R$ 10', '10 00']) {
      assert.equal(parseMoney(text), null, text);
    }
  });

  test('formata para exibição e para o formulário', () => {
    assert.equal(formatMoney(5), 'R$ 0,05');
    assert.equal(formatMoney(10000), 'R$ 100,00');
    assert.equal(formatMoney(123456), 'R$ 1.234,56');
    assert.equal(formatMoney(123456789), 'R$ 1.234.567,89');
    assert.equal(toMoneyInput(123456), '1234,56');
  });
});

describe('horário de Brasília', () => {
  test('interpreta datetime-local em UTC−03:00 e volta', () => {
    const date = parseLocalDateTime('2030-12-31T22:15')!;
    assert.equal(date.toISOString(), '2031-01-01T01:15:00.000Z');
    assert.equal(toIso(date), '2030-12-31T22:15:00-03:00');
    assert.equal(toLocalInput(date), '2030-12-31T22:15');
    assert.equal(formatDateTime(date), '31/12/2030 22:15');
  });

  test('recusa formato e datas inexistentes', () => {
    for (const text of [
      '',
      '2030-01-01',
      '2030-01-01 10:00',
      '2030-01-01T10:00:00',
      '2030-02-29T10:00',
      '2030-13-01T10:00',
      '2030-01-01T24:00',
      '2030-01-01T10:60',
      '20300-01-01T10:00',
    ]) {
      assert.equal(parseLocalDateTime(text), null, text);
    }
  });
});
