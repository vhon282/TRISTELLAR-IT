import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Compass,
  Maximize2,
  Minimize2,
  RefreshCw,
  RotateCcw,
  Users,
} from 'lucide-react';
import type {
  CmmsDelta,
  MonitorState,
  MonitorStationSnapshot,
  StationLiveStatus,
} from '../../types/cmms';
import {
  MONITOR_STATIONS,
  buildStationSnapshots,
} from '../../services/deltaMonitor';

interface DeltaOffice3DProps {
  deltas: CmmsDelta[];
  monitorState: MonitorState | null;
  selectedStationId?: string | null;
  deltaSyncing?: boolean;
  compact?: boolean;
  onSelectStation: (stationId: string) => void;
  onTriggerSync?: () => void;
}

type CameraPresetId = 'isometric' | 'standup' | 'server' | 'lounge' | 'synccore';

interface CameraPreset {
  id: CameraPresetId;
  label: string;
  /** Normalized center X (0..SCENE_W) */
  centerX: number;
  /** Normalized center Y (0..SCENE_H) */
  centerY: number;
  /** Zoom multiplier relative to fit-to-viewport scale */
  zoom: number;
}

type AgentActivityKind =
  | 'typing'
  | 'checking_core'
  | 'running_tests'
  | 'thinking'
  | 'writing_board'
  | 'coffee_break'
  | 'visit_standup';

interface StationPixelLayout {
  stationId: string;
  agentName: string;
  nameplate: string;
  deskX: number;
  deskY: number;
  seatX: number;
  seatY: number;
  standupX: number;
  standupY: number;
  syncX: number;
  syncY: number;
  shirtMain: string;
  shirtShade: string;
  hairColor: string;
  skinColor: string;
  accentHex: string;
  propType: 'dual_monitor' | 'qa_bench' | 'headset' | 'parts_tray' | 'wifi_ap' | 'comms_desk';
  hasGlasses?: boolean;
  hasCap?: boolean;
  hasHeadset?: boolean;
}

interface AgentSimState {
  layout: StationPixelLayout;
  x: number;
  y: number;
  waypoints: Array<[number, number]>;
  waypointIdx: number;
  facing: 'down' | 'up' | 'left' | 'right';
  activity: AgentActivityKind;
  bubbleText: string;
  bubbleKind: 'speech' | 'thought' | 'none';
  activityDetail: string;
  nextSwitchAt: number;
  lastForcedMode: string;
  collabPartnerId: string | null;
  phaseSeed: number;
}

interface HitBox {
  id: string;
  kind: 'agent' | 'synccore' | 'standup' | 'lounge';
  label: string;
  detail: string;
  statusText: string;
  statusColor: string;
  /** Screen CSS pixel rect relative to canvas */
  sx: number;
  sy: number;
  sw: number;
  sh: number;
}

const SCENE_W = 480;
const SCENE_H = 280;

const SYNC_CORE_POS = { x: 84, y: 214, w: 48, h: 36 };
const STANDUP_TABLE_POS = { x: 84, y: 80 };
const LOUNGE_CENTER_POS = { x: 416, y: 204 };

const CAMERA_PRESETS: CameraPreset[] = [
  { id: 'isometric', label: 'HQ Isometric', centerX: 240, centerY: 140, zoom: 1.0 },
  { id: 'standup', label: 'Stand-Up', centerX: 112, centerY: 88, zoom: 1.85 },
  { id: 'server', label: 'Server Room', centerX: 98, centerY: 206, zoom: 1.85 },
  { id: 'lounge', label: 'Ops Lounge', centerX: 404, centerY: 186, zoom: 1.85 },
  { id: 'synccore', label: 'Sync Core', centerX: 84, centerY: 214, zoom: 2.35 },
];

const STATION_PIXEL_LAYOUTS: StationPixelLayout[] = [
  {
    stationId: 'assets-fleet',
    agentName: 'Asset & Fleet',
    nameplate: 'ASSETS',
    deskX: 196,
    deskY: 72,
    seatX: 196,
    seatY: 94,
    standupX: 60,
    standupY: 72,
    syncX: 114,
    syncY: 204,
    shirtMain: '#ea580c',
    shirtShade: '#9a3412',
    hairColor: '#1e1b18',
    skinColor: '#f1c29b',
    accentHex: '#38bdf8',
    propType: 'dual_monitor',
  },
  {
    stationId: 'preventive-maint',
    agentName: 'QA_AGENT',
    nameplate: 'QA_AGENT',
    deskX: 274,
    deskY: 72,
    seatX: 274,
    seatY: 94,
    standupX: 84,
    standupY: 56,
    syncX: 114,
    syncY: 224,
    shirtMain: '#d97706',
    shirtShade: '#92400e',
    hairColor: '#451a03',
    skinColor: '#e6b087',
    accentHex: '#4ade80',
    propType: 'qa_bench',
    hasGlasses: true,
  },
  {
    stationId: 'helpdesk-triage',
    agentName: 'Helpdesk',
    nameplate: 'HELPDESK',
    deskX: 352,
    deskY: 72,
    seatX: 352,
    seatY: 94,
    standupX: 110,
    standupY: 72,
    syncX: 132,
    syncY: 198,
    shirtMain: '#0284c7',
    shirtShade: '#075985',
    hairColor: '#1c1917',
    skinColor: '#f5cba7',
    accentHex: '#38bdf8',
    propType: 'headset',
    hasHeadset: true,
  },
  {
    stationId: 'parts-disposal',
    agentName: 'Parts',
    nameplate: 'PARTS',
    deskX: 196,
    deskY: 168,
    seatX: 196,
    seatY: 190,
    standupX: 110,
    standupY: 96,
    syncX: 132,
    syncY: 222,
    shirtMain: '#059669',
    shirtShade: '#065f46',
    hairColor: '#78350f',
    skinColor: '#edc09a',
    accentHex: '#4ade80',
    propType: 'parts_tray',
    hasCap: true,
  },
  {
    stationId: 'wifi-portal',
    agentName: 'Wi-Fi',
    nameplate: 'WI-FI',
    deskX: 274,
    deskY: 168,
    seatX: 274,
    seatY: 190,
    standupX: 84,
    standupY: 106,
    syncX: 148,
    syncY: 210,
    shirtMain: '#7c3aed',
    shirtShade: '#5b21b6',
    hairColor: '#0f172a',
    skinColor: '#f1c29b',
    accentHex: '#38bdf8',
    propType: 'wifi_ap',
  },
  {
    stationId: 'comms-handover',
    agentName: 'Comms',
    nameplate: 'COMMS',
    deskX: 352,
    deskY: 168,
    seatX: 352,
    seatY: 190,
    standupX: 60,
    standupY: 96,
    syncX: 64,
    syncY: 238,
    shirtMain: '#0d9488',
    shirtShade: '#115e59',
    hairColor: '#3f2e21',
    skinColor: '#e5b189',
    accentHex: '#4ade80',
    propType: 'comms_desk',
  },
];

function statusCssColor(status: StationLiveStatus): string {
  if (status === 'Needs Triage') return '#fb7185';
  if (status === 'New Deltas') return '#fbbf24';
  return '#4ade80';
}

function formatCompactTime(iso?: string | null): string {
  if (!iso) return 'Awaiting sync';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function buildPixelPath(fromX: number, fromY: number, toX: number, toY: number): Array<[number, number]> {
  const path: Array<[number, number]> = [];
  const serverDoorX = 160;
  const serverDoorY = 176;
  const fromInServer = fromX < 156 && fromY > 148;
  const toInServer = toX < 156 && toY > 148;

  if (fromInServer && !toInServer) {
    path.push([serverDoorX - 10, serverDoorY], [serverDoorX + 12, serverDoorY]);
  } else if (!fromInServer && toInServer) {
    path.push([serverDoorX + 12, serverDoorY], [serverDoorX - 10, serverDoorY]);
  } else if (Math.abs(fromY - toY) > 18 && Math.abs(fromX - toX) > 18) {
    // Walk via central horizontal corridor at y = 132
    path.push([fromX, 132], [toX, 132]);
  }
  path.push([toX, toY]);
  return path;
}

// ============================================================================
// PROGRAMMATIC 16-BIT RPG PIXEL ART RENDERING HELPERS
// ============================================================================

function pxRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string
) {
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
}

