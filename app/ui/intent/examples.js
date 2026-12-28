// Commands worth trying on the table at hand.
import { indexTable } from './names.js';
import { nameOf } from './turkish.js';

const SAYS = {
  email: 'e-postaları maskele',
  phone: 'telefonları kısmen göster',
  identity: 'kimlik numaralarını maskele',
  iban: 'iban’ları maskele',
  card: 'kart numaralarını maskele',
  name: 'kişi adlarına takma ad ver',
  address: 'açık adresleri maskele',
  birth: 'doğum tarihlerini maskele',
  plate: 'plakaları maskele',
  ip: 'ip adreslerini maskele',
  secret: 'gizli anahtarları maskele',
};

export function proposeExamples(context, { open, detectors }) {
  const columns = indexTable(context).columns.filter(({ hidden, name }) => !hidden && name && name.length <= 30);
  const kind = (wanted) => columns.filter(({ type, flags }) => (type?.kind ?? 'text') === wanted && !flags);
  const [number, other] = kind('number').filter(({ adds }) => adds);
  const [date] = kind('date');
  const groups = kind('text').filter(
    ({ values = [] }) => values.length > 1 && values.length <= 30 && values.some((value) => String(value).trim()),
  );
  const [group] = [...groups].sort((a, b) => a.values.length - b.values.length || a.column - b.column);
  const value = group?.values
    .map((text) => String(text).trim())
    .find((text) => /^\p{L}[\p{L}\p{N} .-]{1,18}$/u.test(text));
  const out = [];
  const add = (text, id) => out.push({ text, id });
  const said = ({ name }) => (/\p{Lu}{2}/u.test(name) ? nameOf(name) : nameOf(name).toLocaleLowerCase('tr'));

  if (open) {
    add('paylaşıma hazırla', 'ready');
    const ranked = detectors
      .filter(({ flag }) => open & flag)
      .sort((a, b) => context.categories[b.flag] - context.categories[a.flag]);
    for (const { key } of ranked.slice(0, 1)) add(SAYS[key], `mask:${key}`);
  }
  const summed = [number, other].find((own) => own && !own.rate);
  if (group && summed)
    add(`${said(group)} sütununa göre toplam ${said(summed)}`, `ask:sum:${summed.column}:${group.column}`);
  if (number) add(`en yüksek ${said(number)} hangisi`, `ask:max:${number.column}`);
  if (value) add(`yalnızca ${value}`, `filter:${group.column}:in`);
  if (date) add(`${said(date)} sütununu yeniden eskiye sırala`, `sort:${date.column}:desc`);
  else if (number)
    add(`${said(other ?? number)} sütununu büyükten küçüğe sırala`, `sort:${(other ?? number).column}:desc`);
  else if (columns[0]) add(`${said(columns[0])} sütununu alfabetik sırala`, `sort:${columns[0].column}:asc`);
  add('tekrar eden satırları çıkar', 'repeats:drop');
  add('boş satırları çıkar', 'blank:drop');
  if (context.formats?.some(({ key }) => key === 'xlsx')) add('excel olarak indir', 'export:xlsx');
  add('kenar boşluklarını kırp', 'trim');
  add('kaç satır var', 'ask:count');
  return out;
}
