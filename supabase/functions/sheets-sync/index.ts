import { createClient } from 'npm:@supabase/supabase-js@2';

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const MONTHS_ORDER = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
const MONTH_SET = new Set(MONTHS_ORDER.map((m) => m.toLowerCase()));

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      ...CORS_HEADERS,
      'Content-Type': 'application/json',
    },
  });
}

async function constantTimeEqual(a: string, b: string): Promise<boolean> {
  if (!a || !b) return false;
  const enc = new TextEncoder();
  const [da, db] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(a)),
    crypto.subtle.digest('SHA-256', enc.encode(b)),
  ]);
  const ba = new Uint8Array(da);
  const bb = new Uint8Array(db);
  let diff = 0;
  for (let i = 0; i < ba.length; i++) diff |= ba[i] ^ bb[i];
  return diff === 0;
}

function normalizeKey(v: unknown): string {
  return String(v || '').trim().toLowerCase();
}

function fixYearTypo(v: string): string {
  return v.replace(/\b20226\b/g, '2026').trim();
}

function pickField(row: Record<string, string>, candidates: string[]): string {
  const entries = Object.entries(row);
  for (const candidate of candidates) {
    const norm = candidate.toLowerCase().replace(/[^a-z0-9]/g, '');
    const found = entries.find(
      ([k]) => k.toLowerCase().replace(/[^a-z0-9]/g, '') === norm
    );
    if (found && found[1] !== '') return found[1].trim();
  }
  return '';
}

function parseCsvMatrix(text: string): string[][] {
  const clean = text.replace(/^\uFEFF/, '');
  const matrix: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    const next = clean[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field.replace(/\u00A0/g, ' ').trim());
      field = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(field.replace(/\u00A0/g, ' ').trim());
      matrix.push(row);
      row = [];
      field = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      row.push(field.replace(/\u00A0/g, ' ').trim());
      matrix.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field.replace(/\u00A0/g, ' ').trim());
    matrix.push(row);
  }
  return matrix.filter((r) => r.some((cell) => cell.length > 0));
}

function parseHelpdeskMonitoringMatrixCsv(csvText: string) {
  const lines = parseCsvMatrix(csvText);
  if (lines.length === 0) return null;

  const preview = lines
    .slice(0, 20)
    .map((r) => r.join(' ').toLowerCase())
    .join(' ');
  const looksLikeMatrix =
    preview.includes('monthly status monitoring') ||
    (preview.includes('done / resolved') && preview.includes('overall') && preview.includes('month'));
  if (!looksLikeMatrix) return null;

  interface RawBlock {
    months: Map<string, { month: string; doneResolved: number; pending: number; onGoing: number }>;
    year: number | null;
    personnels: Array<{ id: string; name: string; count: number }>;
  }

  const blocks: RawBlock[] = [];
  let current: RawBlock | null = null;
  let inPersonnelSection = false;
  let monthColIdx = 1;
  let doneColIdx = 2;
  let pendingColIdx = 3;
  let ongoingColIdx = 4;

  for (const row of lines) {
    const foundMonthIdx = row.findIndex((c) => c.trim().toLowerCase() === 'month');
    if (foundMonthIdx >= 0) {
      if (current && current.months.size > 0) blocks.push(current);
      monthColIdx = foundMonthIdx;
      doneColIdx = foundMonthIdx + 1;
      pendingColIdx = foundMonthIdx + 2;
      ongoingColIdx = foundMonthIdx + 3;
      current = { months: new Map(), year: null, personnels: [] };
      inPersonnelSection = false;
      continue;
    }
    if (!current) continue;

    const monthLower = (row[monthColIdx] || '').trim().toLowerCase();
    if (MONTH_SET.has(monthLower)) {
      const canonicalMonth = MONTHS_ORDER.find((m) => m.toLowerCase() === monthLower)!;
      current.months.set(canonicalMonth, {
        month: canonicalMonth,
        doneResolved: Math.max(0, Number(row[doneColIdx]) || 0),
        pending: Math.max(0, Number(row[pendingColIdx]) || 0),
        onGoing: Math.max(0, Number(row[ongoingColIdx]) || 0),
      });
    }

    for (let c = ongoingColIdx + 1; c < row.length; c++) {
      const cell = (row[c] || '').trim();
      const lower = cell.toLowerCase();
      if (!cell) continue;
      if (lower === 'overall') {
        const y = Number((row[c + 2] || row[c + 1] || '').trim());
        if (Number.isFinite(y) && y >= 2000 && y <= 2100) current.year = y;
        inPersonnelSection = false;
        break;
      }
      if (lower.startsWith('personnel')) {
        inPersonnelSection = true;
        break;
      }
      if (inPersonnelSection && /^\d+$/.test((row[c + 1] || '').trim())) {
        current.personnels.push({
          id: makeUid('hp'),
          name: cell,
          count: Math.max(0, Number(row[c + 1]) || 0),
        });
        break;
      }
    }
  }

  if (current && current.months.size > 0) blocks.push(current);
  if (blocks.length === 0) return null;

  return blocks
    .map((blk, idx) => {
      const year = blk.year ?? 2022 + idx;
      return {
        year,
        months: MONTHS_ORDER.map(
          (m) => blk.months.get(m) ?? { month: m, doneResolved: 0, pending: 0, onGoing: 0 }
        ),
        personnels: blk.personnels.map((p, pIdx) => ({
          ...p,
          id: `hp-${year}-${pIdx + 1}`,
        })),
      };
    })
    .sort((a, b) => b.year - a.year);
}

