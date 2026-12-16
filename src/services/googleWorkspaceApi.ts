import type { CmmsDatabase } from '../types/cmms';
import type { SheetSyncTarget } from '../utils/googleSheets';

export class WorkspaceAuthError extends Error {
  status: number;
  constructor(message: string, status = 401) {
    super(message);
    this.name = 'WorkspaceAuthError';
    this.status = status;
  }
}

export interface DriveSpreadsheetFile {
  id: string;
  name: string;
  webViewLink: string;
  modifiedTime?: string;
  ownerName?: string;
}

export interface SpreadsheetTabInfo {
  sheetId: number;
  title: string;
  rowCount?: number;
  columnCount?: number;
}

export interface SpreadsheetMetadata {
  spreadsheetId: string;
  title: string;
  spreadsheetUrl: string;
  sheets: SpreadsheetTabInfo[];
}

export interface SheetTabValuesResult {
  range: string;
  values: string[][];
  csvText: string;
}

async function googleFetch<T>(url: string, accessToken: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(init?.headers || {}),
    },
  });

  if (res.status === 401) {
    throw new WorkspaceAuthError(
      'Google authorization expired or was revoked. Please sign in with Google again.',
      401
    );
  }

  const text = await res.text();
  let parsed: Record<string, unknown> = {};
  try {
    parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    parsed = {};
  }

  if (!res.ok) {
    const errObj = parsed.error as { message?: string } | undefined;
    const message =
      errObj?.message || `Google API request failed (HTTP ${res.status}).`;
    throw new Error(message);
  }

  return parsed as T;
}

export async function listDriveSpreadsheets(
  accessToken: string,
  searchQuery?: string
): Promise<DriveSpreadsheetFile[]> {
  const cleanSearch = (searchQuery || '').trim().replace(/'/g, "\\'");
  const baseFilter = "mimeType='application/vnd.google-apps.spreadsheet' and trashed=false";
  const q = cleanSearch ? `${baseFilter} and name contains '${cleanSearch}'` : baseFilter;

  const params = new URLSearchParams({
    q,
    fields: 'files(id,name,webViewLink,modifiedTime,owners(displayName))',
    orderBy: 'modifiedTime desc',
    pageSize: '30',
    supportsAllDrives: 'true',
    includeItemsFromAllDrives: 'true',
  });

  const data = await googleFetch<{
    files?: Array<{
      id: string;
      name: string;
      webViewLink?: string;
      modifiedTime?: string;
      owners?: Array<{ displayName?: string }>;
    }>;
  }>(`https://www.googleapis.com/drive/v3/files?${params.toString()}`, accessToken);

  return (data.files || []).map((file) => ({
    id: file.id,
    name: file.name,
    webViewLink:
      file.webViewLink || `https://docs.google.com/spreadsheets/d/${file.id}/edit`,
    modifiedTime: file.modifiedTime,
    ownerName: file.owners?.[0]?.displayName,
  }));
}

export async function getSpreadsheetMetadata(
  accessToken: string,
  spreadsheetId: string
): Promise<SpreadsheetMetadata> {
  const params = new URLSearchParams({
    fields:
      'spreadsheetId,properties.title,spreadsheetUrl,sheets(properties(sheetId,title,gridProperties(rowCount,columnCount)))',
  });

  const data = await googleFetch<{
    spreadsheetId: string;
    properties?: { title?: string };
    spreadsheetUrl?: string;
    sheets?: Array<{
      properties?: {
        sheetId?: number;
        title?: string;
        gridProperties?: { rowCount?: number; columnCount?: number };
      };
    }>;
  }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}?${params.toString()}`,
    accessToken
  );

  return {
    spreadsheetId: data.spreadsheetId || spreadsheetId,
    title: data.properties?.title || 'Untitled Spreadsheet',
    spreadsheetUrl:
      data.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`,
    sheets: (data.sheets || [])
      .filter((s) => s.properties?.title)
      .map((s) => ({
        sheetId: s.properties?.sheetId ?? 0,
        title: s.properties?.title || 'Tab',
        rowCount: s.properties?.gridProperties?.rowCount,
        columnCount: s.properties?.gridProperties?.columnCount,
      })),
  };
}

