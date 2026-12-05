import { initializeApp } from 'https://www.gstatic.com/firebasejs/11.0.2/firebase-app.js';
import {
  getAuth,
  initializeAuth,
  indexedDBLocalPersistence,
  browserLocalPersistence,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  updateProfile,
  signOut,
} from 'https://www.gstatic.com/firebasejs/11.0.2/firebase-auth.js';
import {
  getDatabase,
  ref,
  onValue,
  update,
  set,
  remove,
  get,
  push,
  serverTimestamp,
} from 'https://www.gstatic.com/firebasejs/11.0.2/firebase-database.js';
import {
  BASE,
  APP_VERSION,
  ROOT_EMAIL,
  firebaseConfig,
  ALERT_TABS,
  LONG_RUN_MS,
  LOW_FUEL_PERCENT,
} from './config.js?v=172';
import {
  stationForecast,
  forecastFuelPercentDuringActiveAlert,
  formatMinutes,
  formatDuration,
  formatMillis,
  formatPercent,
} from './forecast.js?v=172';
import {
  extractMayNoRuns,
  dedupeRuns,
  computeStats,
  formatPeriodLabel,
  fuelTypeLabel,
  formatLiters,
} from './stats.js?v=172';
import { downloadExcelWorkbook, safeFilePart } from './exportExcel.js?v=172';
import { downloadPhuTroReport, exportStamp, phuTroExportTypes } from './exportPhuTro.js?v=172';
import {
  equipmentTypes,
  equipmentTypeById,
  normalizeEquipment,
  buildEquipmentFieldsHtml,
  readEquipmentFormValues,
  equipmentPayload,
  equipmentUnitLabel,
  equipmentUnitOptionLabel,
  equipmentTypeMeta,
  equipmentFilledFields,
  mapStationMayNoToMayPhatDien,
  mergeEquipmentDeviceFillEmpty,
  countEquipmentDataFields,
  sharedFieldsFromDevice,
  buildEquipmentKindRecord,
  equipmentKindKey,
  equipmentKindLabel,
  applyBinhAcquyInferredFields,
  applyPostefAcquyYearFromSerial,
  findEquipmentSerialConflict,
  isUniqueEquipmentField,
  ensureEquipmentDeviceId,
  reuseOrAssignEquipmentDeviceId,
  appendEquipmentHistory,
  sanitizeEquipmentDevice,
  diffRemovedEquipmentDevices,
  mergeEquipmentPrevWithDraft,
  equipmentKhoSnippet,
  equipmentFieldDisplayValue,
  sortEquipmentHistoryEntries,
} from './equipment.js?v=172';
import { openQrScanner, closeQrScanner, isQrScannerOpen } from './qr-scan.js?v=172';


const app = initializeApp(firebaseConfig);

/** Draft thiết bị đang sửa trong sheet. */
let equipmentDraft = null;
/** Bỏ qua sự kiện change khi đổ lại #eq-kind-from bằng code. */
let eqKindSelectSilent = false;
/** Gom nhiều RTDB snapshot → 1 lần render (tránh giật khi stations/equipment cập nhật liên tiếp). */
let renderRaf = 0;
let renderTimer = 0;
/** Cache runs theo fingerprint events — tránh parse lại khi chỉ đổi deviceStatus. */
const mayNoRunsCache = new Map();
// Persist session (IndexedDB → localStorage) so PWA/standalone không mất đăng nhập mỗi lần mở.
let auth;
try {
  auth = initializeAuth(app, {
    persistence: [indexedDBLocalPersistence, browserLocalPersistence],
  });
} catch (_) {
  auth = getAuth(app);
}
const db = getDatabase(app);
const stationsRef = ref(db, 'stations');

const state = {
  equipmentByCsht: {},
  /** RTDB equipmentKinds/{typeId}/{kindKey} — loại TB toàn hệ thống (hãng+model). */
  equipmentKinds: {},
  user: null,
  /** false đến khi Firebase báo auth state lần đầu */
  authReady: false,
  /** 'login' | 'register' */
  authMode: 'login',
  displayName: '',
  tab: 'stations',
  stations: [],
  query: '',
  equipmentQuery: '',
  equipmentFindOpen: false,
  equipmentFindQuery: '',
  /** Map id → bản ghi Kho thiết bị */
  equipmentKho: {},
  /** Tìm trên trang Thiết bị — chỉ áp dụng khi bấm Tìm. */
  equipmentCatalogQuery: '',
  /** 'all' | typeId */
  equipmentCatalogType: 'all',
  /** 'all' | 'station' | 'kho' */
  equipmentCatalogPlace: 'all',
  /** 'all' | 'nearest' */
  equipmentGeoFilter: 'all',
  /** null = tất cả loại. Mảng id khi xuất một phần. */
  exportTypeIds: null,
  /** Vị trí GPS hiện tại: { lat, lng, accuracy, at } | null */
  geo: null,
  geoLocating: false,
  /** Map maCsht → true khi đang xem chi tiết */
  equipmentExpanded: {},
  /** CSHT đang mở sheet thiết bị */
  selectedCsht: null,
  /** Xem chi tiết TB: { place:'station', maCsht, typeId, index } | { place:'kho', khoId, typeId } */
  equipmentView: null,
  alertTab: 0,
  selectedKey: null,
  /** null | 'edit' | 'lock' | 'station' | 'history' | 'equipment' | 'equipment-view' */
  sheetMode: null,
  tick: Date.now(),
  stationsBound: false,
  runHistory: [],
  runHistoryLoading: false,
  runHistoryKey: null,
  statsPeriodType: 'month',
  statsPeriodKey: '',
  statsStationKey: '',
  /** Map uid → { email, grantedAt, grantedBy } */
  admins: {},
  /** Map emailKey → { email, grantedAt, grantedBy } */
  pendingAdmins: {},
  /** Map uid → { email, blockedAt, blockedBy } */
  blocked: {},
  /** Map emailKey → { email, blockedAt, blockedBy } */
  pendingBlocked: {},
  rolesBound: false,
  /** true sau snapshot roles đầu tiên (để biết blocked trước khi hiện app) */
  rolesReady: false,
  /** Map uid → { email, displayName, ... } */
  directoryUsers: {},
  usersBound: false,
  /** Email và đơn vị quản lý dùng chung khi xuất báo cáo phụ trợ. */
  reportEmail: '',
  donViQuanLy: '',
  reportSettingsFromCloud: false,
};

let unsubRoles = null;
let unsubUsers = null;
let unsubReportSettings = null;

let unsubRunHistoryList = [];
let cachedRunEventsByStation = {};
let cachedRunEvents = {};
const RUN_HISTORY_LIMIT = 300;

function normalizeEmail(email) {
  return String(email || '')
    .trim()
    .toLowerCase();
}

