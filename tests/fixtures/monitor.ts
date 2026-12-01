export type Status = 'pending' | 'reported' | 'overdue';
export type Shipment = {
  id: string;
  store: string;
  sla: string;
  status: Status;
  visible: boolean;
};
export const stores = [
  { code: 'T-DEMO-01', name: 'Melati Barat', region: 'Barat', type: 'DS' },
  { code: 'T-DEMO-02', name: 'Melati Timur', region: 'Timur', type: 'REG' },
  { code: 'T-DEMO-03', name: 'Anggrek Utara', region: 'Utara', type: 'DS' },
] as const;
const slaValues = ['>45 menit', '>1 jam', '>12 jam'];
export const initialCapture = '2026-12-01T10:00';
export const initialRows: Shipment[] = [
  {id:'SHP-DEMO-001',store:'T-DEMO-01',sla:'>12 jam',status:'overdue',visible:true},
  {id:'SHP-DEMO-002',store:'T-DEMO-01',sla:'>1 jam',status:'pending',visible:true},
  {id:'SHP-DEMO-003',store:'T-DEMO-02',sla:'>45 menit',status:'reported',visible:true},
  {id:'SHP-DEMO-004',store:'T-DEMO-02',sla:'>1 jam',status:'overdue',visible:true},
  {id:'SHP-DEMO-005',store:'T-DEMO-03',sla:'>45 menit',status:'pending',visible:true},
];
export type SourceRow = Pick<Shipment, 'id' | 'store' | 'sla'>;
export type Preview = { rows: SourceRow[]; errors: string[]; duplicates: number };

function readCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let value = '';
  let mode: 'field' | 'quoted' | 'closed' = 'field';
  const csv = text.replace(/^\uFEFF/, '');
  function field() {
    row.push(value.trim());
    value = '';
    mode = 'field';
  }
  function line() {
    field();
    if (row.some(Boolean)) rows.push(row);
    row = [];
    if (rows.length > 5001) throw Error('Maksimal 5.000 baris untuk demo.');
  }
  for (let index = 0; index < csv.length; index++) {
    const char = csv[index];
    if (mode === 'quoted') {
      if (char === '"' && csv[index + 1] === '"') { value += '"'; index++; }
      else if (char === '"') mode = 'closed';
      else value += char;
    } else if (char === ',') field();
    else if (char === '\r' || char === '\n') {
      if (char === '\r' && csv[index + 1] === '\n') index++;
      line();
    } else if (char === '"' && value === '' && mode === 'field') mode = 'quoted';
    else if (char === '"' || mode === 'closed') throw Error('Format tanda kutip CSV tidak valid.');
    else value += char;
    if (value.length > 128 || row.length > 3) throw Error('Struktur kolom melewati batas format demo.');
  }
  if (mode === 'quoted') throw Error('Ada tanda kutip CSV yang belum ditutup.');
  if (value || row.length || mode === 'closed') line();
  return rows;
}

export function previewCsv(text: string): Preview {
  const [header, ...data] = readCsv(text);
  if (header?.join(',') !== 'shipment_id,store_code,sla') throw Error('Gunakan tiga header template: shipment_id, store_code, sla.');
  if (!data.length) throw Error('CSV tidak berisi shipment.');
  const unique = new Map<string, SourceRow>();
  const errors: string[] = [];
  let duplicates = 0;
  data.forEach(([id, store, sla, ...extra], index) => {
    if (!/^SHP-DEMO-[0-9]{3,8}$/.test(id ?? '') || !stores.some(item => item.code === store) || !slaValues.includes(sla) || extra.length) {
      errors.push(`Data ke-${index + 1}: kode shipment, kode toko demo, atau SLA tidak valid.`);
      return;
    }
    const previous = unique.get(id);
    if (!previous) unique.set(id, {id, store, sla});
    else if (previous.store === store && previous.sla === sla) duplicates++;
    else errors.push(`Data ke-${index + 1}: ID shipment berulang dengan isi berbeda.`);
  });
  return { rows: [...unique.values()], errors, duplicates };
}

export function applySnapshot(current: Shipment[], batch: Preview, capture: string, latest: string, complete: boolean) {
  if (batch.errors.length || !batch.rows.length) throw Error('Perbaiki CSV sebelum menerapkan snapshot.');
  if (!/^2026-12-01T(?:0[7-9]|1[0-9]|20):[0-5][0-9]$|^2026-12-01T21:00$/.test(capture)) throw Error('Waktu capture demo harus 07.00–21.00 WIB pada 1 Desember 2026.');
  if (capture <= latest) throw Error('Waktu capture harus lebih baru dari snapshot terakhir.');
  const incoming = new Map(batch.rows.map(row => [row.id, row]));
  const rows = current.map(row => {
    const next = incoming.get(row.id);
    if (!next) return complete ? {...row, visible:false} : row;
    if (next.store !== row.store) throw Error('Kode toko berubah untuk shipment yang sudah ada. Periksa sumber CSV.');
    incoming.delete(row.id);
    return {...row, ...next, visible:true};
  });
  for (const row of incoming.values()) rows.push({...row, status:'pending', visible:true});
  return {rows, added: incoming.size};
}
