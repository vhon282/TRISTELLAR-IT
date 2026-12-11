import * as THREE from 'three';

export type CameraPresetId =
  | 'isometric'
  | 'follow'
  | 'standup'
  | 'server'
  | 'lounge'
  | 'synccore'
  | 'mascot'
  | 'wallboard'
  | 'wallmain'
  | 'wallinfra'
  | 'walltriage'
  | 'wallcalendar'
  | 'wallnetwork'
  | 'wallpriority';

export type AgentActivityStatus =
  | 'Idle'
  | 'Working'
  | 'Typing'
  | 'Checking Core'
  | 'Stand-Up'
  | 'Coffee Break'
  | 'Water Break'
  | 'Planning'
  | 'Handover';

export type AgentEmoteKind = 'none' | 'idea' | 'warning' | 'zzz' | 'coffee' | 'handover';

export type LightingTimeMode = 'auto' | 'morning' | 'afternoon' | 'night';

export interface AtmospherePreset {
  periodLabel: 'Morning' | 'Afternoon' | 'Night';
  bgHex: number;
  hemiSkyHex: number;
  hemiGroundHex: number;
  hemiIntensity: number;
  keyHex: number;
  keyIntensity: number;
  keyPos: [number, number, number];
  rimHex: number;
  rimIntensity: number;
  lampIntensity: number;
  monitorGlow: number;
}

export function resolveAtmospherePreset(
  mode: LightingTimeMode,
  hour = new Date().getHours()
): AtmospherePreset {
  const effective: 'morning' | 'afternoon' | 'night' =
    mode !== 'auto'
      ? mode
      : hour >= 6 && hour < 12
      ? 'morning'
      : hour >= 12 && hour < 18
      ? 'afternoon'
      : 'night';

  if (effective === 'morning') {
    return {
      periodLabel: 'Morning',
      bgHex: 0x162235,
      hemiSkyHex: 0xe0f2fe,
      hemiGroundHex: 0x5c422c,
      hemiIntensity: 0.95,
      keyHex: 0xfff6e5,
      keyIntensity: 2.15,
      keyPos: [12, 17, 10],
      rimHex: 0x7dd3fc,
      rimIntensity: 0.6,
      lampIntensity: 0.15,
      monitorGlow: 0.32,
    };
  }
  if (effective === 'afternoon') {
    return {
      periodLabel: 'Afternoon',
      bgHex: 0x101828,
      hemiSkyHex: 0xfde68a,
      hemiGroundHex: 0x452d1d,
      hemiIntensity: 0.78,
      keyHex: 0xffedd5,
      keyIntensity: 1.9,
      keyPos: [-10, 14, 12],
      rimHex: 0x38bdf8,
      rimIntensity: 0.55,
      lampIntensity: 0.55,
      monitorGlow: 0.42,
    };
  }
  return {
    periodLabel: 'Night',
    bgHex: 0x070c16,
    hemiSkyHex: 0x64748b,
    hemiGroundHex: 0x1e293b,
    hemiIntensity: 0.42,
    keyHex: 0x93c5fd,
    keyIntensity: 0.75,
    keyPos: [9, 14, 9],
    rimHex: 0x0ea5e9,
    rimIntensity: 0.65,
    lampIntensity: 1.85,
    monitorGlow: 0.85,
  };
}

export type DraggableItemKind =
  | 'desk'
  | 'plant'
  | 'conference'
  | 'synccore'
  | 'lounge'
  | 'utility';

export interface DraggableItemDef {
  id: string;
  label: string;
  kind: DraggableItemKind;
  stationId?: string;
  defaultX: number;
  defaultZ: number;
  radius: number;
}

export interface AgentOfficeConfig {
  stationId: string;
  deskId: string;
  shortName: string;
  nameplate: string;
  shirtHex: string;
  pantsHex: string;
  hairHex: string;
  skinHex: string;
  accentHex: string;
  propType:
    | 'dual_monitor'
    | 'qa_bench'
    | 'headset'
    | 'parts_tray'
    | 'wifi_ap'
    | 'comms_desk';
  hasGlasses?: boolean;
  hasCap?: boolean;
  hasHeadset?: boolean;
  handoverPeerId: string;
  standupOffset: [number, number];
  syncOffset: [number, number];
  whiteboardOffset: [number, number];
}

