/**
 * Xuất báo cáo phụ trợ đúng file mẫu TemplatePhuTroUpdate.xlsx.
 * Giữ nguyên sheet, tiêu đề, header, danh mục. Cột có (*) trống thì ghi KC.
 */
import { unzipSync, zipSync, strFromU8, strToU8 } from './fflate.js?v=180';
import { EQUIPMENT_SCHEMA } from './equipment-schema.js?v=180';
import { BASE, APP_VERSION } from './config.js?v=180';

/** Sheet nhập liệu có dữ liệu trong app → typeId. Sheet khác giữ nguyên mẫu. */
const SHEET_TYPE = {
  'Tủ phân phối điện AC': 'tu_pp_ac',
  'Máy phát điện': 'may_phat_dien',
  'Thiết bị chuyển đổi': 'thiet_bi_chuyen_doi',
  'Máy nắn': 'may_nan',
  'Bình acquy': 'binh_acquy',
  'Tổ acquy': 'binh_acquy',
  'Thiết bị cắt lọc sét': 'thiet_bi_cat_loc_set',
  'Điều hòa': 'dieu_hoa',
  'Hệ thống giám sát': 'he_thong_giam_sat',
  'Hệ thống báo cháy tự động': 'he_thong_bao_chay',
  'Bình chữa cháy': 'binh_chua_chay',
  'Tủ điện phân phối DC': 'tu_pp_dc',
  'Pin mặt trời': 'he_thong_pin_mat_troi',
  'Cột anten': 'cot_anten',
};

/** Loại thiết bị có sheet trong file mẫu, theo thứ tự sheet. */
export function phuTroExportTypes() {
  const titles = new Map((EQUIPMENT_SCHEMA.types || []).map((type) => [type.id, type.title]));
  const seen = new Set();
  const out = [];
  for (const [sheetName, typeId] of Object.entries(SHEET_TYPE)) {
    if (seen.has(typeId)) continue;
    seen.add(typeId);
    out.push({ id: typeId, title: titles.get(typeId) || sheetName });
  }
  return out;
}

/** Header mẫu không trùng key lưu trong RTDB. */
const FALLBACK_KEYS = {
  hang_san_xuat_thiet_bi: ['hang_san_xuat', 'nha_san_xuat'],
  nha_san_xuat: ['hang_san_xuat', 'hang_san_xuat_thiet_bi'],
  hang_san_xuat: ['hang_san_xuat_thiet_bi', 'nha_san_xuat'],
  ten: ['ten_thiet_bi', 'ten_may'],
  ten_may: ['ten', 'ten_thiet_bi'],
  ten_thiet_bi: ['ten', 'ten_may'],
  ma_thiet_bi_ip: ['ip_thiet_bi'],
  ip_thiet_bi: ['ma_thiet_bi_ip'],
};

const PLACEHOLDER =
  /^(?:kc|k\/c|n\/?a|null|none|khong\s*co|không\s*có|—|–|-)$/i;

function slug(value) {
  return String(value || '')
    .replace(/\(\s*\*\s*\)/g, ' ')
    .replace(/\*/g, ' ')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
}

