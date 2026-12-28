import test from 'node:test';
import assert from 'node:assert/strict';
import { answer } from '../app/engine/profile.js';
import { movedRows, openTable } from '../app/engine/table.js';
import { difference, fully, inWords, whyNothing } from '../app/ui/difference.js';
import { change, edit } from './support/engine.mjs';

const TUTAR = 1;
const TARIH = 2;
const SEHIR = 3;
const invoices = () =>
  openTable({
    data: [
      ['Firma', 'Tutar', 'Tarih', 'Şehir'],
      ['Alfa', '12.500,00', '03.11.2025', 'Ankara'],
      ['Beta', '9.500 TL + KDV', '05.11.2025', 'Ankara'],
      ['Gama', '480,00', '23 Kasım', 'İzmir'],
      ['Delta', '12.000 TL (peşin)', '12.11.2025', 'İzmir'],
      ['Eta', '', '20.11.2025', 'Bursa'],
      ['Zeta', '7.250,00', '23.11.2025', 'Bursa'],
    ],
  });
const only = (value) => ({ filters: [{ column: SEHIR, op: 'in', values: [value] }] });

test('bir koşulun yerine başkası gelince giden ve dönen satırlar ayrı sayılır', async () => {
  const table = await invoices();
  const ankara = await change(table, only('Ankara'));
  assert.equal(fully(difference(table, ankara), 'will'), '4 satır çıkarılacak, 2 satır kalacak');
  // As many rows as before, but others.
  const izmir = await change(ankara, only('İzmir'));
  assert.deepEqual(movedRows(ankara, izmir), { gone: 2, back: 2, goneTotals: 0, backTotals: 0 });
  assert.equal(fully(difference(ankara, izmir), 'will'), '2 satır çıkarılacak, 2 satır geri gelecek, 2 satır kalacak');
  assert.equal(fully(difference(ankara, izmir), 'done'), '2 satır çıkarıldı, 2 satır geri geldi');
  assert.equal(fully(difference(izmir, table), 'will'), '4 satır geri gelecek');
  assert.deepEqual(difference(izmir, await change(izmir, only('İzmir'))), []);
  assert.equal(whyNothing(izmir, await change(izmir, only('İzmir'))), 'Tablo zaten böyle, bir şey değişmez');
});

test('koşulun okuyamadığı değerler sessizce düşmez', async () => {
  const table = await invoices();
  const over = [{ column: TUTAR, op: 'gt', value: 5000 }];
  const large = await change(table, { filters: over });
  const [found] = difference(table, large);
  assert.equal(found.will, '4 satır çıkarılacak (2 satırda Tutar okunamadı), 2 satır kalacak');
  assert.equal(found.done, '4 satır çıkarıldı (2 satırda Tutar okunamadı)');
  // A document that leaves with the copy names no column.
  assert.deepEqual(inWords([found]), ['4 satır çıkarıldı (2 satırda değer okunamadı)']);

  // It is told once, not with every later step.
  const next = await change(large, { filters: [{ column: TUTAR, op: 'gt', value: 10000 }] });
  assert.equal(fully(difference(large, next), 'will'), '1 satır çıkarılacak, 1 satır kalacak');

  // Whoever deletes them hears that they are still there.
  const deleted = await change(table, { filters: [{ op: 'not', all: over }] });
  assert.equal(fully(difference(table, deleted), 'will'), '2 satır çıkarılacak, 4 satır kalacak (2 satırda Tutar okunamadı)');
  const none = await change(table, { filters: [{ op: 'not', all: [{ column: TUTAR, op: 'gt', value: 1e6 }] }] });
  assert.deepEqual(difference(table, none), []);
  assert.match(whyNothing(table, none), /^(?:Çıkarılacak satır yok \()?2 satırda Tutar okunamadı/);

  // A row that another condition leaves out anyway is not blamed on the unreadable cell.
  const both = await change(table, { filters: [...over, ...only('Ankara').filters] });
  assert.equal(fully(difference(table, both), 'done'), '5 satır çıkarıldı (1 satırda Tutar okunamadı)');
  const day = await change(table, { filters: [{ column: TARIH, op: 'between', value: '2025-11-23', to: '2025-11-23' }] });
  assert.equal(fully(difference(table, day), 'done'), '5 satır çıkarıldı (1 satırda Tarih okunamadı)');
  // Once the cell is written in a readable way, nothing is left to say.
  const repaired = await edit(await edit(table, 2, TUTAR, '9.500 TL'), 4, TUTAR, '12.000');
  assert.equal(fully(difference(repaired, await change(repaired, { filters: over })), 'done'), '2 satır çıkarıldı');
});

test('yanıt, koşulda okunamayan satırları ayrıca bildirir', async () => {
  const table = await invoices();
  const result = await answer(table, { op: 'count', filters: [{ column: TUTAR, op: 'gt', value: 5000 }] });
  assert.equal(result.value, 2);
  assert.equal(result.unread, 2);
  assert.equal((await answer(table, { op: 'count', filters: only('Ankara').filters })).unread, 0);
});