function emailKey(email) {
  return normalizeEmail(email).replace(/[.#$[\]/]/g, '_');
}

function isRootUser(user = state.user) {
  return normalizeEmail(user?.email) === normalizeEmail(ROOT_EMAIL);
}

/** Root hoặc admin: xóa cảnh báo, xem thống kê, xóa/sửa lịch sử chạy. */
function isPrivilegedUser() {
  if (!state.user) return false;
  if (isRootUser()) return true;
  return !!state.admins[state.user.uid];
}

function canDismissAlerts() {
  return isPrivilegedUser();
}

function canViewStats() {
  return isPrivilegedUser();
}

function canManageRunHistory() {
  return isPrivilegedUser();
}

function canManageUserBlocks() {
  return isPrivilegedUser();
}

/** Admin/root: sửa thông tin trạm hoặc xóa trạm. */
function canManageStations() {
  return isPrivilegedUser();
}

/** Admin/root sửa email và đơn vị quản lý dùng khi xuất báo cáo. */
function canEditReportSettings() {
  return isPrivilegedUser();
}

function isBlockedUser(user = state.user) {
  if (!user) return false;
  if (isRootUser(user)) return false;
  if (state.blocked[user.uid]) return true;
  const key = emailKey(user.email);
  return !!(key && state.pendingBlocked[key]);
}

/** Admin/root được chặn user thường; root được chặn cả admin. Không chặn root / chính mình. */
function canBlockTarget(uid, email) {
  if (!canManageUserBlocks()) return false;
  const em = normalizeEmail(email);
  if (!em) return false;
  if (em === normalizeEmail(ROOT_EMAIL)) return false;
  if (uid && uid === state.user?.uid) return false;
  if (em === normalizeEmail(state.user?.email)) return false;
  if (!isRootUser() && uid && state.admins[uid]) return false;
  return true;
}

function roleLabel() {
  if (isRootUser()) return 'root';
  if (state.admins[state.user?.uid]) return 'admin';
  return '';
}

const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];

function sanitizeKey(raw) {
  return String(raw).replace(/[.#$[\]/]/g, '_');
}

function toNum(v) {
  if (typeof v === 'number') return v;
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function currentUserLabel() {
  return (
    state.displayName ||
    state.user?.displayName ||
    state.user?.email ||
    'Người dùng'
  );
}

function eventsRunsFingerprint(events) {
  if (!events || typeof events !== 'object') return '0';
  const keys = Object.keys(events);
  let max = 0;
  for (const k of keys) {
    const ev = events[k];
    const t = toNum(ev?.receivedAt) || toNum(ev?.at) || 0;
    if (t > max) max = t;
  }
  return `${keys.length}:${max}`;
}

function cachedMayNoRuns(stationKey, events) {
  const fp = eventsRunsFingerprint(events);
  const prev = mayNoRunsCache.get(stationKey);
  if (prev && prev.fp === fp) return prev.runs;
  const runs = extractMayNoRuns(events || {});
  mayNoRunsCache.set(stationKey, { fp, runs });
  return runs;
}

function parseStation(key, raw) {
  const profile = raw.profile || {};
  const stats = raw.stats || {};
  const mayNo = (raw.deviceStatus && raw.deviceStatus.MAY_NO_EAS) || {};
  return {
    stationKey: key,
    profile: {
      tenTram: profile.tenTram || null,
      maTram: profile.maTram || null,
      maCsht: profile.maCsht || null,
      maKhoaTram: profile.maKhoaTram || null,
      tenCsht: profile.tenCsht || null,
      diaChi: profile.diaChi || null,
      generatorName: profile.generatorName || null,
      fuelType: profile.fuelType || null,
      fuelRateLitersPerHour: toNum(profile.fuelRateLitersPerHour),
      tankCapacityLiters: toNum(profile.tankCapacityLiters),
      lastFuelPercent: toNum(profile.lastFuelPercent),
      lastFuelTotalRunMinutes: toNum(profile.lastFuelTotalRunMinutes),
      lastFuelUpdatedAt: toNum(profile.lastFuelUpdatedAt),
      lastEditedBy: profile.lastEditedBy || null,
      lastEditedByUid: profile.lastEditedByUid || null,
      lastEditedAt: toNum(profile.lastEditedAt),
    },
    stats: {
      totalRunMinutes: toNum(stats.totalRunMinutes),
      totalRunHours: toNum(stats.totalRunHours),
      runMinutesSinceRefuel: toNum(stats.runMinutesSinceRefuel),
      lastRunMinutes: toNum(stats.lastRunMinutes),
      lastKpAt: toNum(stats.lastKpAt),
    },
    mayNoLastAlertType: mayNo.lastAlertType || null,
    mayNoScAtMillis: toNum(mayNo.scAtMillis),
    deviceStatus: raw.deviceStatus || {},
    equipment: {},
    runs: cachedMayNoRuns(key, raw.events || {}),
  };
}

/** Gọi từ listener RTDB — gom snapshot liên tiếp thành 1 lần vẽ. */
function scheduleRender() {
  if (renderRaf || renderTimer) return;
  renderTimer = window.setTimeout(() => {
    renderTimer = 0;
    renderRaf = requestAnimationFrame(() => {
      renderRaf = 0;
      render();
    });
  }, 48);
}

function withPreservedScroll(el, update) {
  if (!el) {
    update();
    return;
  }
  const top = el.scrollTop;
  update();
  el.scrollTop = top;
}

/**
 * Mã trạm lõi: VLH008.
 * Bỏ tiền tố LN/SL/UL/3G/4G/5G… và hậu tố loại (E/M/M21…) + tỉnh (-QTI).
 */
function coreMaTram(raw) {
  let n = String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/_/g, '-');
  let prev = '';
  while (n && n !== prev) {
    prev = n;
    n = n.replace(/^(UL|GU|LN|3G|4G|5G|SR|SL|GTEL)-/i, '');
  }
  const m = n.match(/^([A-Z]{3}\d{3})/);
  return m ? m[1] : n;
}

/** Gom nhiên liệu / máy nổ luôn theo mã lõi (không theo tiền tố node). */
function stationGroupKey(s) {
  const core = coreMaTram(s?.profile?.maTram || s?.stationKey);
  if (core) return `core:${core}`;
  const csht = String(s?.profile?.maCsht || '').trim();
  if (csht) return `csht:${csht}`;
  return `key:${s?.stationKey || ''}`;
}

function stationFuelMergeScore(s) {
  let score = 0;
  const p = s?.profile || {};
  if (p.lastFuelPercent != null) score += 10;
  if (p.fuelRateLitersPerHour != null) score += 5;
  if (p.tankCapacityLiters != null) score += 5;
  if (String(p.generatorName || '').trim()) score += 2;
  if (s?.mayNoLastAlertType === 'SC') score += 20;
  // Ưu tiên bản ghi mới hơn (FMS đã dừng — không cộng điểm theo lastSource).
  const seen =
    toNum(s?.deviceStatus?.MAY_NO_EAS?.lastSeenAt) ||
    toNum(s?.deviceStatus?.MAY_NO_EAS?.lastEventAtMillis) ||
    0;
  score += Math.min(seen / 1e12, 15);
  return score;
}

function pickBestMayNoMember(members) {
  // Sự kiện mới nhất thắng — tránh SC cũ trên alias át KP khôi phục mới hơn.
  let best = members[0];
  let bestAt =
    toNum(best?.deviceStatus?.MAY_NO_EAS?.lastEventAtMillis) || best?.mayNoScAtMillis || 0;
  for (const m of members) {
    const at = toNum(m?.deviceStatus?.MAY_NO_EAS?.lastEventAtMillis) || m?.mayNoScAtMillis || 0;
    if (at > bestAt) {
      best = m;
      bestAt = at;
      continue;
    }
    if (
      at === bestAt &&
      m?.mayNoLastAlertType === 'SC' &&
      best?.mayNoLastAlertType !== 'SC'
    ) {
      best = m;
    }
  }
  return best;
}

/** Mọi node RTDB cùng mã lõi (kể cả node chỉ có events, không còn MAY_NO_EAS). */
function stationsInSameGroup(seed) {
  if (!seed) return [];
  const gk = stationGroupKey(seed);
  if (!gk || gk === 'key:') {
    return seed.stationKey ? state.stations.filter((s) => s.stationKey === seed.stationKey) : [];
  }
  return state.stations.filter((s) => stationGroupKey(s) === gk);
}

function groupMemberKeysFor(seed) {
  const keys = stationsInSameGroup(seed).map((s) => s.stationKey);
  if (keys.length) return [...new Set(keys)];
  if (seed?.groupMembers?.length) return [...new Set(seed.groupMembers.map(String))];
  return seed?.stationKey ? [seed.stationKey] : [];
}

/**
 * Đồng hồ giờ nhóm = tổng phút KP đã khử trùng (khớp lịch sử / tin khôi phục).
 * Chỉ fallback sang max stats node khi chưa có events KP.
 */
function groupFuelMeterMinutes(stationKey) {
  const grouped = findGroupedGeneratorStation(stationKey);
  const seed = grouped || state.stations.find((s) => s.stationKey === stationKey);
  if (!seed) return 0;
  const members = stationsInSameGroup(seed);
  const runSource = members.length ? members : [seed];
  const runs =
    runSource.length === 1
      ? runSource[0].runs || []
      : dedupeRuns(runSource.flatMap((m) => m.runs || []));
  const totalFromRuns = runs.reduce((sum, r) => sum + (Number(r.minutes) || 0), 0);
  if (totalFromRuns > 0) return totalFromRuns;
  const memberTotals = runSource
    .map((m) => toNum(m.stats?.totalRunMinutes))
    .filter((n) => n != null);
  const maxMemberTotal = memberTotals.length ? Math.max(...memberTotals) : 0;
  return maxMemberTotal || toNum(seed.stats?.totalRunMinutes) || 0;
}

/** Phút chạy sau đổ NL: ưu tiên KP kết thúc sau lần cập nhật mức (đúng sau tin khôi phục KP). */
function runMinutesSinceFuelUpdate(runs, profile, meterTotal) {
  const fuelUpdatedAt = toNum(profile?.lastFuelUpdatedAt);
  if (fuelUpdatedAt > 0) {
    return (runs || []).reduce((sum, r) => {
      const at = Number(r.at) || 0;
      if (at <= fuelUpdatedAt) return sum;
      return sum + (Number(r.minutes) || 0);
    }, 0);
  }
  const fuelBase = toNum(profile?.lastFuelTotalRunMinutes);
  if (fuelBase != null && meterTotal != null) {
    return Math.max(0, meterTotal - fuelBase);
  }
  return null;
}

/** Gộp mọi node SL/UL/3G/4G… cùng mã lõi → 1 trạm máy nổ / 1 phép tính NL. */
function mergeGeneratorStationGroups(rawList) {
  const buckets = new Map();
  for (const s of rawList) {
    const key = stationGroupKey(s);
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(s);
  }
  const out = [];
  for (const members of buckets.values()) {
    members.sort((a, b) => stationFuelMergeScore(b) - stationFuelMergeScore(a));
    const primary = members[0];
    const mayNoMember = pickBestMayNoMember(members);
    // Mở rộng: lấy mọi node cùng mã lõi (events KP có thể nằm ở LN/SL… không còn SC).
    const allMembers = stationsInSameGroup(primary);
    const runSource = allMembers.length ? allMembers : members;
    const displayMaTram =
      coreMaTram(primary.profile?.maTram || primary.stationKey) ||
      primary.profile?.maTram ||
      primary.stationKey;
    const maCsht =
      String(primary.profile?.maCsht || '').trim() ||
      runSource.map((m) => String(m.profile?.maCsht || '').trim()).find(Boolean) ||
      '';
    const runs =
      runSource.length === 1
        ? runSource[0].runs || []
        : dedupeRuns(runSource.flatMap((m) => m.runs || []));
    const totalFromRuns = runs.reduce((sum, r) => sum + (Number(r.minutes) || 0), 0);

    // Đồng hồ nhóm = tổng KP đã gộp (tin khôi phục KP cộng đúng phút vào đây).
    let stats = { ...(primary.stats || {}) };
    const memberTotals = runSource
      .map((m) => toNum(m.stats?.totalRunMinutes))
      .filter((n) => n != null);
    const maxMemberTotal = memberTotals.length ? Math.max(...memberTotals) : null;
    const meterTotal =
      totalFromRuns > 0 ? totalFromRuns : maxMemberTotal ?? toNum(stats.totalRunMinutes);
    if (meterTotal != null) {
      stats = { ...stats, totalRunMinutes: meterTotal };
    }
    const sinceFromKp = runMinutesSinceFuelUpdate(runs, primary.profile, meterTotal);
    if (sinceFromKp != null) {
      stats = { ...stats, runMinutesSinceRefuel: sinceFromKp };
    } else {
      const since = toNum(primary.stats?.runMinutesSinceRefuel);
      if (since != null) stats = { ...stats, runMinutesSinceRefuel: since };
    }

    const groupMembers = runSource.map((m) => m.stationKey);
    const groupAliases = [
      ...new Set(
        runSource
          .map((m) => String(m.profile?.maTram || m.stationKey || '').trim())
          .filter((x) => x && x !== displayMaTram)
      ),
    ];
    const mayType = mayNoMember?.mayNoLastAlertType || primary.mayNoLastAlertType || null;
    const mayStatus =
      mayNoMember?.deviceStatus?.MAY_NO_EAS || primary.deviceStatus?.MAY_NO_EAS || {};
    out.push({
      ...primary,
      profile: {
        ...(primary.profile || {}),
        maTram: displayMaTram,
        maCsht: maCsht || primary.profile?.maCsht || null,
      },
      stats,
      mayNoLastAlertType: mayType,
      // Chỉ giữ scAt khi đang SC — tránh SC cũ sau tin khôi phục KP.
      mayNoScAtMillis: mayType === 'SC' ? mayNoMember?.mayNoScAtMillis || 0 : 0,
      deviceStatus: {
        ...(primary.deviceStatus || {}),
        MAY_NO_EAS:
          mayType === 'SC'
            ? mayStatus
            : { ...mayStatus, scAtMillis: null, scEventTime: null },
      },
      runs,
      displayMaTram,
      groupMembers,
      groupAliases,
    });
  }
  return out;
}

/** Một lần / phiên: xóa hồ sơ NL trùng trên alias khi node chính đã có mức NL. */
let fuelSiblingHealDone = false;
async function healGroupedFuelSiblingProfiles() {
  if (fuelSiblingHealDone || !state.user || !canManageStations()) return;
  fuelSiblingHealDone = true;
  const jobs = [];
  for (const g of generatorStations()) {
    if (toNum(g.profile?.lastFuelPercent) == null) continue;
    for (const mk of g.groupMembers || []) {
      if (mk === g.stationKey) continue;
      const raw = state.stations.find((s) => s.stationKey === mk);
      if (!raw?.profile) continue;
      const p = raw.profile;
      const hasFuel =
        toNum(p.lastFuelPercent) != null ||
        toNum(p.fuelRateLitersPerHour) != null ||
        toNum(p.tankCapacityLiters) != null ||
        !!p.fuelType ||
        !!String(p.generatorName || '').trim();
      if (!hasFuel) continue;
      jobs.push(
        update(ref(db, `stations/${mk}/profile`), {
          lastFuelPercent: null,
          lastFuelTotalRunMinutes: null,
          lastFuelUpdatedAt: null,
          fuelType: null,
          fuelRateLitersPerHour: null,
          tankCapacityLiters: null,
          generatorName: null,
          updatedAt: serverTimestamp(),
        })
      );
    }
  }
  if (!jobs.length) return;
  try {
    await Promise.all(jobs);
  } catch (_) {
    fuelSiblingHealDone = false;
  }
}

function rawGeneratorStations() {
  return state.stations.filter((s) => !!(s.deviceStatus && s.deviceStatus.MAY_NO_EAS));
}

function generatorStations() {
  return mergeGeneratorStationGroups(rawGeneratorStations());
}

/** Trạm đã gộp theo mã lõi (máy nổ / NL / lịch sử / thống kê). */
function findGroupedGeneratorStation(stationKey) {
  const key = String(stationKey || '');
  if (!key) return null;
  return (
    generatorStations().find(
      (s) => s.stationKey === key || (s.groupMembers || []).includes(key)
    ) || null
  );
}

function findStationForUi(stationKey) {
  return findGroupedGeneratorStation(stationKey) || state.stations.find((x) => x.stationKey === stationKey) || null;
}

function runHistoryBindId(station) {
  const members = groupMemberKeysFor(station);
  return members
    .map(String)
    .sort()
    .join('|');
}

function splitRunEventId(id) {
  const raw = String(id || '');
  const i = raw.indexOf('::');
  if (i <= 0) {
    return { ownerStationKey: state.selectedKey, rawEventId: raw };
  }
  return { ownerStationKey: raw.slice(0, i), rawEventId: raw.slice(i + 2) };
}

function mergeCachedRunEvents() {
  const merged = {};
  for (const [sk, events] of Object.entries(cachedRunEventsByStation)) {
    for (const [eid, ev] of Object.entries(events || {})) {
      if (!ev || typeof ev !== 'object') continue;
      merged[`${sk}::${eid}`] = ev;
    }
  }
  return merged;
}

function filteredStations() {
  const q = state.query.trim().toLowerCase();
  let list = generatorStations();
  if (q) {
    list = list.filter((s) => {
      const code = (s.displayMaTram || s.profile.maTram || s.stationKey).toLowerCase();
      const aliases = (s.groupAliases || []).join(' ').toLowerCase();
      const name = (s.profile.tenTram || '').toLowerCase();
      const csht = (s.profile.maCsht || '').toLowerCase();
      const khoa = lockCodeForCsht(s.profile.maCsht).toLowerCase();
      return (
        code.includes(q) ||
        aliases.includes(q) ||
        name.includes(q) ||
        csht.includes(q) ||
        khoa.includes(q)
      );
    });
  }
  return [...list].sort((a, b) => {
    const pa = stationForecast(a) ?? Infinity;
    const pb = stationForecast(b) ?? Infinity;
    if (pa !== pb) return pa - pb;
    const ac = a.displayMaTram || a.profile.maTram || a.stationKey;
    const bc = b.displayMaTram || b.profile.maTram || b.stationKey;
    return ac.localeCompare(bc, 'vi');
  });
}

function normalizeAlertSource(raw) {
  const s = String(raw || '').trim().toLowerCase();
  // FMS service đã dừng — không còn phân loại FMS trên UI (kể cả lastSource cũ trong RTDB).
  if (s === 'fms_crawl' || s === 'fms' || s === 'service') return 'sms';
  if (s === 'sms') return 'sms';
  // Android cũ không ghi lastSource → coi như SMS
  return 'sms';
}

function alertSourceBadge(_source) {
  // Không hiện badge nguồn (FMS đã dừng; SMS là mặc định).
  return '';
}

function activeAlerts(deviceTypes) {
  const types = Array.isArray(deviceTypes) ? deviceTypes : [deviceTypes];
  const groupedByMember = new Map();
  for (const g of generatorStations()) {
    for (const mk of g.groupMembers || [g.stationKey]) {
      groupedByMember.set(mk, g);
    }
  }
  const best = new Map();
  for (const s of state.stations) {
    for (const deviceType of types) {
      const key = sanitizeKey(deviceType);
      const status = s.deviceStatus[key] || s.deviceStatus[deviceType];
      if (!status || status.lastAlertType !== 'SC') continue;
      const scAt = toNum(status.scAtMillis);
      const updatedAt = toNum(status.updatedAt) || 0;
      const source = normalizeAlertSource(status.lastSource);
      const groupKey = `${stationGroupKey(s)}|${deviceType}`;
      const grouped = groupedByMember.get(s.stationKey);
      const useGroupedFuel =
        !!grouped && String(deviceType || '').toUpperCase().includes('MAY_NO');
      const row = {
        stationKey: s.stationKey,
        maTram:
          (useGroupedFuel && (grouped.displayMaTram || grouped.profile?.maTram)) ||
          coreMaTram(s.profile.maTram || s.stationKey) ||
          s.profile.maTram ||
          s.stationKey,
        tenTram: (useGroupedFuel && grouped.profile?.tenTram) || s.profile.tenTram || '',
        alertAt: scAt || updatedAt,
        scEventTime: status.scEventTime || null,
        alarmCause: status.alarmCause || null,
        alarmDetail: status.alarmDetail || null,
        profile: useGroupedFuel ? grouped.profile : s.profile,
        stats: useGroupedFuel ? grouped.stats : s.stats,
        clearedBy: status.clearedBy || null,
        deviceType,
        source,
      };
      const prev = best.get(groupKey);
      if (!prev) {
        best.set(groupKey, row);
        continue;
      }
      // Cùng trạm (SL/UL): giữ bản SC mới hơn.
      if (row.alertAt > prev.alertAt) best.set(groupKey, row);
    }
  }
  return [...best.values()].sort((a, b) => a.maTram.localeCompare(b.maTram, 'vi'));
}

function deviceTypeShortLabel(deviceType) {
  const t = String(deviceType || '').toUpperCase();
  if (t === 'CELL_OOS') return 'CELL';
  if (t === 'SITE_OOS') return 'SITE';
  return '';
}

function editorLine(profile) {
  if (!profile.lastEditedBy && !profile.lastEditedAt) return null;
  const who = profile.lastEditedBy || '—';
  const when = profile.lastEditedAt ? formatMillis(profile.lastEditedAt) : '—';
  return `Cập nhật: ${who} · ${when}`;
}

/* ---------- Auth UI ---------- */

function showBoot(show) {
  const boot = $('#boot-screen');
  if (boot) boot.hidden = !show;
}

function showBlocked(show) {
  const el = $('#blocked-screen');
  if (el) el.hidden = !show;
  document.body.classList.toggle('is-blocked', show);
}

function showAuth(show) {
  showBoot(false);
  showBlocked(false);
  $('#auth-screen').hidden = !show;
  $('#app-shell').hidden = show;
  document.body.classList.toggle('is-auth', show);
}

function setAuthMode(mode) {
  state.authMode = mode === 'register' ? 'register' : 'login';
  const isReg = state.authMode === 'register';
  $$('.auth-tab').forEach((tab) => {
    const on = tab.dataset.authMode === state.authMode;
    tab.classList.toggle('active', on);
    tab.setAttribute('aria-selected', on ? 'true' : 'false');
  });
  const heading = $('#auth-heading');
  const sub = $('#auth-subheading');
  if (heading) heading.textContent = isReg ? 'Tạo tài khoản' : 'Chào mừng trở lại';
  if (sub) {
    sub.textContent = isReg
      ? 'Đăng ký để theo dõi trạm và cảnh báo'
      : 'Đăng nhập để tiếp tục quản lý trạm';
  }
  const nameField = $('#auth-name-field');
  const confirmField = $('#auth-confirm-field');
  if (nameField) nameField.hidden = !isReg;
  if (confirmField) confirmField.hidden = !isReg;
  const confirmInput = $('#auth-password-confirm');
  if (confirmInput) confirmInput.required = isReg;
  const pw = $('#auth-password');
  if (pw) pw.autocomplete = isReg ? 'new-password' : 'current-password';
  const label = $('.auth-submit-label');
  if (label) label.textContent = isReg ? 'Đăng ký' : 'Đăng nhập';
  showAuthError('');
}

function setAuthLoading(loading) {
  const btn = $('#auth-submit');
  btn.disabled = loading;
  $('.auth-submit-spinner').hidden = !loading;
  $('.auth-submit-label').style.opacity = loading ? '0.85' : '1';
}

function showAuthError(msg) {
  const el = $('#auth-error');
  el.textContent = msg;
  el.hidden = !msg;
}

function authErrorMessage(code) {
  switch (code) {
    case 'auth/invalid-email':
      return 'Email không hợp lệ.';
    case 'auth/user-not-found':
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
      return 'Email hoặc mật khẩu không đúng.';
    case 'auth/email-already-in-use':
      return 'Email này đã được đăng ký. Hãy đăng nhập.';
    case 'auth/weak-password':
      return 'Mật khẩu cần ít nhất 6 ký tự.';
    case 'auth/too-many-requests':
      return 'Thử quá nhiều lần. Vui lòng đợi rồi thử lại.';
    case 'auth/network-request-failed':
      return 'Lỗi mạng. Kiểm tra kết nối.';
    case 'auth/operation-not-allowed':
      return 'Chưa bật đăng nhập Email/Password trên Firebase Console.';
    case 'auth/user-disabled':
      return 'Tài khoản đã bị vô hiệu hóa.';
    default:
      return state.authMode === 'register'
        ? 'Không thể đăng ký. Thử lại.'
        : 'Không thể đăng nhập. Thử lại.';
  }
}

async function handleAuthSubmit(e) {
  e.preventDefault();
  const email = $('#auth-email').value.trim();
  const password = $('#auth-password').value;
  const isReg = state.authMode === 'register';
  showAuthError('');
  if (isReg) {
    const confirm = $('#auth-password-confirm')?.value || '';
    if (password !== confirm) {
      showAuthError('Mật khẩu nhập lại không khớp.');
      return;
    }
  }
  setAuthLoading(true);
  try {
    if (isReg) {
      const cred = await createUserWithEmailAndPassword(auth, email, password);
      const name = ($('#auth-display-name')?.value || '').trim();
      if (name) {
        try {
          await updateProfile(cred.user, { displayName: name });
          state.displayName = name;
        } catch (_) {
          /* ignore */
        }
      }
      toast('Đăng ký thành công');
    } else {
      await signInWithEmailAndPassword(auth, email, password);
      toast('Đã đăng nhập');
    }
  } catch (err) {
    showAuthError(authErrorMessage(err.code) || err.message || 'Không thể xác thực.');
  } finally {
    setAuthLoading(false);
  }
}

async function handleLogout() {
  await signOut(auth);
  state.stations = [];
  state.selectedKey = null;
  state.directoryUsers = {};
  stopUsersListener();
  toast('Đã đăng xuất');
}

/* ---------- Render ---------- */

function render() {
  // Chưa biết session — không đẩy sang login (tránh mất trạng thái mỗi lần mở app).
  if (!state.authReady) {
    showBoot(true);
    showBlocked(false);
    $('#auth-screen').hidden = true;
    $('#app-shell').hidden = true;
    document.body.classList.remove('is-auth');
    return;
  }
  if (!state.user) {
    showAuth(true);
    return;
  }
  // Đợi roles (blocked/admins) trước khi mở shell — tránh flash dữ liệu với user bị chặn.
  if (!state.rolesReady) {
    showBoot(true);
    showBlocked(false);
    $('#auth-screen').hidden = true;
    $('#app-shell').hidden = true;
    document.body.classList.remove('is-auth');
    return;
  }
  if (isBlockedUser()) {
    showBoot(false);
    showBlocked(true);
    $('#auth-screen').hidden = true;
    $('#app-shell').hidden = true;
    document.body.classList.remove('is-auth');
    state.selectedKey = null;
    state.sheetMode = null;
    stopRunHistoryListener();
    return;
  }
  showAuth(false);
  $('#user-label').textContent = currentUserLabel();
  const roleEl = $('#user-role');
  if (roleEl) {
    const role = roleLabel();
    roleEl.hidden = !role;
    roleEl.textContent = role;
    roleEl.classList.toggle('is-root', role === 'root');
    roleEl.classList.toggle('is-admin', role === 'admin');
  }
  const ver = $('#app-version');
  if (ver) {
    ver.hidden = false;
    ver.textContent = `bản ${APP_VERSION}`;
  }
  if (state.tab === 'stats' && !canViewStats()) {
    state.tab = 'stations';
  }
  if (
    state.sheetMode === 'history' &&
    state.selectedKey &&
    !canManageRunHistory()
  ) {
    state.selectedKey = null;
    state.sheetMode = null;
    stopRunHistoryListener();
  }

  $$('.nav-btn').forEach((btn) => {
    const tab = btn.dataset.tab;
    if (tab === 'stats') {
      btn.hidden = !canViewStats();
    }
    btn.classList.toggle('active', tab === state.tab);
  });
  $$('.panel').forEach((p) => {
    p.hidden = p.dataset.panel !== state.tab;
  });

  const sheetOpen =
    !!state.sheetMode &&
    (state.sheetMode === 'equipment' ||
      state.sheetMode === 'equipment-view' ||
      state.sheetMode === 'equipment-site-create' ||
      state.sheetMode === 'equipment-site-edit' ||
      state.sheetMode === 'edit' ||
      state.sheetMode === 'lock' ||
      state.sheetMode === 'station' ||
      state.sheetMode === 'history');

  if (state.tab === 'stations') {
    // Sheet mở: vẫn cập nhật detail; tránh rebuild list (giật scroll / nháy).
    if (!sheetOpen || state.sheetMode === 'history') renderStations();
  }
  if (state.tab === 'alerts') renderAlerts();
  if (state.tab === 'equipment') {
    const addCshtBtn = $('#equipment-add-csht-btn');
    if (addCshtBtn) addCshtBtn.hidden = !canManageStations();
    if (!sheetOpen || state.sheetMode === 'lock') {
      renderEquipmentList();
      renderEquipmentFind();
    } else if (state.equipmentFindOpen && state.sheetMode !== 'equipment') {
      renderEquipmentFind();
    }
  }
  if (state.tab === 'kho') renderEquipmentKho();
  if (state.tab === 'stats' && canViewStats()) renderStats();
  if (state.tab === 'settings') renderSettings();
  renderDetail();
}

function syncStatsFiltersUi(periodOptions) {
  const typeSel = $('#stats-period-type');
  const keySel = $('#stats-period-key');
  const keyWrap = $('#stats-period-wrap');
  const stSel = $('#stats-station');
  if (!typeSel || !keySel || !stSel) return;

  typeSel.value = state.statsPeriodType;
  const showKey = state.statsPeriodType !== 'all';
  keyWrap.hidden = !showKey;

  if (showKey) {
    const opts = periodOptions.length ? periodOptions : [];
    if (!state.statsPeriodKey || !opts.includes(state.statsPeriodKey)) {
      state.statsPeriodKey = opts[0] || '';
    }
    keySel.innerHTML = opts.length
      ? opts
          .map(
            (k) =>
              `<option value="${escapeAttr(k)}">${escapeHtml(
                formatPeriodLabel(k, state.statsPeriodType)
              )}</option>`
          )
          .join('')
      : `<option value="">—</option>`;
    keySel.value = state.statsPeriodKey;
  }

  const stations = generatorStations().sort((a, b) =>
    (a.displayMaTram || a.profile.maTram || a.stationKey).localeCompare(
      b.displayMaTram || b.profile.maTram || b.stationKey,
      'vi'
    )
  );
  const prev = state.statsStationKey;
  stSel.innerHTML =
    `<option value="">Tất cả trạm</option>` +
    stations
      .map((s) => {
        const label = s.displayMaTram || s.profile.maTram || s.stationKey;
        const gen = (s.profile.generatorName || '').trim();
        const text = gen ? `${label} · ${gen}` : label;
        return `<option value="${escapeAttr(s.stationKey)}">${escapeHtml(text)}</option>`;
      })
      .join('');
  stSel.value = stations.some((s) => s.stationKey === prev) ? prev : '';
  if (stSel.value !== prev) state.statsStationKey = stSel.value;
}

function buildStatsData() {
  const stations = generatorStations().map((s) => ({
    ...s,
    _forecastPercent: stationForecast(s),
  }));
  const preview = computeStats(stations, {
    periodType: state.statsPeriodType,
    periodKey: state.statsPeriodKey,
    stationKey: '',
  });
  syncStatsFiltersUi(preview.periodOptions);
  return computeStats(stations, {
    periodType: state.statsPeriodType,
    periodKey: state.statsPeriodType === 'all' ? '' : state.statsPeriodKey,
    stationKey: state.statsStationKey,
  });
}

function statsPeriodText(data) {
  return state.statsPeriodType === 'all'
    ? 'Tất cả thời gian'
    : formatPeriodLabel(data.periodKey, data.periodType);
}

function exportStatsExcel() {
  if (!canViewStats()) {
    toast('Chỉ admin hoặc root được xuất thống kê');
    return;
  }
  const data = buildStatsData();
  const periodText = statsPeriodText(data);
  const stationLabel = state.statsStationKey
    ? (() => {
        const s = findStationForUi(state.statsStationKey);
        return s?.displayMaTram || s?.profile?.maTram || state.statsStationKey;
      })()
    : 'Tat-ca-tram';

  const summaryRows = [
    ['Thống kê máy nổ'],
    ['Kỳ', periodText],
    ['Trạm', state.statsStationKey ? stationLabel : 'Tất cả trạm'],
    ['Xuất lúc', new Date().toLocaleString('vi-VN')],
    [],
    ['Chỉ số', 'Giá trị'],
    ['Thời gian chạy (phút)', data.totalMinutes],
    ['Thời gian chạy', formatMinutes(data.totalMinutes)],
    ['Số lần chạy', data.runCount],
    ['Số trạm trong phạm vi', data.stationCount],
    ['NL tiêu thụ ước tính (L)', data.totalFuelUsed != null ? Number(data.totalFuelUsed.toFixed(2)) : ''],
  ];

  const byStationRows = [
    ['Mã trạm', 'Tên trạm', 'Máy', 'Loại NL', 'Số lần', 'Phút chạy', 'Thời gian', 'NL dùng (L)'],
    ...data.byStation.map((r) => [
      r.maTram,
      r.tenTram || '',
      r.generatorName || '',
      fuelTypeLabel(r.fuelType),
      r.runs,
      r.minutes,
      formatMinutes(r.minutes),
      r.fuelKnown ? Number(r.fuelUsed.toFixed(2)) : '',
    ]),
  ];

  const fuelRows = [
    ['Loại nhiên liệu', 'Số trạm', 'Tiêu thụ kỳ (L)', 'Còn lại hiện tại (L)'],
    ...[
      ['gasoline', 'Xăng'],
      ['diesel', 'Dầu'],
      ['unknown', 'Chưa chọn loại'],
    ].map(([key, label]) => {
      const b = data.fuelByType[key];
      return [
        label,
        b.stations,
        b.consumedKnown ? Number(b.consumedL.toFixed(2)) : '',
        b.remainingKnown ? Number(b.remainingL.toFixed(2)) : '',
      ];
    }),
  ];

  const historyRows = [
    [
      'Mã trạm',
      'Tên trạm',
      'Máy',
      'Loại NL',
      'Bắt đầu',
      'Kết thúc',
      'Phút chạy',
      'Thời gian',
      'NL ước tính (L)',
    ],
    ...(data.runs || []).map((r) => {
      let fuel = '';
      if (r.fuelRate != null && r.fuelRate >= 0) {
        fuel = Number(((Math.max(0, r.minutes || 0) / 60) * r.fuelRate).toFixed(2));
      }
      return [
        r.maTram,
        r.tenTram || '',
        r.generatorName || '',
        fuelTypeLabel(r.fuelType),
        r.start,
        r.end,
        r.minutes,
        formatMinutes(r.minutes),
        fuel,
      ];
    }),
  ];

  const fileBase = [
    'thong-ke-may-no',
    safeFilePart(periodText),
    safeFilePart(stationLabel),
  ]
    .filter(Boolean)
    .join('_');

  downloadExcelWorkbook(
    [
      { name: 'Tom tat', rows: summaryRows },
      { name: 'Theo tram', rows: byStationRows },
      { name: 'Nhien lieu', rows: fuelRows },
      { name: 'Lich su chay', rows: historyRows },
    ],
    fileBase
  );
  toast('Đã tải file Excel');
}

function renderStats() {
  const root = $('#stats-root');
  if (!root) return;
  const exportBtn = $('#stats-export-excel');
  if (!canViewStats()) {
    root.innerHTML = `<p class="muted stats-empty">Chỉ admin hoặc root được xem thống kê.</p>`;
    if (exportBtn) exportBtn.hidden = true;
    return;
  }
  if (exportBtn) exportBtn.hidden = false;

  const data = buildStatsData();

  const periodText = statsPeriodText(data);

  const fuelTypes = [
    ['gasoline', 'Xăng'],
    ['diesel', 'Dầu'],
    ['unknown', 'Chưa chọn loại'],
  ];

  root.innerHTML = `
    <div class="stats-summary">
      <article class="stats-kpi">
        <span class="stats-kpi-l">Thời gian chạy</span>
        <strong class="stats-kpi-v">${escapeHtml(formatMinutes(data.totalMinutes))}</strong>
        <span class="stats-kpi-h">${escapeHtml(periodText)}</span>
      </article>
      <article class="stats-kpi">
        <span class="stats-kpi-l">Số lần chạy</span>
        <strong class="stats-kpi-v">${data.runCount}</strong>
        <span class="stats-kpi-h">${data.stationCount} trạm</span>
      </article>
      <article class="stats-kpi">
        <span class="stats-kpi-l">NL tiêu thụ (ước tính)</span>
        <strong class="stats-kpi-v">${escapeHtml(formatLiters(data.totalFuelUsed))}</strong>
        <span class="stats-kpi-h">theo định mức trạm</span>
      </article>
    </div>

    <section class="stats-card">
      <h3 class="stats-card-title">Thời gian chạy theo trạm</h3>
      ${
        data.byStation.length
          ? `<div class="stats-table-wrap"><table class="stats-table">
        <thead><tr><th>Trạm</th><th>Máy</th><th>Lần</th><th>Thời gian</th><th>NL dùng</th></tr></thead>
        <tbody>
          ${data.byStation
            .map(
              (r) => `<tr>
              <td><strong>${escapeHtml(r.maTram)}</strong><div class="muted tiny">${escapeHtml(
                r.tenTram || ''
              )}</div></td>
              <td>${escapeHtml(r.generatorName || '—')}</td>
              <td>${r.runs}</td>
              <td>${escapeHtml(formatMinutes(r.minutes))}</td>
              <td>${escapeHtml(r.fuelKnown ? formatLiters(r.fuelUsed) : '--')}</td>
            </tr>`
            )
            .join('')}
        </tbody>
      </table></div>`
          : `<p class="muted stats-empty">Không có lần chạy trong kỳ này.</p>`
      }
    </section>

    <section class="stats-card">
      <h3 class="stats-card-title">Nhiên liệu theo loại</h3>
      <div class="stats-fuel-grid">
        ${fuelTypes
          .map(([key, label]) => {
            const b = data.fuelByType[key];
            if (!b.stations && key === 'unknown') return '';
            return `<article class="stats-fuel-tile">
              <h4>${escapeHtml(label)}</h4>
              <p><span>Tiêu thụ kỳ</span><strong>${escapeHtml(
                b.consumedKnown ? formatLiters(b.consumedL) : '--'
              )}</strong></p>
              <p><span>Còn lại (hiện tại)</span><strong>${escapeHtml(
                b.remainingKnown ? formatLiters(b.remainingL) : '--'
              )}</strong></p>
              <p class="muted tiny">${b.stations} trạm</p>
            </article>`;
          })
          .join('')}
      </div>
      <p class="muted tiny stats-note">Còn lại = dự báo % × dung tích bình. Tiêu thụ = giờ chạy KP × định mức lít/giờ.</p>
    </section>

    <section class="stats-card">
      <h3 class="stats-card-title">Lịch sử chạy máy</h3>
      ${
        data.history.length
          ? `<div class="stats-history">
          ${data.history
            .map(
              (r) => `<article class="stats-hist-row">
              <div class="stats-hist-top">
                <strong>${escapeHtml(r.maTram)}</strong>
                <span>${escapeHtml(formatMinutes(r.minutes))}</span>
              </div>
              <div class="muted tiny">${escapeHtml(r.start)} → ${escapeHtml(r.end)}</div>
              <div class="muted tiny">${escapeHtml(r.generatorName || 'Máy chưa đặt tên')} · ${escapeHtml(
                fuelTypeLabel(r.fuelType)
              )}</div>
            </article>`
            )
            .join('')}
        </div>`
          : `<p class="muted stats-empty">Chưa có lịch sử KP máy nổ trong kỳ.</p>`
      }
    </section>
  `;
}

function fuelLevelClass(predicted) {
  if (predicted == null) return 'fuel-unknown';
  if (predicted < 10) return 'fuel-critical';
  if (predicted < 30) return 'fuel-low';
  if (predicted < 60) return 'fuel-mid';
  return 'fuel-ok';
}

/** Ngưỡng coi như đang ở đúng CSHT (mét) — hỗ trợ cập nhật thiết bị đúng trạm. */
const GEO_NEAR_M = 150;

function haversineMeters(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

function siteLatLng(rowOrSite) {
  if (!rowOrSite) return null;
  const lat = toNum(rowOrSite.lat);
  const lng = toNum(rowOrSite.long);
  if (lat == null || lng == null) return null;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat, lng };
}

function formatDistanceMeters(m) {
  if (m == null || !Number.isFinite(m)) return '—';
  if (m < 1000) return `${Math.round(m)} m`;
  const km = m / 1000;
  return `${km < 10 ? km.toFixed(1) : Math.round(km)} km`;
}

/** Google Maps chỉ đường tới lat/long (điểm xuất phát = vị trí hiện tại trên app Maps). */
function googleMapsDirectionsUrl(lat, lng) {
  const dest = `${Number(lat)},${Number(lng)}`;
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(dest)}&travelmode=driving`;
}

function openSiteDirections(rowOrSite) {
  const c = siteLatLng(rowOrSite);
  if (!c) {
    toast('Trạm chưa có tọa độ LAT/LONG');
    return;
  }
  const url = googleMapsDirectionsUrl(c.lat, c.lng);
  window.open(url, '_blank', 'noopener,noreferrer');
}

function siteDistanceMeters(rowOrSite) {
  const geo = state.geo;
  if (!geo || geo.lat == null || geo.lng == null) return null;
  const c = siteLatLng(rowOrSite);
  if (!c) return null;
  return haversineMeters(geo.lat, geo.lng, c.lat, c.lng);
}

function isEquipmentNearestFilter() {
  return state.equipmentGeoFilter === 'nearest' && !!state.geo;
}

/** Gần nhất: chỉ giữ 1 CSHT gần GPS nhất (có tọa độ). */
function applyEquipmentNearestFilter(list) {
  if (!isEquipmentNearestFilter()) return list;
  let best = null;
  let bestDist = Infinity;
  for (const row of list) {
    const d = siteDistanceMeters(row);
    if (d == null) continue;
    if (d < bestDist) {
      bestDist = d;
      best = row;
    }
  }
  return best ? [best] : [];
}

function syncEquipmentGeoFilterControl() {
  const sel = $('#equipment-geo-filter');
  if (!sel) return;
  sel.disabled = !!state.geoLocating;
  if (sel.value !== state.equipmentGeoFilter) sel.value = state.equipmentGeoFilter;
}

function requestEquipmentGeoForNearest() {
  if (!navigator.geolocation) {
    toast('Thiết bị không hỗ trợ GPS');
    state.equipmentGeoFilter = 'all';
    syncEquipmentGeoFilterControl();
    renderEquipmentList();
    return;
  }
  if (state.geoLocating) return;
  state.geoLocating = true;
  syncEquipmentGeoFilterControl();
  renderEquipmentList();
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      state.geoLocating = false;
      state.geo = {
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
        accuracy: pos.coords.accuracy,
        at: Date.now(),
      };
      state.equipmentGeoFilter = 'nearest';
      syncEquipmentGeoFilterControl();
      renderEquipmentList();
      toast('Đã lấy vị trí — danh sách theo khoảng cách gần nhất');
    },
    (err) => {
      state.geoLocating = false;
      state.equipmentGeoFilter = 'all';
      syncEquipmentGeoFilterControl();
      renderEquipmentList();
      const code = err && err.code;
      const msg =
        code === 1
          ? 'Chưa cấp quyền vị trí — hãy cho phép trong trình duyệt/OS'
          : code === 2
            ? 'Không xác định được vị trí'
            : code === 3
              ? 'Hết thời gian lấy GPS'
              : 'Không lấy được GPS';
      toast(msg);
    },
    { enableHighAccuracy: true, timeout: 20000, maximumAge: 30000 }
  );
}

function onEquipmentGeoFilterChange(value) {
  const next = value === 'nearest' ? 'nearest' : 'all';
  if (next === 'all') {
    state.equipmentGeoFilter = 'all';
    state.geoLocating = false;
    syncEquipmentGeoFilterControl();
    renderEquipmentList();
    return;
  }
  // Gần nhất: lấy GPS (làm mới mỗi lần chọn) rồi sắp xếp.
  state.equipmentGeoFilter = 'nearest';
  requestEquipmentGeoForNearest();
}

function renderStationsSummary(list) {
  const el = $('#stations-summary');
  if (!el) return;
  if (!list.length && !state.query.trim()) {
    el.hidden = true;
    el.innerHTML = '';
    return;
  }
  const sc = list.filter((s) => s.mayNoLastAlertType === 'SC').length;
  const low = list.filter((s) => {
    const p = stationForecast(s);
    return p != null && p < 30;
  }).length;
  el.hidden = false;
  el.innerHTML = `
    <div class="stat-pill"><span class="stat-n">${list.length}</span><span class="stat-l">trạm</span></div>
    <div class="stat-pill ${sc ? 'is-warn' : ''}"><span class="stat-n">${sc}</span><span class="stat-l">đang SC</span></div>
    <div class="stat-pill ${low ? 'is-fuel' : ''}"><span class="stat-n">${low}</span><span class="stat-l">NL thấp</span></div>
  `;
}

function renderStations() {
  const list = filteredStations();
  const root = $('#stations-list');
  const empty = $('#stations-empty');
  renderStationsSummary(list);

  if (!list.length) {
    root.innerHTML = '';
    empty.hidden = false;
    if (state.query.trim()) {
      empty.innerHTML = `
        <p class="empty-title">Không tìm thấy trạm</p>
        <p class="empty-desc">Thử mã hoặc tên khác.</p>`;
    } else {
      empty.innerHTML = `<p class="empty-title">Đang tải...</p>`;
    }
    return;
  }
  empty.hidden = true;
  withPreservedScroll(root, () => {
  root.innerHTML = list
    .map((s, index) => {
      const code = s.displayMaTram || s.profile.maTram || s.stationKey;
      const name = s.profile.tenTram || 'Chưa có tên site';
      const maCsht = (s.profile.maCsht || '').trim();
      const generator = (s.profile.generatorName || '').trim();
      const addr = s.profile.diaChi || 'Chưa có địa chỉ';
      const predicted = stationForecast(s);
      const fuelClass = fuelLevelClass(predicted);
      const fuelLabel = predicted == null ? '--' : formatPercent(predicted);
      const since = formatMinutes(s.stats.runMinutesSinceRefuel);
      // Gần nhất / Tổng: chỉ từ KP MAY_NO (cùng nguồn với Chi tiết lịch sử).
      // Không dùng stats.lastRunMinutes — backend có thể lẫn KP nguồn điện (POWER_AC).
      const mayNoRuns = [...(s.runs || [])].sort((a, b) => (b.at || 0) - (a.at || 0));
      const lastRun = mayNoRuns[0] || null;
      const totalFromRuns = mayNoRuns.reduce((sum, r) => sum + (Number(r.minutes) || 0), 0);
      const total =
        mayNoRuns.length > 0
          ? formatMinutes(totalFromRuns)
          : formatMinutes(s.stats.totalRunMinutes);
      const last = lastRun
        ? `${formatMinutes(lastRun.minutes)}${lastRun.at ? ` · ${formatMillis(lastRun.at)}` : ''}`
        : '--';
      const genLabel = generator || 'chưa đặt tên';
      const active = s.mayNoLastAlertType === 'SC';
      const historyBtn = canManageRunHistory()
        ? `<button type="button" class="btn station-action-btn" data-action="history" data-key="${escapeAttr(
            s.stationKey
          )}">Chi tiết</button>`
        : '';
      const adminBtns = canManageStations()
        ? `<button type="button" class="btn-outline station-action-btn" data-action="station" data-key="${escapeAttr(
            s.stationKey
          )}">Sửa trạm</button>
           <button type="button" class="btn-text danger station-action-btn" data-action="delete" data-key="${escapeAttr(
             s.stationKey
           )}">Xóa</button>`
        : '';
      const footerBtns = [historyBtn, adminBtns].filter(Boolean).join('');
      return `<article class="station-card ${fuelClass}${active ? ' is-sc' : ''}" data-key="${escapeAttr(
        s.stationKey
      )}" style="--i:${index}">
        <div class="station-accent" aria-hidden="true"></div>
        <header class="station-top">
          <div class="station-id">
            <span class="station-code">${escapeHtml(code)}</span>
            ${active ? '<span class="badge badge-sc">SC</span>' : ''}
          </div>
          <div class="station-fuel ${fuelClass}" title="Dự báo nhiên liệu">
            <span class="fuel-label">NL</span>
            <span class="fuel-value">${escapeHtml(fuelLabel)}</span>
          </div>
        </header>
        <p class="station-name">${escapeHtml(name)}</p>
        <p class="station-addr">${escapeHtml(addr)}</p>

        <div class="station-kv">
          <div class="station-kv-row">
            <span class="station-kv-l">CSHT</span>
            <strong class="station-kv-v">${escapeHtml(maCsht || '—')}</strong>
          </div>
          <div class="station-kv-row station-kv-action">
            <div class="station-kv-text">
              <span class="station-kv-l">Máy</span>
              <strong class="station-kv-v">${escapeHtml(genLabel)}</strong>
            </div>
            <button type="button" class="btn-outline station-action-btn" data-action="edit" data-key="${escapeAttr(
              s.stationKey
            )}">Cập nhật MN</button>
          </div>
        </div>

        <div class="station-metrics">
          <div class="station-metric">
            <span class="station-metric-l">Đã chạy</span>
            <strong>${escapeHtml(since)}</strong>
          </div>
          <div class="station-metric">
            <span class="station-metric-l">Tổng</span>
            <strong>${escapeHtml(total)}</strong>
          </div>
          <div class="station-metric station-metric-wide">
            <span class="station-metric-l">Gần nhất</span>
            <strong>${escapeHtml(last)}</strong>
          </div>
        </div>
        ${
          footerBtns
            ? `<div class="station-footer">${footerBtns}</div>`
            : ''
        }
      </article>`;
    })
    .join('');
  });
  root.classList.add('is-settled');
}