function drawStaticOfficeMap(ctx: CanvasRenderingContext2D) {
  // 1. Deep night outer void
  pxRect(ctx, 0, 0, SCENE_W, SCENE_H, '#0f1623');

  // 2. Warm wooden plank floor across main office interior
  const floorX = 12;
  const floorY = 34;
  const floorW = SCENE_W - 24;
  const floorH = SCENE_H - 46;
  pxRect(ctx, floorX, floorY, floorW, floorH, '#b87641');

  const plankH = 8;
  const plankColors = ['#be7c46', '#b1703c', '#c4834c', '#a76835'];
  for (let row = 0; row * plankH < floorH; row++) {
    const py = floorY + row * plankH;
    const h = Math.min(plankH, floorY + floorH - py);
    const stagger = (row % 2) * 18;
    const plankW = 36;
    for (let col = -1; col * plankW < floorW + plankW; col++) {
      const rawX = floorX + col * plankW + stagger;
      const clampedX = Math.max(floorX, rawX);
      const clampedEnd = Math.min(floorX + floorW, rawX + plankW);
      if (clampedEnd <= clampedX) continue;
      const color = plankColors[(row * 3 + Math.abs(col)) % plankColors.length];
      pxRect(ctx, clampedX, py, clampedEnd - clampedX, h, color);
      // Plank grain highlight
      pxRect(ctx, clampedX + 2, py + 2, Math.max(0, clampedEnd - clampedX - 5), 1, '#cf915a');
      // Plank vertical joint
      if (rawX >= floorX && rawX < floorX + floorW) {
        pxRect(ctx, rawX, py, 1, h, '#8a5024');
      }
    }
    // Horizontal plank seam
    pxRect(ctx, floorX, py + h - 1, floorW, 1, '#854c21');
  }

  // 3. Server Room tiled slate floor (bottom-left enclosed bay)
  const srvX = 14;
  const srvY = 148;
  const srvW = 144;
  const srvH = 118;
  for (let ty = 0; ty < srvH; ty += 12) {
    for (let tx = 0; tx < srvW; tx += 12) {
      const isEven = ((tx / 12 + ty / 12) & 1) === 0;
      pxRect(
        ctx,
        srvX + tx,
        srvY + ty,
        Math.min(12, srvW - tx),
        Math.min(12, srvH - ty),
        isEven ? '#273449' : '#212c3e'
      );
      pxRect(
        ctx,
        srvX + tx,
        srvY + ty + Math.min(12, srvH - ty) - 1,
        Math.min(12, srvW - tx),
        1,
        '#182130'
      );
      pxRect(
        ctx,
        srvX + tx + Math.min(12, srvW - tx) - 1,
        srvY + ty,
        1,
        Math.min(12, srvH - ty),
        '#182130'
      );
    }
  }

  // 4. Stand-Up area soft woven rug (top-left)
  pxRect(ctx, 26, 48, 114, 72, '#24344d');
  pxRect(ctx, 28, 50, 110, 68, '#2d415f');
  pxRect(ctx, 30, 52, 106, 64, '#344c6e');
  pxRect(ctx, 32, 54, 102, 1, '#476591');

  // 5. Ops Lounge cozy carpet (bottom-right)
  pxRect(ctx, 384, 134, 76, 122, '#1f3644');
  pxRect(ctx, 386, 136, 72, 118, '#274456');
  pxRect(ctx, 388, 138, 68, 114, '#2d4f63');

  // 6. Dark Blue / Slate Top Perimeter Walls & Baseboard
  pxRect(ctx, 8, 6, SCENE_W - 16, 6, '#182235'); // Wall top cap
  pxRect(ctx, 8, 12, SCENE_W - 16, 20, '#273652'); // Wall face
  pxRect(ctx, 8, 12, SCENE_W - 16, 2, '#3b4f75'); // Top highlight
  // Vertical slate wall panels
  for (let wx = 20; wx < SCENE_W - 20; wx += 28) {
    pxRect(ctx, wx, 14, 1, 16, '#1f2b42');
  }
  pxRect(ctx, 8, 32, SCENE_W - 16, 3, '#131b2b'); // Dark baseboard
  // Side & Bottom perimeter borders
  pxRect(ctx, 8, 6, 5, SCENE_H - 12, '#1b263b');
  pxRect(ctx, SCENE_W - 13, 6, 5, SCENE_H - 12, '#1b263b');
  pxRect(ctx, 8, SCENE_H - 12, SCENE_W - 16, 6, '#182235');
  pxRect(ctx, 13, SCENE_H - 13, SCENE_W - 26, 1, '#334155');

  // Server Room Partition Wall (with doorway opening at y=164..192)
  pxRect(ctx, 14, 144, 144, 5, '#1b263b');
  pxRect(ctx, 14, 145, 144, 2, '#334155');
  // Right wall of server room (top & bottom of doorway)
  pxRect(ctx, 155, 144, 5, 22, '#1b263b');
  pxRect(ctx, 156, 145, 2, 20, '#334155');
  pxRect(ctx, 155, 194, 5, 74, '#1b263b');
  pxRect(ctx, 156, 194, 2, 72, '#334155');
  // Threshold strip
  pxRect(ctx, 155, 166, 4, 28, '#475569');

  // 7. Wall Decor: Framed Wall Art, AC Unit, Operations Whiteboard, Clock
  // Framed landscape painting 1 (above Stand-Up)
  pxRect(ctx, 32, 14, 24, 15, '#111827');
  pxRect(ctx, 33, 15, 22, 13, '#854d0e'); // Wood frame
  pxRect(ctx, 35, 17, 18, 9, '#38bdf8'); // Sky
  pxRect(ctx, 35, 22, 18, 4, '#15803d'); // Hills
  pxRect(ctx, 46, 18, 3, 3, '#fde047'); // Sun

  // Operations Whiteboard (above desks)
  pxRect(ctx, 172, 13, 72, 18, '#0f172a');
  pxRect(ctx, 173, 14, 70, 16, '#94a3b8');
  pxRect(ctx, 174, 15, 68, 14, '#f1f5f9');
  // Sticky notes & chart strokes on whiteboard
  pxRect(ctx, 178, 17, 7, 6, '#fb923c');
  pxRect(ctx, 187, 17, 7, 6, '#fde047');
  pxRect(ctx, 196, 17, 7, 6, '#38bdf8');
  pxRect(ctx, 208, 18, 28, 1, '#334155');
  pxRect(ctx, 208, 21, 20, 1, '#0284c7');
  pxRect(ctx, 208, 24, 24, 1, '#16a34a');

  // Framed pixel painting 2 (right of whiteboard)
  pxRect(ctx, 266, 14, 22, 15, '#111827');
  pxRect(ctx, 267, 15, 20, 13, '#78350f');
  pxRect(ctx, 269, 17, 16, 9, '#1e293b');
  pxRect(ctx, 271, 21, 4, 4, '#22d3ee');
  pxRect(ctx, 277, 19, 5, 6, '#4ade80');

  // Wall-Mounted AC Unit (top-right wall)
  pxRect(ctx, 344, 13, 46, 14, '#0f172a');
  pxRect(ctx, 345, 14, 44, 12, '#e2e8f0');
  pxRect(ctx, 346, 15, 42, 4, '#f8fafc');
  pxRect(ctx, 347, 22, 38, 2, '#64748b'); // Vent louver
  pxRect(ctx, 347, 24, 38, 1, '#94a3b8');
  pxRect(ctx, 384, 17, 2, 2, '#22c55e'); // Power LED

  // Framed poster above Lounge
  pxRect(ctx, 416, 14, 22, 15, '#111827');
  pxRect(ctx, 417, 15, 20, 13, '#9a3412');
  pxRect(ctx, 419, 17, 16, 9, '#fef3c7');
  pxRect(ctx, 422, 19, 10, 5, '#ea580c');

  // 8. Stand-Up Table & Chairs (top-left)
  drawStandupTable(ctx, STANDUP_TABLE_POS.x, STANDUP_TABLE_POS.y);

  // 9. Ops Lounge Furniture (sofas, coffee table, kitchenette bar, water cooler)
  drawOpsLounge(ctx);

  // 10. Potted Plants & Trash Bins
  drawPottedPlant(ctx, 18, 38);
  drawPottedPlant(ctx, 144, 38);
  drawPottedPlant(ctx, 396, 38);
  drawPottedPlant(ctx, 444, 244);
  drawPottedPlant(ctx, 142, 246);
  drawTrashBin(ctx, 160, 102);
  drawTrashBin(ctx, 384, 74);
  drawTrashBin(ctx, 384, 172);

  // 11. Wooden Desks for all 6 agents
  for (const layout of STATION_PIXEL_LAYOUTS) {
    drawAgentDesk(ctx, layout);
  }
}

function drawStandupTable(ctx: CanvasRenderingContext2D, cx: number, cy: number) {
  // Drop shadow
  pxRect(ctx, cx - 22, cy - 11, 46, 26, 'rgba(15, 23, 42, 0.28)');
  // Pixel chairs around table
  const chairs = [
    [cx - 26, cy - 4],
    [cx + 21, cy - 4],
    [cx - 4, cy - 17],
    [cx - 4, cy + 13],
  ];
  for (const [chx, chy] of chairs) {
    pxRect(ctx, chx, chy, 7, 7, '#0f172a');
    pxRect(ctx, chx + 1, chy + 1, 5, 5, '#334155');
    pxRect(ctx, chx + 1, chy + 1, 5, 2, '#475569');
  }
  // Wooden table top
  pxRect(ctx, cx - 20, cy - 12, 40, 24, '#18120d');
  pxRect(ctx, cx - 19, cy - 11, 38, 22, '#9e6231');
  pxRect(ctx, cx - 19, cy - 11, 38, 17, '#c2834b');
  pxRect(ctx, cx - 17, cy - 9, 34, 1, '#d99e68');
  // Notepad & mug on stand-up table
  pxRect(ctx, cx - 12, cy - 5, 8, 10, '#f8fafc');
  pxRect(ctx, cx - 10, cy - 3, 4, 1, '#64748b');
  pxRect(ctx, cx - 10, cy - 1, 5, 1, '#64748b');
  pxRect(ctx, cx + 6, cy - 4, 4, 4, '#e2e8f0');
  pxRect(ctx, cx + 7, cy - 3, 2, 2, '#78350f');
}

