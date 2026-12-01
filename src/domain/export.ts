import { parse } from 'csv-parse/browser/esm/sync';

const headers = [
  'shipment_id',
  'store_code',
  'store_name',
  'branch',
  'regional',
  'status',
  'sla_category',
  'ship_date',
] as const;
const months = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];
const slaLabels = [
  '1. < 30 Menit',
  '2. > 30 Menit',
  '3. > 45 Menit',
  '4. > 1 Jam',
  '5. > 2 Jam',
  '6. > 6 Jam',
  '7. > 12 Jam',
];
export const statuses = [
  'New',
  'Proses',
  'Antarkan Pesanan',
  'Packing',
  'Siap Kirim',
  'Dalam Pengiriman',
  'Sampai Tujuan',
];

function dateValue(value: string) {
  const match = /^([A-Z][a-z]{2}) (\d{1,2}), (\d{4})$/.exec(value);
  if (!match) return '';
  const iso = [
    match[3],
    String(months.indexOf(match[1]) + 1).padStart(2, '0'),
    match[2].padStart(2, '0'),
  ].join('-');
  const date = new Date(iso + 'T00:00:00Z');
  return Number.isFinite(+date) && date.toISOString().startsWith(iso)
    ? iso
    : '';
}

export function prepareExport(text: string) {
  if (new TextEncoder().encode(text).length > 10 * 1024 * 1024)
    throw Error('Batas file 10 MB.');
  let records: string[][];
  try {
    records = parse(text, {
      bom: true,
      skip_empty_lines: true,
      trim: true,
      max_record_size: 16384,
    });
  } catch {
    throw Error('Format CSV atau jumlah kolom tidak valid.');
  }
  const header = records.shift() ?? [];
  if (
    !records.length ||
    records.length > 50000 ||
    new Set(header).size !== header.length ||
    headers.some((key) => !header.includes(key))
  )
    throw Error('Header atau jumlah baris tidak valid.');
  const indices = headers.map((key) => header.indexOf(key));
  const unique = new Map<
    string,
    {
      id: string;
      store: string;
      name: string;
      branch: string;
      region: string;
      status: string;
      sla: number;
      day: string;
    }
  >();
  const regions = new Set<string>();
  for (const [index, record] of records.entries()) {
    const [id, store, name, branch, region, status, slaLabel, date] =
      indices.map((i) => record[i].trim());
    const sla = slaLabels.indexOf(slaLabel) + 1;
    const day = dateValue(date);
    if (
      !id ||
      !store ||
      !name ||
      !branch ||
      !region ||
      !statuses.includes(status) ||
      !sla ||
      !day ||
      [id, store, name, branch, region].some((v) => v.length > 160)
    )
      throw Error('Nilai sumber tidak valid pada record ' + (index + 2));
    const row = { id, store, name, branch, region, status, sla, day };
    if (
      unique.has(id) &&
      JSON.stringify(unique.get(id)) !== JSON.stringify(row)
    )
      throw Error('Shipment konflik pada record ' + (index + 2));
    unique.set(id, row);
    regions.add(region);
  }
  if (regions.size !== 1)
    throw Error('Pilih ekspor untuk satu region per batch.');
  return {
    rows: [...unique.values()].sort((a, b) => a.id.localeCompare(b.id)),
    region: [...regions][0],
    duplicates: records.length - unique.size,
  };
}