function escapeCsvCell(value: unknown): string {
  const raw = String(value ?? '');
  if (/[",\r\n]/.test(raw)) {
    return `"${raw.replace(/"/g, '""')}"`;
  }
  return raw;
}

export function valuesToCsvText(values: string[][]): string {
  return values.map((row) => row.map((cell) => escapeCsvCell(cell)).join(',')).join('\n');
}

function formatA1SheetRef(tabTitle: string, cellRange?: string): string {
  const escaped = tabTitle.replace(/'/g, "''");
  return cellRange ? `'${escaped}'!${cellRange}` : `'${escaped}'`;
}

export async function readSheetTabValues(
  accessToken: string,
  spreadsheetId: string,
  tabTitle: string
): Promise<SheetTabValuesResult> {
  const a1Range = formatA1SheetRef(tabTitle);
  const data = await googleFetch<{
    range?: string;
    values?: unknown[][];
  }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(a1Range)}?majorDimension=ROWS`,
    accessToken
  );

  const values: string[][] = (data.values || []).map((row) =>
    row.map((cell) => String(cell ?? ''))
  );

  return {
    range: data.range || a1Range,
    values,
    csvText: valuesToCsvText(values),
  };
}

export async function writeValuesToSheetTab(params: {
  accessToken: string;
  spreadsheetId: string;
  tabTitle: string;
  rows: string[][];
  mode: 'replace' | 'append';
}): Promise<{ updatedRows: number }> {
  const { accessToken, spreadsheetId, tabTitle, rows, mode } = params;
  const fullRef = formatA1SheetRef(tabTitle);

  if (mode === 'replace') {
    await googleFetch<Record<string, unknown>>(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(fullRef)}:clear`,
      accessToken,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      }
    );

    const startRef = formatA1SheetRef(tabTitle, 'A1');
    const updated = await googleFetch<{ updatedRows?: number }>(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(startRef)}?valueInputOption=USER_ENTERED`,
      accessToken,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          range: startRef,
          majorDimension: 'ROWS',
          values: rows,
        }),
      }
    );
    return { updatedRows: updated.updatedRows ?? rows.length };
  }

  // Append data rows (skip header row if present in rows[0])
  const appendRows = rows.length > 1 ? rows.slice(1) : rows;
  const appended = await googleFetch<{
    updates?: { updatedRows?: number };
  }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(fullRef)}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`,
    accessToken,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        majorDimension: 'ROWS',
        values: appendRows,
      }),
    }
  );
  return { updatedRows: appended.updates?.updatedRows ?? appendRows.length };
}

export async function createSpreadsheetFromRows(params: {
  accessToken: string;
  title: string;
  tabTitle: string;
  rows: string[][];
}): Promise<{ spreadsheetId: string; spreadsheetUrl: string; title: string; updatedRows: number }> {
  const { accessToken, title, tabTitle, rows } = params;
  const created = await googleFetch<{
    spreadsheetId: string;
    spreadsheetUrl?: string;
    properties?: { title?: string };
  }>('https://sheets.googleapis.com/v4/spreadsheets', accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      properties: { title },
      sheets: [{ properties: { title: tabTitle } }],
    }),
  });

  const spreadsheetId = created.spreadsheetId;
  const startRef = formatA1SheetRef(tabTitle, 'A1');
  await googleFetch<Record<string, unknown>>(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(startRef)}?valueInputOption=USER_ENTERED`,
    accessToken,
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        range: startRef,
        majorDimension: 'ROWS',
        values: rows,
      }),
    }
  );

  return {
    spreadsheetId,
    spreadsheetUrl:
      created.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`,
    title: created.properties?.title || title,
    updatedRows: rows.length,
  };
}