function decodeXml(value) {
  return String(value || '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&amp;/g, '&');
}

function xmlEscape(value) {
  return String(value)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function colIndex(letters) {
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n;
}

function colLetter(index) {
  let n = index;
  let s = '';
  while (n > 0) {
    n -= 1;
    s = String.fromCharCode(65 + (n % 26)) + s;
    n = Math.floor(n / 26);
  }
  return s;
}

function asText(value) {
  if (value == null) return '';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  if (typeof value === 'boolean') return value ? 'Có' : 'Không';
  if (typeof value === 'object') return '';
  const text = String(value).trim();
  if (!text || PLACEHOLDER.test(text)) return '';
  return text;
}

function isRequiredHeader(text) {
  return /\(\s*\*\s*\)/.test(text);
}

function buildFieldLookups() {
  const byType = new Map();
  for (const typeDef of EQUIPMENT_SCHEMA.types || []) {
    const map = new Map();
    for (const field of typeDef.fields || []) {
      map.set(field.key, field.key);
      const labelKey = slug(field.label);
      if (labelKey && !map.has(labelKey)) map.set(labelKey, field.key);
    }
    byType.set(typeDef.id, map);
  }
  return byType;
}

const FIELD_LOOKUPS = buildFieldLookups();

function resolveValue(header, device, typeId) {
  const key = slug(header);
  if (key === 'stt') return '';
  const map = FIELD_LOOKUPS.get(typeId);
  const candidates = [];
  if (map?.has(key)) candidates.push(map.get(key));
  candidates.push(key);
  for (const extra of FALLBACK_KEYS[key] || []) candidates.push(extra);
  const seen = new Set();
  for (const candidate of candidates) {
    if (!candidate || seen.has(candidate)) continue;
    seen.add(candidate);
    const text = asText(device?.[candidate]);
    if (text) return text;
  }
  return '';
}

function reportValue(key, ctx) {
  if (key === 'email') return String(ctx.email || '').trim();
  if (key === 'don_vi_quan_ly' || key.startsWith('don_vi_quan_ly_')) {
    return String(ctx.donViQuanLy || '').trim();
  }
  if (key === 'tinh_trang' || key.startsWith('tinh_trang_')) return 'Đang hoạt động';
  return '';
}

/** CSHT_QTI_00001, tủ thứ 2 → POWER_QTI_00001_2 */
function rectifierCode(maCsht, index) {
  const base = String(maCsht || '').trim().replace(/CSHT/gi, 'POWER');
  if (!base || !index) return '';
  return `${base}_${index}`;
}

/** Tủ nguồn 2 + tên site */
function rectifierName(index, tenTram) {
  const name = String(tenTram || '').trim();
  const label = `Tủ nguồn ${index}`;
  return name ? `${label} ${name}` : label;
}

function batteryVoltage(device) {
  const raw = asText(device?.dien_ap_binh).replace(',', '.');
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}

/** 2 V hoặc 12 V: không có công nghệ thì mặc định GEL. */
function isBatteryBank(device) {
  const voltage = batteryVoltage(device);
  return voltage === 2 || voltage === 12;
}

function batteryOrigin(device) {
  const raw = asText(device?.xuat_xu);
  const compact = raw.toUpperCase().replace(/[\s._-]+/g, '');
  if (!raw || compact === 'VN' || compact === 'VIETNAM') return 'VN';
  return raw;
}

function batteryTech(device) {
  const tech = asText(device?.cong_nghe_accu).toLowerCase();
  if (tech.includes('lith')) return 'LITHIUM';
  if (tech.includes('acid') || tech.includes('axit')) return 'ACID';
  if (tech.includes('gel') || tech === 'pb') return 'GEL';
  return isBatteryBank(device) ? 'GEL' : '';
}

/** CSHT + hãng + model + thứ tự trong site, cùng kiểu tên trên file mẫu. */
function batteryName(device, ctx) {
  const parts = [ctx.maCsht, asText(device?.hang_san_xuat), asText(device?.model)].filter(Boolean);
  if (ctx.batteryIndex) parts.push(String(ctx.batteryIndex));
  return parts.join('_');
}

function isLithium48(device) {
  if (batteryVoltage(device) !== 48) return false;
  const tech = asText(device?.cong_nghe_accu).toLowerCase();
  const model = `${asText(device?.model)} ${asText(device?.chung_loai_thiet_bi)}`.toLowerCase();
  return tech.includes('lith') || model.includes('lfp') || model.includes('lith');
}

/** AB20240099 hoặc ABC2024000001 → 2024. */
function yearFromSerial(serial) {
  const match = String(serial || '').match(/\d{4}/);
  if (!match) return '';
  const year = Number(match[0]);
  if (year < 1990 || year > 2036) return '';
  return match[0];
}

function batteryYear(device) {
  const stored = asText(device?.nam_san_xuat);
  if (stored) return stored;
  if (isLithium48(device)) {
    const fromSerial = yearFromSerial(device?.serial);
    if (fromSerial) return fromSerial;
  }
  return '2014';
}

/** Không có số lượng: 2 V = 24 bình, 12 V = 4 bình, còn lại 1 tổ. */
function batteryBankCount(device) {
  const stored =
    asText(device?.so_luong_binh) || asText(device?.so_luong_to) || asText(device?.so_luong);
  if (stored) return stored;
  const voltage = batteryVoltage(device);
  if (voltage === 2) return '24';
  if (voltage === 12) return '4';
  return '1';
}

/** CSHT_QTI_00001, bình thứ 2 → BAT_SET_QTI_00001_2 và BAT_QTI_00001_2 */
function batteryCodeBase(maCsht) {
  return String(maCsht || '').trim().replace(/^CSHT_/i, '');
}

function batterySetCode(maCsht, index) {
  const base = batteryCodeBase(maCsht);
  if (!base || !index) return '';
  return `BAT_SET_${base}_${index}`;
}

function batteryUnitCode(maCsht, index) {
  const base = batteryCodeBase(maCsht);
  if (!base || !index) return '';
  return `BAT_${base}_${index}`;
}

function cellForHeader(header, device, typeId, ctx) {
  const key = slug(header.text);
  if (key === 'stt') return String(ctx.stt);
  if (key === 'ma_csht' || key.startsWith('ma_csht_')) return ctx.maCsht || '';
  if (typeId === 'may_nan' && ctx.cabinetIndex) {
    if (key === 'ma') return rectifierCode(ctx.maCsht, ctx.cabinetIndex);
    if (key === 'ten') return rectifierName(ctx.cabinetIndex, ctx.tenTram);
  }
  if (typeId === 'may_nan' && key === 'snmp') {
    return asText(device?.snmp_ip) ? 'Có' : 'Không';
  }
  if (typeId === 'cot_anten') {
    if (key === 'loai_cot') {
      const kind = asText(device?.loai_cot);
      if (kind === 'Dây co') {
        const faces = asText(device?.so_mat_day_co);
        if (faces === '3') return 'Dây co  3 mặt';
        if (faces === '4') return 'Dây co  4 mặt';
      }
      if (kind === 'Cột sắt') return 'CS';
      if (kind === 'Bê tông') return 'BT';
      if (kind === 'KC') return 'KC';
      if (kind) return kind;
    }
    if (key === 'hinh_thuc_so_huu') {
      const owned = asText(device?.so_huu);
      if (owned) return owned;
    }
    if (key === 'chieu_cao_cot' || key === 'chieu_cao_cot_so_voi_mat_dat_m') {
      const height = asText(device?.do_cao);
      if (height) return height;
    }
    if (key === 'longitude_cua_cot') {
      const value = asText(ctx.long);
      if (value) return value;
    }
    if (key === 'latitude_cua_cot') {
      const value = asText(ctx.lat);
      if (value) return value;
    }
  }
  if (ctx.batterySheet) {
    if (key === 'ten') return batteryName(device, ctx);
    if (key === 'xuat_xu') return batteryOrigin(device);
    if (key === 'nam_san_xuat') return batteryYear(device);
    if (key === 'chu_ky_bao_duong' || key === 'thoi_gian_bao_hanh') return '0';
    if (ctx.batterySheet === 'binh' && key === 'noi_tro') return '0';
    if (ctx.batterySheet === 'binh' && key === 'ten_to_acquy') {
      const stored = asText(device?.ten_to_acquy);
      if (stored) return stored;
      return batterySetCode(ctx.maCsht, ctx.batteryIndex);
    }
    if (ctx.batterySheet === 'binh' && key === 'ma_thiet_bi_ip') {
      const stored = asText(device?.ma_thiet_bi_ip) || asText(device?.ip_thiet_bi);
      if (stored) return stored;
      return batteryUnitCode(ctx.maCsht, ctx.batteryIndex);
    }
    if (ctx.batterySheet === 'to') {
      if (key === 'ma_thiet_bi') {
        const stored = asText(device?.ma_thiet_bi);
        if (stored) return stored;
        return batterySetCode(ctx.maCsht, ctx.batteryIndex);
      }
      if (key === 'dung_luong_to') return asText(device?.dung_luong_binh);
      if (key === 'so_luong_to') return batteryBankCount(device);
      if (key === 'loai_cong_nghe') return batteryTech(device);
      if (key === 'kieu_lap_dat') return 'DUNG';
    }
  }
  const fromReport = reportValue(key, ctx);
  if (fromReport) return fromReport;
  const value = resolveValue(header.text, device, typeId);
  if (value) return value;
  return header.required ? 'KC' : '';
}

function parseSharedStrings(xml) {
  const out = [];
  const siRe = /<(?:[\w]+:)?si\b[^>]*>([\s\S]*?)<\/(?:[\w]+:)?si>/g;
  const tRe = /<(?:[\w]+:)?t\b[^>]*>([\s\S]*?)<\/(?:[\w]+:)?t>/g;
  let match;
  while ((match = siRe.exec(xml))) {
    const parts = [];
    let text;
    tRe.lastIndex = 0;
    while ((text = tRe.exec(match[1]))) parts.push(decodeXml(text[1]));
    out.push(parts.join(''));
  }
  return out;
}

function cellText(attrs, inner, strings) {
  const type = /(?:^|\s)t="([^"]+)"/.exec(attrs)?.[1] || '';
  if (type === 'inlineStr') {
    const parts = [];
    const tRe = /<(?:[\w]+:)?t\b[^>]*>([\s\S]*?)<\/(?:[\w]+:)?t>/g;
    let text;
    while ((text = tRe.exec(inner))) parts.push(decodeXml(text[1]));
    return parts.join('');
  }
  const raw = /<(?:[\w]+:)?v>([\s\S]*?)<\/(?:[\w]+:)?v>/.exec(inner)?.[1];
  if (raw == null) return '';
  if (type === 's') return strings[Number(raw)] || '';
  return decodeXml(raw);
}