function drawOpsLounge(ctx: CanvasRenderingContext2D) {
  // Kitchenette / Coffee Counter along top-right wall
  pxRect(ctx, 404, 37, 56, 20, '#111827');
  pxRect(ctx, 405, 38, 54, 18, '#334155');
  pxRect(ctx, 405, 38, 54, 13, '#cbd5e1');
  pxRect(ctx, 405, 38, 54, 2, '#f1f5f9');
  // Espresso machine & water dispenser
  pxRect(ctx, 412, 34, 11, 10, '#1e293b');
  pxRect(ctx, 414, 36, 7, 4, '#0f172a');
  pxRect(ctx, 415, 37, 2, 2, '#4ade80');
  pxRect(ctx, 434, 32, 10, 12, '#e2e8f0');
  pxRect(ctx, 436, 30, 6, 4, '#38bdf8'); // Water jug

  // Lounge Sofa facing left
  pxRect(ctx, 434, 152, 20, 44, '#0f172a');
  pxRect(ctx, 435, 153, 18, 42, '#1e40af');
  pxRect(ctx, 446, 154, 6, 40, '#1e3a8a'); // Backrest
  pxRect(ctx, 436, 156, 10, 17, '#3b82f6'); // Cushion 1
  pxRect(ctx, 436, 175, 10, 17, '#3b82f6'); // Cushion 2
  // Armrests
  pxRect(ctx, 435, 152, 17, 4, '#2563eb');
  pxRect(ctx, 435, 191, 17, 4, '#2563eb');

  // Lounge Sofa facing up (bottom)
  pxRect(ctx, 394, 224, 38, 18, '#0f172a');
  pxRect(ctx, 395, 225, 36, 16, '#1e40af');
  pxRect(ctx, 396, 226, 16, 10, '#3b82f6');
  pxRect(ctx, 414, 226, 16, 10, '#3b82f6');
  pxRect(ctx, 395, 236, 36, 5, '#1e3a8a');

  // Coffee table
  pxRect(ctx, 400, 166, 24, 28, '#18120d');
  pxRect(ctx, 401, 167, 22, 26, '#9a5e31');
  pxRect(ctx, 401, 167, 22, 21, '#c2834b');
  // Mugs & magazine
  pxRect(ctx, 405, 172, 4, 4, '#f8fafc');
  pxRect(ctx, 406, 173, 2, 2, '#78350f');
  pxRect(ctx, 412, 179, 7, 9, '#f1f5f9');
  pxRect(ctx, 413, 181, 5, 2, '#38bdf8');
}

function drawPottedPlant(ctx: CanvasRenderingContext2D, x: number, y: number) {
  pxRect(ctx, x - 1, y + 7, 12, 5, 'rgba(15, 23, 42, 0.28)');
  // Terracotta pot
  pxRect(ctx, x + 2, y + 6, 8, 6, '#111827');
  pxRect(ctx, x + 3, y + 7, 6, 4, '#c2410c');
  pxRect(ctx, x + 2, y + 6, 8, 2, '#ea580c');
  // Leaf clusters
  pxRect(ctx, x, y + 1, 12, 6, '#14532d');
  pxRect(ctx, x + 1, y + 1, 10, 5, '#16a34a');
  pxRect(ctx, x + 3, y - 1, 6, 4, '#22c55e');
  pxRect(ctx, x + 2, y, 2, 2, '#4ade80');
}

function drawTrashBin(ctx: CanvasRenderingContext2D, x: number, y: number) {
  pxRect(ctx, x, y, 8, 9, '#0f172a');
  pxRect(ctx, x + 1, y + 1, 6, 7, '#475569');
  pxRect(ctx, x + 1, y + 1, 6, 2, '#64748b');
  pxRect(ctx, x + 2, y + 4, 1, 3, '#334155');
  pxRect(ctx, x + 5, y + 4, 1, 3, '#334155');
}

function drawAgentDesk(ctx: CanvasRenderingContext2D, layout: StationPixelLayout) {
  const x = layout.deskX - 24;
  const y = layout.deskY - 12;
  const w = 48;
  const h = 24;

  // Chair behind/below desk
  pxRect(ctx, layout.deskX - 7, layout.deskY + 12, 14, 12, '#0f172a');
  pxRect(ctx, layout.deskX - 6, layout.deskY + 13, 12, 10, '#334155');
  pxRect(ctx, layout.deskX - 5, layout.deskY + 19, 10, 3, '#1e293b');

  // Desk drop shadow
  pxRect(ctx, x + 1, y + 3, w, h, 'rgba(15, 23, 42, 0.30)');
  // Desk outer outline & wooden plank surface
  pxRect(ctx, x, y, w, h, '#18120d');
  pxRect(ctx, x + 1, y + 1, w - 2, h - 2, '#8d5326'); // Front bevel edge
  pxRect(ctx, x + 1, y + 1, w - 2, h - 6, '#c28249'); // Desktop surface
  pxRect(ctx, x + 2, y + 2, w - 4, 1, '#d89b63'); // Highlight rim

  // Dual / primary monitor at top of desk
  pxRect(ctx, layout.deskX - 11, y + 2, 18, 10, '#0f172a');
  pxRect(ctx, layout.deskX - 10, y + 3, 16, 7, '#1e293b');
  pxRect(ctx, layout.deskX - 9, y + 4, 14, 5, '#0c4a6e');
  pxRect(ctx, layout.deskX - 8, y + 5, 8, 1, layout.accentHex);
  pxRect(ctx, layout.deskX - 8, y + 7, 11, 1, '#94a3b8');
  // Keyboard & mouse
  pxRect(ctx, layout.deskX - 8, y + 13, 12, 4, '#1e293b');
  pxRect(ctx, layout.deskX - 7, y + 14, 10, 2, '#94a3b8');
  pxRect(ctx, layout.deskX + 6, y + 14, 3, 3, '#cbd5e1');

  // Coffee mug on right corner of desk
  pxRect(ctx, x + w - 8, y + 12, 5, 5, '#0f172a');
  pxRect(ctx, x + w - 7, y + 13, 3, 3, '#f8fafc');
  pxRect(ctx, x + w - 6, y + 13, 1, 1, '#78350f');

  // Station-specific prop on left/right desk edge
  if (layout.propType === 'dual_monitor') {
    pxRect(ctx, x + 3, y + 3, 10, 8, '#0f172a');
    pxRect(ctx, x + 4, y + 4, 8, 5, '#065f46');
    pxRect(ctx, x + 5, y + 5, 5, 1, '#4ade80');
  } else if (layout.propType === 'qa_bench') {
    pxRect(ctx, x + 3, y + 4, 7, 9, '#0f172a');
    pxRect(ctx, x + 4, y + 5, 5, 7, '#fef08a');
    pxRect(ctx, x + 5, y + 7, 3, 1, '#16a34a');
  } else if (layout.propType === 'parts_tray') {
    pxRect(ctx, x + 3, y + 4, 9, 8, '#0f172a');
    pxRect(ctx, x + 4, y + 5, 7, 6, '#34d399');
  } else if (layout.propType === 'wifi_ap') {
    pxRect(ctx, x + 3, y + 5, 8, 6, '#0f172a');
    pxRect(ctx, x + 4, y + 6, 6, 4, '#334155');
    pxRect(ctx, x + 5, y + 2, 1, 3, '#cbd5e1');
    pxRect(ctx, x + 8, y + 2, 1, 3, '#cbd5e1');
  } else if (layout.propType === 'comms_desk') {
    pxRect(ctx, x + 3, y + 4, 6, 9, '#0f172a');
    pxRect(ctx, x + 4, y + 5, 4, 7, '#2dd4bf');
  }
}

function drawServerRoomAndSyncCore(
  ctx: CanvasRenderingContext2D,
  elapsed: number,
  deltaSyncing: boolean,
  isSyncSelected: boolean
) {
  // Twin server racks on left wall of Server Room
  const racks = [
    { x: 22, y: 158 },
    { x: 22, y: 204 },
  ];
  for (let r = 0; r < racks.length; r++) {
    const rk = racks[r];
    pxRect(ctx, rk.x + 1, rk.y + 3, 24, 38, 'rgba(0,0,0,0.35)');
    pxRect(ctx, rk.x, rk.y, 24, 38, '#090d16');
    pxRect(ctx, rk.x + 1, rk.y + 1, 22, 36, '#1e293b');
    pxRect(ctx, rk.x + 2, rk.y + 2, 20, 3, '#334155');
    for (let slot = 0; slot < 5; slot++) {
      const sy = rk.y + 7 + slot * 6;
      pxRect(ctx, rk.x + 3, sy, 18, 4, '#0f172a');
      const blink = Math.sin(elapsed * (deltaSyncing ? 12 : 3.5) + r * 2 + slot) > 0;
      pxRect(
        ctx,
        rk.x + 5,
        sy + 1,
        2,
        2,
        deltaSyncing ? (blink ? '#fb923c' : '#38bdf8') : blink ? '#4ade80' : '#0ea5e9'
      );
      pxRect(ctx, rk.x + 9, sy + 1, 8, 1, '#475569');
    }
  }

  // Central SYNC CORE / Memory Terminal Unit
  const { x, y, w, h } = SYNC_CORE_POS;
  const cx = x - w / 2;
  const cy = y - h / 2;
  const pulse = 0.5 + 0.5 * Math.sin(elapsed * (deltaSyncing ? 8 : 3));

  // Active Cyan/Green glow halo around Sync Core
  ctx.fillStyle = deltaSyncing
    ? `rgba(251, 146, 60, ${0.22 + pulse * 0.2})`
    : `rgba(56, 189, 248, ${isSyncSelected ? 0.34 : 0.14 + pulse * 0.12})`;
  ctx.fillRect(cx - 5, cy - 5, w + 10, h + 10);

  // Terminal console cabinet
  pxRect(ctx, cx, cy, w, h, '#090d16');
  pxRect(ctx, cx + 1, cy + 1, w - 2, h - 2, '#334155');
  pxRect(ctx, cx + 2, cy + 2, w - 4, h - 8, '#1e293b');
  // Central memory screen
  pxRect(ctx, cx + 6, cy + 4, w - 12, 16, '#090d16');
  pxRect(ctx, cx + 7, cy + 5, w - 14, 14, '#082f49');

  // Animated memory core bars / crystal icon inside terminal screen
  const barColor = deltaSyncing ? '#fb923c' : '#22d3ee';
  const secColor = '#4ade80';
  pxRect(ctx, cx + 10, cy + 8, 6, 8, barColor);
  pxRect(ctx, cx + 18, cy + 7, 10, 2, secColor);
  pxRect(ctx, cx + 18, cy + 11, 14, 2, barColor);
  pxRect(ctx, cx + 18, cy + 15, 9, 2, '#94a3b8');

  // Bottom LED strip & keyboard deck
  pxRect(ctx, cx + 8, cy + 23, w - 16, 4, '#0f172a');
  pxRect(ctx, cx + 10, cy + 24, 12, 2, '#cbd5e1');
  pxRect(ctx, cx + 26, cy + 24, 4, 2, pulse > 0.5 ? '#4ade80' : '#22d3ee');
}