function renderAlerts() {
  if (state.alertTab >= ALERT_TABS.length) state.alertTab = 0;
  const tabs = $('#alert-tabs');
  tabs.innerHTML = ALERT_TABS.map(
    (t, i) =>
      `<button type="button" class="chip ${i === state.alertTab ? 'active' : ''}" data-alert-tab="${i}">${escapeHtml(
        t.title
      )}</button>`
  ).join('');

  const cfg = ALERT_TABS[state.alertTab];
  const types = cfg.deviceTypes || [cfg.id];
  const alerts = activeAlerts(types);
  const multiType = types.length > 1;
  const root = $('#alerts-list');
  const empty = $('#alerts-empty');
  if (!alerts.length) {
    root.innerHTML = '';
    empty.hidden = false;
    empty.textContent = 'Không có cảnh báo đang active.';
    return;
  }
  empty.hidden = true;
  root.innerHTML = alerts
    .map((a) => {
      const runningMs = a.alertAt > 0 ? state.tick - a.alertAt : 0;
      const overLong = cfg.showFuel && runningMs > LONG_RUN_MS;
      const predicted = cfg.showFuel
        ? forecastFuelPercentDuringActiveAlert(a.profile, a.stats, a.alertAt)
        : null;
      const lowFuel = cfg.showFuel && predicted != null && predicted < LOW_FUEL_PERCENT;
      const warn = overLong || lowFuel;
      const when = (a.scEventTime && a.scEventTime.trim()) || formatMillis(a.alertAt);
      const ago = a.alertAt > 0 ? formatDuration(runningMs) : '--';
      const typeLabel = multiType ? deviceTypeShortLabel(a.deviceType) : '';
      const typeBadge = typeLabel
        ? `<span class="badge badge-device">${escapeHtml(typeLabel)}</span>`
        : '';
      const fuelLine =
        !cfg.showFuel
          ? ''
          : predicted == null
            ? `<p class="forecast">Chưa đủ dữ liệu để dự báo</p>`
            : `<p class="forecast ${warn ? 'danger' : ''}">Dự báo nhiên liệu còn lại: ${formatPercent(predicted)}</p>`;
      const warnBtn = warn
        ? `<button type="button" class="warn-dot" title="Cảnh báo" data-warn="${escapeAttr(
            JSON.stringify({ overLong, lowFuel })
          )}">!</button>`
        : '';
      const hasDetail =
        !!(a.alarmCause && String(a.alarmCause).trim()) ||
        !!(a.alarmDetail && String(a.alarmDetail).trim());
      const detailBtn = hasDetail
        ? `<button type="button" class="btn-text" data-alarm-detail="${escapeAttr(
            JSON.stringify({
              cause: a.alarmCause || '',
              detail: a.alarmDetail || '',
              title: `${a.maTram} · ${a.tenTram}`,
            })
          )}">Chi tiết</button>`
        : '';
      const dismissBtn = canDismissAlerts()
        ? `<button type="button" class="btn-text danger" data-dismiss="${escapeAttr(
            a.stationKey
          )}" data-device="${escapeAttr(a.deviceType)}">Xóa</button>`
        : '';
      const actions =
        detailBtn || dismissBtn
          ? `<div class="row-actions">${detailBtn}${dismissBtn}</div>`
          : '';
      return `<article class="card alert-card ${warn ? 'is-warn' : ''}">
        <div class="card-title-row">
          <h3>${escapeHtml(a.maTram)} · ${escapeHtml(a.tenTram)}</h3>
          ${typeBadge}
          ${warnBtn}
        </div>
        <p class="muted ${warn ? 'danger' : ''}">Lúc: ${escapeHtml(when)} · ${escapeHtml(ago)}</p>
        ${fuelLine}
        ${actions}
      </article>`;
    })
    .join('');
}

function renderSettings() {
  const emailEl = $('#settings-email');
  const nameEl = $('#settings-name');
  const roleEl = $('#settings-role');
  const avatarEl = $('#settings-avatar');
  if (!emailEl) return;

  const name = currentUserLabel();
  const email = state.user?.email || '—';
  emailEl.textContent = email;
  nameEl.textContent = name;

  const role = roleLabel();
  const roleText = role === 'root' ? 'Root' : role === 'admin' ? 'Admin' : 'User';
  roleEl.textContent = roleText;
  roleEl.classList.toggle('is-root', role === 'root');
  roleEl.classList.toggle('is-admin', role === 'admin');
  roleEl.classList.toggle('is-user', !role);

  if (avatarEl) {
    const initial = (name || email || '?').trim().charAt(0).toUpperCase() || '?';
    avatarEl.textContent = initial;
    avatarEl.classList.toggle('is-root', role === 'root');
    avatarEl.classList.toggle('is-admin', role === 'admin');
  }

  renderAdminRoles();
  renderUserModeration();
  syncReportSettingsForm();
}

function reportSettingsStorageKey() {
  return 'htvl-report-settings';
}

function readLocalReportSettings(uid = state.user?.uid) {
  const parse = (raw) => {
    try {
      const data = JSON.parse(raw || '{}');
      return {
        reportEmail: String(data.reportEmail || '').trim(),
        donViQuanLy: String(data.donViQuanLy || '').trim(),
      };
    } catch {
      return { reportEmail: '', donViQuanLy: '' };
    }
  };
  const shared = parse(localStorage.getItem(reportSettingsStorageKey()));
  if (shared.reportEmail || shared.donViQuanLy) return shared;
  if (!uid) return shared;
  return parse(localStorage.getItem(`htvl-report-settings:${uid}`));
}

function writeLocalReportSettings(reportEmail, donViQuanLy) {
  localStorage.setItem(reportSettingsStorageKey(), JSON.stringify({ reportEmail, donViQuanLy }));
}

function syncReportSettingsForm() {
  const emailInput = $('#report-email');
  const orgInput = $('#report-org');
  const saveBtn = $('#report-settings-save');
  const canEdit = canEditReportSettings();
  if (emailInput) {
    emailInput.disabled = !canEdit;
    if (document.activeElement !== emailInput && emailInput.value !== state.reportEmail) {
      emailInput.value = state.reportEmail;
    }
  }
  if (orgInput) {
    orgInput.disabled = !canEdit;
    if (document.activeElement !== orgInput && orgInput.value !== state.donViQuanLy) {
      orgInput.value = state.donViQuanLy;
    }
  }
  if (saveBtn) saveBtn.hidden = !canEdit;
}

async function saveReportSettings(event) {
  event?.preventDefault();
  if (!canEditReportSettings()) {
    toast('Chỉ admin hoặc root được sửa');
    return;
  }
  const reportEmail = String($('#report-email')?.value || '').trim();
  const donViQuanLy = String($('#report-org')?.value || '').trim();
  if (reportEmail && !reportEmail.includes('@')) {
    toast('Email không hợp lệ');
    return;
  }
  state.reportEmail = reportEmail;
  state.donViQuanLy = donViQuanLy;
  state.reportSettingsFromCloud = true;
  writeLocalReportSettings(reportEmail, donViQuanLy);
  try {
    await update(ref(db, 'settings/report'), {
      reportEmail,
      donViQuanLy,
      updatedAt: serverTimestamp(),
      updatedByUid: state.user.uid,
    });
    toast('Đã lưu thông tin báo cáo');
  } catch (e) {
    toast('Đã lưu trên máy này. Chưa đồng bộ được lên cloud');
  }
}

let reportMigrateStarted = false;

async function ensureSharedReportSettings() {
  if (reportMigrateStarted || !state.user || !canEditReportSettings() || state.reportSettingsFromCloud) return;
  reportMigrateStarted = true;
  try {
    const sharedSnap = await get(ref(db, 'settings/report'));
    const shared = sharedSnap.val() || {};
    if (String(shared.reportEmail || '').trim() || String(shared.donViQuanLy || '').trim()) return;
    const ownSnap = await get(ref(db, `users/${state.user.uid}`));
    const own = ownSnap.val() || {};
    const reportEmail = String(own.reportEmail || '').trim();
    const donViQuanLy = String(own.donViQuanLy || '').trim();
    if (!reportEmail && !donViQuanLy) return;
    await update(ref(db, 'settings/report'), {
      reportEmail,
      donViQuanLy,
      updatedAt: serverTimestamp(),
      updatedByUid: state.user.uid,
    });
  } catch {
    reportMigrateStarted = false;
  }
}

function bindReportSettingsListener(user) {
  if (unsubReportSettings) {
    unsubReportSettings();
    unsubReportSettings = null;
  }
  const local = readLocalReportSettings(user.uid);
  state.reportEmail = local.reportEmail;
  state.donViQuanLy = local.donViQuanLy;
  unsubReportSettings = onValue(ref(db, 'settings/report'), (snap) => {
    const val = snap.val() || {};
    const hasShared =
      Object.prototype.hasOwnProperty.call(val, 'reportEmail') ||
      Object.prototype.hasOwnProperty.call(val, 'donViQuanLy');
    if (hasShared) {
      state.reportSettingsFromCloud = true;
      state.reportEmail = String(val.reportEmail || '').trim();
      state.donViQuanLy = String(val.donViQuanLy || '').trim();
      writeLocalReportSettings(state.reportEmail, state.donViQuanLy);
    }
    if (state.tab === 'settings') syncReportSettingsForm();
    ensureSharedReportSettings();
  });
}

function stopReportSettingsListener() {
  if (unsubReportSettings) {
    unsubReportSettings();
    unsubReportSettings = null;
  }
  reportMigrateStarted = false;
  state.reportEmail = '';
  state.donViQuanLy = '';
  state.reportSettingsFromCloud = false;
}

function renderAdminRoles() {
  const box = $('#admin-roles');
  const list = $('#admin-list');
  if (!box || !list) return;
  const show = isRootUser();
  box.hidden = !show;
  if (!show) return;

  const adminRows = Object.entries(state.admins).map(([uid, info]) => ({
    kind: 'active',
    key: uid,
    email: info.email || uid,
    meta: info.grantedBy ? `bởi ${info.grantedBy}` : 'admin',
  }));
  const pendingRows = Object.entries(state.pendingAdmins).map(([key, info]) => ({
    kind: 'pending',
    key,
    email: info.email || key,
    meta: 'chờ đăng nhập lần đầu',
  }));
  const rows = [...adminRows, ...pendingRows].sort((a, b) =>
    a.email.localeCompare(b.email, 'vi')
  );

  if (!rows.length) {
    list.innerHTML = `<p class="muted tiny">Chưa cấp admin nào.</p>`;
    return;
  }
  list.innerHTML = rows
    .map(
      (r) => `<div class="admin-row">
        <div>
          <strong>${escapeHtml(r.email)}</strong>
          <div class="muted tiny">${escapeHtml(r.meta)}</div>
        </div>
        <button type="button" class="btn-text danger" data-revoke-admin="${escapeAttr(r.key)}" data-revoke-kind="${escapeAttr(
          r.kind
        )}">Thu hồi</button>
      </div>`
    )
    .join('');
}

function findUidByEmail(email) {
  const want = normalizeEmail(email);
  for (const [uid, u] of Object.entries(state.directoryUsers)) {
    if (normalizeEmail(u?.email) === want) return uid;
  }
  return null;
}

function renderUserModeration() {
  const box = $('#user-moderation');
  const list = $('#user-mod-list');
  if (!box || !list) return;
  const show = canManageUserBlocks();
  box.hidden = !show;
  if (!show) return;

  if (canManageUserBlocks()) bindUsersListener();

  const rows = [];
  const seen = new Set();

  for (const [uid, info] of Object.entries(state.blocked)) {
    const email = info.email || uid;
    seen.add(normalizeEmail(email));
    rows.push({
      uid,
      email,
      name: state.directoryUsers[uid]?.displayName || '',
      status: 'blocked',
      meta: info.blockedBy ? `chặn bởi ${info.blockedBy}` : 'đã chặn',
      canAct: canBlockTarget(uid, email),
    });
  }
  for (const [key, info] of Object.entries(state.pendingBlocked)) {
    const email = info.email || key;
    const em = normalizeEmail(email);
    if (seen.has(em)) continue;
    seen.add(em);
    rows.push({
      uid: '',
      email,
      emailKey: key,
      name: '',
      status: 'pending-block',
      meta: 'chờ đăng nhập · đã đánh dấu chặn',
      canAct: canBlockTarget('', email),
    });
  }
  for (const [uid, u] of Object.entries(state.directoryUsers)) {
    const email = u?.email || '';
    const em = normalizeEmail(email);
    if (!em || seen.has(em)) continue;
    if (em === normalizeEmail(ROOT_EMAIL)) continue;
    seen.add(em);
    const isAdmin = !!state.admins[uid];
    rows.push({
      uid,
      email,
      name: u.displayName || '',
      status: isAdmin ? 'admin' : 'user',
      meta: isAdmin ? 'admin' : 'user',
      canAct: canBlockTarget(uid, email),
    });
  }

  rows.sort((a, b) => {
    const rank = { blocked: 0, 'pending-block': 1, user: 2, admin: 3 };
    const d = (rank[a.status] ?? 9) - (rank[b.status] ?? 9);
    if (d !== 0) return d;
    return a.email.localeCompare(b.email, 'vi');
  });

  if (!rows.length) {
    list.innerHTML = `<p class="muted tiny">Chưa có user nào trong danh bạ. User sẽ xuất hiện sau khi đăng ký/đăng nhập.</p>`;
    return;
  }

  list.innerHTML = rows
    .map((r) => {
      const blocked = r.status === 'blocked' || r.status === 'pending-block';
      const statusLabel =
        r.status === 'blocked'
          ? 'Đã chặn'
          : r.status === 'pending-block'
            ? 'Chờ chặn'
            : r.status === 'admin'
              ? 'Admin'
              : 'User';
      let action = '';
      if (r.canAct) {
        if (blocked) {
          action = `<button type="button" class="btn-text" data-unblock-user="${escapeAttr(
            r.uid || r.emailKey || ''
          )}" data-unblock-kind="${escapeAttr(r.uid ? 'active' : 'pending')}">Bỏ chặn</button>`;
        } else {
          action = `<button type="button" class="btn-text danger" data-block-user="${escapeAttr(
            r.uid
          )}" data-block-email="${escapeAttr(r.email)}">Chặn</button>`;
        }
      }
      return `<div class="admin-row">
        <div>
          <strong>${escapeHtml(r.email)}</strong>
          <div class="muted tiny">${escapeHtml(
            [r.name, statusLabel, r.meta].filter(Boolean).join(' · ')
          )}</div>
        </div>
        ${action}
      </div>`;
    })
    .join('');
}

function buildRunHistory(eventsMap, station) {
  const extracted = extractMayNoRuns(eventsMap);
  const rows = extracted.map((r) => ({
    id: r.id,
    active: false,
    start: r.start,
    end: r.end,
    minutes: r.minutes,
    sortAt: r.at || r.receivedAt || 0,
    receivedAt: r.receivedAt || 0,
    label: 'Đã chạy',
  }));

  if (station?.mayNoLastAlertType === 'SC' && station.mayNoScAtMillis > 0) {
    const status = station.deviceStatus?.MAY_NO_EAS || {};
    const start = status.scEventTime || formatMillis(station.mayNoScAtMillis);
    const activeMin = Math.max(0, Math.floor((Date.now() - station.mayNoScAtMillis) / 60_000));
    rows.push({
      id: 'active-sc',
      active: true,
      start,
      end: 'đang chạy',
      minutes: activeMin,
      sortAt: station.mayNoScAtMillis,
      receivedAt: station.mayNoScAtMillis,
      label: 'Đang chạy',
    });
  }

  rows.sort((a, b) => b.sortAt - a.sortAt);
  const completedMinutes = extracted.reduce((sum, r) => sum + (Number(r.minutes) || 0), 0);
  return {
    rows: rows.slice(0, RUN_HISTORY_LIMIT),
    completedCount: extracted.length,
    completedMinutes,
    shownCount: Math.min(rows.length, RUN_HISTORY_LIMIT),
  };
}

function updateHistorySummary(station, historyMeta) {
  const sinceEl = $('#history-since');
  const totalEl = $('#history-total');
  const hintEl = document.querySelector('#detail-history-panel .sheet-block-hint');
  if (!station) return;
  const completedMinutes = historyMeta?.completedMinutes;
  const total =
    completedMinutes != null && completedMinutes > 0
      ? completedMinutes
      : (station.runs || []).reduce((sum, r) => sum + (Number(r.minutes) || 0), 0) ||
        station.stats?.totalRunMinutes;
  if (sinceEl) sinceEl.textContent = formatMinutes(station.stats?.runMinutesSinceRefuel);
  if (totalEl) totalEl.textContent = formatMinutes(total);
  if (hintEl) {
    const n = historyMeta?.completedCount;
    if (n == null) {
      hintEl.textContent = 'Mới nhất trước';
    } else if (historyMeta.shownCount < n) {
      hintEl.textContent = `${n} lần · hiện ${historyMeta.shownCount} mới nhất`;
    } else {
      hintEl.textContent = n ? `${n} lần chạy` : 'Chưa có KP';
    }
  }
}

function renderRunHistory() {
  const el = $('#detail-run-history');
  if (!el) return;
  if (state.runHistoryLoading && state.runHistory.length === 0) {
    el.innerHTML = `<p class="muted run-history-empty">Đang tải...</p>`;
    return;
  }
  if (!state.runHistory.length) {
    el.innerHTML = `<p class="muted run-history-empty">Chưa có lần chạy hoàn tất (KP máy nổ).</p>`;
    return;
  }
  const canManage = canManageRunHistory();
  el.innerHTML = state.runHistory
    .map((r) => {
      const dur =
        r.minutes == null ? '--' : r.active ? `~${formatMinutes(r.minutes)}` : formatMinutes(r.minutes);
      const range = `${escapeHtml(r.start)} → ${escapeHtml(r.end)}`;
      const actions =
        canManage && !r.active
          ? `<div class="run-row-actions">
              <button type="button" class="btn-text run-edit-btn" data-edit-run="${escapeAttr(
                r.id
              )}" data-minutes="${escapeAttr(String(r.minutes ?? ''))}">Sửa</button>
              <button type="button" class="btn-text danger run-del-btn" data-del-run="${escapeAttr(
                r.id
              )}">Xóa</button>
            </div>`
          : '';
      return `<article class="run-row ${r.active ? 'is-active' : ''}">
        <div class="run-row-top">
          <div class="run-row-range">${range}</div>
          <div class="run-row-dur">${escapeHtml(dur)}</div>
        </div>
        <div class="run-row-meta">${escapeHtml(r.label)}</div>
        ${actions}
      </article>`;
    })
    .join('');
}

function stopRunHistoryListener() {
  for (const unsub of unsubRunHistoryList) {
    try {
      unsub();
    } catch (_) {
      /* ignore */
    }
  }
  unsubRunHistoryList = [];
  cachedRunEventsByStation = {};
  cachedRunEvents = {};
  state.runHistory = [];
  state.runHistoryKey = null;
  state.runHistoryLoading = false;
}

function refreshRunHistoryFromCache(station) {
  if (!station) return;
  const bindId = runHistoryBindId(station);
  if (state.runHistoryKey !== bindId) return;
  const built = buildRunHistory(cachedRunEvents, station);
  state.runHistory = built.rows;
  updateHistorySummary(station, built);
  renderRunHistory();
}

function bindRunHistory(stationKey) {
  if (!stationKey) {
    stopRunHistoryListener();
    renderRunHistory();
    return;
  }
  const station = findStationForUi(stationKey);
  const seed = station || { stationKey, profile: { maTram: stationKey } };
  const members = groupMemberKeysFor(seed);
  const bindId = members
    .map(String)
    .sort()
    .join('|');
  if (state.runHistoryKey === bindId && unsubRunHistoryList.length) {
    refreshRunHistoryFromCache(station || seed);
    return;
  }
  stopRunHistoryListener();
  state.runHistoryKey = bindId;
  state.runHistoryLoading = true;
  renderRunHistory();

  for (const mk of members) {
    const unsub = onValue(ref(db, `stations/${mk}/events`), (snap) => {
      cachedRunEventsByStation[mk] = snap.val() || {};
      cachedRunEvents = mergeCachedRunEvents();
      state.runHistoryLoading = false;
      refreshRunHistoryFromCache(findStationForUi(stationKey) || seed);
    });
    unsubRunHistoryList.push(unsub);
  }
}

function openStationSheet(stationKey, mode) {
  if (mode === 'history' && !canManageRunHistory()) {
    toast('Chỉ admin hoặc root được xem/sửa lịch sử chạy máy');
    return;
  }
  if ((mode === 'station' || mode === 'delete') && !canManageStations()) {
    toast('Chỉ admin hoặc root được sửa/xóa trạm');
    return;
  }
  if (mode === 'delete') {
    deleteStation(stationKey);
    return;
  }
  state.selectedKey = stationKey;
  state.sheetMode = mode;
  const sheet = $('#detail-sheet');
  if (sheet) {
    sheet.dataset.bound = '';
    sheet.dataset.mode = mode;
  }
  if (mode !== 'history') stopRunHistoryListener();
  render();
}

async function deleteRunHistoryEvent(eventId) {
  if (!canManageRunHistory() || !state.selectedKey || !eventId || eventId === 'active-sc') {
    toast('Không thể xóa mục này');
    return;
  }
  if (!confirm('Xóa lần chạy này khỏi lịch sử?\nKhông tự chỉnh lại tổng giờ chạy đã cộng.')) return;
  const { ownerStationKey, rawEventId } = splitRunEventId(eventId);
  if (!ownerStationKey || !rawEventId) {
    toast('Không xác định được bản ghi lịch sử');
    return;
  }
  try {
    await remove(ref(db, `stations/${ownerStationKey}/events/${rawEventId}`));
    toast('Đã xóa lịch sử chạy');
  } catch (e) {
    toast('Xóa thất bại: ' + (e.message || e));
  }
}