export const OFFICE_LAYOUT_STORAGE_KEY = 'tristellar_claw3d_office_layout_v1';

export const OFFICE_BOUNDS = {
  minX: -8.8,
  maxX: 8.8,
  minZ: -5.8,
  maxZ: 5.8,
} as const;

export const SERVER_DOORWAY_OUTSIDE: [number, number] = [2.85, -2.2];
export const SERVER_DOORWAY_INSIDE: [number, number] = [4.75, -2.2];

export const AGENT_CONFIGS: AgentOfficeConfig[] = [
  {
    stationId: 'assets-fleet',
    deskId: 'desk-assets-fleet',
    shortName: 'Assets',
    nameplate: 'ASSETS',
    shirtHex: '#0284c7',
    pantsHex: '#1e293b',
    hairHex: '#292524',
    skinHex: '#f1c27d',
    accentHex: '#38bdf8',
    propType: 'dual_monitor',
    hasGlasses: true,
    handoverPeerId: 'preventive-maint',
    standupOffset: [-1.55, -0.9],
    syncOffset: [-1.25, -0.95],
    whiteboardOffset: [-4.2, -5.55],
  },
  {
    stationId: 'preventive-maint',
    deskId: 'desk-preventive-maint',
    shortName: 'PM & QA',
    nameplate: 'PM_AGENT',
    shirtHex: '#ea580c',
    pantsHex: '#1f2937',
    hairHex: '#451a03',
    skinHex: '#e0ac69',
    accentHex: '#fb923c',
    propType: 'qa_bench',
    hasCap: true,
    handoverPeerId: 'assets-fleet',
    standupOffset: [0.0, -1.1],
    syncOffset: [0.0, -1.35],
    whiteboardOffset: [-3.1, -5.65],
  },
  {
    stationId: 'helpdesk-triage',
    deskId: 'desk-helpdesk-triage',
    shortName: 'Helpdesk',
    nameplate: 'HELPDESK',
    shirtHex: '#059669',
    pantsHex: '#0f172a',
    hairHex: '#1c1917',
    skinHex: '#f5cfa0',
    accentHex: '#34d399',
    propType: 'headset',
    hasHeadset: true,
    handoverPeerId: 'parts-disposal',
    standupOffset: [1.55, -0.9],
    syncOffset: [1.25, -0.95],
    whiteboardOffset: [-1.9, -5.55],
  },
  {
    stationId: 'parts-disposal',
    deskId: 'desk-parts-disposal',
    shortName: 'Parts',
    nameplate: 'PARTS',
    shirtHex: '#d97706',
    pantsHex: '#27272a',
    hairHex: '#57534e',
    skinHex: '#d2996c',
    accentHex: '#fbbf24',
    propType: 'parts_tray',
    handoverPeerId: 'helpdesk-triage',
    standupOffset: [-1.55, 0.9],
    syncOffset: [-1.25, 1.05],
    whiteboardOffset: [-3.7, -4.95],
  },
  {
    stationId: 'wifi-portal',
    deskId: 'desk-wifi-portal',
    shortName: 'Wi-Fi',
    nameplate: 'WI-FI',
    shirtHex: '#0891b2',
    pantsHex: '#1e293b',
    hairHex: '#0f172a',
    skinHex: '#f1c27d',
    accentHex: '#22d3ee',
    propType: 'wifi_ap',
    hasGlasses: true,
    handoverPeerId: 'comms-handover',
    standupOffset: [0.0, 1.1],
    syncOffset: [0.0, 1.4],
    whiteboardOffset: [-2.6, -4.95],
  },
  {
    stationId: 'comms-handover',
    deskId: 'desk-comms-handover',
    shortName: 'Comms',
    nameplate: 'COMMS',
    shirtHex: '#7c3aed',
    pantsHex: '#18181b',
    hairHex: '#78350f',
    skinHex: '#e8be94',
    accentHex: '#a78bfa',
    propType: 'comms_desk',
    handoverPeerId: 'wifi-portal',
    standupOffset: [1.55, 0.9],
    syncOffset: [1.25, 1.05],
    whiteboardOffset: [-1.4, -4.95],
  },
];