function parseHeaderRow(sheetXml, strings) {
  const row = sheetXml.match(
    /<(?:[\w]+:)?row\b[^>]*\br="2"[^>]*>([\s\S]*?)<\/(?:[\w]+:)?row>/
  );
  if (!row) return [];
  const cells = [];
  const re = /<(?:[\w]+:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:[\w]+:)?c>)/g;
  let match;
  while ((match = re.exec(row[1]))) {
    const attrs = match[1] || '';
    const inner = match[2] || '';
    const ref = /r="([A-Z]+)(\d+)"/.exec(attrs);
    if (!ref || ref[2] !== '2') continue;
    const text = cellText(attrs, inner, strings).replace(/\s+/g, ' ').trim();
    cells.push({
      col: colIndex(ref[1]),
      letter: ref[1],
      text,
      required: isRequiredHeader(text),
      style: /(?:^|\s)s="(\d+)"/.exec(attrs)?.[1] || '',
    });
  }
  cells.sort((a, b) => a.col - b.col);
  return cells;
}

function parseSheets(workbookXml) {
  const tags = workbookXml.match(/<(?:[\w]+:)?sheet\b[^>]*\/?>/g) || [];
  return tags
    .map((tag) => ({
      name: decodeXml(/name="([^"]*)"/.exec(tag)?.[1] || ''),
      rid: /(?:r:)?id="([^"]+)"/.exec(tag)?.[1] || '',
    }))
    .filter((sheet) => sheet.name && sheet.rid);
}