export function buildExportRowsFromCmms(
  db: CmmsDatabase,
  target: SheetSyncTarget
): { label: string; tabTitle: string; rows: string[][]; recordCount: number } {
  const resolved = target === 'auto' || target === 'dashboard' ? 'assets' : target;

  if (resolved === 'maintenance') {
    const header = [
      'Date',
      'Quarter',
      'Asset Code',
      'Equipment Name',
      'Branch',
      'Assigned Technician',
      'Status',
      'Remarks',
    ];
    const body = db.maintenanceTasks.map((t) => [
      t.actualDate || t.scheduledDate || '',
      t.quarter || '',
      t.assetCode || '',
      t.equipmentName || '',
      t.branchLocation || '',
      t.technician || '',
      t.status || '',
      t.remarks || '',
    ]);
    return {
      label: 'Preventive Maintenance',
      tabTitle: 'CMMS Preventive Maintenance',
      rows: [header, ...body],
      recordCount: body.length,
    };
  }

  if (resolved === 'helpdesk') {
    const header = [
      'Ticket #',
      'Date',
      'Branch / Location',
      'Category',
      'Description / Concern',
      'Attended By',
      'Status',
      'Remarks',
    ];
    const body = (db.helpdeskTickets || []).map((t) => [
      String(t.ticketNo ?? ''),
      t.date || '',
      t.branchLocation || '',
      t.category || '',
      t.description || '',
      t.attendedBy || '',
      t.status || '',
      t.remarks || '',
    ]);
    return {
      label: 'Helpdesk Tickets',
      tabTitle: 'CMMS Helpdesk Log',
      rows: [header, ...body],
      recordCount: body.length,
    };
  }

  if (resolved === 'parts') {
    const header = [
      'Record Type',
      'Item / Model',
      'Type / Brand',
      'Branch / Area',
      'Quantity',
      'Stock / Status',
      'Details / Notes',
    ];
    const partsRows = db.spareParts.map((p) => [
      p.isUrgent ? 'Urgent Spare' : 'Spare Part',
      p.item || '',
      p.type || '',
      p.fromJack ? 'Jack Building' : 'Central Stock',
      String(p.requestQuantity ?? 1),
      `Stock left: ${p.stockLeft ?? 0}`,
      p.notes || p.description || '',
    ]);
    const disposalRows = db.disposalItems.map((d) => [
      'Disposal / Keep',
      d.assortedItem || d.model || '',
      d.brand || d.equipmentType || '',
      d.endBranch || d.fromBranch || d.area || '',
      String(d.qty ?? 1),
      d.status || '',
      [d.assetTag, d.department, d.turnoverDate].filter(Boolean).join(' · '),
    ]);
    const body = [...partsRows, ...disposalRows];
    return {
      label: 'Spare Parts & Disposal',
      tabTitle: 'CMMS Spares & Disposal',
      rows: [header, ...body],
      recordCount: body.length,
    };
  }

  if (resolved === 'comms') {
    const header = [
      'Directory',
      'Branch / Dept',
      'Name / Unit',
      'Primary Identifier',
      'Secondary / Channel',
      'Status / Notes',
    ];
    const body = [
      ...db.anydeskEntries.map((a) => [
        'AnyDesk',
        a.branchDescription || '',
        a.serverOrPcName || '',
        a.anydeskId || '',
        a.isFavorite ? 'Pinned' : '',
        a.categoryStatus || '',
      ]),
      ...db.cctvEntries.map((c) => [
        'CCTV',
        c.branch || '',
        c.locationArea || '',
        c.ipAddress || '',
        c.cameraNo || '',
        c.statusNotes || '',
      ]),
      ...db.radioEntries.map((r) => [
        'Radio',
        r.departmentRole || '',
        r.personnelOrUnit || '',
        r.callsign || '',
        r.channelNo || '',
        r.notes || '',
      ]),
    ];
    return {
      label: 'IT Comms Directory',
      tabTitle: 'CMMS IT Comms',
      rows: [header, ...body],
      recordCount: body.length,
    };
  }

  // Default: Assets
  const header = [
    'Asset Code',
    'Equipment Name',
    'Category',
    'Brand',
    'Model',
    'Serial Number',
    'Branch',
    'Assigned To',
    'Condition',
    'Operational Status',
    'Specification',
  ];
  const body = db.assets.map((a) => [
    a.assetCode || '',
    a.equipmentName || '',
    a.category || '',
    a.brand || '',
    a.model || '',
    a.serialNumber || '',
    a.branchLocation || '',
    a.assignedTo || '',
    a.condition || '',
    a.operationalStatus || '',
    a.specification || '',
  ]);
  return {
    label: 'Asset Registry',
    tabTitle: 'CMMS Asset Registry',
    rows: [header, ...body],
    recordCount: body.length,
  };
}
