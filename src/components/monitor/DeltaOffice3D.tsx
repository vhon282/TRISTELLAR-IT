import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Compass,
  Maximize2,
  Minimize2,
  RefreshCw,
  RotateCcw,
  Sparkles,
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
  researching?: boolean;
  newResearchCount?: number;
  onSelectStation: (stationId: string) => void;
  onTriggerSync?: () => void;
  onOpenResearch?: () => void;
}

interface Station3DLayout {
  stationId: string;
  agentName: string;
  shortLabel: string;
  deskPos: [number, number, number];
  deskRotY: number;
  seatOffset: [number, number, number];
  alertOffset: [number, number, number];
  standupSpot: [number, number, number];
  syncSpot: [number, number, number];
  shirtColor: number;
  accentHex: string;
  hairColor: number;
  skinColor: number;
}

type CameraPresetId = 'isometric' | 'standup' | 'server' | 'ai-desk' | 'lounge';

interface CameraPreset {
  id: CameraPresetId;
  label: string;
  position: [number, number, number];
  target: [number, number, number];
}

const CAMERA_PRESETS: CameraPreset[] = [
  {
    id: 'isometric',
    label: 'HQ Isometric',
    position: [13.5, 14.5, 17.8],
    target: [0, 0.5, 0.2],
  },
  {
    id: 'standup',
    label: 'Stand-Up',
    position: [-2.2, 6.4, 2.2],
    target: [-6.4, 0.7, -3.5],
  },
  {
    id: 'server',
    label: 'Server Room',
    position: [-2.5, 6.2, 7.6],
    target: [-7.2, 1.0, 2.8],
  },
  {
    id: 'ai-desk',
    label: 'AI Command',
    position: [4.2, 6.2, 2.8],
    target: [2.4, 0.9, -3.2],
  },
  {
    id: 'lounge',
    label: 'Ops Lounge',
    position: [9.5, 6.5, 8.2],
    target: [6.4, 0.6, 3.0],
  },
];

// Office floor dimensions: 20 wide (-10..+10) x 12 deep (-6..+6)
const OFFICE_W = 20;
const OFFICE_D = 12;

const STATION_3D_LAYOUTS: Station3DLayout[] = [
  {
    stationId: 'assets-fleet',
    agentName: 'Assets',
    shortLabel: 'ASSETS',
    deskPos: [-4.6, 0, -1.2],
    deskRotY: 0,
    seatOffset: [0, 0, 0.95],
    alertOffset: [0.95, 0, 0.65],
    standupSpot: [-7.6, 0, -2.0],
    syncSpot: [-5.1, 0, 1.8],
    shirtColor: 0xea580c,
    accentHex: '#fb923c',
    hairColor: 0x292524,
    skinColor: 0xf1c29b,
  },
  {
    stationId: 'preventive-maint',
    agentName: 'PM Ops',
    shortLabel: 'PM OPS',
    deskPos: [-1.4, 0, -1.2],
    deskRotY: 0,
    seatOffset: [0, 0, 0.95],
    alertOffset: [0.95, 0, 0.65],
    standupSpot: [-6.2, 0, -1.8],
    syncSpot: [-4.9, 0, 2.9],
    shirtColor: 0xd97706,
    accentHex: '#fbbf24',
    hairColor: 0x451a03,
    skinColor: 0xe6b087,
  },
  {
    stationId: 'helpdesk-triage',
    agentName: 'Helpdesk',
    shortLabel: 'HELPDESK',
    deskPos: [1.8, 0, -1.2],
    deskRotY: 0,
    seatOffset: [0, 0, 0.95],
    alertOffset: [0.95, 0, 0.65],
    standupSpot: [-4.9, 0, -2.5],
    syncSpot: [-4.6, 0, 4.0],
    shirtColor: 0x0284c7,
    accentHex: '#38bdf8',
    hairColor: 0x1c1917,
    skinColor: 0xf5cba7,
  },
  {
    stationId: 'parts-disposal',
    agentName: 'Parts',
    shortLabel: 'PARTS',
    deskPos: [-2.8, 0, 2.3],
    deskRotY: 0,
    seatOffset: [0, 0, 0.95],
    alertOffset: [0.95, 0, 0.65],
    standupSpot: [-4.9, 0, -4.1],
    syncSpot: [-3.9, 0, 2.1],
    shirtColor: 0x059669,
    accentHex: '#34d399',
    hairColor: 0x78350f,
    skinColor: 0xedc09a,
  },
  {
    stationId: 'wifi-portal',
    agentName: 'Wi-Fi',
    shortLabel: 'WI-FI',
    deskPos: [0.4, 0, 2.3],
    deskRotY: 0,
    seatOffset: [0, 0, 0.95],
    alertOffset: [0.95, 0, 0.65],
    standupSpot: [-6.4, 0, -4.9],
    syncSpot: [-3.8, 0, 3.2],
    shirtColor: 0x7c3aed,
    accentHex: '#a78bfa',
    hairColor: 0x1e293b,
    skinColor: 0xf1c29b,
  },
  {
    stationId: 'comms-handover',
    agentName: 'Comms',
    shortLabel: 'COMMS',
    deskPos: [3.6, 0, 2.3],
    deskRotY: 0,
    seatOffset: [0, 0, 0.95],
    alertOffset: [0.95, 0, 0.65],
    standupSpot: [-8.0, 0, -3.5],
    syncSpot: [-3.9, 0, 4.3],
    shirtColor: 0x0d9488,
    accentHex: '#2dd4bf',
    hairColor: 0x3f2e21,
    skinColor: 0xe5b189,
  },
];

// Reusable math scratch variables outside animation loop (zero GC)
const _vec3A = new THREE.Vector3();
const _vec3B = new THREE.Vector3();
const _pointer = new THREE.Vector2();

function detectSoftwareWebGL(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const probeCanvas = document.createElement('canvas');
    const gl =
      probeCanvas.getContext('webgl2') ||
      probeCanvas.getContext('webgl') ||
      probeCanvas.getContext('experimental-webgl');
    if (!gl) return true;
    const debugInfo = (gl as WebGLRenderingContext).getExtension(
      'WEBGL_debug_renderer_info'
    );
    const rendererStr = debugInfo
      ? String(
          (gl as WebGLRenderingContext).getParameter(
            debugInfo.UNMASKED_RENDERER_WEBGL
          ) || ''
        )
      : String(
          (gl as WebGLRenderingContext).getParameter(
            (gl as WebGLRenderingContext).RENDERER
          ) || ''
        );
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(
      rendererStr
    );
  } catch {
    return false;
  }
}

function createCreamOfficeFloorTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#ece3d0';
    ctx.fillRect(0, 0, 512, 512);

    const tile = 64;
    for (let y = 0; y < 512; y += tile) {
      for (let x = 0; x < 512; x += tile) {
        const checker = ((x / tile + y / tile) & 1) === 0;
        ctx.fillStyle = checker ? '#efe7d6' : '#e8dec9';
        ctx.fillRect(x + 1, y + 1, tile - 2, tile - 2);
      }
    }

    ctx.strokeStyle = 'rgba(180, 168, 145, 0.38)';
    ctx.lineWidth = 1.5;
    for (let i = 0; i <= 512; i += tile) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, 512);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(0, i);
      ctx.lineTo(512, i);
      ctx.stroke();
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(6, 4);
  texture.anisotropy = maxAnisotropy;
  return texture;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(64, 64, 4, 64, 64, 60);
    grad.addColorStop(0, 'rgba(30, 24, 18, 0.38)');
    grad.addColorStop(0.6, 'rgba(30, 24, 18, 0.16)');
    grad.addColorStop(1, 'rgba(30, 24, 18, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function createWallScreenTexture(
  title: string,
  accentHex: string,
  maxAnisotropy: number
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, 256, 128);

    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 4;
    ctx.strokeRect(2, 2, 252, 124);

    ctx.fillStyle = accentHex;
    ctx.fillRect(14, 14, 72, 10);
    ctx.fillStyle = '#e2e8f0';
    ctx.font = 'bold 16px ui-monospace, monospace';
    ctx.fillText(title, 14, 42);

    for (let i = 0; i < 6; i += 1) {
      const h = 22 + ((i * 17) % 40);
      ctx.fillStyle = i % 2 === 0 ? accentHex : '#38bdf8';
      ctx.fillRect(16 + i * 24, 108 - h, 14, h);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function createWhiteboardTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, 256, 128);

    // Subtle dry-erase grid
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
    ctx.lineWidth = 1;
    for (let x = 24; x < 256; x += 24) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, 128);
      ctx.stroke();
    }
    for (let y = 24; y < 128; y += 24) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(256, y);
      ctx.stroke();
    }

    // Header + dry-erase notes & sticky cards
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 13px ui-monospace, monospace';
    ctx.fillText('IT OPS SPRINT & PM NOTES', 14, 22);

    ctx.strokeStyle = '#ea580c';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(14, 30);
    ctx.lineTo(155, 30);
    ctx.stroke();

    // Sticky note cards
    const notes: Array<[number, number, string]> = [
      [16, 42, '#fde68a'],
      [78, 42, '#bae6fd'],
      [140, 42, '#bbf7d0'],
      [16, 82, '#fecdd3'],
    ];
    for (const [nx, ny, col] of notes) {
      ctx.fillStyle = col;
      ctx.fillRect(nx, ny, 52, 32);
      ctx.fillStyle = '#334155';
      ctx.fillRect(nx + 6, ny + 8, 36, 3);
      ctx.fillRect(nx + 6, ny + 16, 28, 3);
      ctx.fillRect(nx + 6, ny + 23, 20, 2);
    }

    // Drawn flowchart lines on right
    ctx.strokeStyle = '#0284c7';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(204, 44, 36, 22);
    ctx.strokeStyle = '#16a34a';
    ctx.beginPath();
    ctx.moveTo(222, 66);
    ctx.lineTo(222, 86);
    ctx.stroke();
    ctx.strokeRect(204, 86, 36, 22);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function drawBadgeCanvas(
  ctx: CanvasRenderingContext2D,
  name: string,
  dotColor: string,
  badgeCount: number,
  isSelected: boolean,
  activityShort = ''
) {
  const w = ctx.canvas.width;
  const h = ctx.canvas.height;
  ctx.clearRect(0, 0, w, h);

  const padX = 10;
  const padY = 8;
  const rw = w - padX * 2;
  const rh = h - padY * 2;
  const r = 11;

  ctx.fillStyle = isSelected ? 'rgba(28, 25, 23, 0.96)' : 'rgba(17, 17, 19, 0.92)';
  ctx.beginPath();
  ctx.moveTo(padX + r, padY);
  ctx.lineTo(padX + rw - r, padY);
  ctx.quadraticCurveTo(padX + rw, padY, padX + rw, padY + r);
  ctx.lineTo(padX + rw, padY + rh - r);
  ctx.quadraticCurveTo(padX + rw, padY + rh, padX + rw - r, padY + rh);
  ctx.lineTo(padX + r, padY + rh);
  ctx.quadraticCurveTo(padX, padY + rh, padX, padY + rh - r);
  ctx.lineTo(padX, padY + r);
  ctx.quadraticCurveTo(padX, padY, padX + r, padY);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = isSelected ? '#f97316' : 'rgba(255, 255, 255, 0.16)';
  ctx.lineWidth = isSelected ? 3 : 2;
  ctx.stroke();

  const topLineY = activityShort ? padY + 24 : h / 2 + 1;

  // Left status indicator square
  ctx.fillStyle = dotColor;
  ctx.fillRect(padX + 14, topLineY - 8, 14, 14);

  // Station / Agent name
  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 23px Inter, system-ui, -apple-system, sans-serif';
  ctx.textBaseline = 'middle';
  const label = badgeCount > 0 ? `${name} (${badgeCount})` : name;
  ctx.fillText(label, padX + 36, topLineY);

  if (activityShort) {
    ctx.fillStyle = '#cbd5e1';
    ctx.font = '600 15px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText(activityShort, padX + 36, padY + 50);
  }
}