function parseRels(xml) {
  const map = {};
  const tags = xml.match(/<Relationship\b[^>]*\/?>/g) || [];
  for (const tag of tags) {
    const id = /Id="([^"]+)"/.exec(tag)?.[1];
    const target = /Target="([^"]+)"/.exec(tag)?.[1];
    if (id && target) map[id] = target;
  }
  return map;
}

function sheetZipPath(target) {
  let path = String(target || '').trim().replace(/\\/g, '/');
  if (path.startsWith('/')) path = path.slice(1);
  if (!path.startsWith('xl/')) path = `xl/${path.replace(/^\.\//, '')}`;
  return path;
}

function sheetPrefix(xml) {
  const ns = /<([\w]+):sheetData\b/.exec(xml)?.[1];
  return ns ? `${ns}:` : '';
}

function bumpDimension(xml, prefix, lastRow) {
  const tag = `${prefix}dimension`;
  return xml.replace(new RegExp(`(<${tag}\\b[^>]*ref=")([^"]+)(")`), (_, open, ref, close) => {
    const m = ref.match(/^([A-Z]+)(\d+):([A-Z]+)(\d+)$/);
    if (!m) return `${open}${ref}${close}`;
    const endRow = Math.max(Number(m[4]), lastRow);
    return `${open}${m[1]}${m[2]}:${m[3]}${endRow}${close}`;
  });
}

function dataCellXml(letter, rowNumber, value, style) {
  const ref = `${letter}${rowNumber}`;
  const styleAttr = style ? ` s="${style}"` : '';
  if (/^\d+$/.test(value) && letter === 'A') {
    return `<x:c r="${ref}"${styleAttr}><x:v>${value}</x:v></x:c>`;
  }
  return `<x:c r="${ref}"${styleAttr} t="inlineStr"><x:is><x:t xml:space="preserve">${xmlEscape(
    value
  )}</x:t></x:is></x:c>`;
}

function fillSheetXml(sheetXml, headers, rows) {
  if (!rows.length || !headers.length) return sheetXml;
  const prefix = sheetPrefix(sheetXml);
  const p = prefix || 'x:';
  const lastCol = headers[headers.length - 1].col;
  const body = rows
    .map((values, index) => {
      const rowNumber = index + 3;
      const cells = headers
        .map((header, colIndex) => {
          const value = values[colIndex];
          if (value == null || value === '') return '';
          return dataCellXml(header.letter, rowNumber, value, header.style).replaceAll(
            '<x:',
            `<${p}`
          ).replaceAll('</x:', `</${p}`);
        })
        .join('');
      return `<${p}row r="${rowNumber}" spans="1:${lastCol}">${cells}</${p}row>`;
    })
    .join('');
  const close = `</${p}sheetData>`;
  const at = sheetXml.lastIndexOf(close);
  if (at < 0) return sheetXml;
  const next = `${sheetXml.slice(0, at)}${body}${sheetXml.slice(at)}`;
  return bumpDimension(next, p, rows.length + 2);
}