async function editRunHistoryEvent(eventId, currentMinutes) {
  if (!canManageRunHistory() || !state.selectedKey || !eventId || eventId === 'active-sc') {
    toast('Không thể sửa mục này');
    return;
  }
  const raw = prompt('Thời gian chạy (phút):', String(currentMinutes ?? ''));
  if (raw == null) return;
  const minutes = Number(String(raw).trim().replace(',', '.'));
  if (!Number.isFinite(minutes) || minutes < 0) {
    toast('Số phút không hợp lệ');
    return;
  }
  const rounded = Math.round(minutes);
  const { ownerStationKey, rawEventId } = splitRunEventId(eventId);
  if (!ownerStationKey || !rawEventId) {
    toast('Không xác định được bản ghi lịch sử');
    return;
  }
  try {
    await update(ref(db, `stations/${ownerStationKey}/events/${rawEventId}`), {
      durationMinutesEffective: rounded,
      durationMinutesFromRange: rounded,
      durationToken: `${rounded}p`,
      editedAt: serverTimestamp(),
      editedBy: currentUserLabel(),
      editedByUid: state.user.uid,
    });
    toast('Đã cập nhật thời gian chạy');
  } catch (e) {
    toast('Sửa thất bại: ' + (e.message || e));
  }
}

function equipmentHistoryActionLabel(action) {
  if (action === 'moved_to_kho') return 'Thu hồi';
  if (action === 'restored') return 'Điều chuyển';
  if (action === 'created') return 'Thêm';
  if (action === 'updated') return 'Sửa';
  if (action === 'deleted') return 'Xóa';
  return action || '—';
}

function equipmentHistoryListHtml(history) {
  const hist = sortEquipmentHistoryEntries(history);
  if (!hist.length) return '<li>Chưa có lịch sử</li>';
  return hist
    .map((h) => {
      const where = [formatMaTram(h.maTram), h.csht].filter(Boolean).join(' · ');
      return `<li>${escapeHtml(formatMillis(Number(h.at)))} · ${escapeHtml(
        equipmentHistoryActionLabel(h.action)
      )} · ${escapeHtml(h.by || '—')}${where ? ` · ${escapeHtml(where)}` : ''}${
        h.note ? ` — ${escapeHtml(h.note)}` : ''
      }</li>`;
    })
    .join('');
}

function equipmentViewFieldsHtml(typeDef, device) {
  const rows = [];
  for (const f of typeDef?.fields || []) {
    const raw = device?.[f.key];
    const val = equipmentFieldDisplayValue(f, raw);
    if (!val) continue;
    rows.push(
      `<div class="eq-view-row"><span class="eq-view-l">${escapeHtml(f.label || f.key)}</span><span class="eq-view-v">${escapeHtml(
        val
      )}</span></div>`
    );
  }
  if (device?.lastEditedBy || device?.lastEditedAt) {
    rows.push(
      `<div class="eq-view-row"><span class="eq-view-l">Cập nhật gần nhất</span><span class="eq-view-v">${escapeHtml(
        [device.lastEditedBy, device.lastEditedAt ? formatMillis(Number(device.lastEditedAt)) : '']
          .filter(Boolean)
          .join(' · ')
      )}</span></div>`
    );
  }
  return rows.length ? rows.join('') : `<p class="muted tiny">Chưa có thông số kỹ thuật.</p>`;
}

function setEquipmentViewActions(place) {
  const editBtn = $('#eq-view-edit');
  const restoreBtn = $('#eq-view-restore');
  const deleteBtn = $('#eq-view-delete');
  const inKho = place === 'kho';
  if (editBtn) editBtn.hidden = inKho;
  if (restoreBtn) restoreBtn.hidden = !inKho;
  if (deleteBtn) deleteBtn.hidden = !inKho || !canDeleteFromKho();
}

function openEquipmentViewSheet(maCsht, typeId, index = 0) {
  const csht = String(maCsht || '').trim();
  if (!csht || !typeId) {
    toast('Thiếu thông tin thiết bị');
    return;
  }
  state.selectedCsht = csht;
  state.selectedKey = null;
  state.equipmentView = {
    place: 'station',
    maCsht: csht,
    typeId: String(typeId),
    index: Number.isFinite(Number(index)) ? Number(index) : 0,
  };
  state.sheetMode = 'equipment-view';
  equipmentDraft = null;
  const sheet = $('#detail-sheet');
  if (sheet) {
    sheet.dataset.bound = '';
    sheet.dataset.mode = 'equipment-view';
  }
  stopRunHistoryListener();
  render();
}

function openKhoEquipmentView(khoId) {
  const id = String(khoId || '').trim();
  const row = state.equipmentKho?.[id];
  if (!id || !row || row.status === 'restored') {
    toast('Không tìm thấy thiết bị trong Kho');
    return;
  }
  state.selectedKey = null;
  state.selectedCsht = null;
  state.equipmentView = { place: 'kho', khoId: id, typeId: row.typeId };
  state.sheetMode = 'equipment-view';
  equipmentDraft = null;
  const sheet = $('#detail-sheet');
  if (sheet) {
    sheet.dataset.bound = '';
    sheet.dataset.mode = 'equipment-view';
  }
  stopRunHistoryListener();
  render();
}

function renderEquipmentViewPanel() {
  const view = state.equipmentView;
  const locEl = $('#eq-view-location');
  const fieldsEl = $('#eq-view-fields');
  const histEl = $('#eq-view-history');
  if (!view || !fieldsEl || !histEl) return;
  if (view.place === 'kho') {
    const row = state.equipmentKho?.[view.khoId];
    const typeDef = equipmentTypeById(view.typeId || row?.typeId);
    const device = row?.device;
    setEquipmentViewActions('kho');
    if (!row || row.status === 'restored' || !device) {
      if (locEl) locEl.textContent = 'Không tìm thấy thiết bị trong Kho.';
      fieldsEl.innerHTML = '';
      histEl.innerHTML = '<li>Không có dữ liệu</li>';
      return;
    }
    const from = [formatMaTram(row.fromMaTram), row.fromTenTram, row.fromCsht].filter(Boolean).join(' · ');
    if (locEl) {
      locEl.textContent = ['Kho', typeDef?.title, from ? `Thu hồi từ ${from}` : ''].filter(Boolean).join(' · ');
    }
    const reason = String(row.removeReason || '').trim();
    let fields = equipmentViewFieldsHtml(typeDef, device);
    if (reason) {
      fields += `<div class="eq-view-row"><span class="eq-view-l">Lý do thu hồi</span><span class="eq-view-v">${escapeHtml(
        reason
      )}</span></div>`;
    }
    fieldsEl.innerHTML = fields;
    histEl.innerHTML = equipmentHistoryListHtml(row.history || device.history);
    return;
  }
  setEquipmentViewActions('station');
  const csht = view.maCsht;
  const site = state.equipmentByCsht?.[csht] || { maCsht: csht };
  const typeDef = equipmentTypeById(view.typeId);
  const list = equipmentDevicesByCsht(csht)[view.typeId] || [];
  const device = list[view.index];
  if (!typeDef || !device) {
    if (locEl) locEl.textContent = 'Không tìm thấy thiết bị (có thể đã thu hồi).';
    fieldsEl.innerHTML = '';
    histEl.innerHTML = '<li>Không có dữ liệu</li>';
    return;
  }
  const unit = equipmentUnitOptionLabel(view.typeId, view.index);
  if (locEl) {
    locEl.textContent = [formatMaTram(site.maTram) || csht, site.tenTram, csht, typeDef.title, unit]
      .filter(Boolean)
      .join(' · ');
  }
  fieldsEl.innerHTML = equipmentViewFieldsHtml(typeDef, device);
  histEl.innerHTML = equipmentHistoryListHtml(device.history);
}

function fillEquipmentSiteForm(site = null) {
  const isEdit = !!site;
  const cshtEl = $('#f-eq-site-csht');
  const tenEl = $('#f-eq-site-ten');
  const maTramEl = $('#f-eq-site-ma-tram');
  const latEl = $('#f-eq-site-lat');
  const longEl = $('#f-eq-site-long');
  const titleEl = $('#eq-site-form-title');
  const hintEl = $('#eq-site-form-hint');
  const saveBtn = $('#detail-save-equipment-site');
  if (titleEl) titleEl.textContent = isEdit ? 'Sửa thông tin trạm' : 'Thêm trạm (CSHT)';
  if (hintEl) {
    hintEl.textContent = isEdit
      ? 'Chỉ admin/root. Có thể bổ sung mã trạm và tọa độ.'
      : 'Chỉ admin/root. Mã CSHT và tên trạm bắt buộc; mã trạm / tọa độ có thể sửa sau.';
  }
  if (saveBtn) saveBtn.textContent = isEdit ? 'Lưu thay đổi' : 'Tạo trạm';
  if (cshtEl) {
    cshtEl.value = site?.maCsht || '';
    cshtEl.readOnly = isEdit;
  }
  if (tenEl) tenEl.value = site?.tenTram || '';
  if (maTramEl) maTramEl.value = site?.maTram || '';
  if (latEl) latEl.value = site?.lat != null ? String(site.lat) : '';
  if (longEl) longEl.value = site?.long != null ? String(site.long) : '';
}

function openCreateEquipmentSiteSheet() {
  if (!canManageStations()) {
    toast('Chỉ admin hoặc root được thêm trạm');
    return;
  }
  state.selectedKey = null;
  state.selectedCsht = null;
  state.equipmentView = null;
  state.equipmentFocus = null;
  equipmentDraft = null;
  state.sheetMode = 'equipment-site-create';
  const sheet = $('#detail-sheet');
  if (sheet) {
    sheet.dataset.bound = '';
    sheet.dataset.mode = 'equipment-site-create';
    sheet.dataset.key = '';
  }
  fillEquipmentSiteForm(null);
  stopRunHistoryListener();
  render();
  setTimeout(() => $('#f-eq-site-csht')?.focus(), 50);
}

function openEditEquipmentSiteSheet(maCsht) {
  if (!canManageStations()) {
    toast('Chỉ admin hoặc root được sửa trạm');
    return;
  }
  const csht = resolveExistingEquipmentCsht(maCsht);
  const site = equipmentSiteByCsht(csht);
  if (!csht || !site) {
    toast('Không tìm thấy CSHT');
    return;
  }
  state.selectedKey = null;
  state.selectedCsht = csht;
  state.equipmentView = null;
  state.equipmentFocus = null;
  equipmentDraft = null;
  state.sheetMode = 'equipment-site-edit';
  const sheet = $('#detail-sheet');
  if (sheet) {
    sheet.dataset.bound = '';
    sheet.dataset.mode = 'equipment-site-edit';
    sheet.dataset.key = csht;
  }
  fillEquipmentSiteForm({ ...site, maCsht: csht });
  stopRunHistoryListener();
  render();
  setTimeout(() => $('#f-eq-site-ten')?.focus(), 50);
}

async function saveEquipmentSiteForm() {
  if (!canManageStations()) {
    toast('Chỉ admin hoặc root được lưu trạm');
    return;
  }
  const isEdit = state.sheetMode === 'equipment-site-edit';
  const cshtRaw = ($('#f-eq-site-csht')?.value || '').trim();
  const tenTram = ($('#f-eq-site-ten')?.value || '').trim();
  const maTram = ($('#f-eq-site-ma-tram')?.value || '').trim();
  const latText = ($('#f-eq-site-lat')?.value || '').trim();
  const longText = ($('#f-eq-site-long')?.value || '').trim();
  if (!cshtRaw) {
    toast('Nhập mã CSHT');
    $('#f-eq-site-csht')?.focus();
    return;
  }
  if (!tenTram) {
    toast('Nhập tên trạm');
    $('#f-eq-site-ten')?.focus();
    return;
  }
  const csht = isEdit
    ? resolveExistingEquipmentCsht(state.selectedCsht || cshtRaw)
    : cshtRaw.toUpperCase().replace(/\s+/g, '_');
  if (!csht) {
    toast('Mã CSHT không hợp lệ');
    return;
  }
  if (!isEdit) {
    if (!/^CSHT_/i.test(csht)) {
      toast('Mã CSHT phải bắt đầu bằng CSHT_ (vd. CSHT_QTI_00001)');
      $('#f-eq-site-csht')?.focus();
      return;
    }
    if (resolveExistingEquipmentCsht(csht)) {
      toast('Mã CSHT đã tồn tại');
      $('#f-eq-site-csht')?.focus();
      return;
    }
  }
  let lat = null;
  let lng = null;
  if (latText || longText) {
    lat = toNum(latText);
    lng = toNum(longText);
    if (lat == null || lng == null || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
      toast('LAT/LONG không hợp lệ');
      return;
    }
  }
  const who = currentUserLabel();
  const payload = {
    maCsht: csht,
    tenTram,
    lastEditedBy: who,
    lastEditedByUid: state.user.uid,
    lastEditedAt: serverTimestamp(),
    source: 'manual',
  };
  if (maTram) payload.maTram = maTram;
  else if (isEdit) payload.maTram = null;
  if (lat != null && lng != null) {
    payload.lat = lat;
    payload.long = lng;
  } else if (isEdit && !latText && !longText) {
    payload.lat = null;
    payload.long = null;
  }
  try {
    if (isEdit) {
      await update(ref(db, `equipment/${csht}`), payload);
      toast('Đã cập nhật thông tin trạm');
    } else {
      await set(ref(db, `equipment/${csht}`), payload);
      state.equipmentExpanded = { ...state.equipmentExpanded, [csht]: true };
      toast(`Đã tạo trạm ${tenTram}`);
    }
    state.tab = 'equipment';
    closeDetail();
  } catch (e) {
    toast((isEdit ? 'Cập nhật' : 'Tạo') + ' trạm thất bại: ' + (e.message || e));
  }
}