function drawPixelCharacter(
  ctx: CanvasRenderingContext2D,
  agent: AgentSimState,
  status: StationLiveStatus,
  isSelected: boolean,
  elapsed: number,
  moving: boolean
) {
  const px = Math.round(agent.x);
  const py = Math.round(agent.y);
  const { layout } = agent;
  const bob = moving ? (Math.sin(elapsed * 14 + agent.phaseSeed) > 0 ? -1 : 0) : 0;
  const footSwing = moving ? Math.round(Math.sin(elapsed * 14 + agent.phaseSeed)) : 0;
  const typingShift =
    !moving && (agent.activity === 'typing' || agent.activity === 'running_tests')
      ? Math.sin(elapsed * 16 + agent.phaseSeed) > 0
        ? -1
        : 0
      : 0;

  // Cyan/green active status glow beneath active/selected character
  const isBusy =
    status !== 'Idle' ||
    agent.activity === 'checking_core' ||
    agent.activity === 'running_tests' ||
    agent.activity === 'typing';

  if (isSelected || isBusy) {
    const pulse = 0.5 + 0.5 * Math.sin(elapsed * 4 + agent.phaseSeed);
    const glowColor =
      status === 'Needs Triage'
        ? `rgba(251, 113, 133, ${0.34 + pulse * 0.22})`
        : isSelected
          ? `rgba(56, 189, 248, ${0.36 + pulse * 0.2})`
          : `rgba(74, 222, 128, ${0.22 + pulse * 0.14})`;
    ctx.fillStyle = glowColor;
    ctx.fillRect(px - 8, py + 1, 16, 7);
    ctx.fillStyle = status === 'Needs Triage' ? '#fb7185' : isSelected ? '#38bdf8' : '#4ade80';
    ctx.fillRect(px - 6, py + 5, 12, 1);
  }

  // Ground drop shadow
  pxRect(ctx, px - 5, py + 2, 10, 4, 'rgba(10, 14, 22, 0.45)');

  const topY = py - 18 + bob;

  // Outline silhouette (1px dark pixel outline around 16-bit sprite)
  pxRect(ctx, px - 5, topY, 10, 10, '#0f172a'); // Head outline
  pxRect(ctx, px - 6, topY + 9, 12, 8, '#0f172a'); // Torso & arms outline
  pxRect(ctx, px - 4, topY + 17, 3, 4, '#0f172a'); // Left leg outline
  pxRect(ctx, px + 1, topY + 17, 3, 4, '#0f172a'); // Right leg outline

  // Hair & Head
  pxRect(ctx, px - 4, topY + 1, 8, 8, layout.skinColor);
  pxRect(ctx, px - 4, topY + 1, 8, 3, layout.hairColor);
  pxRect(ctx, px - 4, topY + 3, 1, 3, layout.hairColor);
  pxRect(ctx, px + 3, topY + 3, 1, 3, layout.hairColor);

  if (layout.hasCap) {
    pxRect(ctx, px - 4, topY, 8, 3, '#047857');
    pxRect(ctx, px - 5, topY + 2, 10, 1, '#34d399');
  }

  // Face eyes (unless facing up)
  if (agent.facing !== 'up') {
    const eyeShift = agent.facing === 'left' ? -1 : agent.facing === 'right' ? 1 : 0;
    pxRect(ctx, px - 2 + eyeShift, topY + 5, 1, 2, '#0f172a');
    pxRect(ctx, px + 1 + eyeShift, topY + 5, 1, 2, '#0f172a');
    if (layout.hasGlasses) {
      pxRect(ctx, px - 3 + eyeShift, topY + 5, 3, 2, '#38bdf8');
      pxRect(ctx, px + 1 + eyeShift, topY + 5, 3, 2, '#38bdf8');
      pxRect(ctx, px - 2 + eyeShift, topY + 5, 1, 1, '#0f172a');
      pxRect(ctx, px + 2 + eyeShift, topY + 5, 1, 1, '#0f172a');
    }
  }

  if (layout.hasHeadset) {
    pxRect(ctx, px - 5, topY + 4, 1, 3, '#38bdf8');
    pxRect(ctx, px + 4, topY + 4, 1, 3, '#38bdf8');
    pxRect(ctx, px - 4, topY + 7, 3, 1, '#94a3b8');
  }

  // Torso & Shirt shading
  pxRect(ctx, px - 4, topY + 10, 8, 6, layout.shirtMain);
  pxRect(ctx, px - 4, topY + 14, 8, 2, layout.shirtShade);
  // Collar highlight
  pxRect(ctx, px - 1, topY + 10, 2, 1, '#f8fafc');

  // Arms
  pxRect(ctx, px - 5, topY + 10 + typingShift, 1, 5, layout.skinColor);
  pxRect(ctx, px - 5, topY + 10 + typingShift, 1, 3, layout.shirtShade);
  pxRect(ctx, px + 4, topY + 10 - typingShift, 1, 5, layout.skinColor);
  pxRect(ctx, px + 4, topY + 10 - typingShift, 1, 3, layout.shirtShade);

  // Pants & animated walk boots
  pxRect(ctx, px - 3, topY + 16, 2, 3 + Math.max(0, footSwing), '#1e293b');
  pxRect(ctx, px + 1, topY + 16, 2, 3 + Math.max(0, -footSwing), '#1e293b');
  pxRect(ctx, px - 3, topY + 19 + Math.max(0, footSwing), 2, 1, '#0f172a');
  pxRect(ctx, px + 1, topY + 19 + Math.max(0, -footSwing), 2, 1, '#0f172a');
}

function drawAnimatedPixelArrow(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  color: string,
  elapsed: number,
  toScreenX: (wx: number) => number,
  toScreenY: (wy: number) => number,
  scale: number
) {
  const sx1 = toScreenX(x1);
  const sy1 = toScreenY(y1);
  const sx2 = toScreenX(x2);
  const sy2 = toScreenY(y2);
  const midX = Math.round((sx1 + sx2) * 0.5);

  const pxSize = Math.max(2, Math.round(scale * 1.1));
  const stepSpacing = pxSize * 3;
  const marchOffset = Math.floor((elapsed * 26) % stepSpacing);

  // Helper to stamp marching pixel segments along an orthogonal segment
  const stampSegment = (ax: number, ay: number, bx: number, by: number) => {
    const dx = bx - ax;
    const dy = by - ay;
    const len = Math.hypot(dx, dy);
    if (len < 4) return;
    const ux = dx / len;
    const uy = dy / len;
    for (let d = marchOffset; d < len - pxSize * 2; d += stepSpacing) {
      const px = Math.round(ax + ux * d - pxSize / 2);
      const py = Math.round(ay + uy * d - pxSize / 2);
      ctx.fillStyle = '#090d16';
      ctx.fillRect(px - 1, py - 1, pxSize + 2, pxSize + 2);
      ctx.fillStyle = color;
      ctx.fillRect(px, py, pxSize, pxSize);
    }
  };

  // Orthogonal stepped route: (sx1,sy1) -> (midX,sy1) -> (midX,sy2) -> (sx2,sy2)
  stampSegment(sx1, sy1, midX, sy1);
  stampSegment(midX, sy1, midX, sy2);
  stampSegment(midX, sy2, sx2, sy2);

  // Pixel arrowhead pointing horizontally into (sx2, sy2)
  const dir = sx2 >= midX ? 1 : -1;
  const tipX = Math.round(sx2);
  const tipY = Math.round(sy2);
  const s = pxSize;
  ctx.fillStyle = '#090d16';
  ctx.fillRect(tipX - dir * s * 2 - 1, tipY - s * 2 - 1, s * 2 + 2, s * 4 + 2);
  ctx.fillStyle = color;
  ctx.fillRect(tipX - dir * s, tipY - Math.round(s / 2), s, s);
  ctx.fillRect(tipX - dir * s * 2, tipY - s, s, s * 2);
  ctx.fillRect(tipX - dir * s * 2.5, tipY - s * 1.5, s, s * 3);
}