export const DRAGGABLE_ITEMS: DraggableItemDef[] = [
  {
    id: 'desk-assets-fleet',
    label: 'Asset & Fleet Desk',
    kind: 'desk',
    stationId: 'assets-fleet',
    defaultX: -6.4,
    defaultZ: -3.7,
    radius: 1.05,
  },
  {
    id: 'desk-preventive-maint',
    label: 'Preventive Maint. Desk',
    kind: 'desk',
    stationId: 'preventive-maint',
    defaultX: -2.8,
    defaultZ: -3.7,
    radius: 1.05,
  },
  {
    id: 'desk-helpdesk-triage',
    label: 'Helpdesk Triage Desk',
    kind: 'desk',
    stationId: 'helpdesk-triage',
    defaultX: 0.8,
    defaultZ: -3.7,
    radius: 1.05,
  },
  {
    id: 'desk-parts-disposal',
    label: 'Parts & Disposal Desk',
    kind: 'desk',
    stationId: 'parts-disposal',
    defaultX: -6.4,
    defaultZ: -0.2,
    radius: 1.05,
  },
  {
    id: 'desk-wifi-portal',
    label: 'Wi-Fi Portal Desk',
    kind: 'desk',
    stationId: 'wifi-portal',
    defaultX: -2.8,
    defaultZ: -0.2,
    radius: 1.05,
  },
  {
    id: 'desk-comms-handover',
    label: 'Comms & Handover Desk',
    kind: 'desk',
    stationId: 'comms-handover',
    defaultX: 0.8,
    defaultZ: -0.2,
    radius: 1.05,
  },
  {
    id: 'prop-conference',
    label: 'Stand-Up Table',
    kind: 'conference',
    defaultX: -4.1,
    defaultZ: 4.0,
    radius: 1.35,
  },
  {
    id: 'prop-synccore',
    label: 'Sync Core Pedestal',
    kind: 'synccore',
    defaultX: 6.9,
    defaultZ: -2.7,
    radius: 0.95,
  },
  {
    id: 'prop-lounge-table',
    label: 'Lounge Coffee Table',
    kind: 'lounge',
    defaultX: 5.5,
    defaultZ: 3.7,
    radius: 0.85,
  },
  {
    id: 'prop-coffee-bar',
    label: 'Espresso Counter',
    kind: 'lounge',
    defaultX: 8.3,
    defaultZ: 2.2,
    radius: 0.9,
  },
  {
    id: 'prop-water-cooler',
    label: 'Water Cooler',
    kind: 'utility',
    defaultX: 2.8,
    defaultZ: -4.65,
    radius: 0.55,
  },
  {
    id: 'prop-parts-crates',
    label: 'Hardware & Parts Stack',
    kind: 'utility',
    defaultX: -8.65,
    defaultZ: 0.5,
    radius: 0.85,
  },
  {
    id: 'plant-nw',
    label: 'Monstera Planter NW',
    kind: 'plant',
    defaultX: -8.9,
    defaultZ: -5.8,
    radius: 0.55,
  },
  {
    id: 'plant-mid',
    label: 'Office Palm Center',
    kind: 'plant',
    defaultX: 2.75,
    defaultZ: -5.8,
    radius: 0.55,
  },
  {
    id: 'plant-sw',
    label: 'Fiddle Leaf SW',
    kind: 'plant',
    defaultX: -8.9,
    defaultZ: 5.5,
    radius: 0.55,
  },
  {
    id: 'plant-se',
    label: 'Lounge Planter SE',
    kind: 'plant',
    defaultX: 2.6,
    defaultZ: 5.4,
    radius: 0.55,
  },
  {
    id: 'prop-mascot-stage',
    label: 'Tristellar Mascot Stage',
    kind: 'lounge',
    defaultX: 0.25,
    defaultZ: 4.55,
    radius: 1.25,
  },
];

export type OfficeLayoutPositions = Record<string, { x: number; z: number }>;