function renderDetail() {
  const sheet = $('#detail-sheet');
  const backdrop = $('#sheet-backdrop');
  const editPanel = $('#detail-edit-panel');
  const lockPanel = $('#detail-lock-panel');
  const equipmentPanel = $('#detail-equipment-panel');
  const equipmentViewPanel = $('#detail-equipment-view-panel');
  const equipmentSitePanel = $('#detail-equipment-site-panel');
  const stationPanel = $('#detail-station-panel');
  const historyPanel = $('#detail-history-panel');
  const isEquipment = state.sheetMode === 'equipment';
  const isEquipmentView = state.sheetMode === 'equipment-view';
  const isEquipmentSiteCreate = state.sheetMode === 'equipment-site-create';
  const isEquipmentSiteEdit = state.sheetMode === 'equipment-site-edit';
  const isEquipmentSiteForm = isEquipmentSiteCreate || isEquipmentSiteEdit;
  const isLockByCsht = state.sheetMode === 'lock' && !state.selectedKey && !!(state.selectedCsht || '').trim();
  if (
    (!state.selectedKey &&
      !isEquipment &&
      !isEquipmentView &&
      !isEquipmentSiteForm &&
      !isLockByCsht) ||
    !state.sheetMode
  ) {
    sheet.hidden = true;
    backdrop.hidden = true;
    stopRunHistoryListener();
    return;
  }
  if (isEquipmentSiteForm) {
    sheet.hidden = false;
    backdrop.hidden = false;
    editPanel.hidden = true;
    if (lockPanel) lockPanel.hidden = true;
    if (equipmentPanel) equipmentPanel.hidden = true;
    if (equipmentViewPanel) equipmentViewPanel.hidden = true;
    if (equipmentSitePanel) equipmentSitePanel.hidden = false;
    if (stationPanel) stationPanel.hidden = true;
    historyPanel.hidden = true;
    sheet.setAttribute('aria-label', isEquipmentSiteEdit ? 'Sửa thông tin trạm' : 'Thêm trạm CSHT');
    const badge = $('#detail-mode-badge');
    if (badge) {
      badge.textContent = isEquipmentSiteEdit ? 'Sửa trạm' : 'Thêm trạm';
      badge.classList.toggle('is-history', false);
      badge.classList.toggle('is-lock', false);
      badge.classList.toggle('is-equipment', true);
      badge.classList.toggle('is-station', false);
    }
    const csht = (state.selectedCsht || '').trim();
    const site = csht ? equipmentSiteByCsht(csht) : null;
    $('#detail-title').textContent = isEquipmentSiteEdit
      ? formatMaTram(site?.maTram) || csht || 'Sửa trạm'
      : 'Thêm trạm';
    $('#detail-subtitle').textContent = isEquipmentSiteEdit
      ? site?.tenTram || csht || '—'
      : 'Mã CSHT và tên trạm bắt buộc';
    sheet.dataset.mode = state.sheetMode;
    sheet.dataset.key = csht || '';
    sheet.dataset.bound = '1';
    return;
  }
  if (isEquipmentView) {
    const view = state.equipmentView;
    const isKhoView = view?.place === 'kho';
    const csht = (state.selectedCsht || view?.maCsht || '').trim();
    const khoRow = isKhoView ? state.equipmentKho?.[view.khoId] : null;
    if (!view || (isKhoView ? !khoRow || khoRow.status === 'restored' : !csht)) {
      state.sheetMode = null;
      state.equipmentView = null;
      sheet.hidden = true;
      backdrop.hidden = true;
      return;
    }
    sheet.hidden = false;
    backdrop.hidden = false;
    editPanel.hidden = true;
    if (lockPanel) lockPanel.hidden = true;
    if (equipmentPanel) equipmentPanel.hidden = true;
    if (equipmentViewPanel) equipmentViewPanel.hidden = false;
    if (equipmentSitePanel) equipmentSitePanel.hidden = true;
    if (stationPanel) stationPanel.hidden = true;
    historyPanel.hidden = true;
    sheet.setAttribute('aria-label', 'Chi tiết thiết bị');
    const badge = $('#detail-mode-badge');
    if (badge) {
      badge.textContent = isKhoView ? 'Lịch sử' : 'Chi tiết TB';
      badge.classList.toggle('is-history', isKhoView);
      badge.classList.toggle('is-lock', false);
      badge.classList.toggle('is-equipment', true);
      badge.classList.toggle('is-station', false);
    }
    const typeDef = equipmentTypeById(view.typeId);
    if (isKhoView) {
      const snippet = equipmentKhoSnippet(typeDef, khoRow.device);
      $('#detail-title').textContent = typeDef?.title || 'Thiết bị';
      $('#detail-subtitle').textContent = snippet || 'Kho';
      sheet.dataset.key = view.khoId;
    } else {
      const site = state.equipmentByCsht[csht] || { maCsht: csht };
      $('#detail-title').textContent = formatMaTram(site.maTram) || csht;
      $('#detail-subtitle').textContent =
        [
          typeDef?.title,
          equipmentUnitOptionLabel(view.typeId, view.index),
          site.tenTram,
          csht,
        ]
          .filter(Boolean)
          .join(' · ') || '—';
      sheet.dataset.key = csht;
    }
    sheet.dataset.mode = 'equipment-view';
    sheet.dataset.bound = '1';
    renderEquipmentViewPanel();
    return;
  }
  if (isLockByCsht) {
    const csht = (state.selectedCsht || '').trim();
    const site = state.equipmentByCsht[csht] || { maCsht: csht };
    sheet.hidden = false;
    backdrop.hidden = false;
    editPanel.hidden = true;
    if (lockPanel) lockPanel.hidden = false;
    if (equipmentPanel) equipmentPanel.hidden = true;
    if (equipmentViewPanel) equipmentViewPanel.hidden = true;
    if (equipmentSitePanel) equipmentSitePanel.hidden = true;
    if (stationPanel) stationPanel.hidden = true;
    historyPanel.hidden = true;
    sheet.setAttribute('aria-label', 'Cập nhật mã khóa');
    const badge = $('#detail-mode-badge');
    if (badge) {
      badge.textContent = 'Mã khóa';
      badge.classList.toggle('is-history', false);
      badge.classList.toggle('is-lock', true);
      badge.classList.toggle('is-equipment', false);
      badge.classList.toggle('is-station', false);
    }
    $('#detail-title').textContent = formatMaTram(site.maTram) || csht;
    $('#detail-subtitle').textContent = site.tenTram || csht;
    if (!sheet.dataset.bound || sheet.dataset.key !== csht || sheet.dataset.mode !== 'lock') {
      const lockInput = $('#f-lock-code');
      const khoa = lockCodeForCsht(csht);
      if (lockInput) lockInput.value = khoa;
      sheet.dataset.initialLock = khoa;
      sheet.dataset.key = csht;
      sheet.dataset.mode = 'lock';
      sheet.dataset.bound = '1';
    }
    const cshtEl = $('#detail-lock-csht');
    if (cshtEl) cshtEl.textContent = csht || '—';
    return;
  }
  if (isEquipment) {
    const csht = (state.selectedCsht || '').trim();
    if (!csht) {
      state.sheetMode = null;
      sheet.hidden = true;
      backdrop.hidden = true;
      return;
    }
    sheet.hidden = false;
    backdrop.hidden = false;
    editPanel.hidden = true;
    if (lockPanel) lockPanel.hidden = true;
    if (equipmentPanel) equipmentPanel.hidden = false;
    if (equipmentViewPanel) equipmentViewPanel.hidden = true;
    if (equipmentSitePanel) equipmentSitePanel.hidden = true;
    if (stationPanel) stationPanel.hidden = true;
    historyPanel.hidden = true;
    const draftReinited = ensureEquipmentDraft(csht, sheet);
    const isAdd = equipmentDraft?.mode === 'add';
    sheet.setAttribute('aria-label', isAdd ? 'Thêm thiết bị' : 'Sửa thiết bị');
    const badge = $('#detail-mode-badge');
    if (badge) {
      badge.textContent = isAdd ? 'Thêm TB' : 'Sửa TB';
      badge.classList.toggle('is-history', false);
      badge.classList.toggle('is-lock', false);
      badge.classList.toggle('is-equipment', true);
      badge.classList.toggle('is-station', false);
    }
    const site = state.equipmentByCsht[csht] || { maCsht: csht };
    $('#detail-title').textContent = formatMaTram(site.maTram) || csht;
    const unit =
      equipmentDraft && equipmentTypeById(equipmentDraft.typeId)
        ? equipmentUnitOptionLabel(equipmentDraft.typeId, equipmentDraft.index)
        : '';
    const showGeo = isEquipmentNearestFilter();
    const distM = showGeo ? siteDistanceMeters(site) : null;
    const distPart =
      distM != null
        ? `${formatDistanceMeters(distM)}${distM <= GEO_NEAR_M ? ' · gần vị trí' : ' · lệch vị trí'}`
        : showGeo
          ? 'Chưa có tọa độ'
          : '';
    $('#detail-subtitle').textContent =
      [isAdd ? 'Thêm thiết bị' : 'Sửa thiết bị', unit, site.tenTram, csht, distPart]
        .filter(Boolean)
        .join(' · ') || '—';
    const saveBtn = $('#detail-save-equipment');
    if (saveBtn) saveBtn.textContent = isAdd ? 'Lưu thiết bị mới' : 'Lưu thay đổi';
    // Đang quét mã: không rebuild form (tránh mất giá trị / ô input bị detach).
    if (isQrScannerOpen()) return;
    // Chỉ giữ nội dung đang gõ khi RTDB tick cùng draft — không capture DOM trạm cũ
    // sau khi vừa init draft trạm mới (tránh dính thông số tủ nguồn / máy nắn…).
    if (!draftReinited) captureEquipmentFormIntoDraft();
    renderEquipmentEditor(csht, draftReinited);
    return;
  }
  const s = findStationForUi(state.selectedKey);
  if (!s) {
    state.selectedKey = null;
    state.sheetMode = null;
    sheet.hidden = true;
    backdrop.hidden = true;
    stopRunHistoryListener();
    return;
  }
  // Lưu nhiên liệu / sửa trạm luôn ghi vào node primary của nhóm.
  if (s.stationKey && state.selectedKey !== s.stationKey) {
    state.selectedKey = s.stationKey;
  }
  const isEdit = state.sheetMode === 'edit';
  const isLock = state.sheetMode === 'lock';
  const isStation = state.sheetMode === 'station';
  const isHistory = state.sheetMode === 'history';
  sheet.hidden = false;
  backdrop.hidden = false;
  editPanel.hidden = !isEdit;
  if (lockPanel) lockPanel.hidden = !isLock;
  if (equipmentPanel) equipmentPanel.hidden = true;
  if (equipmentViewPanel) equipmentViewPanel.hidden = true;
  if (equipmentSitePanel) equipmentSitePanel.hidden = true;
  if (stationPanel) stationPanel.hidden = !isStation;
  historyPanel.hidden = !isHistory;
  sheet.setAttribute(
    'aria-label',
    isEdit
      ? 'Cập nhật MN'
      : isLock
        ? 'Cập nhật mã khóa'
        : isStation
          ? 'Sửa thông tin trạm'
          : 'Chi tiết trạm'
  );
  const badge = $('#detail-mode-badge');
  if (badge) {
    badge.textContent = isEdit
      ? 'Cập nhật MN'
      : isLock
        ? 'Mã khóa'
        : isStation
          ? 'Sửa trạm'
          : 'Chi tiết';
    badge.classList.toggle('is-history', isHistory);
    badge.classList.toggle('is-lock', isLock);
    badge.classList.toggle('is-equipment', false);
    badge.classList.toggle('is-station', isStation);
  }
  $('#detail-title').textContent = s.displayMaTram || s.profile.maTram || s.stationKey;
  $('#detail-subtitle').textContent = s.profile.tenTram || '—';

  if (isEdit) {
    if (!sheet.dataset.bound || sheet.dataset.key !== s.stationKey || sheet.dataset.mode !== 'edit') {
      $('#f-generator').value = s.profile.generatorName || '';
      $('#f-fuel-type').value = s.profile.fuelType || '';
      $('#f-rate').value = s.profile.fuelRateLitersPerHour ?? '';
      $('#f-capacity').value = s.profile.tankCapacityLiters ?? '';
      $('#f-level').value = s.profile.lastFuelPercent ?? '';
      sheet.dataset.initialGenerator = $('#f-generator').value;
      sheet.dataset.initialFuelType = $('#f-fuel-type').value;
      sheet.dataset.initialRate = String($('#f-rate').value);
      sheet.dataset.initialCapacity = String($('#f-capacity').value);
      sheet.dataset.initialLevel = String($('#f-level').value);
      sheet.dataset.key = s.stationKey;
      sheet.dataset.mode = 'edit';
      sheet.dataset.bound = '1';
    }
    const predicted = stationForecast(s);
    const totalFromRuns = (s.runs || []).reduce((sum, r) => sum + (Number(r.minutes) || 0), 0);
    const detailTotal = totalFromRuns > 0 ? totalFromRuns : s.stats.totalRunMinutes;
    $('#detail-forecast').textContent =
      predicted == null ? 'Chưa đủ dữ liệu để dự báo' : formatPercent(predicted);
    $('#detail-since').textContent = formatMinutes(s.stats.runMinutesSinceRefuel);
    $('#detail-total').textContent = formatMinutes(detailTotal);
    $('#detail-editor').textContent = s.profile.lastEditedBy || '--';
    $('#detail-edited-at').textContent = s.profile.lastEditedAt
      ? formatMillis(s.profile.lastEditedAt)
      : '--';
  }

  if (isLock) {
    const csht = String(s.profile.maCsht || '').trim();
    const khoa = lockCodeForCsht(csht);
    if (!sheet.dataset.bound || sheet.dataset.key !== s.stationKey || sheet.dataset.mode !== 'lock') {
      const lockInput = $('#f-lock-code');
      if (lockInput) lockInput.value = khoa;
      sheet.dataset.initialLock = khoa;
      sheet.dataset.key = s.stationKey;
      sheet.dataset.mode = 'lock';
      sheet.dataset.bound = '1';
    }
    const cshtEl = $('#detail-lock-csht');
    if (cshtEl) cshtEl.textContent = csht || '—';
  }

  if (isStation) {
    if (!sheet.dataset.bound || sheet.dataset.key !== s.stationKey || sheet.dataset.mode !== 'station') {
      const keyEl = $('#f-station-key');
      if (keyEl) keyEl.textContent = s.stationKey;
      $('#f-ma-tram').value = s.profile.maTram || s.stationKey;
      $('#f-ten-tram').value = s.profile.tenTram || '';
      $('#f-dia-chi').value = s.profile.diaChi || '';
      $('#f-ma-csht').value = s.profile.maCsht || '';
      $('#f-ma-khoa').value = lockCodeForCsht(s.profile.maCsht) || '';
      $('#f-ten-csht').value = s.profile.tenCsht || '';
      $('#f-station-generator').value = s.profile.generatorName || '';
      sheet.dataset.key = s.stationKey;
      sheet.dataset.mode = 'station';
      sheet.dataset.bound = '1';
    }
  }

  if (isHistory) {
    updateHistorySummary(s, null);
    const bindId = runHistoryBindId(s);
    if (state.runHistoryKey !== bindId || !unsubRunHistoryList.length) {
      bindRunHistory(s.stationKey);
    } else {
      refreshRunHistoryFromCache(s);
    }
    sheet.dataset.key = s.stationKey;
    sheet.dataset.mode = 'history';
    sheet.dataset.bound = '1';
  }
}

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
function escapeAttr(s) {
  return escapeHtml(s).replace(/'/g, '&#39;');
}

/* ---------- Actions ---------- */

async function dismissAlert(stationKey, deviceType) {
  if (!state.user) return;
  if (!canDismissAlerts()) {
    toast('Chỉ admin hoặc root được xóa cảnh báo');
    return;
  }
  const label =
    state.stations.find((s) => s.stationKey === stationKey)?.profile.maTram || stationKey;
  if (
    !confirm(
      `Xóa cảnh báo của ${label} nếu sai hoặc kéo dài bất thường?\nKhông ảnh hưởng tổng giờ chạy đã ghi.`
    )
  ) {
    return;
  }
  const now = Date.now();
  const who = currentUserLabel();
  const statusPath = `stations/${stationKey}/deviceStatus/${sanitizeKey(deviceType)}`;
  try {
    await update(ref(db, statusPath), {
      lastAlertType: 'CLEARED',
      lastEventAtMillis: now,
      clearedAt: serverTimestamp(),
      clearedManually: true,
      clearedBy: who,
      clearedByUid: state.user.uid,
      scAtMillis: null,
      scEventTime: null,
      alarmCause: null,
      alarmDetail: null,
      updatedAt: serverTimestamp(),
    });
    await update(ref(db, `stations/${stationKey}/profile`), {
      lastAlertType: 'CLEARED',
      lastEditedBy: who,
      lastEditedByUid: state.user.uid,
      lastEditedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    toast('Đã xóa cảnh báo');
  } catch (e) {
    toast('Xóa thất bại: ' + (e.message || e));
  }
}

async function saveStationInfo() {
  if (!canManageStations()) {
    toast('Chỉ admin hoặc root được sửa trạm');
    return;
  }
  const key = state.selectedKey;
  if (!key || !state.user) return;
  const who = currentUserLabel();
  const updates = {
    maTram: ($('#f-ma-tram')?.value || '').trim() || key,
    tenTram: ($('#f-ten-tram')?.value || '').trim() || null,
    diaChi: ($('#f-dia-chi')?.value || '').trim() || null,
    maCsht: ($('#f-ma-csht')?.value || '').trim() || null,
    tenCsht: ($('#f-ten-csht')?.value || '').trim() || null,
    generatorName: ($('#f-station-generator')?.value || '').trim() || null,
    updatedAt: serverTimestamp(),
    lastEditedBy: who,
    lastEditedByUid: state.user.uid,
    lastEditedAt: serverTimestamp(),
  };
  const lockNext = ($('#f-ma-khoa')?.value || '').trim();
  try {
    await update(ref(db, `stations/${key}/profile`), updates);
    const csht = String(updates.maCsht || '').trim();
    if (csht) {
      await update(ref(db, `equipment/${csht}`), {
        maCsht: csht,
        maKhoaTram: lockNext || null,
        updatedAt: serverTimestamp(),
        lastEditedBy: who,
        lastEditedByUid: state.user.uid,
        lastEditedAt: serverTimestamp(),
      });
    }
    if (csht && updates.generatorName) {
      const station = state.stations.find((s) => s.stationKey === key);
      syncMayNoProfileToEquipment(
        csht,
        { ...(station?.profile || {}), ...updates },
        'station-mayno'
      ).catch(() => {});
    }
    const sheet = $('#detail-sheet');
    if (sheet) sheet.dataset.bound = '';
    toast('Đã lưu thông tin trạm');
    state.selectedKey = null;
    state.sheetMode = null;
    render();
  } catch (e) {
    toast('Lưu thất bại: ' + (e.message || e));
  }
}

async function deleteStation(stationKey) {
  if (!canManageStations()) {
    toast('Chỉ admin hoặc root được xóa trạm');
    return;
  }
  const key = stationKey || state.selectedKey;
  if (!key) return;
  const s = state.stations.find((x) => x.stationKey === key);
  const label = s?.profile?.maTram || key;
  if (
    !confirm(
      `Xóa trạm ${label}?\n\nSẽ xóa toàn bộ profile, cảnh báo, thống kê và lịch sử chạy máy.\nThao tác không hoàn tác được.`
    )
  ) {
    return;
  }
  if (!confirm(`Xác nhận lần nữa: xóa hẳn ${label}?`)) return;
  try {
    await remove(ref(db, `stations/${key}`));
    if (state.selectedKey === key) {
      state.selectedKey = null;
      state.sheetMode = null;
      stopRunHistoryListener();
    }
    toast('Đã xóa trạm');
    render();
  } catch (e) {
    toast('Xóa thất bại: ' + (e.message || e));
  }
}

async function saveLockCode() {
  if (!state.user) return;
  const station = state.selectedKey ? findStationForUi(state.selectedKey) : null;
  const csht = String(
    state.selectedCsht || station?.profile?.maCsht || ''
  ).trim();
  if (!csht) {
    toast('Thiếu mã CSHT — gắn CSHT trước khi lưu mã khóa');
    return;
  }
  const sheet = $('#detail-sheet');
  const lockInput = $('#f-lock-code');
  const next = (lockInput?.value || '').trim();
  const prev = sheet?.dataset.initialLock || '';
  if (next === prev) {
    toast('Không có thay đổi');
    return;
  }
  const who = currentUserLabel();
  try {
    await update(ref(db, `equipment/${csht}`), {
      maCsht: csht,
      maKhoaTram: next || null,
      updatedAt: serverTimestamp(),
      lastEditedBy: who,
      lastEditedByUid: state.user.uid,
      lastEditedAt: serverTimestamp(),
    });
    if (sheet) sheet.dataset.bound = '';
    toast('Đã lưu mã khóa');
    state.selectedKey = null;
    state.selectedCsht = null;
    state.sheetMode = null;
    render();
  } catch (e) {
    toast('Lưu thất bại: ' + (e.message || e));
  }
}

async function saveStation() {
  const key = state.selectedKey;
  if (!key || !state.user) return;
  const sheet = $('#detail-sheet');
  const genName = $('#f-generator').value.trim();
  const fuelType = $('#f-fuel-type').value || null;
  const rateText = $('#f-rate').value.trim();
  const capText = $('#f-capacity').value.trim();
  const levelText = $('#f-level').value.trim();

  const rateChanged = rateText !== sheet.dataset.initialRate;
  const capChanged = capText !== sheet.dataset.initialCapacity;
  const levelChanged = levelText !== sheet.dataset.initialLevel;
  const fuelTypeChanged = (fuelType || '') !== sheet.dataset.initialFuelType;
  const genChanged = genName !== sheet.dataset.initialGenerator;

  if (!rateChanged && !capChanged && !levelChanged && !fuelTypeChanged && !genChanged) {
    toast('Không có thay đổi');
    return;
  }

  const who = currentUserLabel();
  const updates = {
    generatorName: genName,
    updatedAt: serverTimestamp(),
    lastEditedBy: who,
    lastEditedByUid: state.user.uid,
    lastEditedAt: serverTimestamp(),
  };
  if (fuelTypeChanged) updates.fuelType = fuelType || null;
  if (rateChanged) updates.fuelRateLitersPerHour = rateText === '' ? null : Number(rateText);
  if (capChanged) updates.tankCapacityLiters = capText === '' ? null : Number(capText);

  try {
    // Mốc đổ phải theo đồng hồ nhóm (KP/stats đã gộp), không lấy stats 1 alias.
    const totalRunMinutes = groupFuelMeterMinutes(key);

    if (levelChanged) {
      if (levelText === '') {
        updates.lastFuelPercent = null;
        updates.lastFuelTotalRunMinutes = null;
        updates.lastFuelUpdatedAt = null;
      } else {
        const level = Math.min(100, Math.max(0, Number(levelText)));
        updates.lastFuelPercent = level;
        updates.lastFuelTotalRunMinutes = totalRunMinutes;
        updates.lastFuelUpdatedAt = serverTimestamp();
      }
    }

    await update(ref(db, `stations/${key}/profile`), updates);
    if (levelChanged && levelText !== '') {
      await set(ref(db, `stations/${key}/stats/runMinutesSinceRefuel`), 0);
    }

    // Một nguồn NL duy nhất trong nhóm: xóa hồ sơ NL cũ trên các alias.
    const siblingKeys = groupMemberKeysFor(
      findStationForUi(key) || { stationKey: key, profile: { maTram: key } }
    ).filter((mk) => mk !== key);
    if (siblingKeys.length) {
      const clearFuel = {
        lastFuelPercent: null,
        lastFuelTotalRunMinutes: null,
        lastFuelUpdatedAt: null,
        fuelType: null,
        fuelRateLitersPerHour: null,
        tankCapacityLiters: null,
        generatorName: null,
        updatedAt: serverTimestamp(),
        lastEditedBy: who,
        lastEditedByUid: state.user.uid,
        lastEditedAt: serverTimestamp(),
      };
      await Promise.all(
        siblingKeys.map((mk) => update(ref(db, `stations/${mk}/profile`), clearFuel))
      );
    }

    const station = state.stations.find((s) => s.stationKey === key);
    const csht = String(
      updates.maCsht || station?.profile?.maCsht || ''
    ).trim();
    if (csht) {
      const mergedProfile = { ...(station?.profile || {}), ...updates };
      syncMayNoProfileToEquipment(csht, mergedProfile, 'station-mayno').catch(() => {});
    }
    sheet.dataset.bound = '';
    toast('Đã lưu');
    state.selectedKey = null;
    state.sheetMode = null;
    render();
  } catch (e) {
    toast('Lưu thất bại: ' + (e.message || e));
  }
}




function stripStationTechPrefix(name) {
  return String(name || '')
    .trim()
    .replace(/^(4G|3G|5G|UL)[-_]+/i, '');
}

function formatMaTram(name) {
  return stripStationTechPrefix(name) || String(name || '').trim();
}

function equipmentSiteByCsht(csht) {
  const key = String(csht || '').trim();
  if (!key) return null;
  return state.equipmentByCsht[key] || null;
}

/** Chỉ nhận CSHT đã có trên RTDB equipment (không tạo mới khi điều chuyển). */
function resolveExistingEquipmentCsht(raw) {
  const key = String(raw || '').trim();
  if (!key) return null;
  if (state.equipmentByCsht?.[key]) return key;
  const upper = key.toUpperCase();
  for (const k of Object.keys(state.equipmentByCsht || {})) {
    if (String(k).toUpperCase() === upper) return k;
  }
  return null;
}

/** Meta CSHT khi update nhánh thiết bị — chỉ ghi field đang có giá trị (tránh xóa tenTram/maTram bằng null). */
function equipmentSiteMetaPatch(csht, site, who) {
  const key = String(csht || '').trim();
  const s = site && typeof site === 'object' ? site : {};
  const patch = {
    maCsht: key,
    lastEditedBy: who,
    lastEditedByUid: state.user.uid,
    lastEditedAt: serverTimestamp(),
  };
  if (s.maTram != null && String(s.maTram).trim() !== '') patch.maTram = s.maTram;
  if (Array.isArray(s.maTrams) && s.maTrams.length) patch.maTrams = s.maTrams;
  if (s.tenTram != null && String(s.tenTram).trim() !== '') patch.tenTram = s.tenTram;
  if (s.lat != null && Number.isFinite(Number(s.lat))) patch.lat = Number(s.lat);
  if (s.long != null && Number.isFinite(Number(s.long))) patch.long = Number(s.long);
  return patch;
}

function equipmentDevicesByCsht(csht) {
  return normalizeEquipment(equipmentSiteByCsht(csht));
}

/** Trạm (profile mã khóa) gắn với một card CSHT. */
function stationsForEquipmentSite(row) {
  const csht = String(row?.maCsht || '').trim();
  const codes = new Set(
    [row?.maTram, ...(row?.maTrams || [])]
      .map((x) => formatMaTram(x))
      .filter(Boolean)
  );
  const seen = new Set();
  return state.stations.filter((s) => {
    if (seen.has(s.stationKey)) return false;
    const scsht = String(s.profile?.maCsht || '').trim();
    const code = formatMaTram(s.profile?.maTram || s.stationKey);
    const hit = (csht && scsht === csht) || (code && codes.has(code));
    if (!hit) return false;
    seen.add(s.stationKey);
    return true;
  });
}

function lockCodeForCsht(maCsht) {
  const key = String(maCsht || '').trim();
  if (!key) return '';
  return String(state.equipmentByCsht?.[key]?.maKhoaTram || '').trim();
}

function openLockSheet(maCsht) {
  const csht = String(maCsht || '').trim();
  if (!csht) {
    toast('Thiếu mã CSHT — không cập nhật được mã khóa');
    return;
  }
  state.selectedCsht = csht;
  state.selectedKey = null;
  state.sheetMode = 'lock';
  const sheet = $('#detail-sheet');
  if (sheet) {
    sheet.dataset.bound = '';
    sheet.dataset.mode = 'lock';
    sheet.dataset.key = csht;
  }
  stopRunHistoryListener();
  render();
}

function equipmentLockRowsHtml(row) {
  const csht = String(row?.maCsht || '').trim();
  const maKhoa = lockCodeForCsht(csht) || String(row?.site?.maKhoaTram || '').trim();
  const editSiteBtn = canManageStations()
    ? `<button type="button" class="btn-outline station-action-btn" data-action="eq-site-edit" data-csht="${escapeAttr(
        csht
      )}">Sửa TT</button>`
    : '';
  return `<div class="station-kv-row station-kv-action">
      <div class="station-kv-text">
        <span class="station-kv-l">Mã khóa</span>
        <strong class="station-kv-v">${escapeHtml(maKhoa || '—')}</strong>
      </div>
      <div class="eq-card-actions">
        ${editSiteBtn}
        <button type="button" class="btn-outline station-action-btn" data-action="lock" data-csht="${escapeAttr(
          csht
        )}">Cập nhật MK</button>
      </div>
    </div>`;
}

/** Thiết bị cùng loại ở các CSHT khác và trong Kho — dùng để chặn trùng serial. */
function equipmentSerialsElsewhere(typeId, csht) {
  const rows = [];
  const current = String(csht || '').trim();
  for (const [siteCsht, site] of Object.entries(state.equipmentByCsht || {})) {
    if (!site || siteCsht === current) continue;
    const list = normalizeEquipment(site)[typeId] || [];
    const maTram = site.maTram || (Array.isArray(site.maTrams) ? site.maTrams[0] : '') || '';
    for (const device of list) rows.push({ device, csht: siteCsht, maTram });
  }
  for (const row of Object.values(state.equipmentKho || {})) {
    if (!row || row.status === 'restored' || row.typeId !== typeId) continue;
    const device = row.device;
    if (!device || typeof device !== 'object') continue;
    rows.push({ device, csht: 'Kho', maTram: '' });
  }
  return rows;
}

function equipmentSerialConflictMessage(typeDef, hit) {
  const serial = hit?.serial || '';
  if (hit?.otherCsht === 'Kho') {
    return `Serial ${serial} đã có trong Kho`;
  }
  if (hit?.otherCsht) {
    const where = hit.otherMaTram ? formatMaTram(hit.otherMaTram) : hit.otherCsht;
    return `Serial ${serial} đã có trên ${typeDef.title} tại ${where}`;
  }
  const unit = equipmentUnitLabel(typeDef.id);
  const a = Number(hit?.otherIndex ?? 0) + 1;
  const b = Number(hit?.index ?? 0) + 1;
  return `Serial ${serial} trùng giữa ${unit} ${a} và ${unit} ${b}`;
}

/** Profile Máy nổ tốt nhất theo mã CSHT (nhiều field nhất). */
function bestStationProfileForCsht(csht) {
  const key = String(csht || '').trim();
  if (!key) return null;
  let best = null;
  let bestScore = -1;
  for (const s of state.stations || []) {
    if (String(s.profile?.maCsht || '').trim() !== key) continue;
    const mapped = mapStationMayNoToMayPhatDien(s.profile);
    const score = countEquipmentDataFields(mapped);
    if (score > bestScore) {
      bestScore = score;
      best = s.profile;
    }
  }
  return bestScore > 0 ? best : null;
}

function applyMayNoMapToMayPhatList(list, profile) {
  const mapped = mapStationMayNoToMayPhatDien(profile);
  if (!countEquipmentDataFields(mapped)) return { list, changed: false };
  const next = Array.isArray(list) ? list.map((d) => ({ ...d })) : [];
  if (!next.length) next.push({});
  const { device, changed } = mergeEquipmentDeviceFillEmpty(next[0], mapped);
  if (!changed) return { list: next, changed: false };
  next[0] = device;
  return { list: next, changed: true };
}

/** Ghi máy phát điện từ profile Máy nổ — chỉ điền ô trống trên MPD #1, không đụng loại TB khác. */
async function syncMayNoProfileToEquipment(csht, profile, source = 'station-mayno') {
  const key = String(csht || '').trim();
  const mapped = mapStationMayNoToMayPhatDien(profile);
  if (!key || !countEquipmentDataFields(mapped) || !state.user) return false;
  const current0 = (equipmentDevicesByCsht(key).may_phat_dien || [])[0] || {};
  const { changed } = mergeEquipmentDeviceFillEmpty(current0, mapped);
  if (!changed) return false;

  const who = currentUserLabel();
  const nowMs = Date.now();
  // Multi-path update: chỉ các field trống của may_phat_dien/devices/0 (+ meta MPD).
  const updates = {
    maCsht: key,
    lastEditedBy: who,
    lastEditedByUid: state.user.uid,
    lastEditedAt: serverTimestamp(),
    'may_phat_dien/lastEditedBy': who,
    'may_phat_dien/lastEditedByUid': state.user.uid,
    'may_phat_dien/lastEditedAt': serverTimestamp(),
    'may_phat_dien/source': source,
  };
  let wrote = 0;
  for (const [k, v] of Object.entries(mapped)) {
    if (v == null || String(v).trim() === '') continue;
    if (current0[k] != null && String(current0[k]).trim() !== '') continue;
    updates[`may_phat_dien/devices/0/${k}`] = String(v).trim();
    wrote += 1;
  }
  if (!wrote) return false;
  updates['may_phat_dien/devices/0/lastEditedBy'] = who;
  updates['may_phat_dien/devices/0/lastEditedAt'] = nowMs;
  await update(ref(db, `equipment/${key}`), updates);
  return true;
}

async function syncAllMayNoStationsToEquipment() {
  if (!state.user || !isRootUser()) return { updated: 0 };
  const byCsht = new Map();
  for (const s of state.stations || []) {
    const csht = String(s.profile?.maCsht || '').trim();
    if (!csht) continue;
    const mapped = mapStationMayNoToMayPhatDien(s.profile);
    const score = countEquipmentDataFields(mapped);
    if (!score) continue;
    const prev = byCsht.get(csht);
    if (!prev || score > prev.score) byCsht.set(csht, { profile: s.profile, score });
  }
  let updated = 0;
  for (const [csht, { profile }] of byCsht) {
    try {
      if (await syncMayNoProfileToEquipment(csht, profile, 'station-mayno')) updated += 1;
    } catch {
      /* continue */
    }
  }
  return { updated, total: byCsht.size };
}

function equipmentDeviceCountParts(site) {
  const norm = normalizeEquipment(site);
  const parts = [];
  for (const t of equipmentTypes()) {
    const n = (norm[t.id] || []).length;
    if (n) parts.push(`${t.title}: ${n}`);
  }
  return parts;
}

function equipmentDeviceCountLabel(site) {
  const parts = equipmentDeviceCountParts(site);
  return parts.length ? parts.join(' · ') : 'Chưa có chủng loại/Thiết bị';
}

function equipmentDeviceCountHtml(site) {
  const parts = equipmentDeviceCountParts(site);
  if (!parts.length) return `<span class="eq-type-empty">Chưa có chủng loại/Thiết bị</span>`;
  return `<ul class="eq-type-lines">${parts
    .map((p) => `<li>${escapeHtml(p)}</li>`)
    .join('')}</ul>`;
}

function equipmentSiteEditorLine(site) {
  if (!site) return null;
  let who = site.lastEditedBy || null;
  let when = site.lastEditedAt || null;
  if (!who) {
    for (const t of equipmentTypes()) {
      const meta = equipmentTypeMeta(site, t.id);
      if (meta.lastEditedBy) {
        who = meta.lastEditedBy;
        when = meta.lastEditedAt;
        break;
      }
    }
  }
  if (!who && !when) return null;
  const whenText = when ? formatMillis(typeof when === 'number' ? when : Number(when)) : '—';
  return `Cập nhật bởi ${who || '—'} · ${whenText}`;
}

function renderEquipmentInventoryHtml(site, maCsht) {
  const norm = normalizeEquipment(site);
  const blocks = [];
  for (const t of equipmentTypes()) {
    const devices = norm[t.id] || [];
    if (!devices.length) continue;
    const meta = equipmentTypeMeta(site, t.id);
    const metaLine =
      meta.lastEditedBy || meta.lastEditedAt
        ? `<span class="eq-type-meta">${escapeHtml(
            [meta.lastEditedBy ? meta.lastEditedBy : null, meta.lastEditedAt ? formatMillis(Number(meta.lastEditedAt)) : null]
              .filter(Boolean)
              .join(' · ')
          )}</span>`
        : '';
    const rows = devices
      .map((d, i) => {
        const filled = equipmentFilledFields(t, d, 10);
        const fields =
          filled.length
            ? `<dl class="eq-device-fields">${filled
                .map(
                  (f) =>
                    `<div><dt>${escapeHtml(f.label)}</dt><dd>${escapeHtml(f.value)}</dd></div>`
                )
                .join('')}</dl>`
            : `<p class="muted tiny">Chưa có thông số chi tiết</p>`;
        const who = d.lastEditedBy
          ? `<p class="muted tiny">Người cập nhật: ${escapeHtml(String(d.lastEditedBy))}</p>`
          : '';
        return `<div class="eq-device-row">
          <div class="eq-device-title">${escapeHtml(equipmentUnitOptionLabel(t.id, i))}</div>
          ${fields}
          ${who}
          <div class="eq-device-actions">
            <button type="button" class="btn-outline" data-action="eq-edit" data-csht="${escapeAttr(
              maCsht
            )}" data-type="${escapeAttr(t.id)}" data-index="${i}">Sửa</button>
            <button type="button" class="btn-text danger" data-action="eq-delete" data-csht="${escapeAttr(
              maCsht
            )}" data-type="${escapeAttr(t.id)}" data-index="${i}">Thu hồi</button>
          </div>
        </div>`;
      })
      .join('');
    blocks.push(`<div class="eq-type-block">
      <div class="eq-type-head">
        <span class="eq-type-title">${escapeHtml(t.title)} (${devices.length})</span>
        ${metaLine}
      </div>
      ${rows}
    </div>`);
  }
  if (!blocks.length) {
    return `<p class="muted tiny">Chưa có chủng loại/Thiết bị</p>`;
  }
  return `<div class="eq-inventory">${blocks.join('')}</div>`;
}

function filteredEquipmentSites() {
  const q = state.equipmentQuery.trim().toLowerCase();
  const rows = Object.entries(state.equipmentByCsht || {}).map(([maCsht, site]) => {
    const maTrams = Array.isArray(site?.maTrams)
      ? [...new Set(site.maTrams.filter(Boolean).map((x) => formatMaTram(x)).filter(Boolean))]
      : site?.maTram
        ? [formatMaTram(site.maTram)].filter(Boolean)
        : [];
    return {
      maCsht,
      maTram: formatMaTram((site && site.maTram) || maTrams[0] || ''),
      maTrams,
      tenTram: (site && site.tenTram) || '',
      lat: site?.lat ?? null,
      long: site?.long ?? null,
      site: site || {},
    };
  });
  rows.sort((a, b) =>
    (a.maTram || a.maCsht).localeCompare(b.maTram || b.maCsht, 'vi')
  );
  const matched = !q
    ? rows
    : rows.filter((r) => {
        const khoa = lockCodeForCsht(r.maCsht);
        const hay = `${r.maCsht} ${r.maTram} ${r.maTrams.join(' ')} ${r.tenTram} ${khoa}`.toLowerCase();
        return hay.includes(q);
      });
  return applyEquipmentNearestFilter(matched);
}

function exportTypeBoxes() {
  return [...document.querySelectorAll('#export-type-list input[name="export-type"]')];
}

function selectedExportTypeIds() {
  return exportTypeBoxes()
    .filter((box) => box.checked)
    .map((box) => box.value);
}

function syncExportTypePicker() {
  const boxes = exportTypeBoxes();
  const picked = boxes.filter((box) => box.checked).length;
  const all = $('#export-type-all');
  if (all) {
    all.checked = boxes.length > 0 && picked === boxes.length;
    all.indeterminate = picked > 0 && picked < boxes.length;
  }
  const go = $('#export-type-go');
  if (go) go.disabled = picked === 0;
}

function openExportTypeSheet() {
  const list = filteredEquipmentSites();
  if (!list.length) {
    toast('Không có CSHT nào để xuất');
    return;
  }
  const types = phuTroExportTypes();
  const picked = Array.isArray(state.exportTypeIds) ? new Set(state.exportTypeIds) : null;
  const host = $('#export-type-list');
  if (!host) return;
  host.innerHTML = types
    .map((type) => {
      const on = !picked || picked.has(type.id);
      return `<label class="export-type-item">
        <input type="checkbox" name="export-type" value="${type.id}" ${on ? 'checked' : ''} />
        <span>${escapeHtml(type.title)}</span>
      </label>`;
    })
    .join('');
  syncExportTypePicker();
  const backdrop = $('#export-type-backdrop');
  const sheet = $('#export-type-sheet');
  if (backdrop) backdrop.hidden = false;
  if (sheet) sheet.hidden = false;
}

function closeExportTypeSheet() {
  const backdrop = $('#export-type-backdrop');
  const sheet = $('#export-type-sheet');
  if (backdrop) backdrop.hidden = true;
  if (sheet) sheet.hidden = true;
}

async function exportEquipmentExcel(typeIds) {
  const types = phuTroExportTypes();
  const allowed = new Set(types.map((type) => type.id));
  const selected = [...new Set((typeIds || []).map(String))].filter((id) => allowed.has(id));
  if (!selected.length) {
    toast('Chọn ít nhất một loại thiết bị');
    return;
  }
  const list = filteredEquipmentSites();
  if (!list.length) {
    toast('Không có CSHT nào để xuất');
    return;
  }
  closeExportTypeSheet();
  state.exportTypeIds = selected.length === types.length ? null : selected;
  const btn = $('#equipment-export-excel');
  if (btn) btn.disabled = true;
  toast('Đang xuất báo cáo…');
  try {
    const sites = list.map((r) => ({
      maCsht: r.maCsht,
      tenTram: r.tenTram,
      devices: equipmentDevicesByCsht(r.maCsht),
    }));
    await downloadPhuTroReport({
      sites,
      filename: `Export_PhuTro_${exportStamp()}.xlsx`,
      reportEmail: state.reportEmail,
      donViQuanLy: state.donViQuanLy,
      typeIds: selected,
    });
    const chosen = new Set(selected);
    const deviceCount = sites.reduce(
      (sum, site) =>
        sum +
        Object.entries(site.devices || {}).reduce(
          (n, [typeId, rows]) => n + (chosen.has(typeId) ? rows?.length || 0 : 0),
          0
        ),
      0
    );
    toast(`Đã xuất ${selected.length} loại · ${deviceCount} thiết bị`);
  } catch (err) {
    console.error(err);
    toast('Không xuất được báo cáo');
  } finally {
    if (btn) btn.disabled = false;
  }
}

function equipmentSearchSnippet(typeDef, device) {
  const serial = String(device?.serial || device?.serial_dan_lanh || device?.serial_dan_nong || '').trim();
  const brand = String(
    device?.hang_san_xuat || device?.hang_san_xuat_thiet_bi || device?.nha_san_xuat || ''
  ).trim();
  const model = String(device?.model || '').trim();
  return [brand, model, serial].filter(Boolean).join(' · ') || 'Chưa có thông số';
}

function equipmentSearchScore(query, qCompact, typeDef, device, site, maCsht) {
  const serial = String(
    device?.serial || device?.serial_dan_lanh || device?.serial_dan_nong || ''
  )
    .trim()
    .toLowerCase();
  const serialCompact = serial.replace(/\s+/g, '');
  const brand = String(
    device?.hang_san_xuat || device?.hang_san_xuat_thiet_bi || device?.nha_san_xuat || ''
  )
    .trim()
    .toLowerCase();
  const model = String(device?.model || '')
    .trim()
    .toLowerCase();
  const maTram = String(formatMaTram(site?.maTram) || '').toLowerCase();
  const ten = String(site?.tenTram || '').toLowerCase();
  const csht = String(maCsht || '').toLowerCase();

  let score = 0;
  if (serialCompact && serialCompact === qCompact) score += 1000;
  else if (serialCompact && serialCompact.includes(qCompact)) score += 600;
  else if (serial && serial.includes(query)) score += 500;
  if (model && (model === query || model.replace(/\s+/g, '') === qCompact)) score += 300;
  else if (model && (model.includes(query) || model.replace(/\s+/g, '').includes(qCompact))) score += 180;
  if (brand && (brand === query || brand.includes(query))) score += 120;
  if (maTram && (maTram.includes(query) || maTram.replace(/\s+/g, '').includes(qCompact))) score += 90;
  if (csht && csht.includes(query)) score += 70;
  if (ten && ten.includes(query)) score += 40;
  if (String(typeDef?.title || '')
    .toLowerCase()
    .includes(query)) {
    score += 20;
  }
  return score;
}

function searchEquipmentDevices(query) {
  const q = String(query || '').trim().toLowerCase();
  const qCompact = q.replace(/\s+/g, '');
  if (qCompact.length < 2) return { hits: [], total: 0 };
  const hits = [];
  for (const [maCsht, site] of Object.entries(state.equipmentByCsht || {})) {
    const siteBlob = `${maCsht} ${site?.maTram || ''} ${(site?.maTrams || []).join(' ')} ${
      site?.tenTram || ''
    }`.toLowerCase();
    const siteCompact = siteBlob.replace(/\s+/g, '');
    const norm = normalizeEquipment(site);
    for (const typeDef of equipmentTypes()) {
      const devices = norm[typeDef.id] || [];
      devices.forEach((device, index) => {
        const parts = (typeDef.fields || [])
          .map((f) => device?.[f.key])
          .filter((v) => v != null && String(v).trim() !== '');
        const blob = `${typeDef.title} ${parts.join(' ')} ${siteBlob}`.toLowerCase();
        const compact = blob.replace(/\s+/g, '');
        if (!blob.includes(q) && !compact.includes(qCompact) && !siteCompact.includes(qCompact)) {
          return;
        }
        const score = equipmentSearchScore(q, qCompact, typeDef, device, site, maCsht);
        hits.push({ maCsht, site, typeDef, index, device, score });
      });
    }
  }
  // Rank by relevance first — tránh slice(0, N) sau sort mã trạm chỉ còn GLH (G < V).
  hits.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const ac = formatMaTram(a.site?.maTram) || a.maCsht;
    const bc = formatMaTram(b.site?.maTram) || b.maCsht;
    return ac.localeCompare(bc, 'vi') || a.typeDef.title.localeCompare(b.typeDef.title, 'vi') || a.index - b.index;
  });
  return { hits: hits.slice(0, 80), total: hits.length };
}

function equipmentCatalogHaystack(typeDef, device, extra) {
  const parts = (typeDef?.fields || [])
    .map((f) => device?.[f.key])
    .filter((v) => v != null && String(v).trim() !== '');
  return `${typeDef?.title || ''} ${typeDef?.id || ''} ${parts.join(' ')} ${extra || ''}`
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function collectEquipmentCatalog() {
  const items = [];
  for (const [csht, site] of Object.entries(state.equipmentByCsht || {})) {
    if (!site) continue;
    const norm = normalizeEquipment(site);
    const placeLabel = [formatMaTram(site.maTram), site.tenTram].filter(Boolean).join(' · ') || csht;
    for (const typeDef of equipmentTypes()) {
      const devices = norm[typeDef.id] || [];
      devices.forEach((device, index) => {
        const snippet = equipmentKhoSnippet(typeDef, device);
        items.push({
          place: 'station',
          csht,
          typeId: typeDef.id,
          typeTitle: typeDef.title,
          index,
          device,
          snippet,
          placeLabel,
          hay: equipmentCatalogHaystack(
            typeDef,
            device,
            `${placeLabel} ${csht} ${site.maTram || ''} ${site.tenTram || ''}`
          ),
        });
      });
    }
  }
  for (const [id, row] of Object.entries(state.equipmentKho || {})) {
    if (!row || row.status === 'restored' || !row.device) continue;
    const typeDef = equipmentTypeById(row.typeId);
    const snippet = equipmentKhoSnippet(typeDef, row.device);
    const from = [formatMaTram(row.fromMaTram), row.fromTenTram].filter(Boolean).join(' · ');
    items.push({
      place: 'kho',
      khoId: id,
      typeId: row.typeId,
      typeTitle: typeDef?.title || row.typeId || 'Thiết bị',
      device: row.device,
      snippet,
      placeLabel: from ? `Kho · thu hồi từ ${from}` : 'Kho',
      hay: equipmentCatalogHaystack(
        typeDef,
        row.device,
        `kho ${row.fromCsht || ''} ${row.fromMaTram || ''} ${row.fromTenTram || ''} ${row.removedBy || ''} ${
          row.removeReason || ''
        }`
      ),
    });
  }
  items.sort((a, b) => {
    const byPlace = a.placeLabel.localeCompare(b.placeLabel, 'vi');
    if (byPlace) return byPlace;
    const byType = a.typeTitle.localeCompare(b.typeTitle, 'vi');
    if (byType) return byType;
    return a.snippet.localeCompare(b.snippet, 'vi');
  });
  return items;
}

function filteredEquipmentCatalog() {
  const typeId = state.equipmentCatalogType || 'all';
  const place = state.equipmentCatalogPlace || 'all';
  const q = String(state.equipmentCatalogQuery || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
  const qCompact = q.replace(/\s+/g, '');
  return collectEquipmentCatalog().filter((item) => {
    if (typeId !== 'all' && item.typeId !== typeId) return false;
    if (place !== 'all' && item.place !== place) return false;
    if (!q) return true;
    const hay = item.hay.replace(/\s+/g, ' ');
    return hay.includes(q) || hay.replace(/\s+/g, '').includes(qCompact);
  });
}

function canDeleteFromKho() {
  return isPrivilegedUser();
}

function ensureEquipmentCatalogTypeOptions() {
  const sel = $('#equipment-catalog-type');
  if (!sel || sel.dataset.ready === '1') return;
  const current = state.equipmentCatalogType || 'all';
  sel.innerHTML =
    `<option value="all">Tất cả loại</option>` +
    equipmentTypes()
      .map((t) => `<option value="${escapeAttr(t.id)}">${escapeHtml(t.title)}</option>`)
      .join('');
  sel.value = equipmentTypes().some((t) => t.id === current) || current === 'all' ? current : 'all';
  sel.dataset.ready = '1';
}

function renderEquipmentKho() {
  ensureEquipmentCatalogTypeOptions();
  const input = $('#equipment-catalog-search');
  if (input && document.activeElement !== input && input.value !== state.equipmentCatalogQuery) {
    input.value = state.equipmentCatalogQuery;
  }
  const typeSel = $('#equipment-catalog-type');
  if (typeSel && typeSel.value !== state.equipmentCatalogType) typeSel.value = state.equipmentCatalogType;
  const placeSel = $('#equipment-catalog-place');
  if (placeSel && placeSel.value !== state.equipmentCatalogPlace) placeSel.value = state.equipmentCatalogPlace;
  const rows = filteredEquipmentCatalog();
  const summary = $('#equipment-catalog-summary');
  if (summary) {
    summary.hidden = false;
    const typeTitle =
      state.equipmentCatalogType === 'all'
        ? ''
        : equipmentTypeById(state.equipmentCatalogType)?.title || '';
    const placeTitle =
      state.equipmentCatalogPlace === 'kho'
        ? 'trong Kho'
        : state.equipmentCatalogPlace === 'station'
          ? 'trên trạm'
          : '';
    const bits = [`${rows.length} thiết bị`, placeTitle, typeTitle].filter(Boolean);
    summary.textContent = bits.join(' · ');
  }
  const empty = $('#equipment-catalog-empty');
  const root = $('#equipment-catalog-list');
  if (!root) return;
  if (!rows.length) {
    root.innerHTML = '';
    if (empty) empty.hidden = false;
    return;
  }
  if (empty) empty.hidden = true;
  root.innerHTML = rows
    .map((item) => {
      const attrs =
        item.place === 'kho'
          ? `data-catalog-place="kho" data-kho-id="${escapeAttr(item.khoId)}"`
          : `data-catalog-place="station" data-csht="${escapeAttr(item.csht)}" data-type-id="${escapeAttr(
              item.typeId
            )}" data-index="${item.index}"`;
      return `<button type="button" class="equipment-catalog-card" ${attrs}>
        <strong>${escapeHtml(item.typeTitle)}</strong>
        <span class="kho-meta">${escapeHtml(item.snippet)}</span>
        <span class="kho-meta">${escapeHtml(item.placeLabel)}</span>
      </button>`;
    })
    .join('');
}

function renderEquipmentFind() {
  const panel = $('#equipment-find');
  const btn = $('#equipment-find-btn');
  if (btn) btn.classList.toggle('is-active', !!state.equipmentFindOpen);
  if (!panel) return;
  panel.hidden = !state.equipmentFindOpen;
  if (!state.equipmentFindOpen) return;
  const input = $('#equipment-find-input');
  if (input && document.activeElement !== input && input.value !== state.equipmentFindQuery) {
    input.value = state.equipmentFindQuery;
  }
  const results = $('#equipment-find-results');
  if (!results) return;
  const q = state.equipmentFindQuery.trim();
  if (q.replace(/\s+/g, '').length < 2) {
    results.innerHTML = `<p class="muted tiny">Nhập ít nhất 2 ký tự: serial, hãng hoặc model.</p>`;
    return;
  }
  const { hits, total } = searchEquipmentDevices(q);
  if (!hits.length) {
    results.innerHTML = `<p class="muted tiny">Không thấy thiết bị khớp.</p>`;
    return;
  }
  const more =
    total > hits.length
      ? `<p class="muted tiny">Hiển thị ${hits.length}/${total} — gõ serial/mã trạm cụ thể hơn để hẹp kết quả.</p>`
      : `<p class="muted tiny">${total} kết quả</p>`;
  results.innerHTML =
    more +
    hits
      .map((hit) => {
        const code = formatMaTram(hit.site?.maTram) || hit.maCsht;
        const name = hit.site?.tenTram ? ` · ${hit.site.tenTram}` : '';
        const snippet = equipmentSearchSnippet(hit.typeDef, hit.device);
        return `<button type="button" class="equipment-find-hit" data-find-csht="${escapeAttr(
          hit.maCsht
        )}" data-find-type="${escapeAttr(hit.typeDef.id)}" data-find-index="${hit.index}">
        <strong>${escapeHtml(code)}${escapeHtml(name)}</strong>
        <span>${escapeHtml(hit.typeDef.title)} · ${escapeHtml(equipmentUnitOptionLabel(hit.typeDef.id, hit.index))} · ${escapeHtml(
          snippet
        )}</span>
      </button>`;
      })
      .join('');
}

function renderEquipmentList() {
  const root = $('#equipment-list');
  const empty = $('#equipment-empty');
  const summary = $('#equipment-summary');
  if (!root || !empty) return;
  syncEquipmentGeoFilterControl();
  const list = filteredEquipmentSites();
  if (summary) {
    summary.hidden = false;
    if (state.geoLocating && state.equipmentGeoFilter === 'nearest') {
      summary.textContent = 'Đang lấy GPS…';
    } else {
      summary.textContent = `${list.length} CSHT`;
    }
  }
  if (!list.length) {
    root.innerHTML = '';
    empty.hidden = false;
    empty.innerHTML = state.equipmentQuery.trim()
      ? `<p class="empty-title">Không tìm thấy CSHT</p><p class="empty-desc">Thử mã hoặc tên khác.</p>`
      : state.equipmentGeoFilter === 'nearest'
        ? `<p class="empty-title">Không có CSHT gần bạn</p><p class="empty-desc">Cần tọa độ LAT/LONG trên CSHT, hoặc chọn Tất cả.</p>`
        : `<p class="empty-title">Chưa có dữ liệu thiết bị</p>`;
    return;
  }
  empty.hidden = true;
  withPreservedScroll(root, () => {
  root.innerHTML = list
    .map((r, index) => {
      const geo =
        r.lat != null && r.long != null
          ? `${escapeHtml(String(r.lat))}, ${escapeHtml(String(r.long))}`
          : '—';
      const showGeo = isEquipmentNearestFilter();
      const distM = showGeo ? siteDistanceMeters(r) : null;
      const distNear = distM != null && distM <= GEO_NEAR_M;
      const distHtml = !showGeo
        ? ''
        : distM != null
          ? `<p class="station-dist${distNear ? ' is-near' : ''}">${
              distNear ? 'Gần vị trí · ' : 'Lệch vị trí · '
            }${escapeHtml(formatDistanceMeters(distM))}</p>`
          : `<p class="station-dist is-missing">Chưa có tọa độ — kiểm tra trước khi cập nhật</p>`;
      const typeParts = equipmentDeviceCountParts(r.site);
      const editor = equipmentSiteEditorLine(r.site);
      const maExtra =
        r.maTrams.length > 1
          ? ` · +${r.maTrams.length - 1} mã`
          : '';
      const hasDetail = typeParts.length > 0;
      const expanded = !!(state.equipmentExpanded && state.equipmentExpanded[r.maCsht]);
      const inventory = hasDetail ? renderEquipmentInventoryHtml(r.site, r.maCsht) : '';
      const detailBtn = hasDetail
        ? `<button type="button" class="btn-outline station-action-btn" data-action="eq-toggle" data-csht="${escapeAttr(
            r.maCsht
          )}">${expanded ? 'Thu gọn' : 'Chi tiết'}</button>`
        : '';
      const hasCoords = siteLatLng(r) != null;
      const dirBtn = hasCoords
        ? `<button type="button" class="btn-outline station-action-btn eq-directions-btn" data-action="eq-directions" data-csht="${escapeAttr(
            r.maCsht
          )}">Chỉ đường</button>`
        : `<button type="button" class="btn-outline station-action-btn eq-directions-btn" disabled title="Chưa có tọa độ">Chỉ đường</button>`;
      return `<article class="station-card${expanded ? ' is-eq-expanded' : ''}${
        distNear ? ' is-geo-near' : ''
      }" data-csht="${escapeAttr(r.maCsht)}" style="--i:${index}">
        <div class="station-accent" aria-hidden="true"></div>
        <header class="station-top">
          <div class="station-id">
            <span class="station-code">${escapeHtml(r.maTram || r.maCsht)}</span>
          </div>
          ${dirBtn}
        </header>
        <p class="station-name">${escapeHtml(r.tenTram || 'Chưa có tên')}</p>
        <p class="station-addr">${escapeHtml(r.maCsht)}${escapeHtml(maExtra)} · LAT/LONG: ${geo}</p>
        ${distHtml}
        <div class="station-kv">
          ${equipmentLockRowsHtml(r)}
          <div class="station-kv-row station-kv-action eq-kv-stack">
            <div class="station-kv-text eq-kv-types">
              <span class="station-kv-l">Thiết bị</span>
              <div class="station-kv-v eq-type-wrap">${equipmentDeviceCountHtml(r.site)}</div>
            </div>
            <div class="eq-card-actions">
              <button type="button" class="btn-outline station-action-btn" data-action="equipment" data-csht="${escapeAttr(
                r.maCsht
              )}">Thêm</button>
              ${detailBtn}
            </div>
          </div>
        </div>
        ${
          hasDetail
            ? `<div class="eq-detail-panel" ${expanded ? '' : 'hidden'}>
          ${inventory}
          ${editor ? `<p class="eq-card-footer">${escapeHtml(editor)}</p>` : ''}
        </div>`
            : ''
        }
      </article>`;
    })
    .join('');
  });
  root.classList.add('is-settled');
}

function openEquipmentSheet(maCsht, typeId = null, index = 0, opts = {}) {
  const csht = String(maCsht || '').trim();
  if (!csht) {
    toast('Thiếu mã CSHT');
    return;
  }
  state.selectedCsht = csht;
  state.selectedKey = null;
  state.equipmentView = null;
  state.sheetMode = 'equipment';
  state.equipmentFocus = {
    typeId: typeId || null,
    index: Number.isFinite(Number(index)) ? Number(index) : 0,
    addNew: !!opts.addNew,
  };
  const sheet = $('#detail-sheet');
  if (sheet) {
    sheet.dataset.bound = '';
    sheet.dataset.mode = 'equipment';
  }
  stopRunHistoryListener();
  render();
  ensureEquipmentKindsLoaded().then(() => {
    if (state.sheetMode === 'equipment' && equipmentDraft) {
      fillKindSelect(equipmentDraft.typeId, $('#eq-kind-from')?.value || '');
    }
  });
}

/** @returns {boolean} true nếu vừa tạo lại draft (đổi CSHT / mở lại sheet). */
function ensureEquipmentDraft(csht, sheet) {
  const key = String(csht || '').trim();
  const focus = state.equipmentFocus || {};
  const wantsRetarget =
    !!equipmentDraft &&
    equipmentDraft.maCsht === key &&
    sheet.dataset.bound === '1' &&
    sheet.dataset.key === key &&
    sheet.dataset.mode === 'equipment' &&
    (focus.typeId || focus.addNew);
  const needsInit =
    !equipmentDraft ||
    equipmentDraft.maCsht !== key ||
    !sheet.dataset.bound ||
    sheet.dataset.key !== key ||
    sheet.dataset.mode !== 'equipment' ||
    wantsRetarget;
  if (!needsInit) return false;
  const byType = {};
  const existingMap = equipmentDevicesByCsht(key);
  for (const t of equipmentTypes()) {
    const existing = existingMap[t.id] || [];
    byType[t.id] = existing.map((d) => ({ ...d }));
  }
  const mayNoProfile = bestStationProfileForCsht(key);
  if (mayNoProfile) {
    const applied = applyMayNoMapToMayPhatList(byType.may_phat_dien || [], mayNoProfile);
    byType.may_phat_dien = applied.list;
  }
  const prefer =
    (focus.typeId && equipmentTypeById(focus.typeId) ? focus.typeId : null) ||
    equipmentTypes().find((t) => (byType[t.id] || []).length)?.id ||
    equipmentTypes()[0]?.id ||
    'may_phat_dien';
  let idx = Number(focus.index);
  if (!Number.isFinite(idx) || idx < 0) idx = 0;
  let preferList = byType[prefer] || [];
  const mode = focus.addNew ? 'add' : 'edit';
  if (focus.addNew) {
    const last = preferList[preferList.length - 1];
    if (preferList.length && last && !countEquipmentDataFields(last)) {
      idx = preferList.length - 1;
    } else {
      preferList = [...preferList, {}];
      byType[prefer] = preferList;
      idx = preferList.length - 1;
    }
  } else {
    if (!preferList.length) {
      preferList = [{}];
      byType[prefer] = preferList;
      idx = 0;
    } else if (idx >= preferList.length) {
      idx = preferList.length - 1;
    }
  }
  equipmentDraft = {
    maCsht: key,
    typeId: prefer,
    index: idx,
    byType,
    mode,
    dirty: false,
  };
  state.equipmentFocus = null;
  sheet.dataset.key = key;
  sheet.dataset.mode = 'equipment';
  sheet.dataset.bound = '1';
  // Chặn capture form cũ (DOM trạm trước) ghi đè draft mới.
  const fields = $('#eq-fields');
  if (fields) fields.dataset.stamp = `__init__|${key}`;
  const kindSel = $('#eq-kind-from');
  if (kindSel) kindSel.value = '';
  return true;
}

function captureEquipmentFormIntoDraft() {
  if (!equipmentDraft) return;
  const typeDef = equipmentTypeById(equipmentDraft.typeId);
  if (!typeDef) return;
  const root = $('#eq-fields');
  if (!root) return;
  // Tránh ghi đè nhầm khi DOM form chưa khớp thiết bị đang chọn (sau Thêm / đổi CSHT / đổi #).
  const expected = `${equipmentDraft.maCsht}|${equipmentDraft.typeId}|${equipmentDraft.index}`;
  const stamp = root.dataset.stamp || '';
  if (!stamp || stamp !== expected) return;
  let vals = readEquipmentFormValues(typeDef, root);
  if (equipmentDraft.typeId === 'binh_acquy') {
    vals = applyBinhAcquyInferredFields(vals);
  }
  const list = equipmentDraft.byType[equipmentDraft.typeId] || [];
  while (list.length <= equipmentDraft.index) list.push({});
  const prev = list[equipmentDraft.index] || {};
  // Không thay bản nháp đã có bằng object rỗng (mất thiết bị cũ).
  if (!countEquipmentDataFields(vals) && countEquipmentDataFields(prev)) {
    return;
  }
  // Giữ deviceId/history — form không có các field này, tránh mất khi capture.
  if (prev.deviceId && !vals.deviceId) vals.deviceId = prev.deviceId;
  if (prev.history && !vals.history) vals.history = prev.history;
  if (prev.lastEditedBy && !vals.lastEditedBy) vals.lastEditedBy = prev.lastEditedBy;
  if (prev.lastEditedAt != null && vals.lastEditedAt == null) vals.lastEditedAt = prev.lastEditedAt;
  list[equipmentDraft.index] = vals;
  equipmentDraft.byType[equipmentDraft.typeId] = list;
}

function renderEquipmentEditor(csht, forceFields = false) {
  if (!equipmentDraft) return;
  const key = String(csht || equipmentDraft.maCsht || '').trim();
  const typeSel = $('#eq-type');
  const idxSel = $('#eq-device-index');
  const hint = $('#eq-csht-hint');
  const site = equipmentSiteByCsht(key) || {};
  if (hint) {
    const geo =
      site.lat != null && site.long != null ? ` · LAT ${site.lat}, LONG ${site.long}` : '';
    const ten = site.tenTram ? ` · ${site.tenTram}` : '';
    const ma = site.maTram ? ` · ${formatMaTram(site.maTram)}` : '';
    const showGeo = isEquipmentNearestFilter();
    const distM = showGeo ? siteDistanceMeters(site) : null;
    const dist =
      distM != null
        ? ` · ${formatDistanceMeters(distM)}${distM <= GEO_NEAR_M ? ' (gần vị trí)' : ' (lệch vị trí — kiểm tra lại CSHT)'}`
        : showGeo
          ? ' · Chưa có tọa độ'
          : '';
    hint.textContent = `CSHT: ${key}${ma}${ten}${geo}${dist}. Chỉ cập nhật chủng loại và thông số kỹ thuật.`;
  }
  const metaEl = $('#eq-editor-meta');
  if (metaEl) {
    const meta = equipmentTypeMeta(site, equipmentDraft.typeId);
    if (meta.lastEditedBy || meta.lastEditedAt) {
      metaEl.hidden = false;
      const when = meta.lastEditedAt ? formatMillis(Number(meta.lastEditedAt)) : '—';
      metaEl.textContent = `Cập nhật bởi ${meta.lastEditedBy || '—'} · ${when}`;
    } else {
      metaEl.hidden = true;
      metaEl.textContent = '';
    }
  }
  if (typeSel && typeSel.dataset.filled !== '1') {
    typeSel.innerHTML = equipmentTypes()
      .map((t) => `<option value="${t.id}">${escapeHtml(t.title)}</option>`)
      .join('');
    typeSel.dataset.filled = '1';
  }
  if (typeSel) typeSel.value = equipmentDraft.typeId;
  const list = equipmentDraft.byType[equipmentDraft.typeId] || [];
  if (!list.length) {
    list.push({});
    equipmentDraft.byType[equipmentDraft.typeId] = list;
  }
  if (equipmentDraft.index >= list.length) equipmentDraft.index = 0;
  const unit = equipmentUnitLabel(equipmentDraft.typeId);
  const idxLabel = $('#eq-device-index-label');
  if (idxLabel) idxLabel.textContent = `${unit} #`;
  const addBtn = $('#eq-add-device');
  if (addBtn) addBtn.textContent = `+ Thêm ${unit}`;
  if (idxSel) {
    idxSel.innerHTML = list
      .map((_, i) => `<option value="${i}">${escapeHtml(equipmentUnitOptionLabel(equipmentDraft.typeId, i))}</option>`)
      .join('');
    idxSel.value = String(equipmentDraft.index);
  }
  const typeDef = equipmentTypeById(equipmentDraft.typeId);
  const fields = $('#eq-fields');
  const stamp = `${equipmentDraft.maCsht}|${equipmentDraft.typeId}|${equipmentDraft.index}`;
  if (fields && typeDef && (forceFields || fields.dataset.stamp !== stamp)) {
    fields.innerHTML = buildEquipmentFieldsHtml(typeDef, list[equipmentDraft.index] || {});
    fields.dataset.stamp = stamp;
  }
  // Đổ list mẫu theo đúng thiết bị đang mở (không giữ value loại TB trước đó).
  fillKindSelect(equipmentDraft.typeId, '');
}

/** Khi đang Thêm TB: chọn/ tạo slot trống tiếp theo của loại (Máy nắn 2…), không nhảy về máy đã có. */
function ensureNextAddSlotForType(typeId) {
  if (!equipmentDraft || !typeId) return;
  let list = [...(equipmentDraft.byType[typeId] || [])];
  const last = list[list.length - 1];
  if (list.length && last && !countEquipmentDataFields(last)) {
    equipmentDraft.index = list.length - 1;
  } else {
    list.push({});
    equipmentDraft.index = list.length - 1;
  }
  equipmentDraft.byType[typeId] = list;
  equipmentDraft.mode = 'add';
  const fields = $('#eq-fields');
  if (fields) fields.dataset.stamp = '';
}

function onEquipmentTypeChange() {
  captureEquipmentFormIntoDraft();
  if (!equipmentDraft) return;
  const typeId = $('#eq-type')?.value || equipmentDraft.typeId;
  equipmentDraft.typeId = typeId;
  if (equipmentDraft.mode === 'add') {
    ensureNextAddSlotForType(typeId);
  } else {
    equipmentDraft.index = 0;
  }
  renderEquipmentEditor(equipmentDraft.maCsht, true);
  const saveBtn = $('#detail-save-equipment');
  if (saveBtn && equipmentDraft.mode === 'add') saveBtn.textContent = 'Lưu thiết bị mới';
  const badge = $('#detail-mode-badge');
  if (badge && equipmentDraft.mode === 'add') badge.textContent = 'Thêm TB';
}

function onEquipmentIndexChange() {
  captureEquipmentFormIntoDraft();
  if (!equipmentDraft) return;
  equipmentDraft.index = Number($('#eq-device-index')?.value || 0) || 0;
  renderEquipmentEditor(equipmentDraft.maCsht, true);
}

function kindsForType(typeId) {
  const fromRtdb = state.equipmentKinds?.[typeId];
  const map = {};
  if (fromRtdb && typeof fromRtdb === 'object') {
    for (const [k, rec] of Object.entries(fromRtdb)) {
      if (rec && typeof rec === 'object') map[k] = { ...rec, kindKey: k };
    }
  }
  // Bổ sung nhẹ từ draft / CSHT đang mở — không quét cả hệ thống (treo UI).
  const localDevices = [];
  if (equipmentDraft?.byType?.[typeId]) {
    localDevices.push(...equipmentDraft.byType[typeId]);
  }
  const csht = equipmentDraft?.maCsht;
  if (csht && state.equipmentByCsht?.[csht]) {
    localDevices.push(...(normalizeEquipment(state.equipmentByCsht[csht])[typeId] || []));
  }
  for (const d of localDevices) {
    const built = buildEquipmentKindRecord(typeId, d, null);
    if (!built) continue;
    if (!map[built.kindKey]) map[built.kindKey] = { ...built.record, kindKey: built.kindKey };
  }
  return Object.values(map).sort((a, b) =>
    String(equipmentKindLabel(typeId, a) || a.label || '').localeCompare(
      String(equipmentKindLabel(typeId, b) || b.label || ''),
      'vi'
    )
  );
}

let equipmentKindsLoadPromise = null;
function ensureEquipmentKindsLoaded() {
  if (state.equipmentKinds && Object.keys(state.equipmentKinds).length) {
    return Promise.resolve(state.equipmentKinds);
  }
  if (equipmentKindsLoadPromise) return equipmentKindsLoadPromise;
  equipmentKindsLoadPromise = get(ref(db, 'equipmentKinds'))
    .then((snap) => {
      const val = snap.val() || {};
      state.equipmentKinds = val;
      return val;
    })
    .catch(() => state.equipmentKinds || {})
    .finally(() => {
      equipmentKindsLoadPromise = null;
    });
  return equipmentKindsLoadPromise;
}

function fillKindSelect(typeId, preferredKey = '') {
  const sel = $('#eq-kind-from');
  if (!sel) return;
  const kinds = kindsForType(typeId);
  let want = preferredKey || '';
  if (equipmentDraft) {
    const cur = (equipmentDraft.byType?.[typeId] || [])[equipmentDraft.index];
    const match = cur ? equipmentKindKey(typeId, cur) : null;
    if (match && kinds.some((k) => k.kindKey === match)) {
      // Ưu tiên khớp thiết bị đang sửa; chỉ giữ preferred khi trùng.
      if (!want || want === match) want = match;
    } else if (want && !kinds.some((k) => k.kindKey === want)) {
      want = '';
    }
  }
  eqKindSelectSilent = true;
  try {
    sel.innerHTML =
      `<option value="">Loại khác</option>` +
      kinds
        .map((k) => {
          const text = equipmentKindLabel(typeId, k) || k.label || k.kindKey;
          return `<option value="${escapeAttr(k.kindKey)}">${escapeHtml(text)}</option>`;
        })
        .join('');
    sel.value = want && [...sel.options].some((o) => o.value === want) ? want : '';
    sel.disabled = false;
    const kindLab = sel.parentElement?.querySelector('label[for="eq-kind-from"]');
    if (kindLab) {
      kindLab.textContent =
        typeId === 'may_phat_dien' || typeId === 'dieu_hoa'
          ? 'Theo loại có sẵn (tên · model · công suất)'
          : 'Theo loại có sẵn (hãng · model)';
    }
    const hint = sel.parentElement?.querySelector('.muted.tiny');
    if (hint) {
      const editing = equipmentDraft?.mode === 'edit';
      hint.textContent = kinds.length
        ? editing
          ? `${kinds.length} loại có sẵn · chọn mẫu sẽ ghi đè thông số cố định (serial/IP giữ nguyên).`
          : `${kinds.length} loại có sẵn · chọn để điền thông số cố định. Serial / IP / thẻ tài sản… nhập mới.`
        : 'Chưa có mẫu cho loại này — nhập tay, lần lưu sau sẽ thêm vào danh mục.';
    }
  } finally {
    eqKindSelectSilent = false;
  }
}

function applyKindTemplateToCurrentDevice(kindKey) {
  if (!equipmentDraft) return;
  const typeId = equipmentDraft.typeId;
  const typeDef = equipmentTypeById(typeId);
  if (!typeDef) return;
  const list = equipmentDraft.byType[typeId] || [];
  const idx = equipmentDraft.index;
  while (list.length <= idx) list.push({});
  const current = { ...(list[idx] || {}) };

  // Loại khác: xóa hết field để nhập tay từ đầu (sau khi xem mẫu không khớp).
  if (!kindKey) {
    const blank = {};
    list[idx] = blank;
    equipmentDraft.byType[typeId] = list;
    equipmentDraft.mode = equipmentDraft.mode || 'add';
    const fields = $('#eq-fields');
    if (fields) fields.dataset.stamp = '';
    renderEquipmentEditor(equipmentDraft.maCsht, true);
    fillKindSelect(typeId, '');
    toast('Đã chọn Loại khác — form trống, nhập thông số mới');
    return;
  }

  const kinds = kindsForType(typeId);
  const kind = kinds.find((k) => k.kindKey === kindKey);
  if (!kind) {
    toast('Không tìm thấy loại thiết bị');
    return;
  }
  const shared = sharedFieldsFromDevice(typeDef, kind);
  let next = { ...current };
  for (const f of typeDef.fields) {
    if (isUniqueEquipmentField(f.key)) continue;
    if (shared[f.key] != null) next[f.key] = shared[f.key];
  }
  if (typeId === 'binh_acquy') next = applyBinhAcquyInferredFields(next);
  list[idx] = next;
  equipmentDraft.byType[typeId] = list;
  renderEquipmentEditor(equipmentDraft.maCsht, true);
  fillKindSelect(typeId, kindKey);
  toast(`Đã áp dụng loại: ${equipmentKindLabel(typeId, kind) || kind.label || kindKey}`);
}

function addEquipmentDevice() {
  captureEquipmentFormIntoDraft();
  if (!equipmentDraft) return;
  const typeId = equipmentDraft.typeId;
  const list = [...(equipmentDraft.byType[typeId] || [])];
  list.push({});
  equipmentDraft.byType[typeId] = list;
  equipmentDraft.index = list.length - 1;
  equipmentDraft.mode = 'add';
  // Đánh dấu form DOM lệch index để capture không ghi đè nhầm trước khi render.
  const fields = $('#eq-fields');
  if (fields) fields.dataset.stamp = '';
  const saveBtn = $('#detail-save-equipment');
  if (saveBtn) saveBtn.textContent = 'Lưu thiết bị mới';
  const badge = $('#detail-mode-badge');
  if (badge) badge.textContent = 'Thêm TB';
  renderEquipmentEditor(equipmentDraft.maCsht, true);
  fillKindSelect(typeId, '');
}

async function upsertEquipmentKindsFromDevices(typeId, devices, who) {
  if (!typeId || !Array.isArray(devices) || !devices.length) return;
  const updates = {};
  for (const d of devices) {
    const built = buildEquipmentKindRecord(typeId, d, who);
    if (!built) continue;
    updates[`${typeId}/${built.kindKey}`] = built.record;
  }
  if (!Object.keys(updates).length) return;
  await update(ref(db, 'equipmentKinds'), updates);
}

/** Bắt buộc nhập lý do thu hồi; null nếu hủy. */
function promptThuHoiReason(unitLabel) {
  const label = String(unitLabel || 'thiết bị').trim() || 'thiết bị';
  while (true) {
    const raw = window.prompt(`Lý do thu hồi ${label}:`, '');
    if (raw == null) return null;
    const reason = String(raw).trim();
    if (reason) return reason.slice(0, 300);
    toast('Cần nhập lý do thu hồi');
  }
}

function deleteEquipmentDeviceFromDraft() {
  captureEquipmentFormIntoDraft();
  if (!equipmentDraft) return;
  const list = equipmentDraft.byType[equipmentDraft.typeId] || [];
  if (!list.length) {
    toast('Không có thiết bị để xóa');
    return;
  }
  const unit = equipmentUnitOptionLabel(equipmentDraft.typeId, equipmentDraft.index);
  const reason = promptThuHoiReason(unit);
  if (reason == null) return;
  const removed = list[equipmentDraft.index];
  const key =
    (removed && (removed.deviceId || removed.serial || removed.serial_dan_lanh || removed.serial_dan_nong)) ||
    `${equipmentDraft.typeId}:${equipmentDraft.index}`;
  if (!equipmentDraft.pendingKhoReasons) equipmentDraft.pendingKhoReasons = {};
  equipmentDraft.pendingKhoReasons[String(key)] = reason;
  if (removed?.deviceId) equipmentDraft.pendingKhoReasons[`id:${removed.deviceId}`] = reason;
  list.splice(equipmentDraft.index, 1);
  equipmentDraft.byType[equipmentDraft.typeId] = list;
  if (!list.length) list.push({});
  equipmentDraft.index = Math.min(equipmentDraft.index, list.length - 1);
  equipmentDraft.dirty = true;
  renderEquipmentEditor(equipmentDraft.maCsht, true);
  toast('Đã thu hồi khỏi form — nhớ Lưu thiết bị');
}

/** Đưa thiết bị vào Kho (RTDB equipmentKho/{id}), kèm lịch sử + lý do. */
async function moveDevicesToKho({ typeId, items, site, csht, who, uid, note, reason }) {
  const typeDef = equipmentTypeById(typeId);
  if (!typeDef || !items?.length) return [];
  const ids = [];
  const reasonText = String(reason || note || '').trim();
  for (const item of items) {
    let device = sanitizeEquipmentDevice(typeDef, item.device || item);
    if (!countEquipmentDataFields(device) && !device.deviceId) continue;
    device = ensureEquipmentDeviceId(device);
    const itemReason = String(item.reason || reasonText || '').trim();
    device = appendEquipmentHistory(device, {
      at: Date.now(),
      by: who,
      byUid: uid,
      action: 'moved_to_kho',
      csht,
      maTram: site?.maTram || null,
      note: itemReason || 'Thu hồi → Kho',
    });
    device.lastEditedBy = who;
    device.lastEditedAt = Date.now();
    const khoRef = push(ref(db, 'equipmentKho'));
    const record = {
      typeId,
      device,
      deviceId: device.deviceId,
      fromCsht: csht || null,
      fromMaTram: site?.maTram || null,
      fromTenTram: site?.tenTram || null,
      fromIndex: item.index ?? null,
      status: 'in_kho',
      removeReason: itemReason || null,
      removedAt: serverTimestamp(),
      removedBy: who,
      removedByUid: uid || null,
      history: device.history || {},
    };
    await set(khoRef, record);
    ids.push(khoRef.key);
  }
  return ids;
}

async function deleteEquipmentDeviceDirect(maCsht, typeId, index) {
  const csht = String(maCsht || '').trim();
  const typeDef = equipmentTypeById(typeId);
  if (!csht || !typeDef) return;
  const site = equipmentSiteByCsht(csht) || {};
  const devices = [...(equipmentDevicesByCsht(csht)[typeId] || [])];
  if (index < 0 || index >= devices.length) {
    toast('Không tìm thấy thiết bị');
    return;
  }
  const unit = equipmentUnitOptionLabel(typeId, index);
  const reason = promptThuHoiReason(unit);
  if (reason == null) return;
  const removed = devices[index];
  devices.splice(index, 1);
  const who = currentUserLabel();
  const cleanDevices = devices
    .map((d) => sanitizeEquipmentDevice(typeDef, ensureEquipmentDeviceId(d)))
    .filter((d) => countEquipmentDataFields(d) || d.deviceId);
  const payload = equipmentPayload(cleanDevices, who, state.user.uid, 'manual');
  try {
    await moveDevicesToKho({
      typeId,
      items: [{ device: removed, index, reason }],
      site,
      csht,
      who,
      uid: state.user.uid,
      reason,
      note: reason,
    });
    await update(ref(db, `equipment/${csht}`), {
      ...equipmentSiteMetaPatch(csht, site, who),
      [typeId]: {
        devices: Object.keys(payload.devices).length ? payload.devices : null,
        lastEditedBy: who,
        lastEditedByUid: state.user.uid,
        lastEditedAt: serverTimestamp(),
        source: 'manual',
      },
    });
    toast(`Đã thu hồi ${unit} vào Kho`);
    render();
  } catch (e) {
    toast('Thu hồi thất bại: ' + (e.message || e));
  }
}

async function deleteKhoDevice(khoId) {
  if (!canDeleteFromKho()) {
    toast('Chỉ admin hoặc root được xóa khỏi Kho');
    return;
  }
  const id = String(khoId || '').trim();
  const row = state.equipmentKho?.[id];
  if (!id || !row || row.status === 'restored') {
    toast('Không tìm thấy thiết bị trong Kho');
    return;
  }
  const typeDef = equipmentTypeById(row.typeId);
  const label = equipmentKhoSnippet(typeDef, row.device) || typeDef?.title || 'thiết bị';
  if (
    !confirm(
      `Xóa hẳn khỏi Kho?\n${label}\n\nThao tác không hoàn tác được.`
    )
  ) {
    return;
  }
  try {
    await remove(ref(db, `equipmentKho/${id}`));
    toast('Đã xóa thiết bị khỏi Kho');
    render();
  } catch (e) {
    toast('Xóa thất bại: ' + (e.message || e));
  }
}

async function restoreKhoDevice(khoId, targetCsht) {
  const id = String(khoId || '').trim();
  const row = state.equipmentKho?.[id];
  if (!id || !row || row.status === 'restored') {
    toast('Không tìm thấy thiết bị trong Kho');
    return;
  }
  const csht = resolveExistingEquipmentCsht(targetCsht);
  if (!csht) {
    toast('Mã CSHT không tồn tại — chỉ điều chuyển về CSHT đã có');
    return;
  }
  const typeId = row.typeId;
  const typeDef = equipmentTypeById(typeId);
  if (!typeDef) {
    toast('Loại thiết bị không hợp lệ');
    return;
  }
  const who = currentUserLabel();
  const site = equipmentSiteByCsht(csht);
  if (!site) {
    toast('Mã CSHT không tồn tại — chỉ điều chuyển về CSHT đã có');
    return;
  }
  let device = sanitizeEquipmentDevice(typeDef, ensureEquipmentDeviceId(row.device || {}));
  device = appendEquipmentHistory(device, {
    at: Date.now(),
    by: who,
    byUid: state.user.uid,
    action: 'restored',
    csht,
    maTram: site.maTram || null,
    note: `Điều chuyển từ Kho → ${formatMaTram(site.maTram) || csht}`,
  });
  device.lastEditedBy = who;
  device.lastEditedAt = Date.now();
  const list = [...(equipmentDevicesByCsht(csht)[typeId] || [])].map((d) =>
    sanitizeEquipmentDevice(typeDef, ensureEquipmentDeviceId(d))
  );
  const serialHit = findEquipmentSerialConflict(typeDef, [...list, device], equipmentSerialsElsewhere(typeId, csht));
  if (serialHit) {
    toast(equipmentSerialConflictMessage(typeDef, serialHit));
    return;
  }
  list.push(device);
  const payload = equipmentPayload(list, who, state.user.uid, 'manual');
  try {
    await update(ref(db, `equipment/${csht}`), {
      ...equipmentSiteMetaPatch(csht, site, who),
      [typeId]: {
        devices: payload.devices,
        lastEditedBy: who,
        lastEditedByUid: state.user.uid,
        lastEditedAt: serverTimestamp(),
        source: 'manual',
      },
    });
    await update(ref(db, `equipmentKho/${id}`), {
      status: 'restored',
      restoredAt: serverTimestamp(),
      restoredBy: who,
      restoredByUid: state.user.uid,
      restoredToCsht: csht,
      device,
      history: device.history || {},
    });
    toast(`Đã điều chuyển ${typeDef.title} → ${formatMaTram(site.maTram) || csht}`);
    state.equipmentExpanded = { ...state.equipmentExpanded, [csht]: true };
    render();
  } catch (e) {
    toast('Điều chuyển thất bại: ' + (e.message || e));
  }
}

async function saveEquipment() {
  if (!state.user || !equipmentDraft) return;
  captureEquipmentFormIntoDraft();
  const typeId = equipmentDraft.typeId;
  const typeDef = equipmentTypeById(typeId);
  if (!typeDef) {
    toast('Loại thiết bị không hợp lệ');
    return;
  }
  const who = currentUserLabel();
  const nowMs = Date.now();
  const csht = (equipmentDraft.maCsht || '').trim();
  if (!csht) {
    toast('Thiếu mã CSHT — không lưu được thiết bị');
    return;
  }
  const site = equipmentSiteByCsht(csht) || {};
  const prevList = equipmentDevicesByCsht(csht)[typeId] || [];
  const prevByKey = new Map();
  for (const d of prevList) {
    if (d?.deviceId) prevByKey.set(`id:${d.deviceId}`, d);
    const sn = String(d?.serial || d?.serial_dan_lanh || d?.serial_dan_nong || '')
      .trim()
      .replace(/\s+/g, '')
      .toUpperCase();
    if (sn) prevByKey.set(`sn:${sn}`, d);
  }
  const draftDevices = (equipmentDraft.byType[typeId] || [])
    .map((raw, index) => {
      let d = typeId === 'binh_acquy' ? applyBinhAcquyInferredFields(raw) : raw;
      // Giữ deviceId cũ (theo serial/vị trí) trước khi gán id mới — tránh hiểu nhầm thu hồi.
      d = sanitizeEquipmentDevice(typeDef, reuseOrAssignEquipmentDeviceId(d, prevList, index));
      if (!countEquipmentDataFields(d)) return null;
      const sn = String(d.serial || d.serial_dan_lanh || d.serial_dan_nong || '')
        .trim()
        .replace(/\s+/g, '')
        .toUpperCase();
      // Đổi serial: vẫn khớp theo deviceId hoặc cùng index (đang sửa máy đó).
      const prev =
        (d.deviceId && prevByKey.get(`id:${d.deviceId}`)) ||
        (sn && prevByKey.get(`sn:${sn}`)) ||
        prevList[index] ||
        null;
      const isNew = !prev;
      d = appendEquipmentHistory(d, {
        at: nowMs,
        by: who,
        byUid: state.user.uid,
        action: isNew ? 'created' : 'updated',
        csht,
        maTram: site.maTram || null,
        note: isNew ? 'Thêm trên CSHT' : 'Cập nhật trên CSHT',
      });
      d.lastEditedBy = who;
      d.lastEditedAt = nowMs;
      return d;
    })
    .filter(Boolean);

  // Đang Thêm: gộp với máy đã có trên CSHT — không làm mất / “thu hồi” nhầm máy cũ.
  const isAddMode = equipmentDraft.mode === 'add';
  let devices = isAddMode
    ? mergeEquipmentPrevWithDraft(prevList, draftDevices, typeDef).map((d, index) =>
        sanitizeEquipmentDevice(typeDef, reuseOrAssignEquipmentDeviceId(d, prevList, index))
      )
    : draftDevices;

  const serialHit = findEquipmentSerialConflict(
    typeDef,
    devices,
    equipmentSerialsElsewhere(typeId, csht)
  );
  if (serialHit) {
    toast(equipmentSerialConflictMessage(typeDef, serialHit));
    return;
  }

  const pending = equipmentDraft.pendingKhoReasons || {};
  const hasPendingThuHoi = Object.keys(pending).some((k) => String(pending[k] || '').trim());
  // Thêm TB: chỉ thu hồi khi user đã bấm Thu hồi (có lý do pending).
  let removed =
    isAddMode && !hasPendingThuHoi ? [] : diffRemovedEquipmentDevices(prevList, devices);

  if (removed.length) {
    const withReasons = [];
    for (const item of removed) {
      const d = item.device || {};
      let reason =
        pending[`id:${d.deviceId || ''}`] ||
        pending[String(d.deviceId || '')] ||
        pending[String(d.serial || d.serial_dan_lanh || d.serial_dan_nong || '')] ||
        '';
      reason = String(reason || '').trim();
      if (!reason) {
        const unit = equipmentUnitOptionLabel(typeId, item.index);
        reason = promptThuHoiReason(unit);
        if (reason == null) return;
      }
      withReasons.push({ ...item, reason });
    }
    if (
      !confirm(
        `Có ${withReasons.length} ${typeDef.title} sẽ thu hồi vào Kho. Tiếp tục lưu?`
      )
    ) {
      return;
    }
    removed = withReasons;
  }
  const payload = equipmentPayload(devices, who, state.user.uid, 'manual');
  try {
    if (removed.length) {
      await moveDevicesToKho({
        typeId,
        items: removed,
        site,
        csht,
        who,
        uid: state.user.uid,
        note: removed[0]?.reason || 'Thu hồi khi lưu form',
      });
    }
    await update(ref(db, `equipment/${csht}`), {
      ...equipmentSiteMetaPatch(csht, site, who),
      [typeId]: {
        devices: Object.keys(payload.devices).length ? payload.devices : null,
        lastEditedBy: who,
        lastEditedByUid: state.user.uid,
        lastEditedAt: serverTimestamp(),
        source: payload.source,
      },
    });
    upsertEquipmentKindsFromDevices(typeId, devices, who).catch(() => {});
    const mode = equipmentDraft.mode;
    const sheet = $('#detail-sheet');
    if (sheet) sheet.dataset.bound = '';
    equipmentDraft = null;
    toast(
      devices.length
        ? mode === 'edit'
          ? `Đã cập nhật ${typeDef.title}${removed.length ? ` · ${removed.length} vào Kho` : ''}`
          : `Đã lưu ${devices.length} ${typeDef.title}${removed.length ? ` · ${removed.length} vào Kho` : ''}`
        : removed.length
          ? `Đã chuyển ${removed.length} ${typeDef.title} vào Kho`
          : `Đã lưu ${typeDef.title}`
    );
    state.selectedCsht = null;
    state.sheetMode = null;
    render();
  } catch (e) {
    toast('Lưu thất bại: ' + (e.message || e));
  }
}

function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => {
    el.hidden = true;
  }, 4200);
}

/* ---------- Wire up ---------- */

function bindEvents() {
  $('#toggle-password').addEventListener('click', () => {
    const input = $('#auth-password');
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    $('#toggle-password').textContent = show ? 'Ẩn' : 'Hiện';
    $('#toggle-password').setAttribute('aria-label', show ? 'Ẩn mật khẩu' : 'Hiện mật khẩu');
  });
  $('#auth-form').addEventListener('submit', handleAuthSubmit);
  $$('.auth-tab').forEach((tab) => {
    tab.addEventListener('click', () => setAuthMode(tab.dataset.authMode));
  });
  $('#logout-btn').addEventListener('click', handleLogout);
  $('#blocked-logout')?.addEventListener('click', handleLogout);

  $$('.nav-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tab = btn.dataset.tab;
      if (tab === 'stats' && !canViewStats()) {
        toast('Chỉ admin hoặc root được xem thống kê');
        return;
      }
      state.tab = tab;
      render();
    });
  });

  $('#station-search').addEventListener('input', (e) => {
    state.query = e.target.value;
    renderStations();
  });
  $('#equipment-search')?.addEventListener('input', (e) => {
    state.equipmentQuery = e.target.value;
    renderEquipmentList();
  });
  $('#equipment-find-btn')?.addEventListener('click', () => {
    state.equipmentFindOpen = !state.equipmentFindOpen;
    render();
    if (state.equipmentFindOpen) $('#equipment-find-input')?.focus();
  });
  $('#equipment-add-csht-btn')?.addEventListener('click', () => {
    openCreateEquipmentSiteSheet();
  });
  $('#detail-save-equipment-site')?.addEventListener('click', () => {
    saveEquipmentSiteForm();
  });
  $('#f-eq-site-ten')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      saveEquipmentSiteForm();
    }
  });
  $('#equipment-catalog-search-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    state.equipmentCatalogQuery = $('#equipment-catalog-search')?.value || '';
    renderEquipmentKho();
  });
  $('#equipment-catalog-type')?.addEventListener('change', (e) => {
    state.equipmentCatalogType = e.target.value || 'all';
    renderEquipmentKho();
  });
  $('#equipment-catalog-place')?.addEventListener('change', (e) => {
    state.equipmentCatalogPlace = e.target.value || 'all';
    renderEquipmentKho();
  });
  $('#equipment-catalog-list')?.addEventListener('click', (e) => {
    const card = e.target.closest('[data-catalog-place]');
    if (!card) return;
    if (card.dataset.catalogPlace === 'kho') {
      openKhoEquipmentView(card.dataset.khoId);
      return;
    }
    openEquipmentViewSheet(card.dataset.csht, card.dataset.typeId, Number(card.dataset.index));
  });
  $('#eq-view-restore')?.addEventListener('click', () => {
    const khoId = state.equipmentView?.khoId;
    if (!khoId) return;
    const entered = prompt('Nhập mã CSHT đã có để điều chuyển (vd. CSHT_QTI_00001):', '');
    if (entered == null) return;
    const csht = resolveExistingEquipmentCsht(entered);
    if (!csht) {
      toast('Mã CSHT không tồn tại — chỉ điều chuyển về CSHT đã có');
      return;
    }
    const site = equipmentSiteByCsht(csht);
    const label = formatMaTram(site?.maTram) || csht;
    if (!confirm(`Điều chuyển thiết bị về ${label}?`)) return;
    restoreKhoDevice(khoId, csht);
  });
  $('#eq-view-delete')?.addEventListener('click', () => {
    const khoId = state.equipmentView?.khoId;
    if (khoId) deleteKhoDevice(khoId);
  });
  $('#equipment-find-input')?.addEventListener('input', (e) => {
    state.equipmentFindQuery = e.target.value;
    renderEquipmentFind();
  });
  $('#equipment-find-results')?.addEventListener('click', (e) => {
    const hit = e.target.closest('[data-find-csht]');
    if (!hit) return;
    openEquipmentViewSheet(hit.dataset.findCsht, hit.dataset.findType, Number(hit.dataset.findIndex));
  });
  $('#eq-view-close')?.addEventListener('click', () => closeDetail());
  $('#eq-view-edit')?.addEventListener('click', () => {
    const v = state.equipmentView;
    if (!v) return;
    openEquipmentSheet(v.maCsht, v.typeId, v.index);
  });
  $('#equipment-geo-filter')?.addEventListener('change', (e) => {
    onEquipmentGeoFilterChange(e.target.value || 'all');
  });
  $('#equipment-export-excel')?.addEventListener('click', () => {
    openExportTypeSheet();
  });
  $('#export-type-close')?.addEventListener('click', closeExportTypeSheet);
  $('#export-type-backdrop')?.addEventListener('click', closeExportTypeSheet);
  $('#export-type-all')?.addEventListener('change', (e) => {
    const on = e.target.checked;
    for (const box of exportTypeBoxes()) box.checked = on;
    e.target.indeterminate = false;
    const go = $('#export-type-go');
    if (go) go.disabled = !on;
  });
  $('#export-type-list')?.addEventListener('change', syncExportTypePicker);
  $('#export-type-go')?.addEventListener('click', () => {
    exportEquipmentExcel(selectedExportTypeIds());
  });
  $('#equipment-list')?.addEventListener('click', (e) => {
    const editSiteBtn = e.target.closest('[data-action="eq-site-edit"][data-csht]');
    if (editSiteBtn) {
      e.preventDefault();
      e.stopPropagation();
      openEditEquipmentSiteSheet(editSiteBtn.dataset.csht);
      return;
    }
    const lockBtn = e.target.closest('[data-action="lock"][data-csht]');
    if (lockBtn) {
      e.preventDefault();
      e.stopPropagation();
      openLockSheet(lockBtn.dataset.csht);
      return;
    }
    const dirBtn = e.target.closest('[data-action="eq-directions"][data-csht]');
    if (dirBtn) {
      e.preventDefault();
      e.stopPropagation();
      const site = state.equipmentByCsht?.[dirBtn.dataset.csht];
      openSiteDirections(site || { lat: null, long: null });
      return;
    }
    const toggleBtn = e.target.closest('[data-action="eq-toggle"][data-csht]');
    if (toggleBtn) {
      e.preventDefault();
      const csht = toggleBtn.dataset.csht;
      if (!state.equipmentExpanded) state.equipmentExpanded = {};
      state.equipmentExpanded[csht] = !state.equipmentExpanded[csht];
      renderEquipmentList();
      return;
    }
    const editBtn = e.target.closest('[data-action="eq-edit"][data-csht]');
    if (editBtn) {
      e.preventDefault();
      openEquipmentSheet(editBtn.dataset.csht, editBtn.dataset.type, editBtn.dataset.index);
      return;
    }
    const delBtn = e.target.closest('[data-action="eq-delete"][data-csht]');
    if (delBtn) {
      e.preventDefault();
      deleteEquipmentDeviceDirect(delBtn.dataset.csht, delBtn.dataset.type, Number(delBtn.dataset.index));
      return;
    }
    const btn = e.target.closest('[data-action="equipment"][data-csht]');
    if (!btn) return;
    e.preventDefault();
    openEquipmentSheet(btn.dataset.csht, null, 0, { addNew: true });
  });

  $('#stats-period-type')?.addEventListener('change', (e) => {
    state.statsPeriodType = e.target.value;
    state.statsPeriodKey = '';
    renderStats();
  });
  $('#stats-period-key')?.addEventListener('change', (e) => {
    state.statsPeriodKey = e.target.value;
    renderStats();
  });
  $('#stats-station')?.addEventListener('change', (e) => {
    state.statsStationKey = e.target.value;
    renderStats();
  });
  $('#stats-export-excel')?.addEventListener('click', () => {
    exportStatsExcel();
  });

  $('#stations-list').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action][data-key]');
    if (!btn) return;
    e.preventDefault();
    const key = btn.dataset.key;
    const action = btn.dataset.action;
    if (action === 'edit') openStationSheet(key, 'edit');
    else if (action === 'station') openStationSheet(key, 'station');
    else if (action === 'delete') openStationSheet(key, 'delete');
    else if (action === 'history') openStationSheet(key, 'history');
  });

  $('#detail-run-history')?.addEventListener('click', (e) => {
    const del = e.target.closest('[data-del-run]');
    if (del) {
      deleteRunHistoryEvent(del.dataset.delRun);
      return;
    }
    const edit = e.target.closest('[data-edit-run]');
    if (edit) {
      editRunHistoryEvent(edit.dataset.editRun, edit.dataset.minutes);
    }
  });

  $('#alert-tabs').addEventListener('click', (e) => {
    const chip = e.target.closest('[data-alert-tab]');
    if (!chip) return;
    state.alertTab = Number(chip.dataset.alertTab);
    renderAlerts();
  });

  $('#alerts-list').addEventListener('click', (e) => {
    const dismiss = e.target.closest('[data-dismiss]');
    if (dismiss) {
      dismissAlert(dismiss.dataset.dismiss, dismiss.dataset.device);
      return;
    }
    const detailBtn = e.target.closest('[data-alarm-detail]');
    if (detailBtn) {
      const info = JSON.parse(detailBtn.dataset.alarmDetail);
      const cause = (info.cause && String(info.cause).trim()) || '—';
      const detail = (info.detail && String(info.detail).trim()) || '—';
      const src = info.source ? `\nNguồn: ${info.source}` : '';
      alert(`${info.title || 'Chi tiết cảnh báo'}${src}\n\nNguyên nhân: ${cause}\n\nChi tiết: ${detail}`);
      return;
    }
    const warn = e.target.closest('[data-warn]');
    if (warn) {
      const info = JSON.parse(warn.dataset.warn);
      const msgs = [];
      if (info.overLong) msgs.push('Máy hoạt động quá lâu hoặc cảnh báo sai. Cần kiểm tra.');
      if (info.lowFuel) msgs.push('Cần bổ sung nhiên liệu.');
      alert(msgs.join('\n\n'));
    }
  });

  $('#report-settings-form')?.addEventListener('submit', (e) => {
    saveReportSettings(e);
  });
  $('#admin-grant-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    grantAdmin($('#admin-email')?.value || '');
  });
  $('#admin-list')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-revoke-admin]');
    if (!btn) return;
    revokeAdmin(btn.dataset.revokeKind, btn.dataset.revokeAdmin);
  });
  $('#block-user-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    blockUserByEmail($('#block-user-email')?.value || '');
  });
  $('#user-mod-list')?.addEventListener('click', (e) => {
    const blockBtn = e.target.closest('[data-block-user]');
    if (blockBtn) {
      blockUserByEmail(blockBtn.dataset.blockEmail || '', blockBtn.dataset.blockUser || '');
      return;
    }
    const unblockBtn = e.target.closest('[data-unblock-user]');
    if (unblockBtn) {
      unblockUser(unblockBtn.dataset.unblockKind, unblockBtn.dataset.unblockUser);
    }
  });

  $('#sheet-backdrop').addEventListener('click', closeDetail);
  $('#detail-close').addEventListener('click', closeDetail);
  $('#detail-save').addEventListener('click', saveStation);
  $('#detail-save-lock')?.addEventListener('click', saveLockCode);
  $('#detail-save-station')?.addEventListener('click', saveStationInfo);
  $('#detail-save-equipment')?.addEventListener('click', saveEquipment);
  $('#eq-type')?.addEventListener('change', onEquipmentTypeChange);
  $('#eq-device-index')?.addEventListener('change', onEquipmentIndexChange);
  $('#eq-kind-from')?.addEventListener('change', (e) => {
    if (eqKindSelectSilent) return;
    captureEquipmentFormIntoDraft();
    applyKindTemplateToCurrentDevice(e.target.value || '');
  });
  $('#eq-add-device')?.addEventListener('click', addEquipmentDevice);
  $('#eq-delete-device')?.addEventListener('click', deleteEquipmentDeviceFromDraft);
  $('#eq-fields')?.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-eq-qr]');
    if (!btn) return;
    const key = btn.getAttribute('data-eq-qr');
    if (!key) return;
    const findField = () =>
      $(`#eq-f-${CSS.escape(key)}`) ||
      $('#eq-fields')?.querySelector(`[data-eq-key="${CSS.escape(key)}"]`);
    if (!findField()) return;
    btn.disabled = true;
    try {
      const raw = await openQrScanner();
      if (!raw) return;
      // Ghi draft trước — lúc mở camera RTDB có thể render lại và detach ô cũ.
      if (equipmentDraft) {
        const typeId = equipmentDraft.typeId;
        const list = [...(equipmentDraft.byType[typeId] || [])];
        while (list.length <= equipmentDraft.index) list.push({});
        let cur = { ...(list[equipmentDraft.index] || {}), [key]: raw };
        if (typeId === 'binh_acquy') {
          cur = applyPostefAcquyYearFromSerial(applyBinhAcquyInferredFields(cur));
        }
        list[equipmentDraft.index] = cur;
        equipmentDraft.byType[typeId] = list;
        equipmentDraft.dirty = true;
        renderEquipmentEditor(equipmentDraft.maCsht, true);
      }
      const input = findField();
      if (input) {
        input.value = raw;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        captureEquipmentFormIntoDraft();
        input.focus({ preventScroll: true });
      }
      toast('Đã quét serial từ mã');
    } finally {
      btn.disabled = false;
    }
  });
  $('#eq-fields')?.addEventListener('input', (e) => {
    if (!equipmentDraft || equipmentDraft.typeId !== 'binh_acquy') return;
    const key = e.target?.getAttribute?.('data-eq-key');
    if (!key || !['serial', 'hang_san_xuat', 'model'].includes(key)) return;
    const typeDef = equipmentTypeById('binh_acquy');
    const root = $('#eq-fields');
    if (!typeDef || !root) return;
    let vals = applyBinhAcquyInferredFields(readEquipmentFormValues(typeDef, root));
    // Năm SX chỉ suy ra khi vừa quét/nhập serial (không theo hãng/model).
    const touchYear = key === 'serial';
    if (touchYear) vals = applyPostefAcquyYearFromSerial(vals);
    const keysToWrite = touchYear
      ? ['cong_nghe_accu', 'dien_ap_binh', 'dung_luong_binh', 'hang_san_xuat', 'model', 'nam_san_xuat']
      : ['cong_nghe_accu', 'dien_ap_binh', 'dung_luong_binh', 'hang_san_xuat', 'model'];
    for (const f of typeDef.fields) {
      if (!keysToWrite.includes(f.key)) continue;
      const el = root.querySelector(`[data-eq-key="${CSS.escape(f.key)}"]`);
      if (!el || vals[f.key] == null) continue;
      if (el.value !== String(vals[f.key])) el.value = String(vals[f.key]);
    }
  });
  $('#detail-delete-station')?.addEventListener('click', () => {
    deleteStation(state.selectedKey);
  });

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (isQrScannerOpen()) {
      closeQrScanner();
      return;
    }
    closeDetail();
  });
}