function drawPixelNameplate(
  ctx: CanvasRenderingContext2D,
  screenX: number,
  screenY: number,
  label: string,
  dotColor: string,
  isSelected: boolean,
  badgeCount = 0
) {
  ctx.save();
  ctx.font = '700 10px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
  const textW = ctx.measureText(label).width;
  const countText = badgeCount > 0 ? `${badgeCount}` : '';
  const countW = badgeCount > 0 ? ctx.measureText(countText).width + 6 : 0;
  const boxW = Math.round(textW + 18 + countW);
  const boxH = 16;
  const bx = Math.round(screenX - boxW / 2);
  const by = Math.round(screenY);

  // Outer pixel drop shadow & dark frame
  ctx.fillStyle = 'rgba(2, 6, 23, 0.72)';
  ctx.fillRect(bx + 1, by + 2, boxW, boxH);

  ctx.fillStyle = isSelected ? '#38bdf8' : '#334155';
  ctx.fillRect(bx - 1, by - 1, boxW + 2, boxH + 2);

  ctx.fillStyle = '#0b1120';
  ctx.fillRect(bx, by, boxW, boxH);

  // Status pixel indicator
  ctx.fillStyle = dotColor;
  ctx.fillRect(bx + 4, by + 5, 5, 5);

  // Crisp nameplate text
  ctx.fillStyle = '#f8fafc';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillText(label, bx + 12, by + 8.5);

  if (badgeCount > 0) {
    ctx.fillStyle = '#fb923c';
    ctx.fillText(countText, bx + 14 + textW, by + 8.5);
  }
  ctx.restore();
}

function drawPixelSpeechBubble(
  ctx: CanvasRenderingContext2D,
  screenX: number,
  screenY: number,
  text: string,
  kind: 'speech' | 'thought' | 'none',
  accentColor: string
) {
  if (!text || kind === 'none') return;
  ctx.save();
  ctx.font = '700 9px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
  const tw = ctx.measureText(text).width;
  const boxW = Math.round(tw + 12);
  const boxH = 15;
  const bx = Math.round(screenX - boxW / 2);
  const by = Math.round(screenY);

  // Pixel border
  ctx.fillStyle = '#090d16';
  ctx.fillRect(bx - 1, by - 1, boxW + 2, boxH + 2);

  // Bubble fill (dark terminal style or classic crisp cream RPG bubble)
  ctx.fillStyle = kind === 'thought' ? '#1e293b' : '#f8fafc';
  ctx.fillRect(bx, by, boxW, boxH);

  // Subtle top accent pixel bar
  ctx.fillStyle = accentColor;
  ctx.fillRect(bx, by, boxW, 2);

  // Pixel tail
  if (kind === 'thought') {
    ctx.fillStyle = '#090d16';
    ctx.fillRect(Math.round(screenX - 2), by + boxH + 2, 4, 3);
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(Math.round(screenX - 1), by + boxH + 2, 2, 2);
  } else {
    ctx.fillStyle = '#090d16';
    ctx.fillRect(Math.round(screenX - 2), by + boxH + 1, 5, 3);
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(Math.round(screenX - 1), by + boxH, 3, 3);
  }

  ctx.fillStyle = kind === 'thought' ? '#e2e8f0' : '#0f172a';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.fillText(text, Math.round(screenX), by + 8.5);
  ctx.restore();
}

// ============================================================================
// MAIN 2D PIXEL-ART VIRTUAL OFFICE COMPONENT
// ============================================================================

