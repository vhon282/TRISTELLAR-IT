import React, { useEffect, useMemo, useRef, useState } from 'react';
import { RefreshCw, Terminal } from 'lucide-react';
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

interface DeltaPixelOfficeProps {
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

interface StationLayout {
  stationId: string;
  shortLabel: string;
  deskX: number;
  deskY: number;
  seatX: number;
  seatY: number;
  alertX: number;
  alertY: number;
  syncSpotX: number;
  syncSpotY: number;
  facing: 'left' | 'right';
  bubbleSide: 'right' | 'left';
  hairColor: string;
  shirtColor: string;
  accentColor: string;
  deskProp: 'monitors' | 'bench' | 'headset' | 'parts' | 'router' | 'radio';
}

const LOGICAL_WIDTH = 480;
const LOGICAL_HEIGHT = 270;
const SERVER_RACK = { x: 214, y: 26, w: 52, h: 48 };
const RESEARCH_DESK = { x: 215, y: 204, w: 50, h: 24 };
const RESEARCH_AGENT = { x: 240, y: 196 };

const STATION_LAYOUTS: StationLayout[] = [
  {
    stationId: 'assets-fleet',
    shortLabel: 'ASSETS',
    deskX: 34,
    deskY: 42,
    seatX: 88,
    seatY: 58,
    alertX: 112,
    alertY: 64,
    syncSpotX: 192,
    syncSpotY: 78,
    facing: 'left',
    bubbleSide: 'right',
    hairColor: '#292524',
    shirtColor: '#ea580c',
    accentColor: '#fb923c',
    deskProp: 'monitors',
  },
  {
    stationId: 'preventive-maint',
    shortLabel: 'PM OPS',
    deskX: 34,
    deskY: 118,
    seatX: 88,
    seatY: 134,
    alertX: 112,
    alertY: 140,
    syncSpotX: 204,
    syncSpotY: 94,
    facing: 'left',
    bubbleSide: 'right',
    hairColor: '#451a03',
    shirtColor: '#d97706',
    accentColor: '#fcd34d',
    deskProp: 'bench',
  },
  {
    stationId: 'helpdesk-triage',
    shortLabel: 'HELPDESK',
    deskX: 34,
    deskY: 194,
    seatX: 88,
    seatY: 210,
    alertX: 112,
    alertY: 214,
    syncSpotX: 222,
    syncSpotY: 102,
    facing: 'left',
    bubbleSide: 'right',
    hairColor: '#1c1917',
    shirtColor: '#0284c7',
    accentColor: '#38bdf8',
    deskProp: 'headset',
  },
  {
    stationId: 'parts-disposal',
    shortLabel: 'PARTS',
    deskX: 396,
    deskY: 42,
    seatX: 382,
    seatY: 58,
    alertX: 358,
    alertY: 64,
    syncSpotX: 288,
    syncSpotY: 78,
    facing: 'right',
    bubbleSide: 'left',
    hairColor: '#78350f',
    shirtColor: '#059669',
    accentColor: '#34d399',
    deskProp: 'parts',
  },
  {
    stationId: 'wifi-portal',
    shortLabel: 'WI-FI',
    deskX: 396,
    deskY: 118,
    seatX: 382,
    seatY: 134,
    alertX: 358,
    alertY: 140,
    syncSpotX: 276,
    syncSpotY: 94,
    facing: 'right',
    bubbleSide: 'left',
    hairColor: '#1e293b',
    shirtColor: '#7c3aed',
    accentColor: '#a78bfa',
    deskProp: 'router',
  },
  {
    stationId: 'comms-handover',
    shortLabel: 'COMMS',
    deskX: 396,
    deskY: 194,
    seatX: 382,
    seatY: 210,
    alertX: 358,
    alertY: 214,
    syncSpotX: 258,
    syncSpotY: 102,
    facing: 'right',
    bubbleSide: 'left',
    hairColor: '#3f2e21',
    shirtColor: '#0d9488',
    accentColor: '#2dd4bf',
    deskProp: 'radio',
  },
];

interface AgentEntity {
  stationId: string;
  x: number;
  y: number;
  targetX: number;
  targetY: number;
  isMoving: boolean;
  walkPhase: number;
  facing: 'left' | 'right';
  activity: 'typing' | 'writing' | 'roam_ops' | 'check_server' | 'visit_ai';
  nextSwitchTick: number;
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

function findStationForTable(sourceTable: string): string | null {
  const match = MONITOR_STATIONS.find((s) => s.sourceTables.includes(sourceTable));
  return match ? match.id : null;
}

function drawPixelRect(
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

function drawDeskStation(
  ctx: CanvasRenderingContext2D,
  layout: StationLayout,
  snapshot: MonitorStationSnapshot,
  tick: number,
  isHovered: boolean,
  isSelected: boolean
) {
  const { deskX, deskY, facing } = layout;
  const deskW = 50;
  const deskH = 26;

  // Floor mat under station
  drawPixelRect(ctx, deskX - 8, deskY - 6, deskW + 26, deskH + 22, '#292524');
  drawPixelRect(ctx, deskX - 7, deskY - 5, deskW + 24, deskH + 20, '#332e2b');

  if (isHovered || isSelected) {
    ctx.strokeStyle = isSelected ? '#f97316' : '#fb923c';
    ctx.lineWidth = 1;
    ctx.strokeRect(
      Math.round(deskX - 8) + 0.5,
      Math.round(deskY - 6) + 0.5,
      deskW + 25,
      deskH + 21
    );
  }

  // Desk shadow
  drawPixelRect(ctx, deskX + 1, deskY + deskH, deskW, 4, '#1c1917');
  // Desk top surface
  drawPixelRect(ctx, deskX, deskY, deskW, deskH, '#a8a29e');
  drawPixelRect(ctx, deskX + 1, deskY + 1, deskW - 2, deskH - 4, '#d6d3d1');
  drawPixelRect(ctx, deskX, deskY + deskH - 3, deskW, 3, '#78716c');

  // Chair
  const chairX = facing === 'left' ? deskX + deskW + 2 : deskX - 14;
  const chairY = deskY + 7;
  drawPixelRect(ctx, chairX, chairY, 12, 12, '#44403c');
  drawPixelRect(ctx, chairX + 2, chairY + 2, 8, 8, '#57534e');

  // Equipment on desk
  const screenGlow =
    snapshot.status === 'Needs Triage'
      ? tick % 30 < 15
        ? '#f43f5e'
        : '#fb7185'
      : snapshot.status === 'New Deltas'
        ? '#fb923c'
        : tick % 40 < 20
          ? '#38bdf8'
          : '#0ea5e9';

  if (layout.deskProp === 'monitors') {
    // Dual monitor setup + barcode unit
    drawPixelRect(ctx, deskX + 6, deskY + 4, 16, 11, '#1c1917');
    drawPixelRect(ctx, deskX + 7, deskY + 5, 14, 8, screenGlow);
    drawPixelRect(ctx, deskX + 24, deskY + 4, 16, 11, '#1c1917');
    drawPixelRect(ctx, deskX + 25, deskY + 5, 14, 8, screenGlow);
    drawPixelRect(ctx, deskX + 12, deskY + 18, 22, 4, '#57534e');
  } else if (layout.deskProp === 'bench') {
    // PM laptop + yellow diagnostic clipboard
    drawPixelRect(ctx, deskX + 7, deskY + 5, 18, 12, '#1c1917');
    drawPixelRect(ctx, deskX + 8, deskY + 6, 16, 9, screenGlow);
    drawPixelRect(ctx, deskX + 30, deskY + 6, 12, 14, '#fef08a');
    drawPixelRect(ctx, deskX + 33, deskY + 4, 6, 3, '#78716c');
    drawPixelRect(ctx, deskX + 32, deskY + 10, 8, 2, '#a16207');
    drawPixelRect(ctx, deskX + 32, deskY + 14, 6, 2, '#a16207');
  } else if (layout.deskProp === 'headset') {
    // Support monitor + branch hotline phone + keyboard
    drawPixelRect(ctx, deskX + 8, deskY + 4, 20, 12, '#1c1917');
    drawPixelRect(ctx, deskX + 9, deskY + 5, 18, 9, screenGlow);
    drawPixelRect(ctx, deskX + 33, deskY + 6, 10, 13, '#292524');
    drawPixelRect(ctx, deskX + 35, deskY + 8, 6, 4, '#38bdf8');
    drawPixelRect(ctx, deskX + 10, deskY + 18, 16, 4, '#44403c');
  } else if (layout.deskProp === 'parts') {
    // Inventory terminal + spare SSD/battery tray
    drawPixelRect(ctx, deskX + 24, deskY + 4, 18, 12, '#1c1917');
    drawPixelRect(ctx, deskX + 25, deskY + 5, 16, 9, screenGlow);
    drawPixelRect(ctx, deskX + 6, deskY + 5, 14, 15, '#57534e');
    drawPixelRect(ctx, deskX + 8, deskY + 7, 4, 5, '#fb923c');
    drawPixelRect(ctx, deskX + 14, deskY + 7, 4, 5, '#34d399');
    drawPixelRect(ctx, deskX + 8, deskY + 14, 10, 4, '#a8a29e');
  } else if (layout.deskProp === 'router') {
    // Ruijie Wi-Fi AP + antenna + portal monitor
    drawPixelRect(ctx, deskX + 24, deskY + 4, 18, 12, '#1c1917');
    drawPixelRect(ctx, deskX + 25, deskY + 5, 16, 9, screenGlow);
    drawPixelRect(ctx, deskX + 6, deskY + 10, 14, 8, '#f5f5f4');
    drawPixelRect(ctx, deskX + 8, deskY + 3, 2, 7, '#292524');
    drawPixelRect(ctx, deskX + 16, deskY + 3, 2, 7, '#292524');
    drawPixelRect(ctx, deskX + 11, deskY + 13, 3, 2, tick % 24 < 12 ? '#22c55e' : '#38bdf8');
  } else {
    // Radio base station + chat screen
    drawPixelRect(ctx, deskX + 24, deskY + 4, 18, 12, '#1c1917');
    drawPixelRect(ctx, deskX + 25, deskY + 5, 16, 9, screenGlow);
    drawPixelRect(ctx, deskX + 6, deskY + 8, 14, 11, '#292524');
    drawPixelRect(ctx, deskX + 8, deskY + 2, 2, 6, '#57534e');
    drawPixelRect(ctx, deskX + 8, deskY + 10, 6, 4, '#2dd4bf');
  }

  // Station floor nameplate + status LED dot
  const labelY = deskY + deskH + 5;
  drawPixelRect(ctx, deskX + 2, labelY, deskW - 4, 10, '#1c1917');
  const ledColor =
    snapshot.status === 'Needs Triage'
      ? '#f43f5e'
      : snapshot.status === 'New Deltas'
        ? '#f97316'
        : '#22c55e';
  drawPixelRect(ctx, deskX + 5, labelY + 3, 4, 4, ledColor);

  ctx.fillStyle = '#e7e5e4';
  ctx.font = 'bold 6px monospace';
  ctx.textBaseline = 'middle';
  ctx.fillText(layout.shortLabel, deskX + 11, labelY + 5);
}

function drawServerRack(
  ctx: CanvasRenderingContext2D,
  tick: number,
  deltaSyncing: boolean,
  hasError: boolean,
  isHovered: boolean
) {
  const { x, y, w, h } = SERVER_RACK;

  // Floor pad
  drawPixelRect(ctx, x - 12, y - 4, w + 24, h + 16, '#292524');
  drawPixelRect(ctx, x - 10, y - 2, w + 20, h + 12, '#3b3734');

  if (isHovered) {
    ctx.strokeStyle = '#fb923c';
    ctx.lineWidth = 1;
    ctx.strokeRect(Math.round(x - 10) + 0.5, Math.round(y - 2) + 0.5, w + 19, h + 11);
  }

  // Outer rack frame
  drawPixelRect(ctx, x, y, w, h, '#0c0a09');
  drawPixelRect(ctx, x + 2, y + 2, w - 4, h - 4, '#1c1917');

  // Top banner bar
  drawPixelRect(ctx, x + 4, y + 4, w - 8, 6, deltaSyncing ? '#ea580c' : '#44403c');
  ctx.fillStyle = '#fafaf9';
  ctx.font = 'bold 5px monospace';
  ctx.textBaseline = 'middle';
  ctx.fillText('DELTA SYNC', x + 7, y + 7);

  // Server blades (5 slots)
  for (let i = 0; i < 5; i += 1) {
    const bladeY = y + 13 + i * 6;
    drawPixelRect(ctx, x + 5, bladeY, w - 10, 4, '#292524');
    // Activity LEDs
    const activeSweep = deltaSyncing && (Math.floor(tick / 5) + i) % 5 === 0;
    const led1 = hasError
      ? '#f43f5e'
      : deltaSyncing
        ? activeSweep
          ? '#38bdf8'
          : '#fb923c'
        : '#22c55e';
    const led2 = deltaSyncing ? (tick % 12 < 6 ? '#facc15' : '#38bdf8') : '#57534e';
    drawPixelRect(ctx, x + 7, bladeY + 1, 3, 2, led1);
    drawPixelRect(ctx, x + 12, bladeY + 1, 3, 2, led2);
    // Vent slots
    drawPixelRect(ctx, x + 20, bladeY + 1, w - 27, 2, '#44403c');
  }
}

function drawResearchStation(
  ctx: CanvasRenderingContext2D,
  tick: number,
  researching: boolean,
  newResearchCount: number,
  isHovered: boolean
) {
  const { x, y, w, h } = RESEARCH_DESK;
  const ax = RESEARCH_AGENT.x;
  const ay = RESEARCH_AGENT.y;

  // Floor mat under AI Research zone
  drawPixelRect(ctx, x - 8, y - 16, w + 16, h + 30, '#231f28');
  drawPixelRect(ctx, x - 7, y - 15, w + 14, h + 28, '#2b2533');

  if (isHovered) {
    ctx.strokeStyle = '#a78bfa';
    ctx.lineWidth = 1;
    ctx.strokeRect(
      Math.round(x - 8) + 0.5,
      Math.round(y - 16) + 0.5,
      w + 15,
      h + 29
    );
  }

  // Researcher chair behind desk
  drawPixelRect(ctx, ax - 6, y - 8, 12, 8, '#3b0764');

  // Researcher pixel sprite (standing/seated behind desk)
  const bob = researching ? (tick % 16 < 8 ? -1 : 0) : 0;
  const typingFrame = !researching ? Math.floor(tick / 14) % 2 : 0;
  const bodyY = ay - 14 + bob;

  // Lab/IT Coat + Violet Shirt
  drawPixelRect(ctx, ax - 5, bodyY + 7, 10, 7, '#6d28d9');
  drawPixelRect(ctx, ax - 2, bodyY + 8, 4, 5, '#c4b5fd');
  // Arms typing or raised slightly during active research
  if (researching) {
    drawPixelRect(ctx, ax - 7, bodyY + 6, 2, 5, '#6d28d9');
    drawPixelRect(ctx, ax + 5, bodyY + 6, 2, 5, '#6d28d9');
  } else {
    drawPixelRect(ctx, ax - 7, bodyY + 8 + typingFrame, 2, 4, '#6d28d9');
    drawPixelRect(ctx, ax + 5, bodyY + 9 - typingFrame, 2, 4, '#6d28d9');
  }
  // Head & Glasses
  drawPixelRect(ctx, ax - 4, bodyY + 1, 8, 6, '#f5d0b5');
  drawPixelRect(ctx, ax - 5, bodyY - 1, 10, 3, '#1e1b4b');
  drawPixelRect(ctx, ax - 3, bodyY + 3, 2, 2, '#38bdf8');
  drawPixelRect(ctx, ax + 1, bodyY + 3, 2, 2, '#38bdf8');

  // Desk shadow & surface
  drawPixelRect(ctx, x + 1, y + h, w, 3, '#1c1917');
  drawPixelRect(ctx, x, y, w, h, '#78716c');
  drawPixelRect(ctx, x + 1, y + 1, w - 2, h - 4, '#d6d3d1');
  drawPixelRect(ctx, x, y + h - 3, w, 3, '#57534e');

  // Research terminal + stacked notebooks
  const screenColor = researching
    ? tick % 14 < 7
      ? '#38bdf8'
      : '#a855f7'
    : newResearchCount > 0
      ? '#fb923c'
      : '#8b5cf6';
  drawPixelRect(ctx, x + 16, y + 3, 18, 12, '#1c1917');
  drawPixelRect(ctx, x + 17, y + 4, 16, 9, screenColor);
  // Book/blueprint stack on left
  drawPixelRect(ctx, x + 4, y + 6, 9, 10, '#312e81');
  drawPixelRect(ctx, x + 5, y + 8, 7, 2, '#93c5fd');
  drawPixelRect(ctx, x + 5, y + 12, 7, 2, '#c4b5fd');
  // Coffee mug on right
  drawPixelRect(ctx, x + 38, y + 8, 6, 7, '#f5f5f4');
  drawPixelRect(ctx, x + 39, y + 9, 4, 2, '#78350f');

  // Nameplate + status LED
  const labelY = y + h + 4;
  drawPixelRect(ctx, x + 2, labelY, w - 4, 9, '#1c1917');
  const ledColor = researching
    ? tick % 16 < 8
      ? '#38bdf8'
      : '#a855f7'
    : newResearchCount > 0
      ? '#f97316'
      : '#22c55e';
  drawPixelRect(ctx, x + 5, labelY + 3, 3, 3, ledColor);
  ctx.fillStyle = '#e7e5e4';
  ctx.font = 'bold 5px monospace';
  ctx.textBaseline = 'middle';
  ctx.fillText('AI RESEARCH', x + 10, labelY + 5);

  if (researching || newResearchCount > 0) {
    drawEmoteBubble(ctx, ax, bodyY, researching ? 'sync' : 'lightbulb', tick);
  }
}

function drawEmoteBubble(
  ctx: CanvasRenderingContext2D,
  cx: number,
  topY: number,
  kind: 'sync' | 'warning' | 'lightbulb',
  tick: number
) {
  const bob = Math.round(Math.sin(tick * 0.14) * 1.5);
  const bx = Math.round(cx - 8);
  const by = Math.round(topY - 18 + bob);

  // Pixel speech bubble container
  drawPixelRect(ctx, bx, by, 16, 13, '#1c1917');
  drawPixelRect(ctx, bx + 1, by + 1, 14, 11, '#fafaf9');
  // Tail
  drawPixelRect(ctx, bx + 6, by + 13, 4, 2, '#1c1917');
  drawPixelRect(ctx, bx + 7, by + 12, 2, 2, '#fafaf9');

  if (kind === 'sync') {
    // Rotating/bouncing wrench & sync pixel icon
    drawPixelRect(ctx, bx + 4, by + 3, 8, 2, '#ea580c');
    drawPixelRect(ctx, bx + 9, by + 2, 3, 3, '#ea580c');
    drawPixelRect(ctx, bx + 6, by + 5, 3, 5, '#0284c7');
    drawPixelRect(ctx, bx + 4, by + 8, 7, 2, '#0284c7');
  } else if (kind === 'warning') {
    // Exclamation mark warning triangle
    drawPixelRect(ctx, bx + 7, by + 2, 2, 5, '#e11d48');
    drawPixelRect(ctx, bx + 7, by + 8, 2, 2, '#e11d48');
    drawPixelRect(ctx, bx + 3, by + 9, 10, 1, '#f59e0b');
  } else {
    // Glowing lightbulb
    drawPixelRect(ctx, bx + 6, by + 2, 4, 4, '#f59e0b');
    drawPixelRect(ctx, bx + 5, by + 3, 6, 3, '#facc15');
    drawPixelRect(ctx, bx + 6, by + 7, 4, 2, '#78716c');
    drawPixelRect(ctx, bx + 7, by + 9, 2, 1, '#57534e');
  }
}

function drawAgentSprite(
  ctx: CanvasRenderingContext2D,
  agent: AgentEntity,
  layout: StationLayout,
  status: StationLiveStatus,
  deltaSyncing: boolean,
  tick: number,
  isHovered: boolean
) {
  const x = Math.round(agent.x);
  const y = Math.round(agent.y);
  const isWalking = agent.isMoving;
  const stepFrame = isWalking ? Math.floor(agent.walkPhase) % 2 : 0;
  const typingFrame = !isWalking && !deltaSyncing && status === 'Idle' ? Math.floor(tick / 12) % 2 : 0;
  const alertBounce =
    !isWalking && !deltaSyncing && status !== 'Idle'
      ? tick % 36 < 18
        ? -1
        : 0
      : 0;

  // Ground shadow
  drawPixelRect(ctx, x - 6, y + 6, 12, 3, 'rgba(0,0,0,0.35)');

  if (isHovered) {
    ctx.strokeStyle = '#fb923c';
    ctx.lineWidth = 1;
    ctx.strokeRect(x - 8 + 0.5, y - 16 + 0.5, 16, 24);
  }

  const bodyY = y - 14 + alertBounce;

  // Legs (walking vs seated/standing)
  if (isWalking) {
    if (stepFrame === 0) {
      drawPixelRect(ctx, x - 4, bodyY + 14, 3, 5, '#1e293b');
      drawPixelRect(ctx, x + 1, bodyY + 14, 3, 4, '#334155');
    } else {
      drawPixelRect(ctx, x - 4, bodyY + 14, 3, 4, '#334155');
      drawPixelRect(ctx, x + 1, bodyY + 14, 3, 5, '#1e293b');
    }
  } else {
    drawPixelRect(ctx, x - 4, bodyY + 14, 3, 4, '#1e293b');
    drawPixelRect(ctx, x + 1, bodyY + 14, 3, 4, '#1e293b');
  }

  // Torso / IT shirt
  drawPixelRect(ctx, x - 5, bodyY + 7, 10, 7, layout.shirtColor);
  drawPixelRect(ctx, x - 2, bodyY + 8, 4, 5, layout.accentColor);

  // Arms (typing wiggle when idle, raised slightly on alert, swinging on walk)
  if (isWalking) {
    const leftArmY = stepFrame === 0 ? bodyY + 7 : bodyY + 9;
    const rightArmY = stepFrame === 0 ? bodyY + 9 : bodyY + 7;
    drawPixelRect(ctx, x - 7, leftArmY, 2, 5, layout.shirtColor);
    drawPixelRect(ctx, x + 5, rightArmY, 2, 5, layout.shirtColor);
  } else if (!deltaSyncing && status !== 'Idle') {
    drawPixelRect(ctx, x - 7, bodyY + 5, 2, 5, layout.shirtColor);
    drawPixelRect(ctx, x + 5, bodyY + 5, 2, 5, layout.shirtColor);
    drawPixelRect(ctx, x - 7, bodyY + 4, 2, 2, '#f5d0b5');
    drawPixelRect(ctx, x + 5, bodyY + 4, 2, 2, '#f5d0b5');
  } else if (agent.activity === 'writing' && !deltaSyncing) {
    const scribble = Math.floor(tick / 8) % 2;
    drawPixelRect(ctx, x - 7, bodyY + 8, 2, 4, layout.shirtColor);
    drawPixelRect(ctx, x + 5, bodyY + 7 + scribble, 2, 4, layout.shirtColor);
    // Small white notepad + orange pen
    drawPixelRect(ctx, x - 1, bodyY + 9, 5, 4, '#f8fafc');
    drawPixelRect(ctx, x + 4, bodyY + 8 + scribble, 2, 1, '#f97316');
  } else {
    const armOffset = typingFrame === 0 ? 0 : 1;
    drawPixelRect(ctx, x - 7, bodyY + 8 + armOffset, 2, 4, layout.shirtColor);
    drawPixelRect(ctx, x + 5, bodyY + 9 - armOffset, 2, 4, layout.shirtColor);
  }

  // Head
  drawPixelRect(ctx, x - 4, bodyY + 1, 8, 6, '#f5d0b5');
  // Hair
  drawPixelRect(ctx, x - 5, bodyY - 1, 10, 3, layout.hairColor);
  drawPixelRect(ctx, x - 5, bodyY + 1, 2, 2, layout.hairColor);
  drawPixelRect(ctx, x + 3, bodyY + 1, 2, 2, layout.hairColor);

  // Eyes (facing left/right)
  const eyeOffsetX = agent.facing === 'left' ? -1 : 1;
  drawPixelRect(ctx, x - 2 + eyeOffsetX, bodyY + 3, 1, 2, '#1c1917');
  drawPixelRect(ctx, x + 1 + eyeOffsetX, bodyY + 3, 1, 2, '#1c1917');

  // IT Headset mic accent on Helpdesk & Comms agents
  if (layout.deskProp === 'headset' || layout.deskProp === 'radio') {
    drawPixelRect(ctx, x - 5, bodyY + 2, 1, 3, '#38bdf8');
    drawPixelRect(ctx, x + 4, bodyY + 2, 1, 3, '#38bdf8');
  }

  // Emote bubble
  if (deltaSyncing) {
    drawEmoteBubble(ctx, x, bodyY, 'sync', tick);
  } else if (status === 'Needs Triage') {
    drawEmoteBubble(ctx, x, bodyY, 'warning', tick);
  } else if (status === 'New Deltas') {
    drawEmoteBubble(ctx, x, bodyY, 'lightbulb', tick);
  }
}

export const DeltaPixelOffice: React.FC<DeltaPixelOfficeProps> = ({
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
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const snapshots = useMemo(
    () => buildStationSnapshots(deltas, monitorState),
    [deltas, monitorState]
  );

  const snapshotMap = useMemo(() => {
    const map = new Map<string, MonitorStationSnapshot>();
    for (const snap of snapshots) {
      map.set(snap.id, snap);
    }
    return map;
  }, [snapshots]);

  const [hoveredStationId, setHoveredStationId] = useState<string | null>(null);
  const [hoveredServer, setHoveredServer] = useState(false);
  const [hoveredResearch, setHoveredResearch] = useState(false);

  const snapshotsRef = useRef(snapshotMap);
  const deltaSyncingRef = useRef(deltaSyncing);
  const hoveredStationRef = useRef(hoveredStationId);
  const hoveredServerRef = useRef(hoveredServer);
  const hoveredResearchRef = useRef(hoveredResearch);
  const selectedStationRef = useRef(selectedStationId);
  const hasErrorRef = useRef(Boolean(monitorState?.lastError));
  const researchingRef = useRef(researching);
  const newResearchCountRef = useRef(newResearchCount);

  useEffect(() => {
    snapshotsRef.current = snapshotMap;
  }, [snapshotMap]);

  useEffect(() => {
    deltaSyncingRef.current = deltaSyncing;
  }, [deltaSyncing]);

  useEffect(() => {
    hoveredStationRef.current = hoveredStationId;
  }, [hoveredStationId]);

  useEffect(() => {
    hoveredServerRef.current = hoveredServer;
  }, [hoveredServer]);

  useEffect(() => {
    hoveredResearchRef.current = hoveredResearch;
  }, [hoveredResearch]);

  useEffect(() => {
    selectedStationRef.current = selectedStationId;
  }, [selectedStationId]);

  useEffect(() => {
    hasErrorRef.current = Boolean(monitorState?.lastError);
  }, [monitorState?.lastError]);

  useEffect(() => {
    researchingRef.current = researching;
  }, [researching]);

  useEffect(() => {
    newResearchCountRef.current = newResearchCount;
  }, [newResearchCount]);

  const agentsRef = useRef<AgentEntity[]>(
    STATION_LAYOUTS.map((layout, idx) => ({
      stationId: layout.stationId,
      x: layout.seatX,
      y: layout.seatY,
      targetX: layout.seatX,
      targetY: layout.seatY,
      isMoving: false,
      walkPhase: 0,
      facing: layout.facing,
      activity: idx % 2 === 0 ? 'writing' : 'typing',
      nextSwitchTick: 90 + idx * 75,
    }))
  );

  // Track percentage coordinates for crisp DOM speech bubbles on unacknowledged stations
  const [agentPositions, setAgentPositions] = useState<
    Record<string, { leftPct: number; topPct: number }>
  >(() => {
    const init: Record<string, { leftPct: number; topPct: number }> = {};
    for (const l of STATION_LAYOUTS) {
      init[l.stationId] = {
        leftPct: (l.seatX / LOGICAL_WIDTH) * 100,
        topPct: (l.seatY / LOGICAL_HEIGHT) * 100,
      };
    }
    return init;
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    let rafId = 0;
    let tick = 0;

    const renderFrame = () => {
      tick += 1;
      const isSyncing = deltaSyncingRef.current;
      const snapLookup = snapshotsRef.current;

      // Update agent targets and positions
      const agents = agentsRef.current;
      let movedAny = false;

      for (let i = 0; i < agents.length; i += 1) {
        const agent = agents[i];
        const layout = STATION_LAYOUTS[i];
        const snap = snapLookup.get(agent.stationId);
        const status: StationLiveStatus = snap?.status || 'Idle';

        if (isSyncing) {
          agent.targetX = layout.syncSpotX;
          agent.targetY = layout.syncSpotY;
        } else if (status !== 'Idle') {
          agent.targetX = layout.alertX;
          agent.targetY = layout.alertY;
          agent.activity = tick % 240 < 120 ? 'writing' : 'typing';
        } else {
          if (tick >= agent.nextSwitchTick) {
            const cycle: AgentEntity['activity'][] = [
              'typing',
              'writing',
              'roam_ops',
              'check_server',
              'visit_ai',
            ];
            const nextIndex = (cycle.indexOf(agent.activity) + 1 + (i % 2)) % cycle.length;
            agent.activity = cycle[nextIndex];
            agent.nextSwitchTick = tick + 260 + ((i * 65) % 180);
          }

          if (agent.activity === 'roam_ops') {
            agent.targetX = 206 + (i % 3) * 32;
            agent.targetY = 152 + Math.floor(i / 3) * 26;
          } else if (agent.activity === 'check_server') {
            agent.targetX = layout.syncSpotX;
            agent.targetY = layout.syncSpotY;
          } else if (agent.activity === 'visit_ai') {
            agent.targetX = 204 + (i % 2) * 72;
            agent.targetY = 208;
          } else if (agent.activity === 'writing') {
            agent.targetX = layout.seatX + (layout.facing === 'left' ? 8 : -8);
            agent.targetY = layout.seatY + 4;
          } else {
            agent.targetX = layout.seatX;
            agent.targetY = layout.seatY;
          }
        }

        const dx = agent.targetX - agent.x;
        const dy = agent.targetY - agent.y;
        const dist = Math.hypot(dx, dy);

        if (prefersReducedMotion || dist <= 1.2) {
          if (dist > 0.1) movedAny = true;
          agent.x = agent.targetX;
          agent.y = agent.targetY;
          agent.isMoving = false;
          agent.facing = isSyncing
            ? agent.x < 240
              ? 'right'
              : 'left'
            : layout.facing;
        } else {
          const speed = 1.6;
          agent.x += (dx / dist) * speed;
          agent.y += (dy / dist) * speed;
          agent.isMoving = true;
          agent.walkPhase += 0.24;
          agent.facing = dx < 0 ? 'left' : 'right';
          movedAny = true;
        }
      }

      // Sync DOM speech bubble overlay positions cleanly when moving or every ~20 frames
      if (movedAny || tick % 20 === 1) {
        const nextPos: Record<string, { leftPct: number; topPct: number }> = {};
        for (const a of agents) {
          nextPos[a.stationId] = {
            leftPct: (a.x / LOGICAL_WIDTH) * 100,
            topPct: (a.y / LOGICAL_HEIGHT) * 100,
          };
        }
        setAgentPositions(nextPos);
      }

      // Clear & draw IT Operations Pixel Floor Plan
      ctx.imageSmoothingEnabled = false;
      drawPixelRect(ctx, 0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT, '#1c1917');

      // Checkerboard floor tiles
      for (let ty = 16; ty < LOGICAL_HEIGHT - 8; ty += 16) {
        for (let tx = 8; tx < LOGICAL_WIDTH - 8; tx += 16) {
          const isAlt = ((tx / 16) + (ty / 16)) % 2 === 0;
          drawPixelRect(ctx, tx, ty, 15, 15, isAlt ? '#262321' : '#221f1d');
        }
      }

      // Top office wall & header strip
      drawPixelRect(ctx, 0, 0, LOGICAL_WIDTH, 18, '#0c0a09');
      drawPixelRect(ctx, 0, 17, LOGICAL_WIDTH, 2, '#44403c');
      ctx.fillStyle = '#a8a29e';
      ctx.font = 'bold 6px monospace';
      ctx.textBaseline = 'middle';
      ctx.fillText('TRISTELLAR IT OPS FLOOR · LIVE DELTA MONITOR', 12, 9);

      // Floor cable conduits linking each desk to Central Delta Sync Rack
      for (const layout of STATION_LAYOUTS) {
        const deskCenterX = layout.facing === 'left' ? layout.deskX + 50 : layout.deskX;
        const deskCenterY = layout.deskY + 13;
        const rackAnchorX = 240;
        const rackAnchorY = 74;

        const conduitColor = isSyncing
          ? tick % 14 < 7
            ? '#f97316'
            : '#38bdf8'
          : '#3f3b38';

        // L-shaped pixel conduit
        const midX = layout.facing === 'left' ? 168 : 312;
        const minX1 = Math.min(deskCenterX, midX);
        drawPixelRect(ctx, minX1, deskCenterY, Math.abs(midX - deskCenterX), 2, conduitColor);
        const minY = Math.min(deskCenterY, rackAnchorY);
        drawPixelRect(ctx, midX, minY, 2, Math.abs(rackAnchorY - deskCenterY) + 2, conduitColor);
        const minX2 = Math.min(midX, rackAnchorX);
        drawPixelRect(ctx, minX2, rackAnchorY, Math.abs(rackAnchorX - midX), 2, conduitColor);
      }

      // Central lounge/walkway rug
      drawPixelRect(ctx, 186, 118, 108, 120, '#292524');
      drawPixelRect(ctx, 188, 120, 104, 116, '#2d2825');
      // Subtle floor emblem inside walkway
      ctx.fillStyle = '#44403c';
      ctx.font = 'bold 6px monospace';
      ctx.fillText('OPS FLOOR', 218, 142);

      // Potted pixel plants near corners
      const plantCoords = [
        [152, 24],
        [320, 24],
        [152, 244],
        [320, 244],
      ];
      for (const [px, py] of plantCoords) {
        drawPixelRect(ctx, px, py + 6, 8, 6, '#9a3412');
        drawPixelRect(ctx, px - 1, py + 1, 10, 6, '#15803d');
        drawPixelRect(ctx, px + 1, py - 1, 6, 4, '#22c55e');
      }

      // Central Delta Sync Server Rack
      drawServerRack(
        ctx,
        tick,
        isSyncing,
        hasErrorRef.current,
        hoveredServerRef.current
      );

      // AI Improvement Research Station
      drawResearchStation(
        ctx,
        tick,
        researchingRef.current,
        newResearchCountRef.current,
        hoveredResearchRef.current
      );

      // Desks
      for (const layout of STATION_LAYOUTS) {
        const snap = snapLookup.get(layout.stationId) || {
          id: layout.stationId,
          name: layout.shortLabel,
          role: '',
          sourceTables: [],
          status: 'Idle' as StationLiveStatus,
          unacknowledgedCount: 0,
          criticalOrWarningCount: 0,
          resolvedCount: 0,
          totalCount: 0,
          latestDelta: null,
          lastActivityAt: null,
        };
        drawDeskStation(
          ctx,
          layout,
          snap,
          tick,
          hoveredStationRef.current === layout.stationId,
          selectedStationRef.current === layout.stationId
        );
      }

      // Agents (sorted by Y for proper overlap depth)
      const sortedIndices = agents
        .map((a, idx) => ({ y: a.y, idx }))
        .sort((a, b) => a.y - b.y);

      for (const item of sortedIndices) {
        const agent = agents[item.idx];
        const layout = STATION_LAYOUTS[item.idx];
        const snap = snapLookup.get(agent.stationId);
        const status: StationLiveStatus = snap?.status || 'Idle';
        drawAgentSprite(
          ctx,
          agent,
          layout,
          status,
          isSyncing,
          tick,
          hoveredStationRef.current === agent.stationId
        );
      }

      rafId = window.requestAnimationFrame(renderFrame);
    };

    rafId = window.requestAnimationFrame(renderFrame);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, []);

  const hitTestCanvas = (
    clientX: number,
    clientY: number
  ): { stationId: string | null; serverHit: boolean; researchHit: boolean } => {
    const canvas = canvasRef.current;
    if (!canvas) return { stationId: null, serverHit: false, researchHit: false };
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) {
      return { stationId: null, serverHit: false, researchHit: false };
    }

    const lx = ((clientX - rect.left) / rect.width) * LOGICAL_WIDTH;
    const ly = ((clientY - rect.top) / rect.height) * LOGICAL_HEIGHT;

    if (
      lx >= SERVER_RACK.x - 12 &&
      lx <= SERVER_RACK.x + SERVER_RACK.w + 12 &&
      ly >= SERVER_RACK.y - 4 &&
      ly <= SERVER_RACK.y + SERVER_RACK.h + 14
    ) {
      return { stationId: null, serverHit: true, researchHit: false };
    }

    if (
      lx >= RESEARCH_DESK.x - 10 &&
      lx <= RESEARCH_DESK.x + RESEARCH_DESK.w + 10 &&
      ly >= RESEARCH_DESK.y - 22 &&
      ly <= RESEARCH_DESK.y + RESEARCH_DESK.h + 16
    ) {
      return { stationId: null, serverHit: false, researchHit: true };
    }

    // Check agent sprites first
    for (const agent of agentsRef.current) {
      if (
        lx >= agent.x - 14 &&
        lx <= agent.x + 14 &&
        ly >= agent.y - 24 &&
        ly <= agent.y + 12
      ) {
        return { stationId: agent.stationId, serverHit: false, researchHit: false };
      }
    }

    // Check desk zones
    for (const layout of STATION_LAYOUTS) {
      if (
        lx >= layout.deskX - 10 &&
        lx <= layout.deskX + 68 &&
        ly >= layout.deskY - 8 &&
        ly <= layout.deskY + 42
      ) {
        return { stationId: layout.stationId, serverHit: false, researchHit: false };
      }
    }

    return { stationId: null, serverHit: false, researchHit: false };
  };

  const handleCanvasMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const hit = hitTestCanvas(e.clientX, e.clientY);
    setHoveredStationId(hit.stationId);
    setHoveredServer(hit.serverHit);
    setHoveredResearch(hit.researchHit);
  };

  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const hit = hitTestCanvas(e.clientX, e.clientY);
    if (hit.stationId) {
      onSelectStation(hit.stationId);
    } else if (hit.researchHit && onOpenResearch) {
      onOpenResearch();
    } else if (hit.serverHit && onTriggerSync && !deltaSyncing) {
      onTriggerSync();
    }
  };

  const recentEvents = useMemo(() => deltas.slice(0, compact ? 4 : 6), [deltas, compact]);
  const hoveredSnapshot = hoveredStationId ? snapshotMap.get(hoveredStationId) || null : null;

  return (
    <div className="space-y-3">
      {/* Top Bar: Legend + Sync Action */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-stone-500 dark:text-stone-400">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="inline-flex items-center gap-1.5 font-medium text-stone-700 dark:text-stone-300">
            <span className="w-2 h-2 rounded-full bg-emerald-500" aria-hidden="true" />
            Idle (at desk)
          </span>
          <span className="inline-flex items-center gap-1.5 font-medium text-orange-700 dark:text-orange-300">
            <span className="w-2 h-2 rounded-full bg-orange-500" aria-hidden="true" />
            New Deltas
          </span>
          <span className="inline-flex items-center gap-1.5 font-medium text-rose-700 dark:text-rose-300">
            <span className="w-2 h-2 rounded-full bg-rose-500" aria-hidden="true" />
            Needs Triage
          </span>
          {deltaSyncing && (
            <span className="font-mono text-sky-600 dark:text-sky-400 font-semibold">
              Agents walking to Delta Sync Rack...
            </span>
          )}
        </div>

        {onTriggerSync && (
          <button
            type="button"
            onClick={onTriggerSync}
            disabled={deltaSyncing}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-700 dark:text-stone-200 hover:bg-stone-50 dark:hover:bg-stone-800 disabled:opacity-60 transition-colors whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${deltaSyncing ? 'animate-spin' : ''}`} />
            <span>{deltaSyncing ? 'Syncing Deltas...' : 'Sync Delta Rack'}</span>
          </button>
        )}
      </div>

      {/* Pixel-Art IT Operations Floor Canvas + Crisp Speech Bubble Overlays */}
      <div className="relative w-full rounded-xl overflow-hidden border border-stone-800 bg-stone-950 shadow-inner">
        <div className="relative w-full aspect-[16/9]">
          <canvas
            ref={canvasRef}
            width={LOGICAL_WIDTH}
            height={LOGICAL_HEIGHT}
            onMouseMove={handleCanvasMove}
            onMouseLeave={() => {
              setHoveredStationId(null);
              setHoveredServer(false);
              setHoveredResearch(false);
            }}
            onClick={handleCanvasClick}
            style={{ imageRendering: 'pixelated' }}
            className={`w-full h-full block ${
              hoveredStationId || hoveredServer || hoveredResearch
                ? 'cursor-pointer'
                : 'cursor-default'
            }`}
            aria-label="Interactive Pixel-Art IT Office Delta Monitor Floor Plan"
          />

          {/* Concise Speech Bubbles for stations with unacknowledged deltas */}
          {!deltaSyncing &&
            STATION_LAYOUTS.map((layout) => {
              const snap = snapshotMap.get(layout.stationId);
              if (!snap || snap.unacknowledgedCount === 0 || !snap.latestDelta) {
                return null;
              }
              const pos = agentPositions[layout.stationId];
              if (!pos) return null;

              const isCriticalOrWarn = snap.status === 'Needs Triage';
              return (
                <button
                  key={layout.stationId}
                  type="button"
                  onClick={() => onSelectStation(layout.stationId)}
                  style={{
                    left: `${pos.leftPct}%`,
                    top: `${pos.topPct}%`,
                  }}
                  className={`hidden sm:block absolute z-10 -translate-y-1/2 max-w-[175px] px-2.5 py-1.5 rounded-lg border text-left shadow-md transition-transform hover:scale-[1.03] ${
                    layout.bubbleSide === 'right'
                      ? 'translate-x-5'
                      : '-translate-x-[calc(100%+20px)]'
                  } ${
                    isCriticalOrWarn
                      ? 'bg-rose-950/95 border-rose-500/70 text-rose-100'
                      : 'bg-stone-900/95 border-orange-400/70 text-stone-100'
                  }`}
                >
                  <p className="text-[10px] font-mono font-bold uppercase tracking-wide text-orange-300 leading-none mb-0.5">
                    {snap.unacknowledgedCount} pending · {snap.name.replace(' Agent', '')}
                  </p>
                  <p className="text-[11px] leading-snug line-clamp-2 text-stone-100">
                    {snap.latestDelta.summary}
                  </p>
                </button>
              );
            })}

          {/* Hover Tooltip for Idle Stations or Central Server Rack */}
          {hoveredServer && (
            <div className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 px-3 py-1.5 rounded-md bg-stone-900/95 border border-stone-700 text-[11px] text-stone-200 shadow-lg whitespace-nowrap">
              Delta Sync Server · Watermark:{' '}
              <span className="font-mono text-orange-300">
                {formatCompactTime(monitorState?.lastCheckedAt)}
              </span>
              {onTriggerSync ? ' (click to sync)' : ''}
            </div>
          )}

          {hoveredResearch && !hoveredServer && (
            <div className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 px-3 py-1.5 rounded-md bg-stone-900/95 border border-violet-500/60 text-[11px] text-stone-200 shadow-lg whitespace-nowrap">
              <strong className="text-violet-300">AI Improvement Researcher</strong> ·{' '}
              {researching
                ? 'Researching web & CMMS bottlenecks...'
                : newResearchCount > 0
                  ? `${newResearchCount} new proposal(s) ready`
                  : 'Always-on improvement watcher'}{' '}
              · Click to open
            </div>
          )}

          {hoveredSnapshot &&
            hoveredSnapshot.unacknowledgedCount === 0 &&
            !hoveredServer &&
            !hoveredResearch && (
            <div className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 px-3 py-1.5 rounded-md bg-stone-900/95 border border-stone-700 text-[11px] text-stone-200 shadow-lg max-w-xs truncate">
              <strong className="text-white">{hoveredSnapshot.name}</strong> ·{' '}
              <span className="text-emerald-400">{hoveredSnapshot.status}</span> · Click to view alerts
            </div>
          )}
        </div>

        {/* Accessible Quick-Select Station Bar (also great on narrow mobile screens) */}
        <div className="bg-stone-900 border-t border-stone-800 px-3 py-2 flex flex-wrap items-center gap-1.5">
          {snapshots.map((snap) => {
            const isActive = selectedStationId === snap.id;
            const dotClass =
              snap.status === 'Needs Triage'
                ? 'bg-rose-500'
                : snap.status === 'New Deltas'
                  ? 'bg-orange-500'
                  : 'bg-emerald-500';
            return (
              <button
                key={snap.id}
                type="button"
                onClick={() => onSelectStation(snap.id)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors ${
                  isActive
                    ? 'bg-orange-600 text-white'
                    : 'bg-stone-800/80 text-stone-300 hover:bg-stone-700 hover:text-white'
                }`}
              >
                <span className={`w-1.5 h-1.5 rounded-full ${dotClass}`} aria-hidden="true" />
                <span>{snap.name.replace(' Agent', '')}</span>
                {snap.unacknowledgedCount > 0 && (
                  <span className="font-mono tabular-nums text-[10px] opacity-90">
                    ({snap.unacknowledgedCount})
                  </span>
                )}
              </button>
            );
          })}