export function getDefaultLayoutPositions(): OfficeLayoutPositions {
  const out: OfficeLayoutPositions = {};
  for (const item of DRAGGABLE_ITEMS) {
    out[item.id] = { x: item.defaultX, z: item.defaultZ };
  }
  return out;
}

export function clampOfficePos(x: number, z: number): { x: number; z: number } {
  return {
    x: Number(Math.max(OFFICE_BOUNDS.minX, Math.min(OFFICE_BOUNDS.maxX, x)).toFixed(2)),
    z: Number(Math.max(OFFICE_BOUNDS.minZ, Math.min(OFFICE_BOUNDS.maxZ, z)).toFixed(2)),
  };
}

export function loadSavedOfficeLayout(): OfficeLayoutPositions {
  const defaults = getDefaultLayoutPositions();
  if (typeof window === 'undefined') return defaults;
  try {
    const raw = window.localStorage.getItem(OFFICE_LAYOUT_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Record<string, { x?: unknown; z?: unknown }>;
    if (!parsed || typeof parsed !== 'object') return defaults;
    for (const item of DRAGGABLE_ITEMS) {
      const entry = parsed[item.id];
      if (
        entry &&
        typeof entry.x === 'number' &&
        Number.isFinite(entry.x) &&
        typeof entry.z === 'number' &&
        Number.isFinite(entry.z)
      ) {
        defaults[item.id] = clampOfficePos(entry.x, entry.z);
      }
    }
    return defaults;
  } catch {
    return defaults;
  }
}

export function saveOfficeLayout(positions: OfficeLayoutPositions): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(OFFICE_LAYOUT_STORAGE_KEY, JSON.stringify(positions));
  } catch {
    // Ignore storage quota errors
  }
}

export interface CameraPresetConfig {
  id: Exclude<CameraPresetId, 'follow'>;
  label: string;
  position: [number, number, number];
  target: [number, number, number];
}

export const CAMERA_PRESETS: Record<Exclude<CameraPresetId, 'follow'>, CameraPresetConfig> = {
  isometric: {
    id: 'isometric',
    label: 'HQ Isometric',
    position: [12.5, 11.8, 13.8],
    target: [-0.4, 0.7, 0.2],
  },
  standup: {
    id: 'standup',
    label: 'Stand-Up',
    position: [-0.2, 6.2, 9.6],
    target: [-4.1, 0.7, 4.0],
  },
  server: {
    id: 'server',
    label: 'Server Room',
    position: [12.0, 6.4, 2.8],
    target: [6.8, 1.1, -3.8],
  },
  lounge: {
    id: 'lounge',
    label: 'Ops Lounge',
    position: [11.6, 5.8, 9.8],
    target: [6.2, 0.8, 3.4],
  },
  synccore: {
    id: 'synccore',
    label: 'Sync Core',
    position: [10.4, 4.8, 1.6],
    target: [6.9, 1.2, -2.7],
  },
  mascot: {
    id: 'mascot',
    label: 'Mascot Stage',
    position: [2.85, 2.3, 7.65],
    target: [0.22, 1.05, 4.5],
  },
  wallboard: {
    id: 'wallboard',
    label: 'Wall Dashboards',
    position: [2.4, 3.8, 3.8],
    target: [-6.2, 2.0, -2.8],
  },
  wallmain: {
    id: 'wallmain',
    label: 'Main Ops',
    position: [-2.55, 2.1, -1.72],
    target: [-2.55, 2.02, -6.92],
  },
  wallinfra: {
    id: 'wallinfra',
    label: 'Infra & Wi-Fi',
    position: [-7.85, 2.05, -2.92],
    target: [-7.85, 1.98, -6.92],
  },
  walltriage: {
    id: 'walltriage',
    label: 'Triage Wall',
    position: [-5.32, 2.12, -1.45],
    target: [-9.92, 2.08, -1.45],
  },
  wallcalendar: {
    id: 'wallcalendar',
    label: 'Wall Calendar',
    position: [-4.62, 2.12, 3.35],
    target: [-9.92, 2.08, 3.35],
  },
  wallnetwork: {
    id: 'wallnetwork',
    label: 'Network Wall',
    position: [1.72, 1.78, -2.42],
    target: [1.72, 1.62, -6.92],
  },
  wallpriority: {
    id: 'wallpriority',
    label: 'Priority Wall',
    position: [-5.85, 2.32, -5.12],
    target: [-9.92, 2.3, -5.12],
  },
};