function parseCsvWithBannerDetection(text: string): {
  headers: string[];
  rows: Record<string, string>[];
} {
  const matrix = parseCsvMatrix(text);
  if (matrix.length < 2) return { headers: [], rows: [] };

  const headerKeywords = [
    '#',
    'date',
    'branch',
    'department',
    'description',
    'concern',
    'asset',
    'equipment',
    'item name',
    'serial',
    'model',
    'brand',
    'category',
    'status',
    'actual date',
    'quarter',
    'technician',
    'anydesk',
    'camera',
    'callsign',
    'voucher',
  ];

  let headerIdx = 0;
  let bestScore = -1;
  const searchLimit = Math.min(12, matrix.length - 1);
  for (let i = 0; i < searchLimit; i++) {
    const nonEmpty = matrix[i].filter((c) => c.trim().length > 0);
    if (nonEmpty.length < 3) continue;
    const joined = nonEmpty.join(' ').toLowerCase();
    let keywordHits = 0;
    for (const kw of headerKeywords) {
      if (joined.includes(kw)) keywordHits += 1;
    }
    const score = keywordHits * 10 + nonEmpty.length;
    if (score > bestScore) {
      bestScore = score;
      headerIdx = i;
    }
  }

  const headers = matrix[headerIdx].map((h, idx) => h || `Column_${idx + 1}`);
  const rows = matrix
    .slice(headerIdx + 1)
    .map((r) => {
      const rec: Record<string, string> = {};
      headers.forEach((h, idx) => {
        rec[h] = r[idx] ?? '';
      });
      return rec;
    })
    .filter((r) => Object.values(r).some((v) => String(v || '').trim() !== ''));

  return { headers, rows };
}

function buildGoogleSheetCsvExportUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:') return null;
    if (parsed.hostname.toLowerCase() !== 'docs.google.com') return null;
    if (!parsed.pathname.startsWith('/spreadsheets/')) return null;
    if (
      parsed.pathname.includes('/pub') &&
      (parsed.searchParams.get('output') === 'csv' || parsed.searchParams.get('single') === 'true')
    ) {
      parsed.searchParams.set('output', 'csv');
      return parsed.toString();
    }
    const idMatch = parsed.pathname.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/);
    const sheetId = idMatch?.[1];
    if (!sheetId) return null;
    const gid =
      parsed.searchParams.get('gid') || parsed.hash.match(/gid=(\d+)/)?.[1] || '';
    const exportUrl = new URL(`https://docs.google.com/spreadsheets/d/${sheetId}/export`);
    exportUrl.searchParams.set('format', 'csv');
    if (gid) exportUrl.searchParams.set('gid', gid);
    return exportUrl.toString();
  } catch {
    return null;
  }
}

function normalizeBranchForHelpdesk(raw: string): string {
  const upper = (raw || '').replace(/\s+/g, ' ').trim().toUpperCase();
  if (!upper) return '';
  if (upper === 'TANZA' || upper === 'TANZA WAREHOUSE' || upper === 'AMAYA') return 'TANZA WAREHOUSE';
  if (upper === 'JACK' || upper === 'JACK BUILDING') return 'JACK BUILDING';
  if (upper === 'CONCHU' || upper === 'CONCHU WAREHOUSE' || upper === 'MAIN') return 'CONCHU WAREHOUSE';
  if (upper.startsWith('BACOOR') || upper === 'TRISTELLAR BACOOR') return 'TRISTELLAR BACOOR';
  if (upper.startsWith('CATTALEY')) return 'CATTALEYA';
  return upper;
}