          {onOpenResearch && (
            <button
              type="button"
              onClick={onOpenResearch}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-medium bg-violet-950/90 text-violet-200 border border-violet-700/60 hover:bg-violet-900 hover:text-white transition-colors ml-auto"
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  researching
                    ? 'bg-sky-400 animate-pulse'
                    : newResearchCount > 0
                      ? 'bg-orange-400 animate-pulse'
                      : 'bg-emerald-400'
                }`}
                aria-hidden="true"
              />
              <span>{researching ? 'AI Researching...' : 'AI Researcher'}</span>
              {newResearchCount > 0 && (
                <span className="font-mono tabular-nums text-[10px] opacity-90">
                  ({newResearchCount})
                </span>
              )}
            </button>
          )}
        </div>
      </div>

      {/* Compact Live System Activity Log Strip */}
      <div className="rounded-xl border border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-stone-950/70 overflow-hidden">
        <div className="px-3.5 py-2 border-b border-stone-200 dark:border-stone-800 flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <div className="flex items-center gap-2 font-semibold text-stone-700 dark:text-stone-200">
            <Terminal className="w-3.5 h-3.5 text-orange-600 dark:text-orange-400" />
            <span>System Activity Log</span>
          </div>
          <div className="flex flex-wrap items-center gap-x-2 text-stone-500 dark:text-stone-400 font-mono tabular-nums">
            <span>
              Watermark: {formatCompactTime(monitorState?.lastCheckedAt)}
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Status:{' '}
              {deltaSyncing
                ? 'syncing'
                : monitorState?.lastSyncStatus || 'idle'}
            </span>
          </div>
        </div>

        {recentEvents.length === 0 ? (
          <div className="px-3.5 py-3 text-xs text-stone-500 dark:text-stone-400">
            No delta events recorded yet. All monitoring agents are seated and watching for changes.
          </div>
        ) : (
          <div className="divide-y divide-stone-200/70 dark:divide-stone-800/80">
            {recentEvents.map((delta) => {
              const targetStationId = findStationForTable(delta.sourceTable);
              const sevColor =
                delta.severity === 'critical'
                  ? 'text-rose-600 dark:text-rose-400'
                  : delta.severity === 'warning'
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-sky-600 dark:text-sky-400';
              return (
                <button
                  key={delta.id}
                  type="button"
                  onClick={() => {
                    if (targetStationId) onSelectStation(targetStationId);
                  }}
                  className="w-full px-3.5 py-2 text-left hover:bg-stone-100/80 dark:hover:bg-stone-900/80 transition-colors flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <span className={`font-mono text-[11px] font-semibold uppercase shrink-0 ${sevColor}`}>
                      {delta.severity}
                    </span>
                    <span className="font-medium text-stone-800 dark:text-stone-200 truncate">
                      {delta.title}
                    </span>
                    <span className="hidden md:inline text-stone-500 dark:text-stone-400 truncate">
                      — {delta.summary}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 text-[11px] font-mono tabular-nums text-stone-500 dark:text-stone-400">
                    <span>{delta.status}</span>
                    <span aria-hidden="true">·</span>
                    <span>{formatCompactTime(delta.detectedAt)}</span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