function createNameplateSprite(
  name: string,
  dotColor: string,
  maxAnisotropy: number,
  initialActivity = ''
): {
  sprite: THREE.Sprite;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D | null;
  texture: THREE.CanvasTexture;
} {
  const canvas = document.createElement('canvas');
  canvas.width = 272;
  canvas.height = 84;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    drawBadgeCanvas(ctx, name, dotColor, 0, false, initialActivity);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = maxAnisotropy;

  const mat = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(1.76, 0.54, 1);
  sprite.renderOrder = 10;
  return { sprite, canvas, ctx, texture };
}

function statusHexColor(status: StationLiveStatus): number {
  if (status === 'Needs Triage') return 0xf43f5e;
  if (status === 'New Deltas') return 0xf97316;
  return 0x10b981;
}

function statusCssColor(status: StationLiveStatus): string {
  if (status === 'Needs Triage') return '#f43f5e';
  if (status === 'New Deltas') return '#fb923c';
  return '#10b981';
}

function formatCompactTime(iso: string | null | undefined): string {
  if (!iso) return 'Pending';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

type AgentActivityKind =
  | 'typing'
  | 'writing_notes'
  | 'writing_board'
  | 'inspect_server'
  | 'coffee_break'
  | 'visit_ai_lab'
  | 'visit_standup';

interface ArticulatedAgentRig {
  group: THREE.Group;
  leftLegPivot: THREE.Group;
  rightLegPivot: THREE.Group;
  leftArmPivot: THREE.Group;
  rightArmPivot: THREE.Group;
  headPivot: THREE.Group;
  notepadProp: THREE.Group;
  penProp: THREE.Mesh;
  coffeeCupProp: THREE.Group;
  tabletProp: THREE.Group;
}

interface StationSceneRig {
  stationId: string;
  layout: Station3DLayout;
  rig: ArticulatedAgentRig;
  screenMat: THREE.MeshStandardMaterial;
  badgeCtx: CanvasRenderingContext2D | null;
  badgeTex: THREE.CanvasTexture;
  lastBadgeKey: string;
  currentPos: THREE.Vector3;
  waypoints: Array<[number, number]>;
  waypointIdx: number;
  faceTarget: [number, number];
  activity: AgentActivityKind;
  activityShort: string;
  activityDetail: string;
  nextSwitchAt: number;
  lastForcedMode: string;
}

interface ResearcherSceneRig {
  rig: ArticulatedAgentRig;
  badgeCtx: CanvasRenderingContext2D | null;
  badgeTex: THREE.CanvasTexture;
  lastBadgeKey: string;
  currentPos: THREE.Vector3;
  waypoints: Array<[number, number]>;
  waypointIdx: number;
  faceTarget: [number, number];
  activity: 'research_desk' | 'bookshelf' | 'writing_board' | 'inspect_server' | 'coffee_break';
  activityShort: string;
  activityDetail: string;
  nextSwitchAt: number;
}

function isInsideServerRoom(x: number, z: number): boolean {
  return x < -5.2 && z > 0.7;
}

function buildOfficePath(
  fromX: number,
  fromZ: number,
  toX: number,
  toZ: number
): Array<[number, number]> {
  const path: Array<[number, number]> = [];
  const startInServer = isInsideServerRoom(fromX, fromZ);
  const endInServer = isInsideServerRoom(toX, toZ);

  let curX = fromX;
  let curZ = fromZ;

  // Exit server room cleanly through doorway at (-4.65, 3.25)
  if (startInServer && !endInServer) {
    path.push([-4.65, 3.25]);
    curX = -4.65;
    curZ = 3.25;
  }

  // Step around bottom-row desks if starting behind one (z > 2.45 and inside desk block x in [-3.9, 4.6])
  if (curZ > 2.45 && curX > -3.9 && curX < 4.6 && toZ < 2.2) {
    const laneX = curX < -1.2 ? -1.2 : curX < 2.0 ? 2.0 : 5.15;
    path.push([laneX, curZ]);
    path.push([laneX, 0.65]);
    curX = laneX;
    curZ = 0.65;
  }

  // Step around top-row desks if heading behind them toward back wall (z < -2.1)
  const needsCrossRow =
    (curZ > 1.0 && toZ < 0.2) ||
    (curZ < 0.2 && toZ > 1.0) ||
    Math.abs(toX - curX) > 2.6;

  if (needsCrossRow && !endInServer) {
    const midZ = curZ < -1.9 && toZ < -1.9 ? -2.35 : 0.65;
    if (Math.abs(curZ - midZ) > 0.35) {
      // If coming from back wall (z < -1.9) to central corridor, step cleanly through gap x=-3.0, +0.2, or +5.15
      if (curZ < -1.8 && midZ > -1.0) {
        const gapX = curX < -1.6 ? -3.0 : curX < 1.8 ? 0.2 : 5.15;
        path.push([gapX, -1.9]);
        path.push([gapX, midZ]);
        curX = gapX;
        curZ = midZ;
      } else {
        path.push([curX, midZ]);
        curZ = midZ;
      }
    }

    // Move along corridor to destination lane
    if (toZ < -1.8) {
      const gapX = toX < -1.6 ? -3.0 : toX < 1.8 ? 0.2 : 5.15;
      path.push([gapX, midZ]);
      path.push([gapX, -2.35]);
    } else if (toZ > 2.45 && toX > -3.9 && toX < 4.6) {
      const laneX = toX < -1.2 ? -1.2 : toX < 2.0 ? 2.0 : 5.15;
      path.push([laneX, midZ]);
      path.push([laneX, toZ]);
    } else {
      path.push([toX, midZ]);
    }
  } else if (endInServer && !startInServer) {
    if (curZ < 1.2) {
      path.push([Math.max(-4.65, curX), 0.65]);
      path.push([-4.65, 0.65]);
    }
    path.push([-4.65, 3.25]);
  }

  path.push([toX, toZ]);
  return path;
}

export const DeltaOffice3D: React.FC<DeltaOffice3DProps> = ({
  deltas,
  monitorState,
  selectedStationId = null,
  deltaSyncing = false,
  compact = false,
  researching = false,
  newResearchCount = 0,
  onSelectStation,
  onTriggerSync,
  onOpenResearch,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);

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
        label: 'IT STAND-UP HUDDLE',
        detail: topAlert?.latestDelta
          ? `${topAlert.name}: ${topAlert.latestDelta.title} (${topAlert.unacknowledgedCount} pending)`
          : `${snapshots.length} IT agents reporting all stations operational · Watermark ${formatCompactTime(monitorState?.lastCheckedAt)}`,
        statusText:
          alertStations.length > 0
            ? `${alertStations.length} Station(s) Flagged`
            : 'All Clear',
        statusColor: alertStations.length > 0 ? '#fb923c' : '#6ee7b7',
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
    const urgent = snapshots.find((s) => s.unacknowledgedCount > 0);
    if (urgent?.latestDelta) {
      return {
        id: urgent.id,
        label: `${urgent.name} · Latest Alert`,
        detail: urgent.latestDelta.title,
        statusText: `${urgent.unacknowledgedCount} Pending`,
        statusColor: statusCssColor(urgent.status),
      };
    }
    const firstActiveId = Object.keys(agentActivities)[0];
    if (firstActiveId) {
      const activeSnap = snapshotMap.get(firstActiveId);
      if (activeSnap) {
        return {
          id: activeSnap.id,
          label: `${activeSnap.name} · Live Activity`,
          detail: agentActivities[firstActiveId],
          statusText: activeSnap.status,
          statusColor: statusCssColor(activeSnap.status),
        };
      }
    }
    return null;
  }, [hoveredTarget, standupMode, snapshots, focusedId, snapshotMap, monitorState, agentActivities]);

  const liveStateRef = useRef({
    snapshotMap,
    selectedStationId: focusedId,
    deltaSyncing,
    standupMode,
    researching,
    newResearchCount,
    monitorState,
    onSelectStation,
    onTriggerSync,
    onOpenResearch,
  });

  liveStateRef.current = {
    snapshotMap,
    selectedStationId: focusedId,
    deltaSyncing,
    standupMode,
    researching,
    newResearchCount,
    monitorState,
    onSelectStation,
    onTriggerSync,
    onOpenResearch,
  };

  const cameraGoalRef = useRef<{
    active: boolean;
    position: THREE.Vector3;
    target: THREE.Vector3;
  }>({
    active: false,
    position: new THREE.Vector3(...CAMERA_PRESETS[0].position),
    target: new THREE.Vector3(...CAMERA_PRESETS[0].target),
  });

  const handleSelectPreset = (preset: CameraPreset) => {
    setActivePreset(preset.id);
    cameraGoalRef.current.position.set(...preset.position);
    cameraGoalRef.current.target.set(...preset.target);
    cameraGoalRef.current.active = true;
  };

  const handleToggleStandup = () => {
    setStandupMode((prev) => {
      const next = !prev;
      if (next) {
        handleSelectPreset(CAMERA_PRESETS[1]);
      } else {
        handleSelectPreset(CAMERA_PRESETS[0]);
      }
      return next;
    });
  };

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    const initialWidth = Math.max(container.clientWidth, 320);
    const initialHeight = Math.max(container.clientHeight, 320);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(
      isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2)
    );
    renderer.setSize(initialWidth, initialHeight);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.outline = 'none';

    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const maxAnisotropy = Math.min(
      renderer.capabilities.getMaxAnisotropy() || 1,
      8
    );

    // Warm deep charcoal void matching screenshot backdrop
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x14110f);
    scene.fog = new THREE.FogExp2(0x14110f, 0.011);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envRenderTarget = pmremGenerator.fromScene(
      new RoomEnvironment(),
      0.04
    );
    scene.environment = envRenderTarget.texture;
    scene.environmentIntensity = 0.72;
    pmremGenerator.dispose();

    const camera = new THREE.PerspectiveCamera(
      34,
      initialWidth / initialHeight,
      0.2,
      110
    );
    camera.position.set(...CAMERA_PRESETS[0].position);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(...CAMERA_PRESETS[0].target);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.07;
    controls.maxPolarAngle = Math.PI * 0.45;
    controls.minPolarAngle = Math.PI * 0.14;
    controls.minDistance = 7;
    controls.maxDistance = 34;
    controls.update();

    const cancelCameraGoal = () => {
      cameraGoalRef.current.active = false;
    };
    controls.addEventListener('start', cancelCameraGoal);

    // Warm key + cool sky/ground HemisphereLight fill
    const hemiLight = new THREE.HemisphereLight(0xdfeaff, 0x3a2f24, 1.05);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff5e4, 2.25);
    keyLight.position.set(11, 18, 12);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(
      isSoftwareGl ? 512 : 2048,
      isSoftwareGl ? 512 : 2048
    );
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 48;
    keyLight.shadow.camera.left = -15;
    keyLight.shadow.camera.right = 15;
    keyLight.shadow.camera.top = 13;
    keyLight.shadow.camera.bottom = -13;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xffb470, 0.55);
    rimLight.position.set(-14, 10, -10);
    scene.add(rimLight);

    // Procedural Textures
    const floorTex = createCreamOfficeFloorTexture(maxAnisotropy);
    const contactShadowTex = createContactShadowTexture();
    const wallScreenTexA = createWallScreenTexture(
      'DELTA SYNC',
      '#fb923c',
      maxAnisotropy
    );
    const wallScreenTexB = createWallScreenTexture(
      'RUIJIE NET',
      '#38bdf8',
      maxAnisotropy
    );
    const whiteboardTex = createWhiteboardTexture(maxAnisotropy);
    const createdTextures: THREE.Texture[] = [
      floorTex,
      contactShadowTex,
      wallScreenTexA,
      wallScreenTexB,
      whiteboardTex,
    ];

    // Architectural & Furniture Materials (exact bright architectural diorama palette)
    const wallMat = new THREE.MeshStandardMaterial({
      color: 0xc8c6c0,
      roughness: 0.72,
      metalness: 0.04,
    });
    const wallCapMat = new THREE.MeshStandardMaterial({
      color: 0xb0aea8,
      roughness: 0.65,
      metalness: 0.06,
    });
    const floorMat = new THREE.MeshStandardMaterial({
      map: floorTex,
      roughness: 0.75,
      metalness: 0.02,
    });
    const oakWoodMat = new THREE.MeshStandardMaterial({
      color: 0xc99c6b,
      roughness: 0.52,
      metalness: 0.04,
    });
    const walnutWoodMat = new THREE.MeshStandardMaterial({
      color: 0x8b5a3c,
      roughness: 0.56,
      metalness: 0.05,
    });
    const darkMetalMat = new THREE.MeshStandardMaterial({
      color: 0x262930,
      roughness: 0.42,
      metalness: 0.72,
    });
    const steelMat = new THREE.MeshStandardMaterial({
      color: 0x94a3b8,
      roughness: 0.35,
      metalness: 0.78,
    });
    const slateChairMat = new THREE.MeshStandardMaterial({
      color: 0x475569,
      roughness: 0.85,
      metalness: 0.05,
    });
    const sofaBlueMat = new THREE.MeshStandardMaterial({
      color: 0x5c7191,
      roughness: 0.88,
      metalness: 0.03,
    });
    const plantLeafMat = new THREE.MeshStandardMaterial({
      color: 0x4d8b55,
      roughness: 0.78,
      metalness: 0.02,
    });
    const terracottaMat = new THREE.MeshStandardMaterial({
      color: 0xb56947,
      roughness: 0.8,
      metalness: 0.02,
    });
    const hitProxyMat = new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });

    const addContactShadow = (
      parent: THREE.Object3D,
      width: number,
      depth: number,
      x = 0,
      z = 0
    ) => {
      const shadowPlane = new THREE.Mesh(
        new THREE.PlaneGeometry(width, depth),
        new THREE.MeshBasicMaterial({
          map: contactShadowTex,
          transparent: true,
          opacity: 0.65,
          depthWrite: false,
        })
      );
      shadowPlane.rotation.x = -Math.PI * 0.5;
      shadowPlane.position.set(x, 0.015, z);
      parent.add(shadowPlane);
    };

    // =========================================================================
    // ARCHITECTURAL OFFICE FLOOR & CUT-AWAY WALLS (Ground flush y = 0)
    // =========================================================================
    const shellGroup = new THREE.Group();

    const floorSlab = new THREE.Mesh(
      new THREE.BoxGeometry(OFFICE_W + 0.5, 0.4, OFFICE_D + 0.5),
      floorMat
    );
    floorSlab.position.set(0, -0.2, 0);
    floorSlab.receiveShadow = !isSoftwareGl;
    shellGroup.add(floorSlab);

    const wallThick = 0.28;
    const backWallH = 2.05;
    const frontWallH = 0.52;

    // Back wall (z = -6)
    const backWall = new THREE.Mesh(
      new THREE.BoxGeometry(OFFICE_W + wallThick * 2, backWallH, wallThick),
      wallMat
    );
    backWall.position.set(0, backWallH / 2, -OFFICE_D / 2 - wallThick / 2);
    backWall.castShadow = !isSoftwareGl;
    backWall.receiveShadow = !isSoftwareGl;
    shellGroup.add(backWall);

    // Left wall (x = -10)
    const leftWall = new THREE.Mesh(
      new THREE.BoxGeometry(wallThick, backWallH, OFFICE_D + wallThick * 2),
      wallMat
    );
    leftWall.position.set(-OFFICE_W / 2 - wallThick / 2, backWallH / 2, 0);
    leftWall.castShadow = !isSoftwareGl;
    leftWall.receiveShadow = !isSoftwareGl;
    shellGroup.add(leftWall);

    // Right wall (x = +10, partial cut-away toward front)
    const rightWall = new THREE.Mesh(
      new THREE.BoxGeometry(wallThick, backWallH, OFFICE_D + wallThick * 2),
      wallMat
    );
    rightWall.position.set(OFFICE_W / 2 + wallThick / 2, backWallH / 2, 0);
    rightWall.castShadow = !isSoftwareGl;
    rightWall.receiveShadow = !isSoftwareGl;
    shellGroup.add(rightWall);

    // Front low cut-away curb wall (z = +6) so entire interior stays visible
    const frontWall = new THREE.Mesh(
      new THREE.BoxGeometry(OFFICE_W + wallThick * 2, frontWallH, wallThick),
      wallCapMat
    );
    frontWall.position.set(0, frontWallH / 2, OFFICE_D / 2 + wallThick / 2);
    frontWall.receiveShadow = !isSoftwareGl;
    shellGroup.add(frontWall);

    // Wall-mounted Command TVs / Whiteboards along back wall
    const tvFrameA = new THREE.Mesh(
      new THREE.BoxGeometry(2.1, 1.0, 0.08),
      darkMetalMat
    );
    tvFrameA.position.set(-3.2, 1.25, -OFFICE_D / 2 + 0.05);
    shellGroup.add(tvFrameA);
    const tvFaceA = new THREE.Mesh(
      new THREE.PlaneGeometry(1.94, 0.86),
      new THREE.MeshBasicMaterial({ map: wallScreenTexA })
    );
    tvFaceA.position.set(-3.2, 1.25, -OFFICE_D / 2 + 0.1);
    shellGroup.add(tvFaceA);

    const tvFrameB = new THREE.Mesh(
      new THREE.BoxGeometry(2.1, 1.0, 0.08),
      darkMetalMat
    );
    tvFrameB.position.set(3.2, 1.25, -OFFICE_D / 2 + 0.05);
    shellGroup.add(tvFrameB);
    const tvFaceB = new THREE.Mesh(
      new THREE.PlaneGeometry(1.94, 0.86),
      new THREE.MeshBasicMaterial({ map: wallScreenTexB })
    );
    tvFaceB.position.set(3.2, 1.25, -OFFICE_D / 2 + 0.1);
    shellGroup.add(tvFaceB);

    // Center Back-Wall Dry-Erase Whiteboard (for agents walking up & writing notes!)
    const wbFrame = new THREE.Mesh(
      new THREE.BoxGeometry(2.2, 1.06, 0.07),
      steelMat
    );
    wbFrame.position.set(-0.35, 1.26, -OFFICE_D / 2 + 0.05);
    shellGroup.add(wbFrame);
    const wbFace = new THREE.Mesh(
      new THREE.PlaneGeometry(2.06, 0.94),
      new THREE.MeshBasicMaterial({ map: whiteboardTex })
    );
    wbFace.position.set(-0.35, 1.26, -OFFICE_D / 2 + 0.095);
    shellGroup.add(wbFace);
    const wbTray = new THREE.Mesh(
      new THREE.BoxGeometry(1.1, 0.05, 0.1),
      darkMetalMat
    );
    wbTray.position.set(-0.35, 0.72, -OFFICE_D / 2 + 0.1);
    shellGroup.add(wbTray);

    scene.add(shellGroup);

    const pickTargets: THREE.Object3D[] = [];

    // =========================================================================
    // 1. LEFT-FRONT ENCLOSED SERVER ROOM (Central Delta Sync Core, like screenshot!)
    // =========================================================================
    const serverRoomGroup = new THREE.Group();
    serverRoomGroup.position.set(-7.6, 0, 3.3);

    // Dark raised anti-static server room floor mat
    const serverFloor = new THREE.Mesh(
      new THREE.BoxGeometry(4.6, 0.04, 5.1),
      darkMetalMat
    );
    serverFloor.position.set(0, 0.02, 0);
    serverRoomGroup.add(serverFloor);

    // Interior partition walls (top edge & right edge with doorway opening)
    const partTop = new THREE.Mesh(
      new THREE.BoxGeometry(4.6, 1.5, 0.18),
      wallMat
    );
    partTop.position.set(0, 0.75, -2.5);
    partTop.castShadow = !isSoftwareGl;
    serverRoomGroup.add(partTop);

    const partRightBack = new THREE.Mesh(
      new THREE.BoxGeometry(0.18, 1.5, 1.6),
      wallMat
    );
    partRightBack.position.set(2.22, 0.75, -1.7);
    partRightBack.castShadow = !isSoftwareGl;
    serverRoomGroup.add(partRightBack);

    const partRightFront = new THREE.Mesh(
      new THREE.BoxGeometry(0.18, 1.5, 1.8),
      wallMat
    );
    partRightFront.position.set(2.22, 0.75, 1.6);
    partRightFront.castShadow = !isSoftwareGl;
    serverRoomGroup.add(partRightFront);

    // Two tall matte server racks inside server room (matching left corner racks in screenshot)
    const serverLedMaterials: THREE.MeshStandardMaterial[] = [];
    const rackPositions: [number, number][] = [
      [-1.1, -0.8],
      [-1.1, 1.0],
    ];
    for (const [rx, rz] of rackPositions) {
      const rack = new THREE.Mesh(
        new THREE.BoxGeometry(1.15, 2.05, 1.15),
        darkMetalMat
      );
      rack.position.set(rx, 1.04, rz);
      rack.castShadow = !isSoftwareGl;
      serverRoomGroup.add(rack);

      for (let b = 0; b < 4; b += 1) {
        const ledMat = new THREE.MeshStandardMaterial({
          color: 0x38bdf8,
          emissive: 0x0ea5e9,
          emissiveIntensity: 1.2,
          roughness: 0.25,
        });
        serverLedMaterials.push(ledMat);
        const strip = new THREE.Mesh(
          new THREE.BoxGeometry(0.05, 0.07, 0.85),
          ledMat
        );
        strip.position.set(rx + 0.58, 0.45 + b * 0.4, rz);
        serverRoomGroup.add(strip);
      }
    }

    const serverBadge = createNameplateSprite(
      'Sync Core',
      '#38bdf8',
      maxAnisotropy
    );
    serverBadge.sprite.position.set(-0.9, 2.55, 0.1);
    serverRoomGroup.add(serverBadge.sprite);
    createdTextures.push(serverBadge.texture);

    const serverHit = new THREE.Mesh(
      new THREE.BoxGeometry(4.6, 2.4, 5.0),
      hitProxyMat
    );
    serverHit.position.set(0, 1.2, 0);
    serverHit.layers.set(1);
    serverHit.userData = { pickId: 'server-rack' };
    serverRoomGroup.add(serverHit);
    pickTargets.push(serverHit);

    scene.add(serverRoomGroup);

    // =========================================================================
    // 2. BACK-LEFT STAND-UP CONFERENCE TABLE + CHAIRS (Exact screenshot zone!)
    // =========================================================================
    const standupGroup = new THREE.Group();
    standupGroup.position.set(-6.5, 0, -3.5);
    addContactShadow(standupGroup, 3.6, 3.6);

    const standupRug = new THREE.Mesh(
      new THREE.CylinderGeometry(1.85, 1.85, 0.02, 28),
      new THREE.MeshStandardMaterial({
        color: 0xd9cfba,
        roughness: 0.9,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      })
    );
    standupRug.position.set(0, 0.01, 0);
    standupGroup.add(standupRug);

    const roundTableTop = new THREE.Mesh(
      new THREE.CylinderGeometry(1.22, 1.22, 0.08, 24),
      oakWoodMat
    );
    roundTableTop.position.set(0, 0.76, 0);
    roundTableTop.castShadow = !isSoftwareGl;
    roundTableTop.receiveShadow = !isSoftwareGl;
    standupGroup.add(roundTableTop);

    const roundTablePedestal = new THREE.Mesh(
      new THREE.CylinderGeometry(0.14, 0.35, 0.74, 14),
      darkMetalMat
    );
    roundTablePedestal.position.set(0, 0.37, 0);
    roundTablePedestal.castShadow = !isSoftwareGl;
    standupGroup.add(roundTablePedestal);

    // 6 chairs arranged cleanly around round table
    for (let c = 0; c < 6; c += 1) {
      const ang = (c / 6) * Math.PI * 2;
      const cx = Math.cos(ang) * 1.55;
      const cz = Math.sin(ang) * 1.55;
      const chair = new THREE.Group();
      chair.position.set(cx, 0, cz);
      chair.rotation.y = -ang - Math.PI * 0.5;

      const seat = new THREE.Mesh(
        new THREE.BoxGeometry(0.42, 0.08, 0.42),
        slateChairMat
      );
      seat.position.set(0, 0.44, 0);
      seat.castShadow = !isSoftwareGl;
      chair.add(seat);

      const stem = new THREE.Mesh(
        new THREE.CylinderGeometry(0.04, 0.14, 0.4, 8),
        darkMetalMat
      );
      stem.position.set(0, 0.2, 0);
      chair.add(stem);

      const back = new THREE.Mesh(
        new THREE.BoxGeometry(0.4, 0.42, 0.07),
        slateChairMat
      );
      back.position.set(0, 0.68, -0.18);
      chair.add(back);

      standupGroup.add(chair);
    }

    const standupHit = new THREE.Mesh(
      new THREE.CylinderGeometry(1.9, 1.9, 1.6, 16),
      hitProxyMat
    );
    standupHit.position.set(0, 0.8, 0);
    standupHit.layers.set(1);
    standupHit.userData = { pickId: 'standup-table' };
    standupGroup.add(standupHit);
    pickTargets.push(standupHit);

    scene.add(standupGroup);

    // =========================================================================
    // 3. BACK-CENTER WALNUT L-DESK & BOOKSHELF (AI Improvement Researcher Pod)
    // =========================================================================
    const aiPodGroup = new THREE.Group();
    aiPodGroup.position.set(2.4, 0, -3.7);
    addContactShadow(aiPodGroup, 3.6, 2.8);

    // L-shaped reception / executive command counter
    const counterMain = new THREE.Mesh(
      new THREE.BoxGeometry(2.4, 0.96, 0.72),
      walnutWoodMat
    );
    counterMain.position.set(0, 0.48, 0.4);
    counterMain.castShadow = !isSoftwareGl;
    counterMain.receiveShadow = !isSoftwareGl;
    aiPodGroup.add(counterMain);

    const counterWing = new THREE.Mesh(
      new THREE.BoxGeometry(0.72, 0.96, 1.55),
      walnutWoodMat
    );
    counterWing.position.set(-0.84, 0.48, -0.35);
    counterWing.castShadow = !isSoftwareGl;
    aiPodGroup.add(counterWing);

    // Tall bookshelf behind AI command desk (just like screenshot)
    const shelfFrame = new THREE.Mesh(
      new THREE.BoxGeometry(1.1, 1.75, 0.42),
      walnutWoodMat
    );
    shelfFrame.position.set(0.65, 0.88, -1.65);
    shelfFrame.castShadow = !isSoftwareGl;
    aiPodGroup.add(shelfFrame);

    // Holographic spinning AI core on counter
    const aiCoreMat = new THREE.MeshStandardMaterial({
      color: 0xc4b5fd,
      emissive: 0x8b5cf6,
      emissiveIntensity: 1.15,
      roughness: 0.2,
      metalness: 0.55,
    });
    const aiCoreMesh = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.22, 0),
      aiCoreMat
    );
    aiCoreMesh.position.set(0.5, 1.25, 0.35);
    aiPodGroup.add(aiCoreMesh);

    const buildAgentMesh = (
      shirtHex: number,
      hairHex: number,
      skinHex: number
    ): ArticulatedAgentRig => {
      const group = new THREE.Group();
      const sMat = new THREE.MeshStandardMaterial({
        color: shirtHex,
        roughness: 0.65,
        metalness: 0.05,
      });
      const hMat = new THREE.MeshStandardMaterial({
        color: hairHex,
        roughness: 0.78,
        metalness: 0.02,
      });
      const skMat = new THREE.MeshStandardMaterial({
        color: skinHex,
        roughness: 0.65,
        metalness: 0.02,
      });
      const pMat = new THREE.MeshStandardMaterial({
        color: 0x1e293b,
        roughness: 0.78,
      });

      const leftLegPivot = new THREE.Group();
      leftLegPivot.position.set(-0.1, 0.44, 0);
      const leftLeg = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.44, 0.18), pMat);
      leftLeg.position.set(0, -0.22, 0);
      leftLeg.castShadow = !isSoftwareGl;
      leftLegPivot.add(leftLeg);
      group.add(leftLegPivot);

      const rightLegPivot = new THREE.Group();
      rightLegPivot.position.set(0.1, 0.44, 0);
      const rightLeg = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.44, 0.18), pMat);
      rightLeg.position.set(0, -0.22, 0);
      rightLeg.castShadow = !isSoftwareGl;
      rightLegPivot.add(rightLeg);
      group.add(rightLegPivot);

      const torso = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.5, 0.24), sMat);
      torso.position.set(0, 0.69, 0);
      torso.castShadow = !isSoftwareGl;
      group.add(torso);

      const headPivot = new THREE.Group();
      headPivot.position.set(0, 0.96, 0);
      const head = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.3, 0.28), skMat);
      head.position.set(0, 0.15, 0);
      head.castShadow = !isSoftwareGl;
      headPivot.add(head);

      const hair = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.13, 0.3), hMat);
      hair.position.set(0, 0.3, -0.01);
      headPivot.add(hair);
      group.add(headPivot);

      const armGeo = new THREE.BoxGeometry(0.12, 0.4, 0.14);
      const leftArmPivot = new THREE.Group();
      leftArmPivot.position.set(-0.28, 0.89, 0.02);
      const leftArm = new THREE.Mesh(armGeo, sMat);
      leftArm.position.set(0, -0.17, 0);
      leftArm.castShadow = !isSoftwareGl;
      leftArmPivot.add(leftArm);
      group.add(leftArmPivot);

      const rightArmPivot = new THREE.Group();
      rightArmPivot.position.set(0.28, 0.89, 0.02);
      const rightArm = new THREE.Mesh(armGeo, sMat);
      rightArm.position.set(0, -0.17, 0);
      rightArm.castShadow = !isSoftwareGl;
      rightArmPivot.add(rightArm);
      group.add(rightArmPivot);

      // Left-hand Clipboard / Notepad prop (visible when writing notes)
      const notepadProp = new THREE.Group();
      notepadProp.position.set(0.05, -0.36, 0.16);
      notepadProp.rotation.x = -0.55;
      const padBoard = new THREE.Mesh(
        new THREE.BoxGeometry(0.22, 0.03, 0.28),
        walnutWoodMat
      );
      notepadProp.add(padBoard);
      const padPaper = new THREE.Mesh(
        new THREE.BoxGeometry(0.18, 0.02, 0.23),
        new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.9 })
      );
      padPaper.position.set(0, 0.02, 0);
      notepadProp.add(padPaper);
      notepadProp.visible = false;
      leftArmPivot.add(notepadProp);

      // Right-hand Pen / Dry-Erase Marker prop
      const penProp = new THREE.Mesh(
        new THREE.CylinderGeometry(0.016, 0.012, 0.18, 8),
        new THREE.MeshStandardMaterial({ color: 0xea580c, roughness: 0.4 })
      );
      penProp.position.set(-0.02, -0.37, 0.1);
      penProp.rotation.x = Math.PI * 0.42;
      penProp.visible = false;
      rightArmPivot.add(penProp);

      // Right-hand Coffee Cup prop
      const coffeeCupProp = new THREE.Group();
      coffeeCupProp.position.set(0, -0.37, 0.1);
      const mugBody = new THREE.Mesh(
        new THREE.CylinderGeometry(0.06, 0.055, 0.12, 10),
        new THREE.MeshStandardMaterial({ color: 0xfef3c7, roughness: 0.35 })
      );
      coffeeCupProp.add(mugBody);
      const coffeeTop = new THREE.Mesh(
        new THREE.CylinderGeometry(0.05, 0.05, 0.02, 10),
        new THREE.MeshStandardMaterial({ color: 0x451a03, roughness: 0.25 })
      );
      coffeeTop.position.set(0, 0.055, 0);
      coffeeCupProp.add(coffeeTop);
      coffeeCupProp.visible = false;
      rightArmPivot.add(coffeeCupProp);

      // Left-hand Diagnostic Tablet prop (for Server Room / AI Lab checks)
      const tabletProp = new THREE.Group();
      tabletProp.position.set(0.06, -0.35, 0.15);
      tabletProp.rotation.x = -0.6;
      const tabFrame = new THREE.Mesh(
        new THREE.BoxGeometry(0.24, 0.025, 0.18),
        darkMetalMat
      );
      tabletProp.add(tabFrame);
      const tabScreen = new THREE.Mesh(
        new THREE.PlaneGeometry(0.2, 0.14),
        new THREE.MeshStandardMaterial({
          color: 0x0f172a,
          emissive: 0x38bdf8,
          emissiveIntensity: 0.9,
        })
      );
      tabScreen.rotation.x = -Math.PI * 0.5;
      tabScreen.position.set(0, 0.014, 0);
      tabletProp.add(tabScreen);
      tabletProp.visible = false;
      leftArmPivot.add(tabletProp);

      return {
        group,
        leftLegPivot,
        rightLegPivot,
        leftArmPivot,
        rightArmPivot,
        headPivot,
        notepadProp,
        penProp,
        coffeeCupProp,
        tabletProp,
      };
    };

    const researcherAgentRig = buildAgentMesh(0x6d28d9, 0x0f172a, 0xf1c29b);
    researcherAgentRig.group.position.set(2.45, 0, -4.05);
    scene.add(researcherAgentRig.group);

    const aiBadge = createNameplateSprite(
      'AI Lab',
      '#a78bfa',
      maxAnisotropy,
      'Researching'
    );
    aiBadge.sprite.position.set(0, 1.82, 0);
    researcherAgentRig.group.add(aiBadge.sprite);
    createdTextures.push(aiBadge.texture);

    const researchHitOnAgent = new THREE.Mesh(
      new THREE.BoxGeometry(0.85, 1.75, 0.85),
      hitProxyMat
    );
    researchHitOnAgent.position.set(0, 0.9, 0);
    researchHitOnAgent.layers.set(1);
    researchHitOnAgent.userData = { pickId: 'research-agent' };
    researcherAgentRig.group.add(researchHitOnAgent);
    pickTargets.push(researchHitOnAgent);

    const researcherRig: ResearcherSceneRig = {
      rig: researcherAgentRig,
      badgeCtx: aiBadge.ctx,
      badgeTex: aiBadge.texture,
      lastBadgeKey: '',
      currentPos: new THREE.Vector3(2.45, 0, -4.05),
      waypoints: [[2.45, -4.05]],
      waypointIdx: 0,
      faceTarget: [2.45, -3.3],
      activity: 'research_desk',
      activityShort: 'Writing notes',
      activityDetail: 'Writing architecture research at AI Command counter',
      nextSwitchAt: 6,
    };

    const aiHit = new THREE.Mesh(
      new THREE.BoxGeometry(3.0, 2.2, 2.6),
      hitProxyMat
    );
    aiHit.position.set(0, 1.1, -0.2);
    aiHit.layers.set(1);
    aiHit.userData = { pickId: 'research-agent' };
    aiPodGroup.add(aiHit);
    pickTargets.push(aiHit);

    scene.add(aiPodGroup);

    // =========================================================================
    // 4. BACK-RIGHT KITCHENETTE COUNTER + COFFEE BAR + OPS LOUNGE
    // =========================================================================
    const rightZoneGroup = new THREE.Group();

    // Kitchenette counter along back-right wall
    const kitchenCounter = new THREE.Mesh(
      new THREE.BoxGeometry(4.4, 0.88, 0.72),
      darkMetalMat
    );
    kitchenCounter.position.set(7.3, 0.44, -5.35);
    kitchenCounter.castShadow = !isSoftwareGl;
    rightZoneGroup.add(kitchenCounter);

    // Espresso / Coffee Station on kitchenette counter
    const coffeeMachine = new THREE.Mesh(
      new THREE.BoxGeometry(0.46, 0.44, 0.36),
      steelMat
    );
    coffeeMachine.position.set(6.2, 1.1, -5.32);
    coffeeMachine.castShadow = !isSoftwareGl;
    rightZoneGroup.add(coffeeMachine);
    const coffeeAccent = new THREE.Mesh(
      new THREE.BoxGeometry(0.18, 0.08, 0.04),
      new THREE.MeshStandardMaterial({
        color: 0xf97316,
        emissive: 0xea580c,
        emissiveIntensity: 0.9,
      })
    );
    coffeeAccent.position.set(6.2, 1.2, -5.13);
    rightZoneGroup.add(coffeeAccent);

    const fridge = new THREE.Mesh(
      new THREE.BoxGeometry(0.85, 1.65, 0.75),
      steelMat
    );
    fridge.position.set(9.2, 0.825, -4.4);
    fridge.castShadow = !isSoftwareGl;
    rightZoneGroup.add(fridge);

    // Ops Lounge Sofas (bottom-right corner matching blue couches in screenshot)
    const buildSofa = (x: number, z: number, rotY: number) => {
      const sofa = new THREE.Group();
      sofa.position.set(x, 0, z);
      sofa.rotation.y = rotY;
      addContactShadow(sofa, 2.4, 1.1);

      const base = new THREE.Mesh(
        new THREE.BoxGeometry(2.1, 0.36, 0.85),
        sofaBlueMat
      );
      base.position.set(0, 0.22, 0);
      base.castShadow = !isSoftwareGl;
      sofa.add(base);

      const back = new THREE.Mesh(
        new THREE.BoxGeometry(2.1, 0.56, 0.2),
        sofaBlueMat
      );
      back.position.set(0, 0.56, -0.32);
      back.castShadow = !isSoftwareGl;
      sofa.add(back);

      for (const sx of [-0.95, 0.95]) {
        const arm = new THREE.Mesh(
          new THREE.BoxGeometry(0.18, 0.48, 0.85),
          sofaBlueMat
        );
        arm.position.set(sx, 0.34, 0);
        sofa.add(arm);
      }
      return sofa;
    };

    rightZoneGroup.add(buildSofa(7.7, 2.7, 0));
    rightZoneGroup.add(buildSofa(7.7, 4.9, Math.PI));

    // Orange & Cyan lounge beanbags + center coffee rug
    const loungeRug = new THREE.Mesh(
      new THREE.BoxGeometry(3.2, 0.02, 2.8),
      new THREE.MeshStandardMaterial({
        color: 0xd9cfba,
        roughness: 0.92,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      })
    );
    loungeRug.position.set(7.7, 0.01, 3.8);
    rightZoneGroup.add(loungeRug);

    const beanbagOrange = new THREE.Mesh(
      new THREE.CylinderGeometry(0.32, 0.38, 0.28, 12),
      new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.85 })
    );
    beanbagOrange.position.set(5.9, 0.14, 2.6);
    beanbagOrange.castShadow = !isSoftwareGl;
    rightZoneGroup.add(beanbagOrange);

    const beanbagCyan = new THREE.Mesh(
      new THREE.CylinderGeometry(0.32, 0.38, 0.28, 12),
      new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.85 })
    );
    beanbagCyan.position.set(5.9, 0.14, 3.7);
    beanbagCyan.castShadow = !isSoftwareGl;
    rightZoneGroup.add(beanbagCyan);

    // Small purple sofa near center-top wall
    const accentSofa = new THREE.Mesh(
      new THREE.BoxGeometry(1.3, 0.5, 0.72),
      new THREE.MeshStandardMaterial({ color: 0x7e6ba6, roughness: 0.88 })
    );
    accentSofa.position.set(-1.3, 0.25, -4.9);
    accentSofa.castShadow = !isSoftwareGl;
    rightZoneGroup.add(accentSofa);

    // Potted office plants (4 corners/zones)
    const plantCoords: [number, number][] = [
      [-9.2, -5.2],
      [9.2, -1.6],
      [4.9, -5.2],
      [-4.2, 5.2],
    ];
    for (const [px, pz] of plantCoords) {
      const pot = new THREE.Mesh(
        new THREE.CylinderGeometry(0.22, 0.16, 0.36, 10),
        terracottaMat
      );
      pot.position.set(px, 0.18, pz);
      pot.castShadow = !isSoftwareGl;
      rightZoneGroup.add(pot);

      const foliage = new THREE.Mesh(
        new THREE.DodecahedronGeometry(0.34, 0),
        plantLeafMat
      );
      foliage.position.set(px, 0.56, pz);
      foliage.castShadow = !isSoftwareGl;
      rightZoneGroup.add(foliage);
    }

    scene.add(rightZoneGroup);

    // =========================================================================
    // 5. 6 WARM-OAK IT OPERATOR WORKSTATIONS + AGENTS + FLOATING NAMEPLATES
    // =========================================================================
    const stationRigs: StationSceneRig[] = [];

    for (const layout of STATION_3D_LAYOUTS) {
      const deskGroup = new THREE.Group();
      deskGroup.position.set(...layout.deskPos);
      deskGroup.rotation.y = layout.deskRotY;
      addContactShadow(deskGroup, 2.5, 1.9, 0, 0.25);

      // Oak desk top
      const tabletop = new THREE.Mesh(
        new THREE.BoxGeometry(1.78, 0.08, 0.92),
        oakWoodMat
      );
      tabletop.position.set(0, 0.74, 0);
      tabletop.castShadow = !isSoftwareGl;
      tabletop.receiveShadow = !isSoftwareGl;
      deskGroup.add(tabletop);

      // 4 sleek metal desk legs
      const legGeo = new THREE.BoxGeometry(0.06, 0.7, 0.06);
      for (const [lx, lz] of [
        [-0.8, -0.38],
        [0.8, -0.38],
        [-0.8, 0.38],
        [0.8, 0.38],
      ]) {
        const leg = new THREE.Mesh(legGeo, darkMetalMat);
        leg.position.set(lx, 0.35, lz);
        leg.castShadow = !isSoftwareGl;
        deskGroup.add(leg);
      }

      // Monitor stand + widescreen monitor
      const stand = new THREE.Mesh(
        new THREE.BoxGeometry(0.1, 0.24, 0.1),
        darkMetalMat
      );
      stand.position.set(0, 0.9, -0.2);
      deskGroup.add(stand);

      const bezel = new THREE.Mesh(
        new THREE.BoxGeometry(0.84, 0.48, 0.05),
        darkMetalMat
      );
      bezel.position.set(0, 1.1, -0.18);
      bezel.castShadow = !isSoftwareGl;
      deskGroup.add(bezel);

      const screenMat = new THREE.MeshStandardMaterial({
        color: 0x0f172a,
        emissive: 0x38bdf8,
        emissiveIntensity: 0.7,
        roughness: 0.22,
      });
      const screen = new THREE.Mesh(
        new THREE.PlaneGeometry(0.76, 0.4),
        screenMat
      );
      screen.position.set(0, 1.1, -0.15);
      deskGroup.add(screen);

      // Keyboard
      const kb = new THREE.Mesh(
        new THREE.BoxGeometry(0.46, 0.025, 0.16),
        darkMetalMat
      );
      kb.position.set(0, 0.795, 0.16);
      deskGroup.add(kb);

      // Desk notepad + pen beside keyboard
      const deskPad = new THREE.Mesh(
        new THREE.BoxGeometry(0.24, 0.018, 0.2),
        new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.9 })
      );
      deskPad.position.set(0.46, 0.79, 0.16);
      deskPad.rotation.y = -0.15;
      deskGroup.add(deskPad);
      const deskPen = new THREE.Mesh(
        new THREE.CylinderGeometry(0.012, 0.01, 0.16, 6),
        new THREE.MeshStandardMaterial({ color: 0xea580c, roughness: 0.4 })
      );
      deskPen.position.set(0.54, 0.805, 0.16);
      deskPen.rotation.z = Math.PI * 0.5;
      deskPen.rotation.y = 0.4;
      deskGroup.add(deskPen);

      // Swivel chair
      const chair = new THREE.Group();
      chair.position.set(0, 0, 0.82);
      const seat = new THREE.Mesh(
        new THREE.BoxGeometry(0.44, 0.08, 0.44),
        slateChairMat
      );
      seat.position.set(0, 0.44, 0);
      seat.castShadow = !isSoftwareGl;
      chair.add(seat);

      const stem = new THREE.Mesh(
        new THREE.CylinderGeometry(0.04, 0.16, 0.4, 8),
        darkMetalMat
      );
      stem.position.set(0, 0.2, 0);
      chair.add(stem);

      const back = new THREE.Mesh(
        new THREE.BoxGeometry(0.42, 0.44, 0.07),
        slateChairMat
      );
      back.position.set(0, 0.68, 0.19);
      chair.add(back);
      deskGroup.add(chair);

      // Simplified invisible click/hover proxy on layer 1
      const deskHit = new THREE.Mesh(
        new THREE.BoxGeometry(2.3, 2.2, 2.3),
        hitProxyMat
      );
      deskHit.position.set(0, 1.1, 0.35);
      deskHit.layers.set(1);
      deskHit.userData = { pickId: layout.stationId };
      deskGroup.add(deskHit);
      pickTargets.push(deskHit);

      scene.add(deskGroup);

      // Articulated Agent entity + floating dark nameplate Sprite
      const rigIndex = STATION_3D_LAYOUTS.indexOf(layout);
      const agentRig = buildAgentMesh(
        layout.shirtColor,
        layout.hairColor,
        layout.skinColor
      );
      const startX = layout.deskPos[0] + layout.seatOffset[0];
      const startZ = layout.deskPos[2] + layout.seatOffset[2];
      agentRig.group.position.set(startX, 0, startZ);
      agentRig.group.rotation.y = Math.PI;

      const agentHit = new THREE.Mesh(
        new THREE.BoxGeometry(0.75, 1.75, 0.75),
        hitProxyMat
      );
      agentHit.position.set(0, 0.9, 0);
      agentHit.layers.set(1);
      agentHit.userData = { pickId: layout.stationId };
      agentRig.group.add(agentHit);
      pickTargets.push(agentHit);

      const initialActivities: AgentActivityKind[] = [
        'writing_board',
        'writing_notes',
        'inspect_server',
        'typing',
        'coffee_break',
        'visit_ai_lab',
      ];
      const startAct = initialActivities[rigIndex % initialActivities.length];

      const badge = createNameplateSprite(
        layout.agentName,
        layout.accentHex,
        maxAnisotropy,
        'Active'
      );
      badge.sprite.position.set(0, 1.82, 0);
      agentRig.group.add(badge.sprite);
      createdTextures.push(badge.texture);

      scene.add(agentRig.group);

      stationRigs.push({
        stationId: layout.stationId,
        layout,
        rig: agentRig,
        screenMat,
        badgeCtx: badge.ctx,
        badgeTex: badge.texture,
        lastBadgeKey: '',
        currentPos: new THREE.Vector3(startX, 0, startZ),
        waypoints: [[startX, startZ]],
        waypointIdx: 0,
        faceTarget: [layout.deskPos[0], layout.deskPos[2]],
        activity: startAct,
        activityShort: 'Starting...',
        activityDetail: 'Booting station monitor',
        nextSwitchAt: 0.8 + rigIndex * 1.4,
        lastForcedMode: '',
      });
    }

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // =========================================================================
    // RAYCASTER INTERACTION
    // =========================================================================
    const raycaster = new THREE.Raycaster();
    raycaster.layers.set(1);
    let lastHoverCheck = 0;
    let pointerDownXY: [number, number] | null = null;
    let currentHoveredId: string | null = null;

    const describePickId = (pickId: string) => {
      const live = liveStateRef.current;
      if (pickId === 'server-rack') {
        const lastSync = live.monitorState?.lastCheckedAt
          ? formatCompactTime(live.monitorState.lastCheckedAt)
          : 'Not synced yet';
        return {
          id: 'server-rack',
          label: 'Server Room · Sync Core',
          detail: live.deltaSyncing
            ? 'Scanning CMMS records & summarizing deltas...'
            : `Watermark: ${lastSync} · Click to run Delta Check`,
          statusText: live.deltaSyncing ? 'Syncing' : 'Online',
          statusColor: '#38bdf8',
        };
      }
      if (pickId === 'standup-table') {
        return {
          id: 'standup-table',
          label: 'Stand-Up Table',
          detail: live.standupMode
            ? 'Agents gathered for live ops stand-up · Click to disperse'
            : 'Click to call IT agents into Stand-Up Mode',
          statusText: live.standupMode ? 'Stand-Up Active' : 'Ready',
          statusColor: '#fbbf24',
        };
      }
      if (pickId === 'research-agent') {
        return {
          id: 'research-agent',
          label: 'AI Command Desk · Improvement Lab',
          detail: live.researching
            ? 'Researching live operations via Google Search...'
            : `${researcherRig.activityDetail} (${live.newResearchCount} proposals)`,
          statusText: live.researching
            ? 'Researching'
            : researcherRig.activityShort,
          statusColor: '#c4b5fd',
        };
      }
      const rigMatch = stationRigs.find((r) => r.stationId === pickId);
      const snap = live.snapshotMap.get(pickId);
      const stationMeta = MONITOR_STATIONS.find((s) => s.id === pickId);
      if (snap) {
        return {
          id: pickId,
          label: snap.name,
          detail: snap.latestDelta
            ? snap.latestDelta.title
            : rigMatch?.activityDetail || `${snap.role} · Click to inspect & triage alerts`,
          statusText:
            snap.unacknowledgedCount > 0
              ? `${snap.status} (${snap.unacknowledgedCount})`
              : rigMatch?.activityShort || snap.status,
          statusColor: statusCssColor(snap.status),
        };
      }
      return {
        id: pickId,
        label: stationMeta?.name || pickId,
        detail: rigMatch?.activityDetail || 'Click to inspect station alerts',
        statusText: rigMatch?.activityShort || 'Idle',
        statusColor: '#10b981',
      };
    };

    const pickAtEvent = (e: PointerEvent): string | null => {
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      _pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      _pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(_pointer, camera);
      const hits = raycaster.intersectObjects(pickTargets, false);
      if (hits.length === 0) return null;
      const pickId = hits[0].object.userData?.pickId;
      return typeof pickId === 'string' ? pickId : null;
    };

    const handlePointerMove = (e: PointerEvent) => {
      const now = performance.now();
      if (now - lastHoverCheck < 50) return;
      lastHoverCheck = now;
      const hitId = pickAtEvent(e);
      if (hitId !== currentHoveredId) {
        currentHoveredId = hitId;
        renderer.domElement.style.cursor = hitId ? 'pointer' : 'grab';
      }
      setHoveredTarget(hitId ? describePickId(hitId) : null);
    };

    const handlePointerDown = (e: PointerEvent) => {
      pointerDownXY = [e.clientX, e.clientY];
    };

    const handlePointerUp = (e: PointerEvent) => {
      if (!pointerDownXY) return;
      const dx = e.clientX - pointerDownXY[0];
      const dy = e.clientY - pointerDownXY[1];
      pointerDownXY = null;
      if (dx * dx + dy * dy > 36) return;

      const hitId = pickAtEvent(e);
      if (!hitId) return;
      const live = liveStateRef.current;
      if (hitId === 'server-rack') {
        live.onTriggerSync?.();
      } else if (hitId === 'standup-table') {
        handleToggleStandup();
      } else if (hitId === 'research-agent') {
        live.onOpenResearch?.();
      } else {
        setFocusedId(hitId);
        live.onSelectStation(hitId);
      }
    };

    renderer.domElement.addEventListener('pointermove', handlePointerMove);
    renderer.domElement.addEventListener('pointerdown', handlePointerDown);
    renderer.domElement.addEventListener('pointerup', handlePointerUp);

    const handleResize = () => {
      if (!container) return;
      const w = Math.max(container.clientWidth, 240);
      const h = Math.max(container.clientHeight, 240);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    const resizeObserver = new ResizeObserver(handleResize);
    resizeObserver.observe(container);

    // =========================================================================
    // AUTONOMOUS ACTIVITY SCHEDULER & ANIMATION LOOP
    // =========================================================================
    const assignAgentActivity = (
      rig: StationSceneRig,
      act: AgentActivityKind,
      elapsed: number,
      idx: number
    ) => {
      rig.activity = act;
      rig.nextSwitchAt = elapsed + 10 + ((idx * 3.1 + Math.floor(elapsed)) % 7);

      let goalX = rig.layout.deskPos[0] + rig.layout.seatOffset[0];
      let goalZ = rig.layout.deskPos[2] + rig.layout.seatOffset[2];
      let faceX = rig.layout.deskPos[0];
      let faceZ = rig.layout.deskPos[2];

      if (act === 'typing') {
        rig.activityShort = 'Typing...';
        rig.activityDetail = `Typing telemetry updates at ${rig.layout.agentName} terminal`;
      } else if (act === 'writing_notes') {
        goalX = rig.layout.deskPos[0] + 0.55;
        goalZ = rig.layout.deskPos[2] + 0.85;
        rig.activityShort = 'Writing log';
        rig.activityDetail = `Writing incident & PM notes in station logbook`;
      } else if (act === 'writing_board') {
        const offset = (idx % 3 - 1) * 0.55;
        goalX = -0.35 + offset;
        goalZ = -4.95;
        faceX = -0.35 + offset;
        faceZ = -6.0;
        rig.activityShort = 'On whiteboard';
        rig.activityDetail = `Writing action items on HQ Operations Whiteboard`;
      } else if (act === 'inspect_server') {
        const slotZ = 2.6 + (idx % 3) * 0.6;
        goalX = -5.95;
        goalZ = slotZ;
        faceX = -8.7;
        faceZ = slotZ;
        rig.activityShort = 'Checking Core';
        rig.activityDetail = `Inspecting Sync Core server racks & network LEDs`;
      } else if (act === 'coffee_break') {
        const loungeSpot = idx % 2 === 0;
        goalX = loungeSpot ? 6.2 + (idx % 2) * 0.55 : 6.55;
        goalZ = loungeSpot ? -4.45 : 3.45;
        faceX = loungeSpot ? 6.2 : 7.7;
        faceZ = loungeSpot ? -5.35 : 3.8;
        rig.activityShort = 'Coffee break';
        rig.activityDetail = loungeSpot
          ? 'Grabbing fresh coffee at kitchenette bar'
          : 'Reviewing notes with coffee in Ops Lounge';
      } else if (act === 'visit_ai_lab') {
        goalX = 1.9 + (idx % 2) * 0.8;
        goalZ = -2.45;
        faceX = 2.4;
        faceZ = -3.7;
        rig.activityShort = 'AI Lab sync';
        rig.activityDetail = 'Collaborating with AI Lab on improvement ideas';
      } else {
        // visit_standup
        const ang = ((idx + 0.5) / 6) * Math.PI * 2;
        goalX = -6.5 + Math.cos(ang) * 2.05;
        goalZ = -3.5 + Math.sin(ang) * 2.05;
        faceX = -6.5;
        faceZ = -3.5;
        rig.activityShort = 'Writing notes';
        rig.activityDetail = 'Drafting branch checklist at Stand-Up table';
      }

      rig.faceTarget = [faceX, faceZ];
      rig.waypoints = buildOfficePath(rig.currentPos.x, rig.currentPos.z, goalX, goalZ);
      rig.waypointIdx = 0;
    };

    const assignResearcherActivity = (
      elapsed: number,
      forceResearching: boolean
    ) => {
      const cycle: ResearcherSceneRig['activity'][] = [
        'research_desk',
        'bookshelf',
        'writing_board',
        'inspect_server',
        'coffee_break',
      ];
      const nextAct = forceResearching
        ? 'research_desk'
        : cycle[Math.floor(elapsed / 12) % cycle.length];

      if (
        nextAct === researcherRig.activity &&
        elapsed < researcherRig.nextSwitchAt &&
        !forceResearching
      ) {
        return;
      }
      if (nextAct === researcherRig.activity && forceResearching) return;

      researcherRig.activity = nextAct;
      researcherRig.nextSwitchAt = elapsed + 11;

      let goalX = 2.45;
      let goalZ = -4.05;
      let faceX = 2.45;
      let faceZ = -3.3;

      if (nextAct === 'research_desk') {
        researcherRig.activityShort = forceResearching ? 'Researching' : 'Writing specs';
        researcherRig.activityDetail = forceResearching
          ? 'Synthesizing Google Search findings at AI Command desk'
          : 'Writing CMMS improvement specs at AI Command desk';
      } else if (nextAct === 'bookshelf') {
        goalX = 3.05;
        goalZ = -4.75;
        faceX = 3.05;
        faceZ = -5.6;
        researcherRig.activityShort = 'Reading docs';
        researcherRig.activityDetail = 'Pulling IT runbooks from AI Lab shelf';
      } else if (nextAct === 'writing_board') {
        goalX = 0.05;
        goalZ = -4.95;
        faceX = 0.05;
        faceZ = -6.0;
        researcherRig.activityShort = 'Writing board';
        researcherRig.activityDetail = 'Diagramming workflow fixes on HQ Whiteboard';
      } else if (nextAct === 'inspect_server') {
        goalX = -5.95;
        goalZ = 3.6;
        faceX = -8.7;
        faceZ = 3.6;
        researcherRig.activityShort = 'Auditing Core';
        researcherRig.activityDetail = 'Inspecting Sync Core delta telemetry';
      } else {
        goalX = 6.35;
        goalZ = -4.45;
        faceX = 6.2;
        faceZ = -5.35;
        researcherRig.activityShort = 'Coffee break';
        researcherRig.activityDetail = 'Refilling coffee before next research sprint';
      }

      researcherRig.faceTarget = [faceX, faceZ];
      researcherRig.waypoints = buildOfficePath(
        researcherRig.currentPos.x,
        researcherRig.currentPos.z,
        goalX,
        goalZ
      );
      researcherRig.waypointIdx = 0;
    };

    const advanceArticulatedWalk = (
      rig: ArticulatedAgentRig,
      currentPos: THREE.Vector3,
      waypoints: Array<[number, number]>,
      waypointIdx: number,
      faceTarget: [number, number],
      delta: number,
      elapsed: number,
      phaseSeed: number,
      speed = 2.25
    ): { nextIdx: number; moving: boolean } => {
      let idx = Math.min(waypointIdx, Math.max(0, waypoints.length - 1));
      const target = waypoints[idx] || [currentPos.x, currentPos.z];
      const dx = target[0] - currentPos.x;
      const dz = target[1] - currentPos.z;
      const dist = Math.hypot(dx, dz);

      if (dist < 0.08 && idx < waypoints.length - 1) {
        idx += 1;
      }

      const activeTarget = waypoints[idx] || target;
      const tdx = activeTarget[0] - currentPos.x;
      const tdz = activeTarget[1] - currentPos.z;
      const tDist = Math.hypot(tdx, tdz);

      if (tDist > 0.06) {
        const step = Math.min(tDist, speed * delta);
        currentPos.x += (tdx / tDist) * step;
        currentPos.z += (tdz / tDist) * step;
        rig.group.position.x = currentPos.x;
        rig.group.position.z = currentPos.z;

        const targetYaw = Math.atan2(tdx, tdz);
        // Shortest-angle turn
        let diff = targetYaw - rig.group.rotation.y;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        rig.group.rotation.y += diff * Math.min(1, delta * 10);

        const stride = elapsed * 10.5 + phaseSeed;
        const legSwing = Math.sin(stride) * 0.58;
        rig.group.position.y = Math.abs(Math.sin(stride)) * 0.055;
        rig.leftLegPivot.rotation.x = legSwing;
        rig.rightLegPivot.rotation.x = -legSwing;
        rig.leftArmPivot.rotation.x = -legSwing * 0.72;
        rig.rightArmPivot.rotation.x = legSwing * 0.72;
        rig.rightArmPivot.rotation.z = 0;
        rig.headPivot.rotation.x = 0;
        rig.headPivot.rotation.y = Math.sin(elapsed * 2 + phaseSeed) * 0.12;
        return { nextIdx: idx, moving: true };
      }

      // Arrived at target spot: settle limbs and smoothly turn to face target
      rig.group.position.x = currentPos.x;
      rig.group.position.z = currentPos.z;
      rig.group.position.y = 0;
      rig.leftLegPivot.rotation.x = THREE.MathUtils.damp(rig.leftLegPivot.rotation.x, 0, 10, delta);
      rig.rightLegPivot.rotation.x = THREE.MathUtils.damp(rig.rightLegPivot.rotation.x, 0, 10, delta);

      const fdx = faceTarget[0] - currentPos.x;
      const fdz = faceTarget[1] - currentPos.z;
      if (fdx * fdx + fdz * fdz > 0.001) {
        const lookYaw = Math.atan2(fdx, fdz);
        let diff = lookYaw - rig.group.rotation.y;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        rig.group.rotation.y += diff * Math.min(1, delta * 8);
      }

      return { nextIdx: idx, moving: false };
    };

    const ACTIVITY_POOL: AgentActivityKind[] = [
      'writing_board',
      'typing',
      'writing_notes',
      'inspect_server',
      'coffee_break',
      'visit_ai_lab',
      'visit_standup',
    ];

    let disposed = false;
    let rafId = 0;
    let timerId = 0;
    let prevTime = performance.now();
    let lastActivitySyncTime = 0;

    const afterDraw = (nextTick: () => void) => {
      if (disposed) return;
      if (!isSoftwareGl) {
        rafId = requestAnimationFrame(nextTick);
        return;
      }
      const gl = renderer.getContext();
      if (
        typeof WebGL2RenderingContext !== 'undefined' &&
        gl instanceof WebGL2RenderingContext
      ) {
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        if (sync) {
          gl.flush();
          const poll = () => {
            if (disposed) {
              gl.deleteSync(sync);
              return;
            }
            const status = gl.clientWaitSync(sync, 0, 0);
            if (
              status === gl.ALREADY_SIGNALED ||
              status === gl.CONDITION_SATISFIED ||
              status === gl.WAIT_FAILED
            ) {
              gl.deleteSync(sync);
              timerId = window.setTimeout(nextTick, 16);
            } else {
              timerId = window.setTimeout(poll, 4);
            }
          };
          timerId = window.setTimeout(poll, 4);
          return;
        }
      }
      timerId = window.setTimeout(nextTick, 33);
    };

    const tick = () => {
      if (disposed) return;
      const now = performance.now();
      const delta = Math.min((now - prevTime) / 1000, 0.1);
      prevTime = now;
      const elapsed = now * 0.001;
      const live = liveStateRef.current;

      if (cameraGoalRef.current.active) {
        camera.position.x = THREE.MathUtils.damp(
          camera.position.x,
          cameraGoalRef.current.position.x,
          6,
          delta
        );
        camera.position.y = THREE.MathUtils.damp(
          camera.position.y,
          cameraGoalRef.current.position.y,
          6,
          delta
        );
        camera.position.z = THREE.MathUtils.damp(
          camera.position.z,
          cameraGoalRef.current.position.z,
          6,
          delta
        );
        controls.target.x = THREE.MathUtils.damp(
          controls.target.x,
          cameraGoalRef.current.target.x,
          6,
          delta
        );
        controls.target.y = THREE.MathUtils.damp(
          controls.target.y,
          cameraGoalRef.current.target.y,
          6,
          delta
        );
        controls.target.z = THREE.MathUtils.damp(
          controls.target.z,
          cameraGoalRef.current.target.z,
          6,
          delta
        );
        if (
          camera.position.distanceTo(cameraGoalRef.current.position) < 0.04 &&
          controls.target.distanceTo(cameraGoalRef.current.target) < 0.04
        ) {
          cameraGoalRef.current.active = false;
        }
      }

      // Server LED pulses
      for (let i = 0; i < serverLedMaterials.length; i += 1) {
        const lm = serverLedMaterials[i];
        const wave = Math.sin(elapsed * (live.deltaSyncing ? 10 : 2.5) + i);
        lm.emissiveIntensity = live.deltaSyncing
          ? 1.5 + wave * 0.8
          : 0.9 + wave * 0.25;
        lm.emissive.setHex(live.deltaSyncing ? 0xf97316 : 0x0ea5e9);
      }

      // AI Command Core spin
      aiCoreMesh.rotation.y = elapsed * (live.researching ? 2.6 : 0.85);
      aiCoreMesh.position.y = 1.24 + Math.sin(elapsed * 2.2) * 0.04;
      aiCoreMat.emissiveIntensity = live.researching ? 1.8 : 1.05;

      // Update AI Lab Researcher autonomous activity
      assignResearcherActivity(elapsed, live.researching);
      const resWalk = advanceArticulatedWalk(
        researcherRig.rig,
        researcherRig.currentPos,
        researcherRig.waypoints,
        researcherRig.waypointIdx,
        researcherRig.faceTarget,
        delta,
        elapsed,
        1.7,
        2.15
      );
      researcherRig.waypointIdx = resWalk.nextIdx;

      researcherRig.rig.notepadProp.visible =
        !resWalk.moving &&
        (researcherRig.activity === 'research_desk' ||
          researcherRig.activity === 'bookshelf');
      researcherRig.rig.penProp.visible =
        !resWalk.moving &&
        (researcherRig.activity === 'writing_board' ||
          researcherRig.activity === 'research_desk');
      researcherRig.rig.coffeeCupProp.visible =
        !resWalk.moving && researcherRig.activity === 'coffee_break';
      researcherRig.rig.tabletProp.visible =
        researcherRig.activity === 'inspect_server';

      if (!resWalk.moving) {
        if (researcherRig.activity === 'writing_board') {
          researcherRig.rig.leftArmPivot.rotation.x = -0.35;
          researcherRig.rig.rightArmPivot.rotation.x = -1.35 + Math.sin(elapsed * 7.5) * 0.14;
          researcherRig.rig.rightArmPivot.rotation.z = Math.cos(elapsed * 5.2) * 0.22;
          researcherRig.rig.headPivot.rotation.x = -0.1;
          researcherRig.rig.headPivot.rotation.y = Math.sin(elapsed * 2.5) * 0.14;
        } else if (researcherRig.activity === 'coffee_break') {
          researcherRig.rig.leftArmPivot.rotation.x = -0.1;
          researcherRig.rig.rightArmPivot.rotation.x = -0.95 + Math.sin(elapsed * 1.8) * 0.28;
          researcherRig.rig.rightArmPivot.rotation.z = 0;
          researcherRig.rig.headPivot.rotation.x = -0.05;
        } else {
          const scribble = Math.sin(elapsed * 11) * 0.15;
          researcherRig.rig.leftArmPivot.rotation.x = -0.68;
          researcherRig.rig.rightArmPivot.rotation.x = -0.78 + scribble;
          researcherRig.rig.rightArmPivot.rotation.z = Math.cos(elapsed * 8) * 0.12;
          researcherRig.rig.headPivot.rotation.x = 0.22;
          researcherRig.rig.headPivot.rotation.y = Math.sin(elapsed * 1.9) * 0.16;
        }
      }

      const resBadgeKey = `res|${live.researching ? 1 : 0}|${live.newResearchCount}|${researcherRig.activityShort}`;
      if (resBadgeKey !== researcherRig.lastBadgeKey && researcherRig.badgeCtx) {
        researcherRig.lastBadgeKey = resBadgeKey;
        drawBadgeCanvas(
          researcherRig.badgeCtx,
          'AI Lab',
          live.researching ? '#c084fc' : '#a78bfa',
          live.newResearchCount,
          currentHoveredId === 'research-agent',
          researcherRig.activityShort
        );
        researcherRig.badgeTex.needsUpdate = true;
      }

      // Update each IT station agent + floating nameplate
      for (let i = 0; i < stationRigs.length; i += 1) {
        const rig = stationRigs[i];
        const snap = live.snapshotMap.get(rig.stationId);
        const status: StationLiveStatus = snap?.status || 'Idle';
        const count = snap?.unacknowledgedCount || 0;
        const isSelected =
          live.selectedStationId === rig.stationId ||
          currentHoveredId === rig.stationId;

        const forcedMode = live.deltaSyncing
          ? 'sync'
          : live.standupMode
            ? 'standup'
            : '';

        if (forcedMode !== rig.lastForcedMode) {
          rig.lastForcedMode = forcedMode;
          if (forcedMode === 'sync') {
            rig.activityShort = 'Syncing Core';
            rig.activityDetail = 'Checking live delta telemetry at Sync Core';
            rig.faceTarget = [-7.6, 3.3];
            rig.waypoints = buildOfficePath(
              rig.currentPos.x,
              rig.currentPos.z,
              rig.layout.syncSpot[0],
              rig.layout.syncSpot[2]
            );
            rig.waypointIdx = 0;
          } else if (forcedMode === 'standup') {
            rig.activityShort = 'Stand-up';
            rig.activityDetail = 'Reporting status in live Stand-Up huddle';
            rig.faceTarget = [-6.5, -3.5];
            rig.waypoints = buildOfficePath(
              rig.currentPos.x,
              rig.currentPos.z,
              rig.layout.standupSpot[0],
              rig.layout.standupSpot[2]
            );
            rig.waypointIdx = 0;
          } else {
            // Returning from forced mode -> resume autonomous activity rotation
            const nextIdx = (i + Math.floor(elapsed / 8)) % ACTIVITY_POOL.length;
            assignAgentActivity(rig, ACTIVITY_POOL[nextIdx], elapsed, i);
          }
        } else if (!forcedMode && elapsed >= rig.nextSwitchAt) {
          // Pick a varied next activity; keep urgent stations slightly more focused on desk/board/server
          const urgentPool: AgentActivityKind[] = [
            'writing_notes',
            'writing_board',
            'typing',
            'inspect_server',
            'visit_ai_lab',
          ];
          const pool = status === 'Idle' ? ACTIVITY_POOL : urgentPool;
          const step = Math.floor(elapsed / 7) + i * 2;
          let nextAct = pool[step % pool.length];
          if (nextAct === rig.activity) {
            nextAct = pool[(step + 1) % pool.length];
          }
          assignAgentActivity(rig, nextAct, elapsed, i);
        }

        const walkState = advanceArticulatedWalk(
          rig.rig,
          rig.currentPos,
          rig.waypoints,
          rig.waypointIdx,
          rig.faceTarget,
          delta,
          elapsed,
          i * 1.35,
          forcedMode ? 2.65 : 2.15
        );
        rig.waypointIdx = walkState.nextIdx;

        // Toggle hand props cleanly based on activity
        const atDestination = !walkState.moving;
        const isWritingNotes =
          !forcedMode &&
          atDestination &&
          (rig.activity === 'writing_notes' || rig.activity === 'visit_standup');
        const isWritingBoard =
          !forcedMode && atDestination && rig.activity === 'writing_board';
        const isCoffee =
          !forcedMode && atDestination && rig.activity === 'coffee_break';
        const isTablet =
          forcedMode === 'sync' ||
          (!forcedMode &&
            (rig.activity === 'inspect_server' || rig.activity === 'visit_ai_lab'));

        rig.rig.notepadProp.visible = isWritingNotes;
        rig.rig.penProp.visible = isWritingNotes || isWritingBoard;
        rig.rig.coffeeCupProp.visible = isCoffee;
        rig.rig.tabletProp.visible = isTablet && !isWritingNotes && !isCoffee;

        if (!walkState.moving) {
          if (forcedMode === 'standup') {
            rig.rig.leftArmPivot.rotation.x = -0.35;
            rig.rig.rightArmPivot.rotation.x = -0.55 + Math.sin(elapsed * 4 + i) * 0.25;
            rig.rig.rightArmPivot.rotation.z = 0;
            rig.rig.headPivot.rotation.x = 0;
            rig.rig.headPivot.rotation.y = Math.sin(elapsed * 2.2 + i) * 0.2;
          } else if (forcedMode === 'sync' || rig.activity === 'inspect_server') {
            rig.rig.leftArmPivot.rotation.x = -0.62;
            rig.rig.rightArmPivot.rotation.x = -0.82 + Math.sin(elapsed * 6 + i) * 0.14;
            rig.rig.rightArmPivot.rotation.z = 0;
            rig.rig.headPivot.rotation.x = Math.sin(elapsed * 2 + i) * 0.12;
          } else if (rig.activity === 'writing_board') {
            rig.rig.leftArmPivot.rotation.x = -0.25;
            rig.rig.rightArmPivot.rotation.x = -1.35 + Math.sin(elapsed * 8 + i) * 0.16;
            rig.rig.rightArmPivot.rotation.z = Math.cos(elapsed * 5.5 + i) * 0.24;
            rig.rig.headPivot.rotation.x = -0.12;
            rig.rig.headPivot.rotation.y = Math.sin(elapsed * 2.4 + i) * 0.14;
          } else if (rig.activity === 'writing_notes' || rig.activity === 'visit_standup') {
            rig.rig.leftArmPivot.rotation.x = -0.68;
            rig.rig.rightArmPivot.rotation.x = -0.76 + Math.sin(elapsed * 11 + i) * 0.16;
            rig.rig.rightArmPivot.rotation.z = Math.cos(elapsed * 7.5 + i) * 0.12;
            rig.rig.headPivot.rotation.x = 0.24;
            rig.rig.headPivot.rotation.y = Math.sin(elapsed * 1.8 + i) * 0.1;
          } else if (rig.activity === 'coffee_break') {
            rig.rig.leftArmPivot.rotation.x = -0.1;
            rig.rig.rightArmPivot.rotation.x = -0.95 + Math.sin(elapsed * 1.8 + i) * 0.3;
            rig.rig.rightArmPivot.rotation.z = 0;
            rig.rig.headPivot.rotation.x = -0.05;
            rig.rig.headPivot.rotation.y = Math.sin(elapsed * 1.2 + i) * 0.26;
          } else if (rig.activity === 'visit_ai_lab') {
            rig.rig.leftArmPivot.rotation.x = -0.58;
            rig.rig.rightArmPivot.rotation.x = -0.6 + Math.sin(elapsed * 4.5 + i) * 0.22;
            rig.rig.rightArmPivot.rotation.z = 0;
            rig.rig.headPivot.rotation.x = -0.04;
            rig.rig.headPivot.rotation.y = Math.sin(elapsed * 2.1 + i) * 0.2;
          } else {
            // typing at desk
            const typeM = Math.sin(elapsed * 13 + i * 2.1) * 0.14;
            rig.rig.leftArmPivot.rotation.x = -0.62 + typeM;
            rig.rig.rightArmPivot.rotation.x = -0.62 - typeM;
            rig.rig.rightArmPivot.rotation.z = 0;
            rig.rig.headPivot.rotation.x = 0.08;
            rig.rig.headPivot.rotation.y = Math.sin(elapsed * 1.6 + i) * 0.15;
          }
        }

        // Update screen glow & floating nameplate only when badge data changes
        const dotColor = live.deltaSyncing ? '#38bdf8' : statusCssColor(status);
        const statusHex = live.deltaSyncing
          ? 0x38bdf8
          : status === 'Idle'
            ? 0x38bdf8
            : statusHexColor(status);
        rig.screenMat.emissive.setHex(statusHex);
        rig.screenMat.emissiveIntensity = status === 'Idle' ? 0.55 : 1.15;

        const displayActivity = walkState.moving
          ? `Walking · ${rig.activityShort}`
          : rig.activityShort;
        const badgeKey = `${dotColor}|${count}|${isSelected ? 1 : 0}|${displayActivity}`;
        if (badgeKey !== rig.lastBadgeKey && rig.badgeCtx) {
          rig.lastBadgeKey = badgeKey;
          drawBadgeCanvas(
            rig.badgeCtx,
            rig.layout.agentName,
            dotColor,
            count,
            isSelected,
            displayActivity
          );
          rig.badgeTex.needsUpdate = true;
        }
      }

      // Sync lightweight live activity labels to React HUD every ~1s
      if (now - lastActivitySyncTime > 1000) {
        lastActivitySyncTime = now;
        const nextMap: Record<string, string> = {};
        for (const r of stationRigs) {
          nextMap[r.stationId] = r.activityDetail;
        }
        nextMap['research-agent'] = researcherRig.activityDetail;
        setAgentActivities((prev) => {
          let changed = false;
          for (const key of Object.keys(nextMap)) {
            if (prev[key] !== nextMap[key]) {
              changed = true;
              break;
            }
          }
          return changed ? nextMap : prev;
        });
      }

      controls.update();
      renderer.render(scene, camera);
      afterDraw(tick);
    };

    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      clearTimeout(timerId);
      resizeObserver.disconnect();
      controls.removeEventListener('start', cancelCameraGoal);
      renderer.domElement.removeEventListener('pointermove', handlePointerMove);
      renderer.domElement.removeEventListener('pointerdown', handlePointerDown);
      renderer.domElement.removeEventListener('pointerup', handlePointerUp);
      controls.dispose();

      scene.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh || (obj as THREE.Sprite).isSprite) {
          const item = obj as THREE.Mesh | THREE.Sprite;
          if ('geometry' in item) item.geometry?.dispose();
          const mats = Array.isArray(item.material)
            ? item.material
            : [item.material];
          for (const mat of mats) mat?.dispose();
        }
      });

      for (const tex of createdTextures) tex.dispose();
      envRenderTarget.dispose();
      hitProxyMat.dispose();
      renderer.dispose();
    };
  }, []);

  const containerClass = isFullscreen
    ? 'fixed inset-0 z-50 bg-[#14110f] flex flex-col'
    : compact
      ? 'relative h-[430px] rounded-xl overflow-hidden border border-stone-800 bg-[#14110f] flex flex-col'
      : 'relative h-[530px] rounded-xl overflow-hidden border border-stone-800 bg-[#14110f] flex flex-col';

  return (
    <div className={containerClass}>
      {/* Top HQ Header & Agent Roster Bar (matches LORE HEADQUARTERS framing) */}
      <div className="shrink-0 border-b border-stone-800/90 bg-[#181411] px-3 py-2 space-y-2 z-10">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-[10px] font-mono text-stone-400">
            WATERMARK:{' '}
            <span className="text-stone-200">
              {monitorState?.lastCheckedAt
                ? formatCompactTime(monitorState.lastCheckedAt)
                : 'Awaiting sync'}
            </span>
          </div>

          <div className="text-center font-mono text-[11px] sm:text-xs font-bold tracking-[0.26em] text-amber-300/90 uppercase">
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
              className="inline-flex items-center gap-1 rounded-md border border-stone-700 bg-stone-900 px-2 py-1 text-[10px] font-medium text-stone-200 hover:bg-stone-800"
              title={isFullscreen ? 'Exit Fullscreen' : 'Expand 3D View'}
            >
              {isFullscreen ? (
                <Minimize2 className="w-3 h-3" />
              ) : (
                <Maximize2 className="w-3 h-3" />
              )}
            </button>
          </div>
        </div>

        {/* Agent Roster Strip (Click any agent to open / triage their station) */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
          {STATION_3D_LAYOUTS.map((layout) => {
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
                    ? 'border-orange-500 bg-stone-800 text-white'
                    : 'border-stone-800 bg-stone-900/90 text-stone-300 hover:border-stone-700 hover:text-white'
                }`}
              >
                <span
                  className="w-2 h-2 rounded-xs shrink-0"
                  style={{ backgroundColor: statusCssColor(status) }}
                  aria-hidden="true"
                />
                <span>{layout.agentName}</span>
                {pendingCount > 0 && (
                  <span className="font-mono text-[10px] text-orange-300">
                    {pendingCount}
                  </span>
                )}
              </button>
            );
          })}
          {onOpenResearch && (
            <button
              type="button"
              onClick={onOpenResearch}
              className="inline-flex items-center gap-1.5 rounded-md border border-violet-800/80 bg-violet-950/50 px-2 py-1 text-[11px] font-medium text-violet-200 hover:bg-violet-900/60 whitespace-nowrap shrink-0"
            >
              <Sparkles className="w-3 h-3 text-violet-300" />
              <span>AI Lab</span>
              {newResearchCount > 0 && (
                <span className="font-mono text-[10px] text-violet-300">
                  {newResearchCount}
                </span>
              )}
            </button>
          )}
        </div>
      </div>

      {/* Dedicated WebGL Viewport Wrapper */}
      <div className="relative flex-1 min-h-0">
        <div
          ref={mountRef}
          className="w-full h-full"
          aria-label="Interactive 3D AI Headquarters Floor Plan"
        />

        {/* Floating Live Status / Stand-up Readout (above bottom dock, zero backdrop-blur) */}
        {activeFeedBanner && !hudCollapsed && (
          <div className="pointer-events-auto absolute bottom-[62px] left-1/2 -translate-x-1/2 max-w-[92%] sm:max-w-[500px] rounded-xl border border-stone-700/80 bg-[#181513]/95 px-3.5 py-2 text-xs text-stone-200 shadow-xl">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span
                    className="w-2 h-2 rounded-xs shrink-0"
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
                <p className="text-[11px] text-stone-400 truncate mt-0.5">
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

        {/* Collapsible Unified Bottom Camera & Action Dock */}
        <div
          className={`absolute bottom-2.5 left-1/2 -translate-x-1/2 w-max max-w-[94%] transition-transform duration-200 ${
            hudCollapsed ? 'translate-y-[calc(100%-24px)]' : 'translate-y-0'
          }`}
        >
          <div className="flex justify-center">
            <button
              type="button"
              onClick={() => setHudCollapsed((prev) => !prev)}
              className="inline-flex items-center gap-1 rounded-t-md border border-b-0 border-stone-700/80 bg-[#181513]/95 px-3 py-0.5 text-[10px] font-medium text-stone-300 hover:text-white"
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

          <div className="flex flex-wrap items-center justify-center gap-1.5 rounded-xl border border-stone-700/80 bg-[#181513]/95 px-2.5 py-1.5 text-[11px] text-stone-300 shadow-xl">
            <div className="flex flex-wrap items-center gap-1 pr-2 border-r border-stone-800">
              <Compass className="w-3.5 h-3.5 text-stone-400 mr-0.5 hidden sm:inline" />
              {CAMERA_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => handleSelectPreset(preset)}
                  className={`px-2 py-0.5 rounded-md font-medium transition-colors whitespace-nowrap ${
                    activePreset === preset.id
                      ? 'bg-orange-500 text-white'
                      : 'bg-stone-900 text-stone-300 hover:bg-stone-800 hover:text-white'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
              <button
                type="button"
                onClick={() => handleSelectPreset(CAMERA_PRESETS[0])}
                className="p-1 rounded-md bg-stone-900 text-stone-400 hover:bg-stone-800 hover:text-white"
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
                className="inline-flex items-center gap-1 rounded-md border border-stone-700 bg-stone-900 px-2 py-0.5 font-medium text-stone-200 hover:bg-stone-800 disabled:opacity-50 whitespace-nowrap"
              >
                <RefreshCw
                  className={`w-3 h-3 ${deltaSyncing ? 'animate-spin text-sky-400' : ''}`}
                />
                <span>{deltaSyncing ? 'Syncing...' : 'Sync Core'}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