function resolveTarget(
  requested: string | undefined,
  sheetName: string | undefined,
  headers: string[]
): string {
  const req = String(requested || '').trim().toLowerCase();
  const hSet = new Set(headers.map((h) => h.toLowerCase().replace(/[^a-z0-9]/g, '')));
  const tab = String(sheetName || '').trim().toLowerCase();

  if (req === 'helpdesk') return 'helpdesk';
  if (req === 'maintenance' || req === 'pm') return 'maintenance';
  if (req === 'assets' || req === 'asset') return 'assets';
  if (req === 'parts' || req === 'spareparts') {
    return hSet.has('turnoverdate') || hSet.has('assettag') ? 'disposal' : 'spareParts';
  }
  if (req === 'disposal') return 'disposal';
  if (req === 'comms') {
    if (hSet.has('camerano') || hSet.has('ipaddress')) return 'cctv';
    if (hSet.has('callsign') || hSet.has('channelno')) return 'radio';
    if (hSet.has('vouchercode') || hSet.has('voucher')) return 'wifiVouchers';
    if (hSet.has('allowedqty') || hSet.has('devicebreakdown')) return 'wifiDevices';
    return 'anydesk';
  }
  if (hSet.has('ticketno') || hSet.has('detailsofnarration') || hSet.has('attendedby') || hSet.has('descriptionconcern') || tab.includes('helpdesk')) return 'helpdesk';
  if (hSet.has('quarter') || hSet.has('pmstatus') || hSet.has('scheduleddate') || hSet.has('actualdate') || hSet.has('assetgroup') || tab.includes('maint') || tab.includes('pm')) return 'maintenance';
  if (hSet.has('anydeskid') || hSet.has('serverorpcname') || tab.includes('anydesk')) return 'anydesk';
  if (hSet.has('camerano') || hSet.has('ipaddress') || tab.includes('cctv')) return 'cctv';
  if (hSet.has('callsign') || tab.includes('radio')) return 'radio';
  if (hSet.has('vouchercode') || tab.includes('voucher')) return 'wifiVouchers';
  if (hSet.has('requestquantity') || hSet.has('stockleft')) return 'spareParts';
  if (hSet.has('turnoverdate') || hSet.has('endbranch')) return 'disposal';
  return 'assets';
}

function makeUid(prefix: string): string {
  return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
}