function closeDetail() {
  closeQrScanner();
  state.selectedKey = null;
  state.selectedCsht = null;
  state.sheetMode = null;
  state.equipmentFocus = null;
  state.equipmentView = null;
  equipmentDraft = null;
  const sheet = $('#detail-sheet');
  if (sheet) {
    sheet.dataset.bound = '';
    sheet.dataset.key = '';
    sheet.dataset.mode = '';
  }
  const fields = $('#eq-fields');
  if (fields) {
    fields.innerHTML = '';
    fields.dataset.stamp = '';
  }
  stopRunHistoryListener();
  render();
}

function bindStationsListener() {
  if (state.stationsBound) return;
  state.stationsBound = true;
  onValue(stationsRef, (snap) => {
    if (!state.user) return;
    const val = snap.val() || {};
    state.stations = Object.keys(val)
      .map((k) => parseStation(k, val[k] || {}))
      .sort((a, b) =>
        (a.profile.maTram || a.stationKey).localeCompare(b.profile.maTram || b.stationKey, 'vi')
      );
    healGroupedFuelSiblingProfiles().catch(() => {});
    scheduleRender();
  });
  onValue(ref(db, 'equipment'), (snap) => {
    if (!state.user) return;
    state.equipmentByCsht = snap.val() || {};
    scheduleRender();
  });
  onValue(ref(db, 'equipmentKho'), (snap) => {
    if (!state.user) return;
    state.equipmentKho = snap.val() || {};
    if (state.tab === 'kho' || state.tab === 'equipment') scheduleRender();
  });
  onValue(
    ref(db, 'equipmentKinds'),
    (snap) => {
      if (!state.user) return;
      state.equipmentKinds = snap.val() || {};
      if (state.sheetMode === 'equipment' && equipmentDraft) {
        fillKindSelect(equipmentDraft.typeId, $('#eq-kind-from')?.value || '');
      }
    },
    () => {
      /* permission / network — vẫn dùng fallback local khi mở sheet */
    }
  );
}