export const DeltaOffice3D: React.FC<DeltaOffice3DProps> = ({
  deltas,
  monitorState,
  selectedStationId = null,
  deltaSyncing = false,
  compact = false,
  onSelectStation,
  onTriggerSync,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [standupMode, setStandupMode] = useState(false);
  const [hudCollapsed, setHudCollapsed] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [activePreset, setActivePreset] = useState<CameraPresetId>('isometric');
  const [focusedId, setFocusedId] = useState<string | null>(selectedStationId);
  const [agentActivities, setAgentActivities] = useState<Record<string, string>>({});
  const [hoveredTarget, setHoveredTarget] = useState<{
    id: string;
    label: string;
    detail: string;
    statusText: string;
    statusColor: string;
  } | null>(null);

  useEffect(() => {
    setFocusedId(selectedStationId);
  }, [selectedStationId]);

  const snapshots = useMemo(
    () => buildStationSnapshots(deltas, monitorState),
    [deltas, monitorState]
  );

  const snapshotMap = useMemo(() => {
    const map = new Map<string, MonitorStationSnapshot>();
    for (const s of snapshots) map.set(s.id, s);
    return map;
  }, [snapshots]);

  const activeFeedBanner = useMemo(() => {
    if (hoveredTarget) return hoveredTarget;
    if (standupMode) {
      const alertStations = snapshots.filter((s) => s.unacknowledgedCount > 0);
      const topAlert = alertStations[0];
      return {
        id: topAlert?.id || 'standup',
        label: 'IT Stand-Up Huddle',
        detail: topAlert?.latestDelta
          ? `${topAlert.name}: ${topAlert.latestDelta.title} (${topAlert.unacknowledgedCount} pending)`
          : `${snapshots.length} IT agents reporting stations operational · Watermark ${formatCompactTime(monitorState?.lastCheckedAt)}`,
        statusText:
          alertStations.length > 0
            ? `${alertStations.length} Station(s) Flagged`
            : 'All Clear',
        statusColor: alertStations.length > 0 ? '#fb923c' : '#4ade80',
      };
    }
    if (focusedId === 'synccore') {
      return {
        id: 'synccore',
        label: 'Sync Core · Memory Terminal',
        detail: deltaSyncing
          ? 'Scanning live Supabase tables for CMMS deltas...'
          : `Last checked ${formatCompactTime(monitorState?.lastCheckedAt)} · Click Sync Core to poll`,
        statusText: deltaSyncing ? 'Syncing' : 'Ready',
        statusColor: deltaSyncing ? '#fb923c' : '#38bdf8',
      };
    }
    const sel = focusedId ? snapshotMap.get(focusedId) : null;
    if (sel) {
      const liveActivity = agentActivities[sel.id];
      return {
        id: sel.id,
        label: sel.name,
        detail: sel.latestDelta
          ? sel.latestDelta.summary
          : liveActivity || `${sel.role} · Monitoring ${sel.sourceTables.join(', ')}`,
        statusText:
          sel.unacknowledgedCount > 0
            ? `${sel.status} (${sel.unacknowledgedCount})`
            : sel.status,
        statusColor: statusCssColor(sel.status),
      };
    }
    const firstStation = snapshots[0];
    if (firstStation) {
      return {
        id: firstStation.id,
        label: firstStation.name,
        detail: firstStation.latestDelta
          ? firstStation.latestDelta.title
          : agentActivities[firstStation.id] ||
            `${firstStation.role} · Monitoring ${firstStation.sourceTables.join(', ')}`,
        statusText:
          firstStation.unacknowledgedCount > 0
            ? `${firstStation.status} (${firstStation.unacknowledgedCount})`
            : firstStation.status,
        statusColor: statusCssColor(firstStation.status),
      };
    }
    return null;
  }, [hoveredTarget, standupMode, snapshots, focusedId, snapshotMap, monitorState, agentActivities, deltaSyncing]);

  const liveRef = useRef({
    snapshotMap,
    selectedStationId: focusedId,
    deltaSyncing,
    standupMode,
    monitorState,
    onSelectStation,
    onTriggerSync,
  });
  liveRef.current = {
    snapshotMap,
    selectedStationId: focusedId,
    deltaSyncing,
    standupMode,
    monitorState,
    onSelectStation,
    onTriggerSync,
  };

  const cameraRef = useRef({
    centerX: CAMERA_PRESETS[0].centerX,
    centerY: CAMERA_PRESETS[0].centerY,
    zoom: CAMERA_PRESETS[0].zoom,
    goalCenterX: CAMERA_PRESETS[0].centerX,
    goalCenterY: CAMERA_PRESETS[0].centerY,
    goalZoom: CAMERA_PRESETS[0].zoom,
  });

  const handleSelectPreset = (preset: CameraPreset) => {
    setActivePreset(preset.id);
    cameraRef.current.goalCenterX = preset.centerX;
    cameraRef.current.goalCenterY = preset.centerY;
    cameraRef.current.goalZoom = preset.zoom;
    if (preset.id === 'synccore' || preset.id === 'server') {
      setFocusedId('synccore');
    } else if (preset.id === 'isometric' && focusedId === 'synccore') {
      setFocusedId(null);
    }
  };

  const handleToggleStandup = () => {
    setStandupMode((prev) => {
      const next = !prev;
      handleSelectPreset(next ? CAMERA_PRESETS[1] : CAMERA_PRESETS[0]);
      return next;
    });
  };

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Pre-render static 16-bit RPG office map once onto an offscreen canvas
    const offscreen = document.createElement('canvas');
    offscreen.width = SCENE_W;
    offscreen.height = SCENE_H;
    const offCtx = offscreen.getContext('2d');
    if (offCtx) {
      offCtx.imageSmoothingEnabled = false;
      drawStaticOfficeMap(offCtx);
    }

    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const initialBubbles: Array<{
      activity: AgentActivityKind;
      short: string;
      kind: 'speech' | 'thought';
      detail: string;
    }> = [
      {
        activity: 'typing',
        short: 'TYPING...',
        kind: 'speech',
        detail: 'Updating live asset registry telemetry',
      },
      {
        activity: 'running_tests',
        short: 'RUNNING TESTS',
        kind: 'speech',
        detail: 'Running quarterly PM checklist verification',
      },
      {
        activity: 'checking_core',
        short: 'CHECKING CORE',
        kind: 'speech',
        detail: 'Inspecting Sync Core memory terminal',
      },
      {
        activity: 'thinking',
        short: '?',
        kind: 'thought',
        detail: 'Auditing spare parts stock thresholds',
      },
      {
        activity: 'typing',
        short: 'TYPING...',
        kind: 'speech',
        detail: 'Verifying Ruijie Wi-Fi voucher pool',
      },
      {
        activity: 'writing_board',
        short: 'HANDOVER LOG',
        kind: 'speech',
        detail: 'Posting shift notes & team alerts',
      },
    ];

    const agents: AgentSimState[] = STATION_PIXEL_LAYOUTS.map((layout, idx) => {
      const seed = initialBubbles[idx % initialBubbles.length];
      const startAtSync = seed.activity === 'checking_core';
      return {
        layout,
        x: startAtSync ? layout.syncX : layout.seatX,
        y: startAtSync ? layout.syncY : layout.seatY,
        waypoints: [],
        waypointIdx: 0,
        facing: 'down',
        activity: seed.activity,
        bubbleText: seed.short,
        bubbleKind: seed.kind,
        activityDetail: seed.detail,
        nextSwitchAt: 6 + idx * 2.4,
        lastForcedMode: '',
        collabPartnerId:
          idx === 1 ? 'assets-fleet' : idx === 2 ? 'comms-handover' : null,
        phaseSeed: idx * 1.4,
      };
    });

    const ACTIVITY_POOL: AgentActivityKind[] = [
      'typing',
      'running_tests',
      'checking_core',
      'thinking',
      'writing_board',
      'coffee_break',
      'visit_standup',
    ];

    const assignActivity = (
      ag: AgentSimState,
      act: AgentActivityKind,
      elapsed: number,
      idx: number
    ) => {
      ag.activity = act;
      ag.nextSwitchAt = elapsed + 9 + ((idx * 2.7 + Math.floor(elapsed)) % 6);
      let gx = ag.layout.seatX;
      let gy = ag.layout.seatY;
      ag.collabPartnerId = null;

      if (act === 'typing') {
        ag.bubbleText = 'TYPING...';
        ag.bubbleKind = 'speech';
        ag.activityDetail = `Typing updates at ${ag.layout.agentName} terminal`;
        ag.collabPartnerId = idx === 0 ? 'preventive-maint' : null;
      } else if (act === 'running_tests') {
        ag.bubbleText = 'RUNNING TESTS';
        ag.bubbleKind = 'speech';
        ag.activityDetail = `Validating ${ag.layout.agentName} audit checks`;
        ag.collabPartnerId = 'assets-fleet';
      } else if (act === 'checking_core') {
        gx = ag.layout.syncX;
        gy = ag.layout.syncY;
        ag.bubbleText = 'CHECKING CORE';
        ag.bubbleKind = 'speech';
        ag.activityDetail = 'Inspecting Sync Core memory terminal';
      } else if (act === 'thinking') {
        ag.bubbleText = '?';
        ag.bubbleKind = 'thought';
        ag.activityDetail = `Reviewing ${ag.layout.agentName} delta queue`;
      } else if (act === 'writing_board') {
        gx = 194 + (idx % 3) * 18;
        gy = 48;
        ag.bubbleText = 'UPDATING BOARD';
        ag.bubbleKind = 'speech';
        ag.activityDetail = 'Updating HQ Operations Whiteboard';
      } else if (act === 'coffee_break') {
        gx = idx % 2 === 0 ? 416 : 422;
        gy = idx % 2 === 0 ? 64 : 186;
        ag.bubbleText = 'COFFEE BREAK';
        ag.bubbleKind = 'thought';
        ag.activityDetail = 'Quick break in Ops Lounge';
      } else {
        gx = ag.layout.standupX;
        gy = ag.layout.standupY;
        ag.bubbleText = 'HUDDLE';
        ag.bubbleKind = 'speech';
        ag.activityDetail = 'Syncing at Stand-Up table';
      }

      ag.waypoints = buildPixelPath(ag.x, ag.y, gx, gy);
      ag.waypointIdx = 0;
    };

    const hitBoxes: HitBox[] = [];
    let currentHoveredId: string | null = null;
    let isDragging = false;
    let dragMoved = false;
    let dragLastX = 0;
    let dragLastY = 0;
    let currentViewScale = 1;

    const resizeCanvas = () => {
      const rect = container.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(Math.floor(rect.width), 320);
      const h = Math.max(Math.floor(rect.height), 260);
      if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
        canvas.width = Math.floor(w * dpr);
        canvas.height = Math.floor(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resizeCanvas();
    const ro = new ResizeObserver(resizeCanvas);
    ro.observe(container);

    const handlePointerDown = (e: PointerEvent) => {
      isDragging = true;
      dragMoved = false;
      dragLastX = e.clientX;
      dragLastY = e.clientY;
    };

    const handlePointerMove = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;

      if (isDragging) {
        const dx = e.clientX - dragLastX;
        const dy = e.clientY - dragLastY;
        if (Math.abs(dx) > 3 || Math.abs(dy) > 3) dragMoved = true;
        dragLastX = e.clientX;
        dragLastY = e.clientY;
        if (dragMoved && currentViewScale > 0) {
          cameraRef.current.goalCenterX = Math.max(
            60,
            Math.min(SCENE_W - 60, cameraRef.current.goalCenterX - dx / currentViewScale)
          );
          cameraRef.current.goalCenterY = Math.max(
            40,
            Math.min(SCENE_H - 40, cameraRef.current.goalCenterY - dy / currentViewScale)
          );
          cameraRef.current.centerX = cameraRef.current.goalCenterX;
          cameraRef.current.centerY = cameraRef.current.goalCenterY;
        }
        return;
      }

      let found: HitBox | null = null;
      for (let i = hitBoxes.length - 1; i >= 0; i--) {
        const hb = hitBoxes[i];
        if (px >= hb.sx && px <= hb.sx + hb.sw && py >= hb.sy && py <= hb.sy + hb.sh) {
          found = hb;
          break;
        }
      }
      canvas.style.cursor = found ? 'pointer' : 'grab';
      if (found?.id !== currentHoveredId) {
        currentHoveredId = found?.id || null;
        setHoveredTarget(
          found
            ? {
                id: found.id,
                label: found.label,
                detail: found.detail,
                statusText: found.statusText,
                statusColor: found.statusColor,
              }
            : null
        );
      }
    };

    const handlePointerUp = (e: PointerEvent) => {
      if (!isDragging) return;
      isDragging = false;
      if (dragMoved) return;

      const rect = canvas.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;
      for (let i = hitBoxes.length - 1; i >= 0; i--) {
        const hb = hitBoxes[i];
        if (px >= hb.sx && px <= hb.sx + hb.sw && py >= hb.sy && py <= hb.sy + hb.sh) {
          if (hb.kind === 'agent') {
            setFocusedId(hb.id);
            liveRef.current.onSelectStation(hb.id);
          } else if (hb.kind === 'synccore') {
            handleSelectPreset(CAMERA_PRESETS[4]);
            liveRef.current.onTriggerSync?.();
          } else if (hb.kind === 'standup') {
            handleToggleStandup();
          } else if (hb.kind === 'lounge') {
            handleSelectPreset(CAMERA_PRESETS[3]);
          }
          break;
        }
      }
    };

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.12 : 0.9;
      const nextZoom = Math.max(0.85, Math.min(2.8, cameraRef.current.goalZoom * factor));
      cameraRef.current.goalZoom = nextZoom;
    };

    canvas.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    canvas.addEventListener('wheel', handleWheel, { passive: false });

    let disposed = false;
    let rafId = 0;
    let prevNow = performance.now();
    let lastUiSync = 0;

    // Scratch pixel-world canvas that holds dynamic pixel entities before blitting
    const worldBuf = document.createElement('canvas');
    worldBuf.width = SCENE_W;
    worldBuf.height = SCENE_H;
    const wCtx = worldBuf.getContext('2d');

    const renderFrame = (now: number) => {
      if (disposed) return;
      const dt = Math.min((now - prevNow) / 1000, 0.1);
      prevNow = now;
      const elapsed = reducedMotion ? 0 : now * 0.001;
      const live = liveRef.current;

      // Smooth camera interpolation
      const cam = cameraRef.current;
      const lerp = reducedMotion ? 1 : Math.min(1, dt * 8);
      cam.centerX += (cam.goalCenterX - cam.centerX) * lerp;
      cam.centerY += (cam.goalCenterY - cam.centerY) * lerp;
      cam.zoom += (cam.goalZoom - cam.zoom) * lerp;

      // Update agent autonomous state & movement
      const agentMoveState: boolean[] = [];
      for (let i = 0; i < agents.length; i++) {
        const ag = agents[i];
        const snap = live.snapshotMap.get(ag.layout.stationId);
        const status: StationLiveStatus = snap?.status || 'Idle';
        const forcedMode = live.deltaSyncing
          ? 'sync'
          : live.standupMode
            ? 'standup'
            : '';

        if (forcedMode !== ag.lastForcedMode) {
          ag.lastForcedMode = forcedMode;
          if (forcedMode === 'sync') {
            ag.activity = 'checking_core';
            ag.bubbleText = 'CHECKING CORE';
            ag.bubbleKind = 'speech';
            ag.activityDetail = 'Syncing live deltas with Sync Core';
            ag.waypoints = buildPixelPath(ag.x, ag.y, ag.layout.syncX, ag.layout.syncY);
            ag.waypointIdx = 0;
          } else if (forcedMode === 'standup') {
            ag.activity = 'visit_standup';
            ag.bubbleText = status === 'Needs Triage' ? 'ALERT!' : 'STAND-UP';
            ag.bubbleKind = 'speech';
            ag.activityDetail = 'Reporting station telemetry in Stand-Up huddle';
            ag.waypoints = buildPixelPath(ag.x, ag.y, ag.layout.standupX, ag.layout.standupY);
            ag.waypointIdx = 0;
          } else {
            const nextAct = ACTIVITY_POOL[(i + Math.floor(elapsed / 5)) % ACTIVITY_POOL.length];
            assignActivity(ag, nextAct, elapsed, i);
          }
        } else if (!forcedMode && !reducedMotion && elapsed >= ag.nextSwitchAt) {
          const idxOffset = Math.floor((elapsed + i * 3) / 7);
          const nextAct =
            status === 'Needs Triage'
              ? idxOffset % 2 === 0
                ? 'checking_core'
                : 'running_tests'
              : ACTIVITY_POOL[(i + idxOffset) % ACTIVITY_POOL.length];
          assignActivity(ag, nextAct, elapsed, i);
        }

        // Move toward waypoint
        let isMoving = false;
        if (ag.waypointIdx < ag.waypoints.length) {
          const [tx, ty] = ag.waypoints[ag.waypointIdx];
          const dx = tx - ag.x;
          const dy = ty - ag.y;
          const dist = Math.hypot(dx, dy);
          if (dist < 1.2) {
            ag.x = tx;
            ag.y = ty;
            ag.waypointIdx += 1;
          } else {
            isMoving = true;
            const speed = 44; // logical pixels / sec
            const step = Math.min(dist, speed * dt);
            ag.x += (dx / dist) * step;
            ag.y += (dy / dist) * step;
            if (Math.abs(dx) > Math.abs(dy)) {
              ag.facing = dx < 0 ? 'left' : 'right';
            } else {
              ag.facing = dy < 0 ? 'up' : 'down';
            }
          }
        } else {
          ag.facing = ag.activity === 'writing_board' ? 'up' : 'down';
        }
        agentMoveState[i] = isMoving;
      }

      // Sync activity readout to React banner at ~1.5Hz
      if (now - lastUiSync > 700) {
        lastUiSync = now;
        const nextMap: Record<string, string> = {};
        for (const a of agents) nextMap[a.layout.stationId] = a.activityDetail;
        setAgentActivities(nextMap);
      }

      // 1. Draw logical pixel scene onto worldBuf (480x280 crisp pixels)
      if (wCtx) {
        wCtx.imageSmoothingEnabled = false;
        wCtx.clearRect(0, 0, SCENE_W, SCENE_H);
        wCtx.drawImage(offscreen, 0, 0);

        // Draw animated Server Room & Sync Core
        drawServerRoomAndSyncCore(
          wCtx,
          elapsed,
          live.deltaSyncing,
          live.selectedStationId === 'synccore' || currentHoveredId === 'synccore'
        );

        // Y-sort agents for clean RPG depth overlap
        const sortedAgents = [...agents].sort((a, b) => a.y - b.y);
        for (const ag of sortedAgents) {
          const idx = agents.indexOf(ag);
          const snap = live.snapshotMap.get(ag.layout.stationId);
          const status: StationLiveStatus = snap?.status || 'Idle';
          const isSel =
            live.selectedStationId === ag.layout.stationId ||
            currentHoveredId === ag.layout.stationId;
          drawPixelCharacter(
            wCtx,
            ag,
            status,
            isSel,
            elapsed,
            agentMoveState[idx]
          );
        }
      }

      // 2. Blit crisp pixel-art world onto display canvas with zoom/pan
      const viewW = container.clientWidth;
      const viewH = container.clientHeight;
      ctx.fillStyle = '#0f1623';
      ctx.fillRect(0, 0, viewW, viewH);

      const baseFitScale = Math.min(viewW / SCENE_W, viewH / SCENE_H);
      const scale = Math.max(1, baseFitScale * cam.zoom);
      currentViewScale = scale;

      const drawW = SCENE_W * scale;
      const drawH = SCENE_H * scale;
      const offsetX = Math.round(viewW / 2 - cam.centerX * scale);
      const offsetY = Math.round(viewH / 2 - cam.centerY * scale);

      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(worldBuf, offsetX, offsetY, drawW, drawH);

      const toScreenX = (wx: number) => offsetX + wx * scale;
      const toScreenY = (wy: number) => offsetY + wy * scale;

      // 3. Draw animated pixel arrows between active agents, collaborators & Sync Core
      const byId = new Map<string, AgentSimState>();
      for (const ag of agents) byId.set(ag.layout.stationId, ag);

      for (const ag of agents) {
        const snap = live.snapshotMap.get(ag.layout.stationId);
        const status: StationLiveStatus = snap?.status || 'Idle';
        const connectsToCore =
          live.deltaSyncing ||
          ag.activity === 'checking_core' ||
          status === 'Needs Triage' ||
          status === 'New Deltas';

        if (connectsToCore) {
          const arrowColor =
            status === 'Needs Triage'
              ? '#fb7185'
              : live.deltaSyncing
                ? '#fb923c'
                : '#38bdf8';
          drawAnimatedPixelArrow(
            ctx,
            ag.x,
            ag.y - 6,
            SYNC_CORE_POS.x + 12,
            SYNC_CORE_POS.y - 4,
            arrowColor,
            elapsed,
            toScreenX,
            toScreenY,
            scale
          );
        }

        if (ag.collabPartnerId) {
          const partner = byId.get(ag.collabPartnerId);
          if (partner) {
            drawAnimatedPixelArrow(
              ctx,
              ag.x,
              ag.y - 8,
              partner.x,
              partner.y - 8,
              '#4ade80',
              elapsed,
              toScreenX,
              toScreenY,
              scale
            );
          }
        }
      }

      // 4. Rebuild hitBoxes & draw crisp pixel nameplates + speech/thought bubbles
      hitBoxes.length = 0;

      // Sync Core Nameplate & HitBox
      const scSx = toScreenX(SYNC_CORE_POS.x);
      const scSy = toScreenY(SYNC_CORE_POS.y - 24);
      const syncSelected =
        live.selectedStationId === 'synccore' || currentHoveredId === 'synccore';
      drawPixelNameplate(
        ctx,
        scSx,
        scSy - 18,
        'SYNC CORE',
        live.deltaSyncing ? '#fb923c' : '#38bdf8',
        syncSelected
      );
      if (live.deltaSyncing) {
        drawPixelSpeechBubble(
          ctx,
          scSx,
          scSy - 36,
          'SYNCING...',
          'speech',
          '#fb923c'
        );
      }
      hitBoxes.push({
        id: 'synccore',
        kind: 'synccore',
        label: 'Sync Core · Memory Terminal',
        detail: live.deltaSyncing
          ? 'Polling live CMMS changes right now...'
          : `Click to run live Delta Check · Last sync ${formatCompactTime(live.monitorState?.lastCheckedAt)}`,
        statusText: live.deltaSyncing ? 'Syncing' : 'Ready',
        statusColor: live.deltaSyncing ? '#fb923c' : '#38bdf8',
        sx: toScreenX(SYNC_CORE_POS.x - SYNC_CORE_POS.w / 2 - 4),
        sy: toScreenY(SYNC_CORE_POS.y - SYNC_CORE_POS.h / 2 - 4),
        sw: (SYNC_CORE_POS.w + 8) * scale,
        sh: (SYNC_CORE_POS.h + 8) * scale,
      });

      // Stand-Up & Lounge quick hit zones
      hitBoxes.push({
        id: 'standup-zone',
        kind: 'standup',
        label: 'Stand-Up Table',
        detail: live.standupMode
          ? 'Click to return agents to their desks'
          : 'Click to call all IT agents into Stand-Up Mode',
        statusText: live.standupMode ? 'Active' : 'Ready',
        statusColor: '#4ade80',
        sx: toScreenX(STANDUP_TABLE_POS.x - 26),
        sy: toScreenY(STANDUP_TABLE_POS.y - 18),
        sw: 52 * scale,
        sh: 36 * scale,
      });

      hitBoxes.push({
        id: 'lounge-zone',
        kind: 'lounge',
        label: 'Ops Lounge',
        detail: 'Break sofas & kitchenette · Click to zoom here',
        statusText: 'Open',
        statusColor: '#38bdf8',
        sx: toScreenX(LOUNGE_CENTER_POS.x - 26),
        sy: toScreenY(LOUNGE_CENTER_POS.y - 26),
        sw: 52 * scale,
        sh: 52 * scale,
      });

      // Agent nameplates, bubbles & hitBoxes
      for (const ag of agents) {
        const snap = live.snapshotMap.get(ag.layout.stationId);
        const status: StationLiveStatus = snap?.status || 'Idle';
        const pendingCount = snap?.unacknowledgedCount || 0;
        const isSel =
          live.selectedStationId === ag.layout.stationId ||
          currentHoveredId === ag.layout.stationId;

        const ax = toScreenX(ag.x);
        const ay = toScreenY(ag.y - 21);

        drawPixelNameplate(
          ctx,
          ax,
          ay - 17,
          ag.layout.nameplate,
          statusCssColor(status),
          isSel,
          pendingCount
        );

        const activeBubble =
          status === 'Needs Triage'
            ? { text: 'TRIAGE!', kind: 'speech' as const, color: '#fb7185' }
            : { text: ag.bubbleText, kind: ag.bubbleKind, color: ag.layout.accentHex };

        if (activeBubble.text) {
          drawPixelSpeechBubble(
            ctx,
            ax,
            ay - 35,
            activeBubble.text,
            activeBubble.kind,
            activeBubble.color
          );
        }

        hitBoxes.push({
          id: ag.layout.stationId,
          kind: 'agent',
          label: snap?.name || ag.layout.agentName,
          detail: snap?.latestDelta
            ? snap.latestDelta.title
            : ag.activityDetail,
          statusText: pendingCount > 0 ? `${status} (${pendingCount})` : status,
          statusColor: statusCssColor(status),
          sx: toScreenX(ag.x - 14),
          sy: toScreenY(ag.y - 28),
          sw: 28 * scale,
          sh: 34 * scale,
        });
      }

      if (!reducedMotion) {
        rafId = requestAnimationFrame(renderFrame);
      }
    };

    rafId = requestAnimationFrame(renderFrame);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      ro.disconnect();
      canvas.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      canvas.removeEventListener('wheel', handleWheel);
    };
  }, []);

  const containerClass = isFullscreen
    ? 'fixed inset-0 z-50 bg-[#0f1623] flex flex-col'
    : compact
      ? 'relative h-[430px] rounded-xl overflow-hidden border border-slate-800 bg-[#0f1623] flex flex-col'
      : 'relative h-[530px] rounded-xl overflow-hidden border border-slate-800 bg-[#0f1623] flex flex-col';

  return (
    <div className={containerClass}>
      {/* Top HQ Header & Agent Roster Bar */}
      <div className="shrink-0 border-b border-slate-800 bg-[#111827] px-3 py-2 space-y-2 z-10">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-[10px] font-mono text-slate-400">
            WATERMARK:{' '}
            <span className="text-slate-200 tabular-nums">
              {monitorState?.lastCheckedAt
                ? formatCompactTime(monitorState.lastCheckedAt)
                : 'Awaiting sync'}
            </span>
          </div>

          <div className="text-center font-mono text-[11px] sm:text-xs font-bold tracking-[0.22em] text-amber-300/95 uppercase">
            TRISTELLAR HEADQUARTERS
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleToggleStandup}
              className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[10px] font-semibold tracking-wider uppercase transition-colors ${
                standupMode
                  ? 'border-emerald-500 bg-emerald-950/80 text-emerald-200'
                  : 'border-emerald-700/70 bg-emerald-950/50 text-emerald-300 hover:bg-emerald-900/60'
              }`}
            >
              <Users className="w-3 h-3" />
              <span>{standupMode ? 'Stand-Up Active' : 'Stand-Up Mode'}</span>
            </button>
            <button
              type="button"
              onClick={() => setIsFullscreen((prev) => !prev)}
              className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-[10px] font-medium text-slate-200 hover:bg-slate-800"
              title={isFullscreen ? 'Exit Fullscreen' : 'Expand Pixel Office View'}
            >
              {isFullscreen ? (
                <Minimize2 className="w-3 h-3" />
              ) : (
                <Maximize2 className="w-3 h-3" />
              )}
            </button>
          </div>
        </div>

        {/* Agent Roster Strip */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
          {STATION_PIXEL_LAYOUTS.map((layout) => {
            const snap = snapshotMap.get(layout.stationId);
            const status: StationLiveStatus = snap?.status || 'Idle';
            const pendingCount = snap?.unacknowledgedCount || 0;
            const isSelected = focusedId === layout.stationId;
            return (
              <button
                key={layout.stationId}
                type="button"
                onClick={() => {
                  setFocusedId(layout.stationId);
                  onSelectStation(layout.stationId);
                }}
                className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                  isSelected
                    ? 'border-sky-400 bg-slate-800 text-white'
                    : 'border-slate-800 bg-slate-900/90 text-slate-300 hover:border-slate-700 hover:text-white'
                }`}
              >
                <span
                  className="w-2 h-2 shrink-0"
                  style={{ backgroundColor: statusCssColor(status) }}
                  aria-hidden="true"
                />
                <span>{layout.agentName}</span>
                {pendingCount > 0 && (
                  <span className="font-mono text-[10px] text-amber-300 tabular-nums">
                    {pendingCount}
                  </span>
                )}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => handleSelectPreset(CAMERA_PRESETS[4])}
            className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
              focusedId === 'synccore'
                ? 'border-sky-400 bg-slate-800 text-white'
                : 'border-slate-800 bg-slate-900/90 text-slate-300 hover:border-slate-700 hover:text-white'
            }`}
          >
            <span
              className="w-2 h-2 shrink-0"
              style={{ backgroundColor: deltaSyncing ? '#fb923c' : '#38bdf8' }}
              aria-hidden="true"
            />
            <span>Sync Core</span>
          </button>
        </div>
      </div>

      {/* 2D Top-Down 16-Bit RPG Pixel-Art Canvas */}
      <div ref={containerRef} className="relative flex-1 min-h-0 select-none">
        <canvas
          ref={canvasRef}
          className="block w-full h-full"
          style={{ imageRendering: 'pixelated' }}
          aria-label="Interactive 2D 16-bit Pixel-Art IT Operations Office"
        />

        {/* Floating Live Status / Triage Card */}
        {activeFeedBanner && !hudCollapsed && (
          <div className="pointer-events-auto absolute bottom-[62px] left-1/2 -translate-x-1/2 max-w-[92%] sm:max-w-[500px] rounded-xl border border-slate-700/90 bg-[#0b1120]/95 px-3.5 py-2 text-xs text-slate-200 shadow-xl">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span
                    className="w-2 h-2 shrink-0"
                    style={{ backgroundColor: activeFeedBanner.statusColor }}
                    aria-hidden="true"
                  />
                  <span className="font-semibold text-white truncate">
                    {activeFeedBanner.label}
                  </span>
                  <span
                    className="font-mono text-[10px] font-semibold shrink-0"
                    style={{ color: activeFeedBanner.statusColor }}
                  >
                    {activeFeedBanner.statusText}
                  </span>
                </div>
                <p className="text-[11px] text-slate-400 truncate mt-0.5">
                  {activeFeedBanner.detail}
                </p>
              </div>
              {MONITOR_STATIONS.some((s) => s.id === activeFeedBanner.id) && (
                <button
                  type="button"
                  onClick={() => onSelectStation(activeFeedBanner.id)}
                  className="inline-flex items-center gap-1 rounded-md bg-orange-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-orange-500 shrink-0"
                >
                  <span>Triage</span>
                  <ArrowRight className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>
        )}

        {/* Collapsible Unified Bottom Camera & Room Switcher Bar */}
        <div
          className={`absolute bottom-2.5 left-1/2 -translate-x-1/2 w-max max-w-[94%] transition-transform duration-200 ${
            hudCollapsed ? 'translate-y-[calc(100%-24px)]' : 'translate-y-0'
          }`}
        >
          <div className="flex justify-center">
            <button
              type="button"
              onClick={() => setHudCollapsed((prev) => !prev)}
              className="inline-flex items-center gap-1 rounded-t-md border border-b-0 border-slate-700/90 bg-[#0b1120]/95 px-3 py-0.5 text-[10px] font-medium text-slate-300 hover:text-white"
            >
              {hudCollapsed ? (
                <>
                  <ChevronUp className="w-3 h-3" />
                  <span>Show Controls</span>
                </>
              ) : (
                <>
                  <ChevronDown className="w-3 h-3" />
                  <span>Hide Controls</span>
                </>
              )}
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-1.5 rounded-xl border border-slate-700/90 bg-[#0b1120]/95 px-2.5 py-1.5 text-[11px] text-slate-300 shadow-xl">
            <div className="flex flex-wrap items-center gap-1 pr-2 border-r border-slate-800">
              <Compass className="w-3.5 h-3.5 text-slate-400 mr-0.5 hidden sm:inline" />
              {CAMERA_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => handleSelectPreset(preset)}
                  className={`px-2 py-0.5 rounded-md font-medium transition-colors whitespace-nowrap ${
                    activePreset === preset.id
                      ? 'bg-orange-500 text-white'
                      : 'bg-slate-900 text-slate-300 hover:bg-slate-800 hover:text-white'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
              <button
                type="button"
                onClick={() => handleSelectPreset(CAMERA_PRESETS[0])}
                className="p-1 rounded-md bg-slate-900 text-slate-400 hover:bg-slate-800 hover:text-white"
                title="Reset Camera"
              >
                <RotateCcw className="w-3 h-3" />
              </button>
            </div>

            {onTriggerSync && (
              <button
                type="button"
                onClick={onTriggerSync}
                disabled={deltaSyncing}
                className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-900 px-2 py-0.5 font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
              >
                <RefreshCw
                  className={`w-3 h-3 ${deltaSyncing ? 'animate-spin text-sky-400' : ''}`}
                />
                <span>{deltaSyncing ? 'Syncing...' : 'Sync Now'}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