function applySheetSync(
  currentPayload: Record<string, unknown>,
  input: {
    moduleTarget?: string;
    sheetName?: string;
    sheetUrl?: string;
    rows?: Record<string, string>[];
    csvText?: string;
  }
) {
  if (typeof input.csvText === 'string' && input.csvText.trim()) {
    const matrixReports = parseHelpdeskMonitoringMatrixCsv(input.csvText);
    if (matrixReports && matrixReports.length > 0) {
      const existingReports = Array.isArray(currentPayload.helpdeskReports)
        ? ([...currentPayload.helpdeskReports] as Array<Record<string, unknown>>)
        : [];
      const byYear = new Map<number, Record<string, unknown>>();
      for (const r of existingReports) {
        if (r && Number.isFinite(Number(r.year))) byYear.set(Number(r.year), r);
      }
      let created = 0;
      let updated = 0;
      for (const incoming of matrixReports) {
        if (byYear.has(incoming.year)) updated++;
        else created++;
        byYear.set(incoming.year, incoming as unknown as Record<string, unknown>);
      }
      const nextPayload: Record<string, unknown> = {
        ...currentPayload,
        helpdeskReports: Array.from(byYear.values()).sort((a, b) => Number(b.year) - Number(a.year)),
        updatedAt: new Date().toISOString(),
      };
      if (Array.isArray(nextPayload.googleSheetLinks) && input.sheetUrl) {
        const syncTime = new Date().toISOString();
        const msg = `${matrixReports.length} annual Helpdesk report(s) synced`;
        nextPayload.googleSheetLinks = (nextPayload.googleSheetLinks as Record<string, unknown>[]).map((link) => {
          const u = String(link.url || '');
          const id = u.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/)?.[1] || '';
          if (u === input.sheetUrl || (id && input.sheetUrl?.includes(id))) {
            return { ...link, lastSyncedAt: syncTime, lastSyncSummary: msg };
          }
          return link;
        });
      }
      const latest = matrixReports[0];
      const latestTotal = latest
        ? latest.months.reduce((s, m) => s + m.doneResolved + m.pending + m.onGoing, 0)
        : 0;
      return {
        nextPayload,
        moduleResolved: 'helpdeskReports',
        processed: matrixReports.length,
        created,
        updated,
        summary: `Synced ${matrixReports.length} annual Helpdesk summary block(s) (${latest?.year}: ${latestTotal} total).`,
      };
    }
  }

  let headers: string[] = [];
  let rows: Record<string, string>[] = [];

  if (Array.isArray(input.rows) && input.rows.length > 0) {
    rows = input.rows
      .filter((r) => r && typeof r === 'object')
      .map((r) => {
        const out: Record<string, string> = {};
        for (const [k, v] of Object.entries(r)) {
          out[String(k)] = v === null || v === undefined ? '' : String(v).trim();
        }
        return out;
      })
      .filter((r) => Object.values(r).some((v) => v.length > 0));
    headers = rows.length > 0 ? Object.keys(rows[0]) : [];
  } else if (typeof input.csvText === 'string' && input.csvText.trim()) {
    const parsed = parseCsvWithBannerDetection(input.csvText);
    headers = parsed.headers;
    rows = parsed.rows;
  }

  if (rows.length === 0) {
    throw new Error('No non-empty spreadsheet rows found to sync.');
  }

  const target = resolveTarget(input.moduleTarget, input.sheetName, headers);
  const nextPayload: Record<string, unknown> = {
    ...currentPayload,
    updatedAt: new Date().toISOString(),
  };

  let created = 0;
  let updated = 0;
  const VALID_COND = new Set(['GOOD', 'FAIR', 'POOR', 'BAD']);
  const VALID_OP = new Set(['OPERATIONAL', 'DEGRADED', 'DOWN', 'MAINTENANCE', 'RETIRED']);
  const VALID_Q = new Set(['Q1', 'Q2', 'Q3', 'Q4']);
  const TECHS = ['Mac', 'Francis', 'Vhon'];

  if (target === 'assets') {
    const existing = Array.isArray(currentPayload.assets)
      ? ([...currentPayload.assets] as Record<string, unknown>[])
      : [];
    const byCode = new Map<string, number>();
    const bySerial = new Map<string, number>();
    existing.forEach((a, idx) => {
      if (a.assetCode) byCode.set(normalizeKey(a.assetCode), idx);
      if (a.serialNumber) bySerial.set(normalizeKey(a.serialNumber), idx);
    });
    for (const row of rows) {
      const equipmentName = pickField(row, ['Equipment Name', 'ITEM NAME / DESCRIPTION', 'Item Name', 'Equipment', 'Name', 'Asset Name']);
      const assetCode = pickField(row, ['Asset Code', 'Code', 'Asset Tag', 'Tag']);
      const serialNumber = pickField(row, ['Serial Number', 'Serial No', 'Serial', 'SN']);
      if (!equipmentName && !assetCode && !serialNumber) continue;
      const idx =
        (assetCode ? byCode.get(normalizeKey(assetCode)) : undefined) ??
        (serialNumber ? bySerial.get(normalizeKey(serialNumber)) : undefined);
      const prev = idx !== undefined ? existing[idx] : undefined;
      const rawCat = pickField(row, ['Category', 'ASSET GROUP', 'Type']).toLowerCase();
      const category = rawCat.includes('print')
        ? 'Printer'
        : rawCat.includes('periph') || rawCat.includes('pherip') || rawCat.includes('switch') || rawCat.includes('ups')
        ? 'Peripherals'
        : String(prev?.category || 'Computer');
      const rawCond = pickField(row, ['Condition']).toUpperCase();
      const rawOpRaw = pickField(row, ['Operational Status', 'Op Status', 'Status']).toUpperCase();
      const rawOp = rawOpRaw === 'USABLE' ? 'OPERATIONAL' : rawOpRaw;
      const merged: Record<string, unknown> = {
        id: prev?.id || makeUid('ast'),
        equipmentName: equipmentName || prev?.equipmentName || 'Unnamed Equipment',
        assetCode: assetCode || prev?.assetCode || `IMP-${Math.floor(10000 + Math.random() * 89999)}`,
        serialNumber: serialNumber || prev?.serialNumber || '',
        category,
        brand: pickField(row, ['Brand', 'Manufacturer']) || prev?.brand || '',
        model: pickField(row, ['Model']) || prev?.model || '',
        specification: pickField(row, ['Specification', 'SPECSIFICATION', 'Specs', 'Spec']) || prev?.specification || '',
        branchLocation: pickField(row, ['Branch Location', 'Branch', 'Location']) || prev?.branchLocation || 'Main',
        assignedTo: pickField(row, ['Assigned To / Bound To', 'Assigned To', 'Bound To', 'bound to', 'User']) || prev?.assignedTo || '',
        condition: VALID_COND.has(rawCond) ? rawCond : prev?.condition || 'GOOD',
        operationalStatus: VALID_OP.has(rawOp) ? rawOp : prev?.operationalStatus || 'OPERATIONAL',
        lastMaintenanceDate: fixYearTypo(pickField(row, ['Last Maintenance Date', 'Last PM', 'Actual Date'])) || prev?.lastMaintenanceDate || '',
        notes: pickField(row, ['Notes / Remarks', 'Notes', 'Remarks']) || prev?.notes || '',
        photoUrl: pickField(row, ['Photo URL', 'Photo', 'Image URL']) || prev?.photoUrl || '',
      };
      if (idx !== undefined) {
        existing[idx] = merged;
        updated++;
      } else {
        existing.push(merged);
        byCode.set(normalizeKey(merged.assetCode), existing.length - 1);
        if (merged.serialNumber) bySerial.set(normalizeKey(merged.serialNumber), existing.length - 1);
        created++;
      }
    }
    nextPayload.assets = existing;
  } else if (target === 'maintenance') {
    const existing = Array.isArray(currentPayload.maintenanceTasks)
      ? ([...currentPayload.maintenanceTasks] as Record<string, unknown>[])
      : [];
    const assets = Array.isArray(currentPayload.assets)
      ? ([...currentPayload.assets] as Record<string, unknown>[])
      : [];
    const bySeq = new Map<string, number>();
    const byKey = new Map<string, number>();
    existing.forEach((t, idx) => {
      if (t.seqNumber) bySeq.set(normalizeKey(t.seqNumber), idx);
      if (t.assetCode) byKey.set(`${normalizeKey(t.assetCode)}|${t.quarter}|${t.year}`, idx);
    });
    for (const row of rows) {
      const seqNumber = pickField(row, ['SEQ #', 'Seq', 'Sequence']);
      const assetCode = pickField(row, ['Asset Code', 'Code', 'Asset Tag']);
      const equipmentName = pickField(row, ['Equipment Name', 'ASSET NAME', 'Equipment', 'Name']);
      if (!seqNumber && !assetCode && !equipmentName) continue;
      const rawQ = pickField(row, ['Quarter', 'Qtr']).toUpperCase();
      const quarter = VALID_Q.has(rawQ) ? rawQ : 'Q4';
      const parsedYear = Number(pickField(row, ['Year'])) || Number((seqNumber || '').slice(0, 4)) || new Date().getFullYear();
      const year = Number.isFinite(parsedYear) && parsedYear > 1990 ? parsedYear : new Date().getFullYear();
      const idx =
        (seqNumber ? bySeq.get(normalizeKey(seqNumber)) : undefined) ??
        (assetCode ? byKey.get(`${normalizeKey(assetCode)}|${quarter}|${year}`) : undefined);
      const prev = idx !== undefined ? existing[idx] : undefined;
      const matchedAsset = assets.find(
        (a) =>
          (assetCode && normalizeKey(a.assetCode) === normalizeKey(assetCode)) ||
          (equipmentName && normalizeKey(a.equipmentName) === normalizeKey(equipmentName))
      );
      const rawTech = pickField(row, ['Technician', 'Tech', 'Assigned Tech', 'PERSONNELS']);
      const technician = TECHS.find((t) => t.toLowerCase() === rawTech.toLowerCase()) || String(prev?.technician || 'Mac');
      const actualDate = fixYearTypo(pickField(row, ['Actual Date', 'ACTUAL DATE', 'Date Completed', 'Completed Date']));
      const scheduledDate = fixYearTypo(pickField(row, ['Scheduled Date', 'Schedule'])) || actualDate || String(prev?.scheduledDate || new Date().toISOString().slice(0, 10));
      const rawStatus = pickField(row, ['PM Status', 'Status', 'STATUS']).toLowerCase();
      const status = rawStatus.includes('done') || rawStatus.includes('complete') || Boolean(actualDate) ? 'Done' : rawStatus.includes('pend') ? 'Pending' : String(prev?.status || 'Pending');
      const rawCond = pickField(row, ['Post-PM Condition', 'Condition']).toUpperCase();
      const rawOp = pickField(row, ['Asset Operational Status', 'Operational Status']).toUpperCase();
      const merged: Record<string, unknown> = {
        id: prev?.id || makeUid('pm'),
        assetId: prev?.assetId || matchedAsset?.id || '',
        assetCode: assetCode || prev?.assetCode || matchedAsset?.assetCode || 'UNASSIGNED',
        equipmentName: equipmentName || prev?.equipmentName || matchedAsset?.equipmentName || 'Equipment Unit',
        branchLocation: pickField(row, ['Branch Location', 'Location', 'Branch']) || prev?.branchLocation || matchedAsset?.branchLocation || 'Main',
        seqNumber: seqNumber || prev?.seqNumber || `${year}4TH-${String(existing.length + 1).padStart(2, '0')}`,
        formCode: prev?.formCode || 'INF-SUP-PRMC-2025 / SUP-PRMC-2022-00',
        description: pickField(row, ['Description', 'ASSET DESCRIPTION']) || prev?.description || '',
        incharge: pickField(row, ['Incharge', 'ASSIGNED TO']) || prev?.incharge || matchedAsset?.assignedTo || '',
        position: pickField(row, ['Position']) || prev?.position || '',
        department: pickField(row, ['Department']) || prev?.department || '',
        quarter,
        year,
        technician,
        scheduledDate,
        actualDate: actualDate || prev?.actualDate || '',
        status,
        checklistItems: Array.isArray(prev?.checklistItems) ? prev.checklistItems : [],
        remarks: pickField(row, ['Technician Remarks', 'Remarks', 'Notes']) || prev?.remarks || '',
        resultCondition: VALID_COND.has(rawCond) ? rawCond : prev?.resultCondition || 'GOOD',
        setAssetStatusTo: VALID_OP.has(rawOp) ? rawOp : prev?.setAssetStatusTo || 'OPERATIONAL',
      };
      if (idx !== undefined) {
        existing[idx] = merged;
        updated++;
      } else {
        existing.push(merged);
        if (merged.seqNumber) bySeq.set(normalizeKey(merged.seqNumber), existing.length - 1);
        byKey.set(`${normalizeKey(merged.assetCode)}|${quarter}|${year}`, existing.length - 1);
        created++;
      }
      if (status === 'Done' && merged.actualDate && merged.assetId) {
        const aIdx = assets.findIndex((a) => a.id === merged.assetId);
        if (aIdx >= 0 && (!assets[aIdx].lastMaintenanceDate || String(merged.actualDate) > String(assets[aIdx].lastMaintenanceDate))) {
          assets[aIdx] = { ...assets[aIdx], lastMaintenanceDate: merged.actualDate };
        }
      }
    }
    nextPayload.maintenanceTasks = existing;
    nextPayload.assets = assets;
  } else if (target === 'helpdesk') {
    const existing = Array.isArray(currentPayload.helpdeskTickets)
      ? ([...currentPayload.helpdeskTickets] as Record<string, unknown>[])
      : [];
    const byNo = new Map<number, number>();
    const bySig = new Map<string, number>();
    let maxNo = 0;
    existing.forEach((t, idx) => {
      const n = Number(t.ticketNo || 0);
      if (n > 0) {
        byNo.set(n, idx);
        if (n > maxNo) maxNo = n;
      }
      bySig.set(`${normalizeKey(t.date)}|${normalizeKey(t.branchLocation)}|${normalizeKey(t.description)}`, idx);
    });
    for (const row of rows) {
      const description = pickField(row, ['DESCRIPTION / CONCERN', 'Description', 'Concern', 'Issue', 'Problem']);
      const date = fixYearTypo(pickField(row, ['Date', 'DATE']));
      const branchLocation = normalizeBranchForHelpdesk(pickField(row, ['BRANCH/LOCATION', 'Branch Location', 'Branch', 'Location']));
      if (!description && !branchLocation && !date) continue;
      const rawNo = Number(pickField(row, ['#', 'No', 'Ticket #', 'Ticket No']).replace(/[^0-9]/g, ''));
      const sig = `${normalizeKey(date)}|${normalizeKey(branchLocation)}|${normalizeKey(description)}`;
      const idx = (Number.isFinite(rawNo) && rawNo > 0 ? byNo.get(rawNo) : undefined) ?? bySig.get(sig);
      const prev = idx !== undefined ? existing[idx] : undefined;
      const ticketNo = Number.isFinite(rawNo) && rawNo > 0 ? rawNo : Number(prev?.ticketNo || ++maxNo);
      const merged: Record<string, unknown> = {
        id: prev?.id || makeUid('hdt'),
        ticketNo,
        date: date || prev?.date || '',
        branchLocation: branchLocation || prev?.branchLocation || '',
        department: pickField(row, ['Department', 'DEPARTMENT', 'Dept']) || prev?.department || '',
        description: description || prev?.description || '',
        notedBy: pickField(row, ['Noted By', 'NOTED BY', 'Noted']) || prev?.notedBy || '',
        dateStart: fixYearTypo(pickField(row, ['Date Start', 'DATE START', 'Start Date', 'Start'])) || prev?.dateStart || date,
        dateFinish: fixYearTypo(pickField(row, ['Date Finish', 'DATE FINISH', 'Finish Date', 'Finish'])) || prev?.dateFinish || '',
        attendedBy: pickField(row, ['Attended By', 'ATTENDED BY', 'Attended', 'Technician']) || prev?.attendedBy || '',
        detailsOfNarration: pickField(row, ['Details of Narration', 'DETAILS OF NARRATION', 'Narration', 'Details']) || prev?.detailsOfNarration || description,
        solution: pickField(row, ['Solution', 'SOLUTION', 'Resolution']) || prev?.solution || '',
        classification: pickField(row, ['Classification', 'CLASSIFICATION']) || prev?.classification || 'Software',
        category: pickField(row, ['Category', 'CATEGORY']) || prev?.category || 'BIS/APPS',
        natureOfWork: pickField(row, ['Nature of Work', 'NATURE OF WORK', 'Nature']) || prev?.natureOfWork || '',
        remarks: pickField(row, ['Remarks', 'REMARKS', 'Notes']) || prev?.remarks || '',
        status: (pickField(row, ['Status', 'STATUS']) || String(prev?.status || 'DONE / RESOLVED')).toUpperCase(),
        cost: pickField(row, ['Cost', 'COST', 'Amount']) || prev?.cost || '',
      };
      if (idx !== undefined) {
        existing[idx] = merged;
        updated++;
      } else {
        existing.push(merged);
        byNo.set(ticketNo, existing.length - 1);
        bySig.set(sig, existing.length - 1);
        created++;
      }
    }
    nextPayload.helpdeskTickets = existing;
  } else if (target === 'anydesk') {
    const existing = Array.isArray(currentPayload.anydeskEntries)
      ? ([...currentPayload.anydeskEntries] as Record<string, unknown>[])
      : [];
    const byId = new Map<string, number>();
    existing.forEach((a, idx) => byId.set(normalizeKey(a.anydeskId), idx));
    for (const row of rows) {
      const anydeskId = pickField(row, ['AnyDesk ID / Address', 'AnyDesk ID', 'ID']);
      if (!anydeskId) continue;
      const idx = byId.get(normalizeKey(anydeskId));
      const prev = idx !== undefined ? existing[idx] : undefined;
      const merged: Record<string, unknown> = {
        id: prev?.id || makeUid('ad'),
        anydeskId,
        serverOrPcName: pickField(row, ['Server / PC Name', 'Name', 'Host']) || prev?.serverOrPcName || '',
        branchDescription: pickField(row, ['Branch Description', 'Description', 'Branch']) || prev?.branchDescription || '',
        categoryStatus: pickField(row, ['Category / Status', 'Category', 'Status']) || prev?.categoryStatus || 'Workstation',
        isFavorite: Boolean(prev?.isFavorite),
      };
      if (idx !== undefined) {
        existing[idx] = merged;
        updated++;
      } else {
        existing.push(merged);
        byId.set(normalizeKey(anydeskId), existing.length - 1);
        created++;
      }
    }
    nextPayload.anydeskEntries = existing;
  } else if (target === 'cctv') {
    const existing = Array.isArray(currentPayload.cctvEntries)
      ? ([...currentPayload.cctvEntries] as Record<string, unknown>[])
      : [];
    const byKey = new Map<string, number>();
    existing.forEach((c, idx) => byKey.set(`${normalizeKey(c.branch)}|${normalizeKey(c.cameraNo)}`, idx));
    for (const row of rows) {
      const cameraNo = pickField(row, ['Camera No', 'Camera', 'Cam']);
      const ipAddress = pickField(row, ['IP Address', 'IP']);
      if (!cameraNo && !ipAddress) continue;
      const branch = pickField(row, ['Branch']) || 'Conchu';
      const key = `${normalizeKey(branch)}|${normalizeKey(cameraNo)}`;
      const idx = byKey.get(key);
      const prev = idx !== undefined ? existing[idx] : undefined;
      const merged: Record<string, unknown> = {
        id: prev?.id || makeUid('cam'),
        branch,
        cameraNo: cameraNo || prev?.cameraNo || '',
        ipAddress: ipAddress || prev?.ipAddress || '',
        locationArea: pickField(row, ['Location / Area', 'Area', 'Location']) || prev?.locationArea || '',
        statusNotes: pickField(row, ['Ping / Status Notes', 'Status Notes', 'Notes']) || prev?.statusNotes || 'Online',
      };
      if (idx !== undefined) {
        existing[idx] = merged;
        updated++;
      } else {
        existing.push(merged);
        byKey.set(key, existing.length - 1);
        created++;
      }
    }
    nextPayload.cctvEntries = existing;
  } else if (target === 'spareParts') {
    const existing = Array.isArray(currentPayload.spareParts)
      ? ([...currentPayload.spareParts] as Record<string, unknown>[])
      : [];
    const byKey = new Map<string, number>();
    existing.forEach((p, idx) => byKey.set(`${normalizeKey(p.item)}|${normalizeKey(p.type)}`, idx));
    for (const row of rows) {
      const item = pickField(row, ['Item', 'Part Name', 'Name']);
      if (!item) continue;
      const type = pickField(row, ['Type', 'Category']) || 'Hardware';
      const key = `${normalizeKey(item)}|${normalizeKey(type)}`;
      const idx = byKey.get(key);
      const prev = idx !== undefined ? existing[idx] : undefined;
      const merged: Record<string, unknown> = {
        id: prev?.id || makeUid('sp'),
        item,
        type,
        description: pickField(row, ['Description', 'Specs']) || prev?.description || '',
        requestQuantity: Number(pickField(row, ['Request Quantity', 'Req Qty', 'Qty'])) || Number(prev?.requestQuantity || 1),
        stockLeft: Number(pickField(row, ['Stock Left', 'Stock'])) || Number(prev?.stockLeft || 0),
        isUrgent: ['yes', 'true', '1', 'urgent'].includes(pickField(row, ['Urgent', 'Is Urgent']).toLowerCase()) || Boolean(prev?.isUrgent),
        fromJack: ['yes', 'true', '1', 'jack'].includes(pickField(row, ['From Jack', 'Jack']).toLowerCase()) || Boolean(prev?.fromJack),
        notes: pickField(row, ['Notes', 'Remarks']) || prev?.notes || '',
      };
      if (idx !== undefined) {
        existing[idx] = merged;
        updated++;
      } else {
        existing.push(merged);
        byKey.set(key, existing.length - 1);
        created++;
      }
    }
    nextPayload.spareParts = existing;
  } else {
    throw new Error(`Unsupported sync module "${target}".`);
  }

  if (Array.isArray(nextPayload.googleSheetLinks) && input.sheetUrl) {
    const syncTime = new Date().toISOString();
    const msg = `${created} added, ${updated} updated (${target})`;
    nextPayload.googleSheetLinks = (nextPayload.googleSheetLinks as Record<string, unknown>[]).map((link) => {
      const u = String(link.url || '');
      const id = u.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/)?.[1] || '';
      if (u === input.sheetUrl || (id && input.sheetUrl?.includes(id))) {
        return { ...link, lastSyncedAt: syncTime, lastSyncSummary: msg };
      }
      return link;
    });
  }

  const processed = created + updated;
  return {
    nextPayload,
    moduleResolved: target,
    processed,
    created,
    updated,
    summary: `Synced ${processed} ${target} row${processed === 1 ? '' : 's'} (${created} added, ${updated} updated).`,
  };
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: CORS_HEADERS });
  }
  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';

    if (!supabaseUrl || !serviceRoleKey) {
      return jsonResponse({ error: 'Supabase service credentials are not configured.' }, 500);
    }

    const authHeader = (req.headers.get('authorization') || '').trim();
    const bearer = authHeader.toLowerCase().startsWith('bearer ')
      ? authHeader.slice(7).trim()
      : '';

    if (!bearer) {
      return jsonResponse(
        { error: 'Unauthorized: signed-in CMMS session required.' },
        401
      );
    }

    const verifyClient = createClient(supabaseUrl, anonKey || serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: userData, error: userErr } = await verifyClient.auth.getUser(bearer);
    if (userErr || !userData.user) {
      return jsonResponse({ error: 'Unauthorized: invalid session token.' }, 401);
    }
    const operatorId: string | null = userData.user.id;

    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const body = (await req.json().catch(() => ({}))) as {
      mode?: string;
      moduleTarget?: string;
      sheetName?: string;
      sheetUrl?: string;
      csvUrl?: string;
      rows?: Record<string, string>[];
      csvText?: string;
    };

    let csvText = typeof body.csvText === 'string' ? body.csvText : undefined;
    if (body.mode === 'pull' || (!body.rows && !csvText && (body.csvUrl || body.sheetUrl))) {
      const exportUrl = buildGoogleSheetCsvExportUrl(body.csvUrl || body.sheetUrl || '');
      if (!exportUrl) {
        return jsonResponse(
          { error: 'Invalid Google Sheets URL (must be https://docs.google.com/spreadsheets/...).' },
          400
        );
      }
      const isAllowedGoogleSheetHost = (hostname: string): boolean => {
        const h = hostname.toLowerCase();
        return h === 'docs.google.com' || h.endsWith('.googleusercontent.com');
      };
      let nextUrl = exportUrl;
      let sheetRes: Response | null = null;
      for (let hop = 0; hop < 5; hop++) {
        const candidate = new URL(nextUrl);
        if (candidate.protocol !== 'https:' || !isAllowedGoogleSheetHost(candidate.hostname)) {
          return jsonResponse(
            {
              error:
                'Google Sheet redirected outside allowed Google domains. Set sharing to "Anyone with the link (Viewer)" or use Google Apps Script live push.',
            },
            422
          );
        }
        const resp = await fetch(candidate.toString(), { method: 'GET', redirect: 'manual' });
        if (resp.status >= 300 && resp.status < 400) {
          const location = resp.headers.get('location');
          if (!location) {
            return jsonResponse({ error: 'Google Sheet returned an invalid redirect.' }, 422);
          }
          nextUrl = new URL(location, candidate).toString();
          continue;
        }
        sheetRes = resp;
        break;
      }
      if (!sheetRes) {
        return jsonResponse({ error: 'Too many redirects while fetching Google Sheet.' }, 422);
      }
      if (!sheetRes.ok) {
        return jsonResponse(
          {
            error: `Google Sheet returned HTTP ${sheetRes.status}. Ensure sharing is "Anyone with the link (Viewer)" or use Google Apps Script live push.`,
          },
          422
        );
      }
      const ct = (sheetRes.headers.get('content-type') || '').toLowerCase();
      csvText = await sheetRes.text();
      if (csvText.length > 5 * 1024 * 1024) {
        return jsonResponse({ error: 'Google Sheet CSV exceeds 5MB sync limit.' }, 413);
      }
      if (
        ct.includes('text/html') ||
        csvText.trimStart().toLowerCase().startsWith('<!doctype html') ||
        csvText.trimStart().toLowerCase().startsWith('<html')
      ) {
        return jsonResponse(
          {
            error:
              'Google returned a login page instead of CSV data. Use Google Apps Script live push for private sheets or set sharing to "Anyone with the link".',
          },
          422
        );
      }
    }

    const { data: stateRow, error: loadErr } = await adminClient
      .from('cmms_state')
      .select('payload')
      .eq('id', 1)
      .maybeSingle();

    if (loadErr) {
      return jsonResponse({ error: `Failed to read cmms_state: ${loadErr.message}` }, 500);
    }

    const currentPayload =
      stateRow?.payload && typeof stateRow.payload === 'object'
        ? (stateRow.payload as Record<string, unknown>)
        : {};

    const syncResult = applySheetSync(currentPayload, {
      moduleTarget: body.moduleTarget,
      sheetName: body.sheetName,
      sheetUrl: body.sheetUrl || body.csvUrl,
      rows: body.rows,
      csvText,
    });

    const upsertRow: Record<string, unknown> = {
      id: 1,
      payload: syncResult.nextPayload,
      updated_at: new Date().toISOString(),
    };
    if (operatorId) upsertRow.updated_by = operatorId;

    const { error: saveErr } = await adminClient.from('cmms_state').upsert(upsertRow);
    if (saveErr) {
      return jsonResponse({ error: `Failed to save cmms_state: ${saveErr.message}` }, 500);
    }

    return jsonResponse({
      ok: true,
      moduleResolved: syncResult.moduleResolved,
      processed: syncResult.processed,
      created: syncResult.created,
      updated: syncResult.updated,
      summary: syncResult.summary,
      syncedAt: new Date().toISOString(),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Google Sheets sync failed.';
    return jsonResponse({ error: msg }, 400);
  }
});