async function upsertCurrentUserProfile(user) {
  const email = normalizeEmail(user.email);
  if (!email) return;
  try {
    await update(ref(db, `users/${user.uid}`), {
      email,
      displayName: user.displayName || state.displayName || '',
      lastLoginAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (_) {
    /* ignore profile write failures */
  }

  const key = emailKey(email);
  // Promote pending admin → active by uid
  try {
    const pendingSnap = await get(ref(db, `roles/pendingAdmins/${key}`));
    if (pendingSnap.exists()) {
      const pending = pendingSnap.val() || {};
      await set(ref(db, `roles/admins/${user.uid}`), {
        email,
        grantedAt: pending.grantedAt || serverTimestamp(),
        grantedBy: pending.grantedBy || 'root',
        grantedByUid: pending.grantedByUid || null,
        activatedAt: serverTimestamp(),
      });
      await remove(ref(db, `roles/pendingAdmins/${key}`));
    }
  } catch (_) {
    /* ignore role promote failures */
  }

  // Promote pending block → active by uid
  try {
    const pendingBlock = await get(ref(db, `roles/pendingBlocked/${key}`));
    if (pendingBlock.exists()) {
      const pending = pendingBlock.val() || {};
      await set(ref(db, `roles/blocked/${user.uid}`), {
        email,
        blockedAt: pending.blockedAt || serverTimestamp(),
        blockedBy: pending.blockedBy || 'admin',
        blockedByUid: pending.blockedByUid || null,
        activatedAt: serverTimestamp(),
      });
      await remove(ref(db, `roles/pendingBlocked/${key}`));
    }
  } catch (_) {
    /* ignore */
  }
}

function bindRolesListener() {
  if (state.rolesBound) return;
  state.rolesBound = true;
  const rolesRef = ref(db, 'roles');
  unsubRoles = onValue(rolesRef, (snap) => {
    const val = snap.val() || {};
    state.admins = val.admins || {};
    state.pendingAdmins = val.pendingAdmins || {};
    state.blocked = val.blocked || {};
    state.pendingBlocked = val.pendingBlocked || {};
    state.rolesReady = true;
    if (canManageUserBlocks()) bindUsersListener();
    ensureSharedReportSettings();
    scheduleRender();
  });
}

function stopRolesListener() {
  if (unsubRoles) {
    unsubRoles();
    unsubRoles = null;
  }
  state.rolesBound = false;
  state.rolesReady = false;
  state.admins = {};
  state.pendingAdmins = {};
  state.blocked = {};
  state.pendingBlocked = {};
}

function bindUsersListener() {
  if (state.usersBound || !canManageUserBlocks()) return;
  state.usersBound = true;
  unsubUsers = onValue(ref(db, 'users'), (snap) => {
    state.directoryUsers = snap.val() || {};
    if (state.tab === 'settings') renderUserModeration();
  });
}

function stopUsersListener() {
  if (unsubUsers) {
    unsubUsers();
    unsubUsers = null;
  }
  state.usersBound = false;
  state.directoryUsers = {};
}

async function blockUserByEmail(emailRaw, uidHint = '') {
  if (!canManageUserBlocks()) {
    toast('Chỉ admin hoặc root được chặn user');
    return;
  }
  const email = normalizeEmail(emailRaw);
  if (!email || !email.includes('@')) {
    toast('Email không hợp lệ');
    return;
  }
  let uid = uidHint || findUidByEmail(email);
  if (!canBlockTarget(uid || '', email)) {
    toast('Không thể chặn tài khoản này');
    return;
  }
  if (!confirm(`Chặn tài khoản ${email}? Họ sẽ không xem được dữ liệu.`)) return;
  const who = currentUserLabel();
  const key = emailKey(email);
  try {
    if (uid) {
      await set(ref(db, `roles/blocked/${uid}`), {
        email,
        blockedAt: serverTimestamp(),
        blockedBy: who,
        blockedByUid: state.user.uid,
      });
      await remove(ref(db, `roles/pendingBlocked/${key}`));
    } else {
      await set(ref(db, `roles/pendingBlocked/${key}`), {
        email,
        blockedAt: serverTimestamp(),
        blockedBy: who,
        blockedByUid: state.user.uid,
      });
    }
    toast(`Đã chặn: ${email}`);
    const input = $('#block-user-email');
    if (input) input.value = '';
  } catch (e) {
    toast('Chặn thất bại: ' + (e.message || e));
  }
}

async function unblockUser(kind, key) {
  if (!canManageUserBlocks()) {
    toast('Chỉ admin hoặc root được bỏ chặn');
    return;
  }
  if (!key) return;
  if (!confirm('Bỏ chặn tài khoản này?')) return;
  try {
    if (kind === 'pending') {
      await remove(ref(db, `roles/pendingBlocked/${key}`));
    } else {
      await remove(ref(db, `roles/blocked/${key}`));
    }
    toast('Đã bỏ chặn');
  } catch (e) {
    toast('Bỏ chặn thất bại: ' + (e.message || e));
  }
}

async function grantAdmin(emailRaw) {
  if (!isRootUser()) {
    toast('Chỉ root được cấp quyền admin');
    return;
  }
  const email = normalizeEmail(emailRaw);
  if (!email || !email.includes('@')) {
    toast('Email không hợp lệ');
    return;
  }
  if (email === normalizeEmail(ROOT_EMAIL)) {
    toast('Root đã có đủ quyền');
    return;
  }
  const who = currentUserLabel();
  const key = emailKey(email);

  // Prefer uid if user already logged in once
  let existingUid = null;
  try {
    const usersSnap = await get(ref(db, 'users'));
    const users = usersSnap.val() || {};
    for (const [uid, u] of Object.entries(users)) {
      if (normalizeEmail(u?.email) === email) {
        existingUid = uid;
        break;
      }
    }
  } catch (_) {
    /* continue with pending */
  }

  try {
    if (existingUid) {
      await set(ref(db, `roles/admins/${existingUid}`), {
        email,
        grantedAt: serverTimestamp(),
        grantedBy: who,
        grantedByUid: state.user.uid,
      });
      await remove(ref(db, `roles/pendingAdmins/${key}`));
      toast(`Đã cấp admin: ${email}`);
    } else {
      await set(ref(db, `roles/pendingAdmins/${key}`), {
        email,
        grantedAt: serverTimestamp(),
        grantedBy: who,
        grantedByUid: state.user.uid,
      });
      toast(`Đã cấp admin (chờ đăng nhập): ${email}`);
    }
    const input = $('#admin-email');
    if (input) input.value = '';
  } catch (e) {
    toast('Cấp quyền thất bại: ' + (e.message || e));
  }
}

async function revokeAdmin(kind, key) {
  if (!isRootUser()) {
    toast('Chỉ root được thu hồi admin');
    return;
  }
  if (!confirm('Thu hồi quyền admin của tài khoản này?')) return;
  try {
    if (kind === 'pending') {
      await remove(ref(db, `roles/pendingAdmins/${key}`));
    } else {
      await remove(ref(db, `roles/admins/${key}`));
    }
    toast('Đã thu hồi admin');
  } catch (e) {
    toast('Thu hồi thất bại: ' + (e.message || e));
  }
}

function startAuth() {
  onAuthStateChanged(auth, async (user) => {
    state.user = user;
    state.authReady = true;
    if (user) {
      state.displayName = user.displayName || '';
      if (!state.displayName) {
        onValue(
          ref(db, `users/${user.uid}/displayName`),
          (snap) => {
            if (snap.val()) state.displayName = snap.val();
            render();
          },
          { onlyOnce: true }
        );
      }
      // Không chặn UI nếu ghi profile/roles chậm hoặc lỗi mạng.
      upsertCurrentUserProfile(user).catch(() => {});
      bindReportSettingsListener(user);
      bindRolesListener();
      bindStationsListener();
    } else {
      state.displayName = '';
      state.selectedKey = null;
      state.sheetMode = null;
      stopRunHistoryListener();
      stopRolesListener();
      stopUsersListener();
      stopReportSettingsListener();
    }
    render();
  });
}

function showUpdateBanner(worker) {
  const banner = $('#update-banner');
  if (!banner) return;
  banner.hidden = false;
  const btn = $('#update-reload');
  btn.onclick = () => {
    worker.postMessage({ type: 'SKIP_WAITING' });
  };
}

function registerSW() {
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker
    .register(`${BASE}/sw.js`, { scope: `${BASE}/` })
    .then((reg) => {
      // Đã có bản waiting sẵn (mở lại app sau khi deploy)
      if (reg.waiting) showUpdateBanner(reg.waiting);

      reg.addEventListener('updatefound', () => {
        const installing = reg.installing;
        if (!installing) return;
        installing.addEventListener('statechange', () => {
          if (installing.state === 'installed' && navigator.serviceWorker.controller) {
            showUpdateBanner(installing);
          }
        });
      });

      // Kiểm tra bản mới khi mở app / khi quay lại tab
      const check = () => reg.update().catch(() => {});
      check();
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') check();
      });
      setInterval(check, 5 * 60_000);
    })
    .catch(() => {});

  let refreshing = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (refreshing) return;
    refreshing = true;
    window.location.reload();
  });
}

bindEvents();
startAuth();
registerSW();
render();

setInterval(() => {
  state.tick = Date.now();
  if (!state.user) return;
  if (state.tab === 'alerts') renderAlerts();
  if (state.tab === 'stations' && state.stations.some((s) => s.mayNoLastAlertType === 'SC')) {
    renderStations();
  }
  if (state.selectedKey) renderDetail();
}, 60_000);