function rowsForSheet(typeId, sites, sheetName) {
  const batterySheet = sheetName === 'Tổ acquy' ? 'to' : sheetName === 'Bình acquy' ? 'binh' : '';
  const rows = [];
  let stt = 0;
  for (const site of sites) {
    const devices = site?.devices?.[typeId];
    if (!Array.isArray(devices) || !devices.length) continue;
    let cabinetIndex = 0;
    let batteryIndex = 0;
    const maCsht = String(site.maCsht || '').trim();
    const tenTram = String(site.tenTram || '').trim();
    const lat = site.lat ?? '';
    const long = site.long ?? '';
    for (const device of devices) {
      if (!device || typeof device !== 'object') continue;
      stt += 1;
      if (typeId === 'may_nan') cabinetIndex += 1;
      if (batterySheet) batteryIndex += 1;
      rows.push({
        stt,
        maCsht,
        tenTram,
        lat,
        long,
        cabinetIndex: typeId === 'may_nan' ? cabinetIndex : 0,
        batterySheet,
        batteryIndex: batterySheet ? batteryIndex : 0,
        device,
      });
    }
  }
  return rows;
}

/**
 * @param {Uint8Array} templateBytes
 * @param {{ maCsht: string, devices: Record<string, object[]> }[]} sites
 * @param {{ email?: string, donViQuanLy?: string, typeIds?: string[] }} [report]
 */
export function buildPhuTroXlsx(templateBytes, sites, report = {}) {
  const files = unzipSync(templateBytes);
  const text = (path) => strFromU8(files[path]);
  const sharedKey = Object.keys(files).find((k) => k.replace(/\\/g, '/').endsWith('xl/sharedStrings.xml'));
  const workbookKey = Object.keys(files).find((k) => k.replace(/\\/g, '/').endsWith('xl/workbook.xml'));
  const relsKey = Object.keys(files).find((k) => k.replace(/\\/g, '/').endsWith('xl/_rels/workbook.xml.rels'));
  if (!sharedKey || !workbookKey || !relsKey) {
    throw new Error('File mẫu không đúng định dạng xlsx');
  }
  const reportCtx = {
    email: String(report.email || '').trim(),
    donViQuanLy: String(report.donViQuanLy || '').trim(),
  };
  const selectedTypes = Array.isArray(report.typeIds)
    ? new Set(report.typeIds.map((id) => String(id)))
    : null;
  const strings = parseSharedStrings(text(sharedKey));
  const sheets = parseSheets(text(workbookKey));
  const rels = parseRels(text(relsKey));
  const byPath = new Map(Object.keys(files).map((key) => [key.replace(/\\/g, '/'), key]));

  for (const sheet of sheets) {
    const typeId = SHEET_TYPE[sheet.name];
    if (!typeId || (selectedTypes && !selectedTypes.has(typeId))) continue;
    const zipPath = sheetZipPath(rels[sheet.rid] || '');
    const fileKey = byPath.get(zipPath);
    if (!fileKey) continue;
    const sheetXml = text(fileKey);
    const headers = parseHeaderRow(sheetXml, strings);
    if (!headers.length) continue;
    const sourceRows = rowsForSheet(typeId, sites, sheet.name);
    if (!sourceRows.length) continue;
    const table = sourceRows.map((row) =>
      headers.map((header) =>
        cellForHeader(header, row.device, typeId, {
          stt: row.stt,
          maCsht: row.maCsht,
          tenTram: row.tenTram,
          lat: row.lat,
          long: row.long,
          cabinetIndex: row.cabinetIndex,
          batterySheet: row.batterySheet,
          batteryIndex: row.batteryIndex,
          email: reportCtx.email,
          donViQuanLy: reportCtx.donViQuanLy,
        })
      )
    );
    files[fileKey] = strToU8(fillSheetXml(sheetXml, headers, table));
  }

  return zipSync(files, { level: 6 });
}

export async function downloadPhuTroReport({ sites, filename, reportEmail, donViQuanLy, typeIds }) {
  const url = `${BASE}/assets/TemplatePhuTroUpdate.xlsx?v=${APP_VERSION}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Không tải được file mẫu (${res.status})`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  const out = buildPhuTroXlsx(bytes, sites, {
    email: reportEmail,
    donViQuanLy,
    typeIds,
  });
  const blob = new Blob([out], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const href = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const stamp = exportStamp();
  a.href = href;
  a.download = filename || `Export_PhuTro_${stamp}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 1500);
}

export function exportStamp(date = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}_${p(date.getHours())}${p(
    date.getMinutes()
  )}${p(date.getSeconds())}`;
}