function isInsideServerRoom(x: number, z: number): boolean {
  return x >= 3.8 && z <= 0.2;
}

/** Corridor-aware waypoints so agents walk cleanly through the glass server doorway (x = 3.8, z = -2.2). */
export function buildWorldWaypoints(
  fromX: number,
  fromZ: number,
  toX: number,
  toZ: number
): Array<[number, number]> {
  const startServer = isInsideServerRoom(fromX, fromZ);
  const endServer = isInsideServerRoom(toX, toZ);
  const path: Array<[number, number]> = [];

  if (!startServer && endServer) {
    path.push(SERVER_DOORWAY_OUTSIDE);
    path.push(SERVER_DOORWAY_INSIDE);
  } else if (startServer && !endServer) {
    path.push(SERVER_DOORWAY_INSIDE);
    path.push(SERVER_DOORWAY_OUTSIDE);
  }

  path.push([toX, toZ]);
  return path;
}

export function createWoodFloorTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#a4774c';
    ctx.fillRect(0, 0, 512, 512);
    const plankH = 32;
    const tones = ['#b58557', '#a8794d', '#9c6e44', '#bd8c5e', '#94673e'];
    for (let row = 0; row < 512 / plankH; row += 1) {
      const y = row * plankH;
      const offset = (row % 2) * 96 + (row % 3) * 32;
      for (let x = -offset; x < 512; x += 192) {
        const tone = tones[(row * 3 + Math.abs(Math.floor(x / 64))) % tones.length];
        ctx.fillStyle = tone;
        ctx.fillRect(x, y, 192, plankH);

        // Subtle grain streaks
        ctx.fillStyle = 'rgba(72, 42, 18, 0.08)';
        for (let g = 0; g < 4; g += 1) {
          ctx.fillRect(x + 8, y + 5 + g * 7, 174, 2);
        }

        // Plank seam
        ctx.strokeStyle = 'rgba(58, 34, 15, 0.42)';
        ctx.lineWidth = 2;
        ctx.strokeRect(x, y, 192, plankH);
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(5, 4);
  tex.anisotropy = Math.min(8, maxAnisotropy);
  return tex;
}

export function createServerTileTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#141d2e';
    ctx.fillRect(0, 0, 256, 256);
    const tile = 64;
    for (let gx = 0; gx < 4; gx += 1) {
      for (let gy = 0; gy < 4; gy += 1) {
        ctx.fillStyle = (gx + gy) % 2 === 0 ? '#182235' : '#121b2c';
        ctx.fillRect(gx * tile + 2, gy * tile + 2, tile - 4, tile - 4);
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.16)';
        ctx.lineWidth = 1;
        ctx.strokeRect(gx * tile + 1, gy * tile + 1, tile - 2, tile - 2);
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  tex.anisotropy = Math.min(8, maxAnisotropy);
  return tex;
}

export function createWovenRugTexture(
  baseHex: string,
  stripeHex: string,
  borderHex: string
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, 256, 256);
    ctx.fillStyle = stripeHex;
    for (let y = 16; y < 240; y += 20) {
      ctx.fillRect(16, y, 224, 5);
    }
    ctx.strokeStyle = borderHex;
    ctx.lineWidth = 10;
    ctx.strokeRect(8, 8, 240, 240);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createWhiteboardTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, 512, 256);
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 20px monospace';
    ctx.fillText('TRISTELLAR CMMS · OPS TELEMETRY', 24, 38);

    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(24, 52, 464, 2);

    const bars = [
      { label: 'ASSETS', w: 280, color: '#0284c7' },
      { label: 'PM Q4', w: 230, color: '#ea580c' },
      { label: 'SLA OK', w: 310, color: '#10b981' },
      { label: 'SPARES', w: 190, color: '#f59e0b' },
    ];
    bars.forEach((bar, idx) => {
      const y = 78 + idx * 38;
      ctx.fillStyle = '#334155';
      ctx.font = 'bold 14px monospace';
      ctx.fillText(bar.label, 24, y + 14);
      ctx.fillStyle = '#e2e8f0';
      ctx.fillRect(110, y, 340, 18);
      ctx.fillStyle = bar.color;
      ctx.fillRect(110, y, bar.w, 18);
    });
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createSprintBoardTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, 512, 256);
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 19px monospace';
    ctx.fillText('SHIFT HANDOVER · TRIAGE BOARD', 22, 36);

    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(22, 48, 468, 2);

    const cols = [
      { title: 'QUEUE', x: 24, color: '#f97316', cards: ['#fed7aa', '#ffedd5'] },
      { title: 'ACTIVE', x: 184, color: '#0284c7', cards: ['#bae6fd', '#e0f2fe'] },
      { title: 'DONE', x: 344, color: '#10b981', cards: ['#a7f3d0', '#d1fae5'] },
    ];
    cols.forEach((col) => {
      ctx.fillStyle = col.color;
      ctx.font = 'bold 14px monospace';
      ctx.fillText(col.title, col.x, 74);
      ctx.fillStyle = '#e2e8f0';
      ctx.fillRect(col.x, 82, 140, 2);
      col.cards.forEach((cardBg, cIdx) => {
        const cy = 94 + cIdx * 64;
        ctx.fillStyle = cardBg;
        ctx.fillRect(col.x, cy, 138, 50);
        ctx.fillStyle = '#334155';
        ctx.fillRect(col.x + 10, cy + 12, 86, 6);
        ctx.fillStyle = '#64748b';
        ctx.fillRect(col.x + 10, cy + 26, 112, 5);
      });
    });
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createClockFaceTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.arc(128, 128, 122, 0, Math.PI * 2);
    ctx.fill();

    for (let i = 0; i < 12; i += 1) {
      const ang = (i / 12) * Math.PI * 2 - Math.PI / 2;
      const rOuter = 110;
      const rInner = i % 3 === 0 ? 88 : 98;
      ctx.strokeStyle = i % 3 === 0 ? '#0f172a' : '#64748b';
      ctx.lineWidth = i % 3 === 0 ? 6 : 3;
      ctx.beginPath();
      ctx.moveTo(128 + Math.cos(ang) * rInner, 128 + Math.sin(ang) * rInner);
      ctx.lineTo(128 + Math.cos(ang) * rOuter, 128 + Math.sin(ang) * rOuter);
      ctx.stroke();
    }

    const now = new Date();
    const hr = (now.getHours() % 12) + now.getMinutes() / 60;
    const min = now.getMinutes();
    const hrAng = (hr / 12) * Math.PI * 2 - Math.PI / 2;
    const minAng = (min / 60) * Math.PI * 2 - Math.PI / 2;

    ctx.strokeStyle = '#0f172a';
    ctx.lineCap = 'round';
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(128, 128);
    ctx.lineTo(128 + Math.cos(hrAng) * 58, 128 + Math.sin(hrAng) * 58);
    ctx.stroke();

    ctx.lineWidth = 5;
    ctx.strokeStyle = '#ea580c';
    ctx.beginPath();
    ctx.moveTo(128, 128);
    ctx.lineTo(128 + Math.cos(minAng) * 86, 128 + Math.sin(minAng) * 86);
    ctx.stroke();

    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.arc(128, 128, 8, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createMonitorScreenTexture(accentHex: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 160;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#0b1220';
    ctx.fillRect(0, 0, 256, 160);
    ctx.fillStyle = accentHex;
    ctx.fillRect(14, 16, 110, 10);
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(14, 38, 228, 46);
    ctx.fillRect(14, 94, 140, 50);
    ctx.fillRect(164, 94, 78, 50);

    // Chart line inside screen
    ctx.strokeStyle = accentHex;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(22, 74);
    ctx.lineTo(64, 58);
    ctx.lineTo(108, 66);
    ctx.lineTo(162, 46);
    ctx.lineTo(228, 54);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
