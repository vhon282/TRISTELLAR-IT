import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Coffee,
  Compass,
  Crosshair,
  Expand,
  LayoutDashboard,
  ListChecks,
  Maximize2,
  Minimize2,
  MessageSquare,
  Moon,
  Move,
  Network,
  Printer,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Star,
  Sun,
  Sunrise,
  TreePine,
  Users,
  Volume2,
  VolumeX,
  Wrench,
} from 'lucide-react';
import type {
  ActiveModule,
  AgentChatId,
  CmmsDatabase,
  CmmsDelta,
  ItNote,
  MonitorState,
  MonitorStationSnapshot,
  WifiVoucherSubmission,
} from '../../types/cmms';
import { buildStationSnapshots } from '../../services/deltaMonitor';
import { AgentChatDrawer } from './office3d/AgentChatDrawer';
import {
  playOfficeKeyClick,
  playOfficeReadyChime,
  playOfficeSelectPop,
  unlockOfficeAudio,
} from './office3d/officeAudio';
import {
  type AgentRig,
  type ServerRackRig,
  type SyncCoreRig,
  type WorkstationRig,
  createAgentMesh,
  createConferenceTableGroup,
  createEspressoCounterGroup,
  createHardwareCratesGroup,
  createLoungeCoffeeTableGroup,
  createPlantGroup,
  createServerRackGroup,
  createSofaGroup,
  createSyncCoreGroup,
  createWaterCoolerGroup,
  createWorkstationGroup,
} from './office3d/officeBuilders';
import {
  AGENT_CONFIGS,
  type AgentActivityStatus,
  type AgentEmoteKind,
  type AgentOfficeConfig,
  CAMERA_PRESETS,
  type CameraPresetId,
  type LightingTimeMode,
  type OfficeLayoutPositions,
  buildWorldWaypoints,
  clampOfficePos,
  createClockFaceTexture,
  createServerTileTexture,
  createWoodFloorTexture,
  createWovenRugTexture,
  getDefaultLayoutPositions,
  loadSavedOfficeLayout,
  resolveAtmospherePreset,
  saveOfficeLayout,
} from './office3d/officeConfig';
import {
  type OfficeWallMetrics,
  WALLBOARD_VIEWS,
  type WallDashboardAssembly,
  type WallboardCameraPresetId,
  type WallboardScreenId,
  computeOfficeWallMetrics,
  createWallDashboardAssembly,
} from './office3d/wallDashboards';
import { WallboardInspectorModal } from './office3d/WallboardInspectorModal';
import {
  type ChristmasDecorAssembly,
  createChristmasDecorAssembly,
} from './office3d/christmasDecor';
import {
  type MascotStageAssembly,
  createMascotStageAssembly,
} from './office3d/mascotDisplay';
import { VoucherPrintModal } from '../modals/VoucherPrintModal';

interface DeltaOffice3DProps {
  db?: CmmsDatabase;
  deltas: CmmsDelta[];
  monitorState: MonitorState | null;
  voucherSubmissions?: WifiVoucherSubmission[];
  itNotes?: ItNote[];
  selectedStationId?: string | null;
  deltaSyncing?: boolean;
  compact?: boolean;
  fillViewport?: boolean;
  operatorName?: string;
  onSelectStation: (stationId: string) => void;
  onTriggerSync?: () => void;
  onOpenModule?: (module: ActiveModule, subTab?: string) => void;
  onDataMutated?: () => Promise<void> | void;
  onSaveVoucher?: (entry: CmmsDatabase['wifiVouchers'][number]) => void;
}

type DestinationKind =
  | 'desk'
  | 'standup'
  | 'synccore'
  | 'manual'
  | 'coffee'
  | 'water'
  | 'whiteboard'
  | 'handover';

interface AgentSimRuntime {
  config: AgentOfficeConfig;
  rig: AgentRig;
  x: number;
  z: number;
  rotY: number;
  waypoints: Array<[number, number]>;
  waypointIdx: number;
  destinationKind: DestinationKind;
  activity: AgentActivityStatus;
  bubbleText: string;
  emote: AgentEmoteKind;
  nextRoutineAt: number;
  waveUntil: number;
  ideaUntil: number;
  manualHoldUntil: number;
}

interface ProjectedLabelSlot {
  stationId: string;
  sx: number;
  sy: number;
  hasBubble: boolean;
  hasEmote: boolean;
  visible: boolean;
}

function detectSoftwareWebGL(): boolean {
  try {
    const probeCanvas = document.createElement('canvas');
    const gl =
      (probeCanvas.getContext('webgl2') as WebGL2RenderingContext | null) ||
      (probeCanvas.getContext('webgl') as WebGLRenderingContext | null);
    if (!gl) return true;
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    let rendererStr = '';
    if (dbg) {
      rendererStr = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '');
    }
    const lose = gl.getExtension('WEBGL_lose_context');
    if (lose) lose.loseContext();
    return /swiftshader|llvmpipe|softpipe|mesa/i.test(rendererStr);
  } catch {
    return false;
  }
}

function getStationStatusDotClass(snapshot?: MonitorStationSnapshot): string {
  if (!snapshot) return 'bg-emerald-400';
  if (snapshot.status === 'Needs Triage') return 'bg-rose-500';
  if (snapshot.status === 'New Deltas') return 'bg-orange-400';
  return 'bg-emerald-400';
}

function getEmoteVisuals(
  emote: AgentEmoteKind,
  zzzFrame: number,
  isWifiWarn = false
): { text: string; className: string } {
  const base =
    'px-1.5 py-0.5 rounded border text-[9px] font-mono font-bold shadow-sm whitespace-nowrap ';
  if (emote === 'idea') {
    return {
      text: '💡 IDEA!',
      className: `${base}bg-yellow-950/95 border-yellow-400/80 text-yellow-200`,
    };
  }
  if (emote === 'warning') {
    return {
      text: isWifiWarn ? '⚠ NET WARN' : '⚠ ALERT',
      className: `${base}bg-rose-950/95 border-rose-500/80 text-rose-200`,
    };
  }
  if (emote === 'coffee') {
    return {
      text: '☕ BREAK',
      className: `${base}bg-amber-950/95 border-amber-500/70 text-amber-200`,
    };
  }
  if (emote === 'handover') {
    return {
      text: '⇄ SYNC',
      className: `${base}bg-emerald-950/95 border-emerald-500/75 text-emerald-200`,
    };
  }
  if (emote === 'zzz') {
    const steps = ['Z', 'Zz', 'Zzz'];
    return {
      text: steps[zzzFrame % steps.length],
      className: `${base}bg-indigo-950/95 border-indigo-400/70 text-indigo-200`,
    };
  }
  return { text: '', className: base };
}

export const DeltaOffice3D: React.FC<DeltaOffice3DProps> = ({
  db,
  deltas,
  monitorState,
  voucherSubmissions = [],
  itNotes = [],
  selectedStationId = null,
  deltaSyncing = false,
  compact = false,
  fillViewport = false,
  operatorName = 'IT Operator',
  onSelectStation,
  onTriggerSync,
  onOpenModule,
  onDataMutated,
  onSaveVoucher,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const labelRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const bubbleRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const emoteRefs = useRef<Record<string, HTMLSpanElement | null>>({});
  const mascotLabelRef = useRef<HTMLButtonElement | null>(null);
  const mascotBubbleRef = useRef<HTMLDivElement | null>(null);

  const snapshots = useMemo(
    () => buildStationSnapshots(deltas, monitorState),
    [deltas, monitorState]
  );

  const wallMetrics = useMemo<OfficeWallMetrics>(
    () =>
      computeOfficeWallMetrics(
        db,
        deltas,
        monitorState,
        snapshots,
        voucherSubmissions,
        itNotes
      ),
    [db, deltas, monitorState, snapshots, voucherSubmissions, itNotes]
  );

  const snapshotById = useMemo(() => {
    const map = new Map<string, MonitorStationSnapshot>();
    for (const s of snapshots) {
      map.set(s.id, s);
    }
    return map;
  }, [snapshots]);

  const [focusedId, setFocusedId] = useState<string>(
    selectedStationId && AGENT_CONFIGS.some((a) => a.stationId === selectedStationId)
      ? selectedStationId
      : AGENT_CONFIGS[0].stationId
  );
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [cameraMode, setCameraMode] = useState<CameraPresetId>('isometric');
  const [standUpMode, setStandUpMode] = useState(false);
  const [editLayoutMode, setEditLayoutMode] = useState(false);
  const [lightingMode, setLightingMode] = useState<LightingTimeMode>('auto');
  const [christmasMode, setChristmasMode] = useState(true);
  const [soundEnabled, setSoundEnabled] = useState(false);
  const [controlsCollapsed, setControlsCollapsed] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [autoSendRequest, setAutoSendRequest] = useState<{
    id: number;
    agentId: AgentChatId;
    prompt: string;
  } | null>(null);
  const [typingAgentId, setTypingAgentId] = useState<string | null>(null);
  const [expandedWallboardId, setExpandedWallboardId] = useState<WallboardScreenId | null>(
    null
  );
  const [printVoucherModalOpen, setPrintVoucherModalOpen] = useState(false);
  const [webglLost, setWebglLost] = useState(false);
  const [agentLiveStatuses, setAgentLiveStatuses] = useState<
    Record<string, AgentActivityStatus>
  >(() => {
    const init: Record<string, AgentActivityStatus> = {};
    for (const cfg of AGENT_CONFIGS) init[cfg.stationId] = 'Working';
    return init;
  });

  const [layoutPositions, setLayoutPositions] = useState<OfficeLayoutPositions>(() =>
    loadSavedOfficeLayout()
  );

  useEffect(() => {
    if (
      selectedStationId &&
      AGENT_CONFIGS.some((a) => a.stationId === selectedStationId)
    ) {
      setFocusedId(selectedStationId);
    }
  }, [selectedStationId]);

  const activeAtmosphere = useMemo(
    () => resolveAtmospherePreset(lightingMode),
    [lightingMode]
  );

  // Mutable refs for the single-mount Three.js animation loop
  const focusedIdRef = useRef(focusedId);
  const hoveredIdRef = useRef(hoveredId);
  const cameraModeRef = useRef<CameraPresetId>(cameraMode);
  const standUpModeRef = useRef(standUpMode);
  const editLayoutModeRef = useRef(editLayoutMode);
  const lightingModeRef = useRef<LightingTimeMode>(lightingMode);
  const christmasModeRef = useRef(christmasMode);
  const soundEnabledRef = useRef(soundEnabled);
  const deltaSyncingRef = useRef(deltaSyncing);
  const typingAgentIdRef = useRef(typingAgentId);
  const snapshotsRef = useRef(snapshots);
  const wallMetricsRef = useRef<OfficeWallMetrics>(wallMetrics);
  const wallDashboardRef = useRef<WallDashboardAssembly | null>(null);
  const christmasDecorRef = useRef<ChristmasDecorAssembly | null>(null);
  const mascotStageRef = useRef<MascotStageAssembly | null>(null);
  const layoutPositionsRef = useRef(layoutPositions);
  const onTriggerSyncRef = useRef(onTriggerSync);

  focusedIdRef.current = focusedId;
  hoveredIdRef.current = hoveredId;
  cameraModeRef.current = cameraMode;
  standUpModeRef.current = standUpMode;
  editLayoutModeRef.current = editLayoutMode;
  lightingModeRef.current = lightingMode;
  christmasModeRef.current = christmasMode;
  soundEnabledRef.current = soundEnabled;
  deltaSyncingRef.current = deltaSyncing;
  typingAgentIdRef.current = typingAgentId;
  snapshotsRef.current = snapshots;
  wallMetricsRef.current = wallMetrics;
  layoutPositionsRef.current = layoutPositions;
  onTriggerSyncRef.current = onTriggerSync;

  useEffect(() => {
    wallDashboardRef.current?.updateMetrics(wallMetrics);
  }, [wallMetrics]);

  useEffect(() => {
    christmasDecorRef.current?.setEnabled(christmasMode);
    wallDashboardRef.current?.setChristmasMode(christmasMode);
    mascotStageRef.current?.setChristmasMode(christmasMode);
  }, [christmasMode]);

  useEffect(() => {
    mascotStageRef.current?.setActiveAssisting(Boolean(typingAgentId));
  }, [typingAgentId]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      wallDashboardRef.current?.updateMetrics(wallMetricsRef.current);
    }, 30000);
    return () => window.clearInterval(timer);
  }, []);

  const applyPresetCameraRef = useRef<(preset: CameraPresetId) => void>(() => undefined);
  const applyLayoutPositionsToSceneRef = useRef<(pos: OfficeLayoutPositions) => void>(
    () => undefined
  );
  const triggerSyncPulseRef = useRef<() => void>(() => undefined);
  const triggerAgentIdeaRef = useRef<(stationId: string) => void>(() => undefined);
  const triggerMascotWaveRef = useRef<(durationMs?: number) => void>(() => undefined);
  const commandAgentRef = useRef<
    (
      stationId: string,
      action: 'wave' | 'desk' | 'synccore' | 'standup' | 'coffee' | 'handover' | 'huddle'
    ) => void
  >(() => undefined);

  const handleFocusAgent = (
    stationId: string,
    engageFollow = true,
    openChatDrawer = false
  ) => {
    setFocusedId(stationId);
    commandAgentRef.current(stationId, 'wave');
    if (soundEnabledRef.current) {
      unlockOfficeAudio();
      playOfficeSelectPop();
    }
    if (engageFollow) {
      setCameraMode('follow');
      applyPresetCameraRef.current('follow');
    }
    if (openChatDrawer) {
      setDrawerOpen(true);
    }
  };

  const handleOpenChatForFocused = (stationId?: string) => {
    const target = stationId || focusedId;
    setFocusedId(target);
    commandAgentRef.current(target, 'wave');
    if (soundEnabledRef.current) {
      unlockOfficeAudio();
      playOfficeSelectPop();
    }
    setCameraMode('follow');
    applyPresetCameraRef.current('follow');
    setDrawerOpen(true);
  };

  const handleBriefFocusedAgent = (stationId?: string) => {
    const target = (stationId || focusedId || 'assets-fleet') as AgentChatId;
    setFocusedId(target);
    commandAgentRef.current(target, 'wave');
    if (soundEnabledRef.current) {
      unlockOfficeAudio();
      playOfficeSelectPop();
    }
    setCameraMode('follow');
    applyPresetCameraRef.current('follow');
    setDrawerOpen(true);
    setAutoSendRequest({
      id: Date.now(),
      agentId: target,
      prompt: 'Give me a quick live status summary and flag anything needing attention.',
    });
  };

  const handleCycleLighting = () => {
    const order: LightingTimeMode[] = ['auto', 'morning', 'afternoon', 'night'];
    const idx = order.indexOf(lightingMode);
    setLightingMode(order[(idx + 1) % order.length]);
  };

  const handleToggleSound = () => {
    setSoundEnabled((prev) => {
      const next = !prev;
      if (next) {
        unlockOfficeAudio();
        playOfficeReadyChime();
      }
      return next;
    });
  };

  const handleResetLayout = () => {
    const defaults = getDefaultLayoutPositions();
    setLayoutPositions(defaults);
    saveOfficeLayout(defaults);
    applyLayoutPositionsToSceneRef.current(defaults);
  };

  const handleToggleFullscreen = async () => {
    const el = containerRef.current;
    if (!el) return;
    try {
      if (!document.fullscreenElement) {
        await el.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Ignore fullscreen denial in restricted iframes
    }
  };

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  useEffect(() => {
    if (standUpMode) {
      setCameraMode('standup');
      applyPresetCameraRef.current('standup');
    }
  }, [standUpMode]);

  useEffect(() => {
    if (deltaSyncing) {
      triggerSyncPulseRef.current();
    }
  }, [deltaSyncing]);

  // Single-mount Three.js 3D HQ Scene
  useEffect(() => {
    const host = canvasHostRef.current;
    if (!host) return undefined;

    const isSoftwareGl = detectSoftwareWebGL();
    const width = Math.max(320, host.clientWidth || 900);
    const height = Math.max(280, host.clientHeight || 540);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height, false);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.04;
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';

    host.innerHTML = '';
    host.appendChild(renderer.domElement);

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      setWebglLost(true);
    };
    const handleContextRestored = () => {
      setWebglLost(false);
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', handleContextRestored);

    const initAtmo = resolveAtmospherePreset(lightingModeRef.current);
    const scene = new THREE.Scene();
    const bgColor = new THREE.Color(initAtmo.bgHex);
    scene.background = bgColor;
    const fog = new THREE.FogExp2(initAtmo.bgHex, 0.013);
    scene.fog = fog;

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envRT = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envRT.texture;

    const camera = new THREE.PerspectiveCamera(39, width / height, 0.1, 120);
    const isoPreset = CAMERA_PRESETS.isometric;
    camera.position.set(...isoPreset.position);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.075;
    controls.minDistance = 3.2;
    controls.maxDistance = 28;
    controls.maxPolarAngle = Math.PI / 2 - 0.08;
    controls.target.set(...isoPreset.target);
    controls.update();

    // Lighting (dynamic day/night cycle + cozy warm lamp fill)
    const hemiLight = new THREE.HemisphereLight(
      initAtmo.hemiSkyHex,
      initAtmo.hemiGroundHex,
      initAtmo.hemiIntensity
    );
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(initAtmo.keyHex, initAtmo.keyIntensity);
    keyLight.position.set(...initAtmo.keyPos);
    if (!isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(2048, 2048);
      keyLight.shadow.camera.near = 2;
      keyLight.shadow.camera.far = 42;
      keyLight.shadow.camera.left = -13;
      keyLight.shadow.camera.right = 13;
      keyLight.shadow.camera.top = 11;
      keyLight.shadow.camera.bottom = -11;
      keyLight.shadow.bias = -0.0006;
    }
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(initAtmo.rimHex, initAtmo.rimIntensity);
    rimLight.position.set(-12, 8, -10);
    scene.add(rimLight);

    const deskLampFillLight = new THREE.PointLight(0xfbbf24, initAtmo.lampIntensity, 14);
    deskLampFillLight.position.set(-2.8, 2.4, -1.8);
    scene.add(deskLampFillLight);

    const loungeWarmLight = new THREE.PointLight(0xf97316, initAtmo.lampIntensity * 0.7, 9);
    loungeWarmLight.position.set(6.5, 2.2, 3.6);
    scene.add(loungeWarmLight);

    // Subtle monitor bounce light onto focused/typing agent's face (stronger at night)
    const monitorBounceLight = new THREE.PointLight('#38bdf8', 0.45, 3.8);
    monitorBounceLight.position.set(-6.4, 1.25, -3.25);
    scene.add(monitorBounceLight);

    // Procedural Textures
    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const woodTex = createWoodFloorTexture(maxAniso);
    const serverTex = createServerTileTexture(maxAniso);
    const standupRugTex = createWovenRugTexture('#334155', '#475569', '#ea580c');
    const loungeRugTex = createWovenRugTexture('#1e293b', '#0f766e', '#38bdf8');
    const clockFaceTex = createClockFaceTexture();

    // Cutaway Architectural Shell
    const roomGroup = new THREE.Group();
    scene.add(roomGroup);

    const mainFloor = new THREE.Mesh(
      new THREE.BoxGeometry(20, 0.24, 14),
      new THREE.MeshStandardMaterial({ map: woodTex, roughness: 0.74, metalness: 0.04 })
    );
    mainFloor.position.set(0, -0.12, 0);
    mainFloor.receiveShadow = true;
    roomGroup.add(mainFloor);

    const serverFloor = new THREE.Mesh(
      new THREE.PlaneGeometry(6.15, 7.15),
      new THREE.MeshStandardMaterial({ map: serverTex, roughness: 0.45, metalness: 0.2 })
    );
    serverFloor.rotation.x = -Math.PI / 2;
    serverFloor.position.set(6.9, 0.006, -3.4);
    serverFloor.receiveShadow = true;
    roomGroup.add(serverFloor);

    const standupRug = new THREE.Mesh(
      new THREE.PlaneGeometry(4.8, 3.3),
      new THREE.MeshStandardMaterial({ map: standupRugTex, roughness: 0.9 })
    );
    standupRug.rotation.x = -Math.PI / 2;
    standupRug.position.set(-4.1, 0.006, 4.0);
    standupRug.receiveShadow = true;
    roomGroup.add(standupRug);

    const loungeRug = new THREE.Mesh(
      new THREE.PlaneGeometry(5.6, 3.8),
      new THREE.MeshStandardMaterial({ map: loungeRugTex, roughness: 0.9 })
    );
    loungeRug.rotation.x = -Math.PI / 2;
    loungeRug.position.set(6.5, 0.006, 4.0);
    loungeRug.receiveShadow = true;
    roomGroup.add(loungeRug);

    // North & West Architectural Walls + Cutaway Front/East Ledges
    const wallMat = new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.85 });
    const trimMat = new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.65 });

    const northWall = new THREE.Mesh(new THREE.BoxGeometry(20.3, 3.7, 0.28), wallMat);
    northWall.position.set(0, 1.85, -7.12);
    northWall.receiveShadow = true;
    roomGroup.add(northWall);

    const westWall = new THREE.Mesh(new THREE.BoxGeometry(0.28, 3.7, 14.3), wallMat);
    westWall.position.set(-10.12, 1.85, 0);
    westWall.receiveShadow = true;
    roomGroup.add(westWall);

    const southLedge = new THREE.Mesh(new THREE.BoxGeometry(20.3, 0.28, 0.22), trimMat);
    southLedge.position.set(0, 0.14, 7.08);
    roomGroup.add(southLedge);

    const eastLedge = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.28, 14.3), trimMat);
    eastLedge.position.set(10.08, 0.14, 0);
    roomGroup.add(eastLedge);

    // Live CMMS Wall Dashboards (North Wall Command + Infra/Wi-Fi + West Wall Agent Triage)
    const wallDashboards = createWallDashboardAssembly(maxAniso);
    wallDashboards.updateMetrics(wallMetricsRef.current);
    wallDashboardRef.current = wallDashboards;
    roomGroup.add(wallDashboards.group);

    const filingCabinet = new THREE.Mesh(
      new THREE.BoxGeometry(0.62, 1.32, 0.9),
      new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.55, metalness: 0.35 })
    );
    filingCabinet.position.set(-9.45, 0.66, -4.35);
    filingCabinet.castShadow = true;
    filingCabinet.receiveShadow = true;
    roomGroup.add(filingCabinet);

    // Wall Clock nestled between Left and Center North Wall Dashboards
    const clockRim = new THREE.Mesh(
      new THREE.CylinderGeometry(0.3, 0.3, 0.06, 20),
      trimMat
    );
    clockRim.rotation.x = Math.PI / 2;
    clockRim.position.set(-5.68, 2.45, -6.93);
    const clockFace = new THREE.Mesh(
      new THREE.CircleGeometry(0.24, 24),
      new THREE.MeshStandardMaterial({ map: clockFaceTex, roughness: 0.35 })
    );
    clockFace.position.set(-5.68, 2.45, -6.895);
    roomGroup.add(clockRim, clockFace);

    const acUnit = new THREE.Mesh(
      new THREE.BoxGeometry(1.75, 0.52, 0.36),
      new THREE.MeshStandardMaterial({ color: '#e2e8f0', roughness: 0.4 })
    );
    acUnit.position.set(1.85, 3.05, -6.8);
    roomGroup.add(acUnit);

    // Server Room Glass Divider at x = 3.8 with open doorway z ∈ [-3.2, -1.2]
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: '#38bdf8',
      transparent: true,
      opacity: 0.22,
      roughness: 0.12,
      metalness: 0.1,
    });
    const mullionMat = new THREE.MeshStandardMaterial({
      color: '#0f172a',
      metalness: 0.65,
      roughness: 0.35,
    });

    const glassNorth = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.8, 3.8), glassMat);
    glassNorth.position.set(3.8, 1.4, -5.1);
    const frameNorth = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.12, 3.84), mullionMat);
    frameNorth.position.set(3.8, 2.82, -5.1);

    const glassSouth = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.8, 1.4), glassMat);
    glassSouth.position.set(3.8, 1.4, -0.5);
    const frameSouth = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.12, 1.44), mullionMat);
    frameSouth.position.set(3.8, 2.82, -0.5);

    const doorHeader = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.45, 2.05), mullionMat);
    doorHeader.position.set(3.8, 2.6, -2.2);

    const serverSouthCurb = new THREE.Mesh(new THREE.BoxGeometry(6.2, 0.16, 0.14), mullionMat);
    serverSouthCurb.position.set(6.9, 0.08, 0.2);

    roomGroup.add(glassNorth, frameNorth, glassSouth, frameSouth, doorHeader, serverSouthCurb);

    // Server Racks & Fixed Sofas
    const rackRigs: ServerRackRig[] = [];
    const rackA = createServerRackGroup(5.8, -6.0);
    const rackB = createServerRackGroup(8.2, -6.0);
    rackRigs.push(rackA.rig, rackB.rig);
    scene.add(rackA.group, rackB.group);

    scene.add(createSofaGroup(6.6, 5.7, 0));
    scene.add(createSofaGroup(8.9, 4.1, -Math.PI / 2));

    // Draggable Furniture Registry & Workstation Light/Screen Rigs
    const initialPositions = layoutPositionsRef.current;
    const draggableGroups = new Map<string, THREE.Group>();
    const workstationRigs: WorkstationRig[] = [];
    const syncCoreRig: SyncCoreRig = createSyncCoreGroup();

    const registerDraggable = (id: string, group: THREE.Group) => {
      const pos = initialPositions[id] || { x: 0, z: 0 };
      group.position.set(pos.x, 0, pos.z);
      draggableGroups.set(id, group);
      scene.add(group);
    };

    for (const cfg of AGENT_CONFIGS) {
      const ws = createWorkstationGroup(cfg);
      workstationRigs.push(ws);
      registerDraggable(cfg.deskId, ws.group);
    }
    registerDraggable('prop-conference', createConferenceTableGroup());
    registerDraggable('prop-synccore', syncCoreRig.root);
    registerDraggable('prop-lounge-table', createLoungeCoffeeTableGroup());
    registerDraggable('prop-coffee-bar', createEspressoCounterGroup());
    registerDraggable('prop-water-cooler', createWaterCoolerGroup());
    registerDraggable('prop-parts-crates', createHardwareCratesGroup());
    registerDraggable('plant-nw', createPlantGroup('plant-nw'));
    registerDraggable('plant-mid', createPlantGroup('plant-mid'));
    registerDraggable('plant-sw', createPlantGroup('plant-sw'));
    registerDraggable('plant-se', createPlantGroup('plant-se'));

    // Tristellar Mascot Stage (3D Star Mascot + Live Looping Video Display Stand)
    const mascotStage = createMascotStageAssembly(maxAniso);
    mascotStage.setChristmasMode(christmasModeRef.current);
    mascotStageRef.current = mascotStage;
    registerDraggable('prop-mascot-stage', mascotStage.group);
    triggerMascotWaveRef.current = (durationMs = 3400) => {
      mascotStage.triggerWave(durationMs);
    };

    // Agents Runtime Simulation
    const agentSims: AgentSimRuntime[] = AGENT_CONFIGS.map((cfg, idx) => {
      const deskGroup = draggableGroups.get(cfg.deskId);
      const startX = deskGroup?.position.x ?? 0;
      const startZ = (deskGroup?.position.z ?? 0) + 0.92;
      const rig = createAgentMesh(cfg);
      rig.root.position.set(startX, 0, startZ);
      rig.root.rotation.y = Math.PI;
      scene.add(rig.root);

      return {
        config: cfg,
        rig,
        x: startX,
        z: startZ,
        rotY: Math.PI,
        waypoints: [],
        waypointIdx: 0,
        destinationKind: 'desk',
        activity: 'Working',
        bubbleText: 'ONLINE',
        emote: 'none',
        nextRoutineAt: performance.now() + 4500 + idx * 2700,
        waveUntil: 0,
        ideaUntil: 0,
        manualHoldUntil: 0,
      };
    });

    // Christmas Decor Assembly (Tree, Presents, Wall Garlands, Wreaths, Snow, Agent Santa Hats)
    const christmasDecor = createChristmasDecorAssembly();
    christmasDecor.setEnabled(christmasModeRef.current);
    christmasDecor.attachAgentHats(agentSims.map((s) => s.rig.headGroup));
    christmasDecorRef.current = christmasDecor;
    scene.add(christmasDecor.group);
    wallDashboards.setChristmasMode(christmasModeRef.current);

    const projectedLabels: ProjectedLabelSlot[] = AGENT_CONFIGS.map((cfg) => ({
      stationId: cfg.stationId,
      sx: 0,
      sy: 0,
      hasBubble: false,
      hasEmote: false,
      visible: false,
    }));

    // Interactive floor click-to-walk waypoint marker + 3D data beam
    const waypointMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0,
    });
    const waypointRing = new THREE.Mesh(new THREE.RingGeometry(0.24, 0.36, 28), waypointMat);
    waypointRing.rotation.x = -Math.PI / 2;
    waypointRing.position.set(0, 0.03, 0);
    scene.add(waypointRing);
    let waypointPulseUntil = 0;

    const beamPositions = new Float32Array(6);
    const beamGeo = new THREE.BufferGeometry();
    beamGeo.setAttribute('position', new THREE.BufferAttribute(beamPositions, 3));
    const beamMat = new THREE.LineBasicMaterial({
      color: 0x22d3ee,
      transparent: true,
      opacity: 0.75,
    });
    const dataBeamLine = new THREE.Line(beamGeo, beamMat);
    dataBeamLine.visible = false;
    scene.add(dataBeamLine);

    const getDestinationCoords = (
      sim: AgentSimRuntime,
      kind: Exclude<DestinationKind, 'manual'>
    ): [number, number] => {
      if (kind === 'standup') {
        const tablePos = draggableGroups.get('prop-conference')?.position;
        return [
          (tablePos?.x ?? -4.1) + sim.config.standupOffset[0],
          (tablePos?.z ?? 4.0) + sim.config.standupOffset[1],
        ];
      }
      if (kind === 'synccore') {
        const corePos = draggableGroups.get('prop-synccore')?.position;
        return [
          (corePos?.x ?? 6.9) + sim.config.syncOffset[0],
          (corePos?.z ?? -2.7) + sim.config.syncOffset[1],
        ];
      }
      if (kind === 'coffee') {
        const barPos = draggableGroups.get('prop-coffee-bar')?.position;
        return [(barPos?.x ?? 8.3) - 1.15, (barPos?.z ?? 2.2) + 0.15];
      }
      if (kind === 'water') {
        const coolerPos = draggableGroups.get('prop-water-cooler')?.position;
        return [(coolerPos?.x ?? 2.8) - 0.55, (coolerPos?.z ?? -4.65) + 0.7];
      }
      if (kind === 'whiteboard') {
        return sim.config.whiteboardOffset;
      }
      if (kind === 'handover') {
        const peerDesk = draggableGroups.get(`desk-${sim.config.handoverPeerId}`)?.position;
        return [(peerDesk?.x ?? 0) - 0.95, (peerDesk?.z ?? 0) + 0.92];
      }
      const deskPos = draggableGroups.get(sim.config.deskId)?.position;
      return [deskPos?.x ?? 0, (deskPos?.z ?? 0) + 0.92];
    };

    const routeAgentTo = (
      sim: AgentSimRuntime,
      kind: Exclude<DestinationKind, 'manual'>,
      status: AgentActivityStatus,
      bubble: string,
      emote: AgentEmoteKind = 'none'
    ) => {
      const [tx, tz] = getDestinationCoords(sim, kind);
      sim.destinationKind = kind;
      sim.waypoints = buildWorldWaypoints(sim.x, sim.z, tx, tz);
      sim.waypointIdx = 0;
      sim.activity = status;
      sim.bubbleText = bubble;
      sim.emote = emote;
    };

    const routeAgentToPoint = (sim: AgentSimRuntime, tx: number, tz: number) => {
      const clamped = clampOfficePos(tx, tz);
      sim.destinationKind = 'manual';
      sim.waypoints = buildWorldWaypoints(sim.x, sim.z, clamped.x, clamped.z);
      sim.waypointIdx = 0;
      sim.activity = 'Working';
      sim.bubbleText = 'ON MY WAY';
      sim.emote = 'none';
      sim.manualHoldUntil = performance.now() + 9000;
      sim.nextRoutineAt = performance.now() + 10000;
      waypointRing.position.set(clamped.x, 0.03, clamped.z);
      waypointPulseUntil = performance.now() + 1800;
    };

    triggerAgentIdeaRef.current = (stationId: string) => {
      const sim = agentSims.find((s) => s.config.stationId === stationId);
      if (!sim) return;
      const now = performance.now();
      sim.ideaUntil = now + 4500;
      sim.emote = 'idea';
      sim.bubbleText = 'READY!';
      if (soundEnabledRef.current) {
        playOfficeReadyChime();
      }
    };

    commandAgentRef.current = (stationId, action) => {
      const sim = agentSims.find((s) => s.config.stationId === stationId);
      if (!sim) return;
      const now = performance.now();
      if (action === 'wave') {
        sim.waveUntil = now + 2200;
        sim.manualHoldUntil = now + 4500;
        sim.bubbleText = 'HELLO! READY';
      } else if (action === 'synccore') {
        setStandUpMode(false);
        sim.manualHoldUntil = now + 10000;
        sim.nextRoutineAt = now + 11500;
        routeAgentTo(sim, 'synccore', 'Checking Core', 'CHECKING CORE');
      } else if (action === 'coffee') {
        setStandUpMode(false);
        sim.manualHoldUntil = now + 10000;
        sim.nextRoutineAt = now + 11500;
        routeAgentTo(sim, 'coffee', 'Coffee Break', 'COFFEE BREAK', 'coffee');
      } else if (action === 'handover') {
        setStandUpMode(false);
        sim.manualHoldUntil = now + 10000;
        sim.nextRoutineAt = now + 11500;
        routeAgentTo(sim, 'handover', 'Handover', 'HANDOVER SYNC', 'handover');
      } else if (action === 'huddle') {
        setStandUpMode(false);
        agentSims.forEach((member, mIdx) => {
          if (member === sim || mIdx % 2 === 0) {
            member.manualHoldUntil = now + 10500;
            member.nextRoutineAt = now + 12000;
            routeAgentTo(member, 'whiteboard', 'Planning', 'WHITEBOARD HUDDLE');
          }
        });
      } else if (action === 'desk') {
        setStandUpMode(false);
        sim.manualHoldUntil = now + 10000;
        sim.nextRoutineAt = now + 11500;
        routeAgentTo(sim, 'desk', 'Typing', 'AT DESK');
      } else if (action === 'standup') {
        setStandUpMode(true);
        routeAgentTo(sim, 'standup', 'Stand-Up', 'STAND-UP');
      }
    };

    // Camera transition target
    const targetCamPos = new THREE.Vector3(...isoPreset.position);
    const targetLookAt = new THREE.Vector3(...isoPreset.target);
    let cameraAnimating = false;
    let userOrbitInterrupted = false;
    const followOffset = new THREE.Vector3(5.2, 5.4, 5.8);

    const onControlStart = () => {
      cameraAnimating = false;
      userOrbitInterrupted = true;
    };
    controls.addEventListener('start', onControlStart);

    applyPresetCameraRef.current = (preset: CameraPresetId) => {
      userOrbitInterrupted = false;
      cameraAnimating = true;
      if (preset === 'follow') {
        const targetAgent = agentSims.find((s) => s.config.stationId === focusedIdRef.current);
        if (targetAgent) {
          targetLookAt.set(targetAgent.x, 0.9, targetAgent.z);
          targetCamPos.set(
            targetAgent.x + followOffset.x,
            followOffset.y,
            targetAgent.z + followOffset.z
          );
        }
        return;
      }
      const cfg = CAMERA_PRESETS[preset];
      targetCamPos.set(...cfg.position);
      targetLookAt.set(...cfg.target);
    };

    applyLayoutPositionsToSceneRef.current = (positions: OfficeLayoutPositions) => {
      layoutPositionsRef.current = positions;
      for (const [id, group] of draggableGroups.entries()) {
        const next = positions[id];
        if (next) {
          group.position.set(next.x, 0, next.z);
        }
      }
      for (const sim of agentSims) {
        if (sim.destinationKind === 'desk' && sim.waypoints.length === 0) {
          const [dx, dz] = getDestinationCoords(sim, 'desk');
          sim.x = dx;
          sim.z = dz;
          sim.rig.root.position.set(dx, 0, dz);
        }
      }
    };

    let syncBurstUntil = 0;
    triggerSyncPulseRef.current = () => {
      syncBurstUntil = performance.now() + 9500;
      agentSims.forEach((sim, idx) => {
        if (idx % 2 === 0 && !standUpModeRef.current) {
          routeAgentTo(sim, 'synccore', 'Checking Core', 'CHECKING CORE');
        }
      });
    };

    // Pointer Raycasting & Dragging in Edit Layout Mode
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const dragIntersect = new THREE.Vector3();
    const dragOffset = new THREE.Vector3();
    let draggingId: string | null = null;
    let pointerDownScreen = { x: 0, y: 0 };

    const agentPickRoots = agentSims.map((s) => s.rig.root);
    const draggableRoots = Array.from(draggableGroups.values());
    const interactivePropRoots = [
      ...draggableRoots,
      wallDashboards.group,
    ];

    const setSelectionRingsVisible = (activeId: string | null) => {
      for (const [id, group] of draggableGroups.entries()) {
        const ring = group.getObjectByName('selection-ring');
        if (ring instanceof THREE.Mesh && ring.material instanceof THREE.MeshBasicMaterial) {
          ring.material.visible =
            editLayoutModeRef.current && (activeId === null || id === activeId);
          ring.material.color.setHex(id === activeId ? 0xf59e0b : 0x38bdf8);
          ring.material.opacity = id === activeId ? 0.92 : 0.42;
        }
      }
    };

    const updateNdc = (clientX: number, clientY: number) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointerNdc.x = ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
      pointerNdc.y = -((clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
    };

    const findStationIdUpward = (obj: THREE.Object3D | null): string | null => {
      let cur: THREE.Object3D | null = obj;
      while (cur) {
        if (typeof cur.userData?.stationId === 'string') return cur.userData.stationId;
        cur = cur.parent;
      }
      return null;
    };

    const findDraggableIdUpward = (obj: THREE.Object3D | null): string | null => {
      let cur: THREE.Object3D | null = obj;
      while (cur) {
        if (typeof cur.userData?.draggableId === 'string') return cur.userData.draggableId;
        cur = cur.parent;
      }
      return null;
    };

    const findInteractivePropUpward = (obj: THREE.Object3D | null): string | null => {
      let cur: THREE.Object3D | null = obj;
      while (cur) {
        if (typeof cur.userData?.interactiveProp === 'string') return cur.userData.interactiveProp;
        cur = cur.parent;
      }
      return null;
    };

    const findWallboardIdUpward = (obj: THREE.Object3D | null): string | null => {
      let cur: THREE.Object3D | null = obj;
      while (cur) {
        if (typeof cur.userData?.wallboardId === 'string') return cur.userData.wallboardId;
        cur = cur.parent;
      }
      return null;
    };

    const handlePointerDown = (e: PointerEvent) => {
      pointerDownScreen = { x: e.clientX, y: e.clientY };
      updateNdc(e.clientX, e.clientY);
      raycaster.setFromCamera(pointerNdc, camera);

      if (editLayoutModeRef.current) {
        const hits = raycaster.intersectObjects(draggableRoots, true);
        if (hits.length > 0) {
          const hitId = findDraggableIdUpward(hits[0].object);
          if (hitId) {
            const targetGroup = draggableGroups.get(hitId);
            if (targetGroup && raycaster.ray.intersectPlane(groundPlane, dragIntersect)) {
              draggingId = hitId;
              dragOffset.copy(targetGroup.position).sub(dragIntersect);
              controls.enabled = false;
              renderer.domElement.style.cursor = 'grabbing';
              setSelectionRingsVisible(hitId);
              e.stopPropagation();
            }
          }
        }
      }
    };

    const handlePointerMove = (e: PointerEvent) => {
      updateNdc(e.clientX, e.clientY);
      raycaster.setFromCamera(pointerNdc, camera);

      if (draggingId && editLayoutModeRef.current) {
        const targetGroup = draggableGroups.get(draggingId);
        if (targetGroup && raycaster.ray.intersectPlane(groundPlane, dragIntersect)) {
          const rawX = dragIntersect.x + dragOffset.x;
          const rawZ = dragIntersect.z + dragOffset.z;
          const clamped = clampOfficePos(rawX, rawZ);
          targetGroup.position.set(clamped.x, 0, clamped.z);

          const matchingSim = agentSims.find((s) => s.config.deskId === draggingId);
          if (
            matchingSim &&
            matchingSim.destinationKind === 'desk' &&
            matchingSim.waypoints.length === 0
          ) {
            matchingSim.x = clamped.x;
            matchingSim.z = clamped.z + 0.92;
            matchingSim.rig.root.position.set(matchingSim.x, 0, matchingSim.z);
          }
        }
        return;
      }

      if (editLayoutModeRef.current) {
        const hits = raycaster.intersectObjects(draggableRoots, true);
        const hitId = hits.length > 0 ? findDraggableIdUpward(hits[0].object) : null;
        renderer.domElement.style.cursor = hitId ? 'grab' : 'default';
        setSelectionRingsVisible(hitId);
        return;
      }

      const agentHits = raycaster.intersectObjects(
        [...agentPickRoots, ...interactivePropRoots],
        true
      );
      const hoveredStation =
        agentHits.length > 0 ? findStationIdUpward(agentHits[0].object) : null;
      const hoveredProp =
        agentHits.length > 0 ? findInteractivePropUpward(agentHits[0].object) : null;
      if (hoveredStation !== hoveredIdRef.current) {
        setHoveredId(hoveredStation);
      }
      renderer.domElement.style.cursor = hoveredStation || hoveredProp ? 'pointer' : 'grab';
    };

    const handlePointerUp = (e: PointerEvent) => {
      if (draggingId) {
        const targetGroup = draggableGroups.get(draggingId);
        if (targetGroup) {
          const clamped = clampOfficePos(targetGroup.position.x, targetGroup.position.z);
          targetGroup.position.set(clamped.x, 0, clamped.z);
          const nextPositions: OfficeLayoutPositions = {
            ...layoutPositionsRef.current,
            [draggingId]: clamped,
          };
          layoutPositionsRef.current = nextPositions;
          setLayoutPositions(nextPositions);
          saveOfficeLayout(nextPositions);
        }
        draggingId = null;
        controls.enabled = true;
        renderer.domElement.style.cursor = editLayoutModeRef.current ? 'grab' : 'default';
        setSelectionRingsVisible(null);
        return;
      }

      if (editLayoutModeRef.current) return;

      const movedPx = Math.hypot(
        e.clientX - pointerDownScreen.x,
        e.clientY - pointerDownScreen.y
      );
      if (movedPx < 6) {
        updateNdc(e.clientX, e.clientY);
        raycaster.setFromCamera(pointerNdc, camera);
        const hits = raycaster.intersectObjects(
          [...agentPickRoots, ...interactivePropRoots],
          true
        );
        if (hits.length > 0) {
          const stId = findStationIdUpward(hits[0].object);
          if (stId) {
            setFocusedId(stId);
            commandAgentRef.current(stId, 'wave');
            if (soundEnabledRef.current) {
              unlockOfficeAudio();
              playOfficeSelectPop();
            }
            setCameraMode('follow');
            applyPresetCameraRef.current('follow');
            setDrawerOpen(true);
            return;
          }
          const propId = findInteractivePropUpward(hits[0].object);
          const activeSim = agentSims.find(
            (s) => s.config.stationId === focusedIdRef.current
          );
          if (propId === 'synccore') {
            triggerSyncPulseRef.current();
            if (soundEnabledRef.current) {
              unlockOfficeAudio();
              playOfficeReadyChime();
            }
            setCameraMode('synccore');
            applyPresetCameraRef.current('synccore');
            onTriggerSyncRef.current?.();
            return;
          }
          if (propId === 'mascot') {
            mascotStage.triggerWave(4200);
            if (soundEnabledRef.current) {
              unlockOfficeAudio();
              playOfficeReadyChime();
            }
            setStandUpMode(false);
            setCameraMode('mascot');
            applyPresetCameraRef.current('mascot');
            return;
          }
          if (propId === 'standup') {
            setStandUpMode((prev) => !prev);
            return;
          }
          if (propId === 'coffee' && activeSim) {
            setStandUpMode(false);
            activeSim.manualHoldUntil = performance.now() + 9000;
            activeSim.nextRoutineAt = performance.now() + 10000;
            routeAgentTo(activeSim, 'coffee', 'Coffee Break', 'COFFEE BREAK', 'coffee');
            return;
          }
          if (propId === 'water' && activeSim) {
            setStandUpMode(false);
            activeSim.manualHoldUntil = performance.now() + 9000;
            activeSim.nextRoutineAt = performance.now() + 10000;
            routeAgentTo(activeSim, 'water', 'Water Break', 'WATER BREAK', 'coffee');
            return;
          }
          if (propId === 'wallboard') {
            const wallboardId = findWallboardIdUpward(hits[0].object) as
              | WallboardScreenId
              | null;
            const matchedView = wallboardId
              ? WALLBOARD_VIEWS.find((v) => v.id === wallboardId)
              : undefined;
            const targetCam: CameraPresetId = matchedView
              ? matchedView.presetId
              : 'wallboard';
            setStandUpMode(false);
            if (soundEnabledRef.current) {
              unlockOfficeAudio();
              playOfficeSelectPop();
            }
            if (matchedView && cameraModeRef.current === targetCam) {
              setExpandedWallboardId(matchedView.id);
              return;
            }
            setCameraMode(targetCam);
            applyPresetCameraRef.current(targetCam);
            return;
          }
          if (propId === 'whiteboard' && activeSim) {
            setStandUpMode(false);
            commandAgentRef.current(activeSim.config.stationId, 'huddle');
            return;
          }
        }

        if (raycaster.ray.intersectPlane(groundPlane, dragIntersect)) {
          const activeSim = agentSims.find(
            (s) => s.config.stationId === focusedIdRef.current
          );
          if (activeSim) {
            setStandUpMode(false);
            routeAgentToPoint(activeSim, dragIntersect.x, dragIntersect.z);
          }
        }
      }
    };

    renderer.domElement.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);

    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(300, Math.floor(entry.contentRect.width));
        const h = Math.max(260, Math.floor(entry.contentRect.height));
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h, false);
      }
    });
    resizeObserver.observe(host);

    const projVec = new THREE.Vector3();
    const mascotWorldPos = new THREE.Vector3();
    const targetBgColor = new THREE.Color();
    const targetHemiSky = new THREE.Color();
    const targetHemiGround = new THREE.Color();
    const targetKeyColor = new THREE.Color();
    let prevTime = performance.now();
    let lastStatusPushAt = 0;
    let lastTypeClickAt = 0;
    let rafId = 0;
    let swTimerId = 0;
    let disposed = false;

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (typeof gl.fenceSync !== 'function') {
        swTimerId = window.setTimeout(cb, 80);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      if (!sync) {
        swTimerId = window.setTimeout(cb, 80);
        return;
      }
      const poll = () => {
        if (disposed) {
          gl.deleteSync(sync);
          return;
        }
        const state = gl.clientWaitSync(sync, 0, 0);
        if (state === gl.ALREADY_SIGNALED || state === gl.CONDITION_SATISFIED) {
          gl.deleteSync(sync);
          swTimerId = window.setTimeout(cb, 80);
        } else {
          swTimerId = window.setTimeout(poll, 4);
        }
      };
      gl.flush();
      poll();
    };

    const tick = (now: number) => {
      if (disposed) return;
      const dt = Math.min(0.08, Math.max(0.008, (now - prevTime) / 1000));
      prevTime = now;

      // Smooth Time-of-Day Atmosphere Transition + Desk Lamp Glow
      const atmo = resolveAtmospherePreset(lightingModeRef.current);
      targetBgColor.setHex(atmo.bgHex);
      bgColor.lerp(targetBgColor, Math.min(1, dt * 3));
      fog.color.copy(bgColor);

      targetHemiSky.setHex(atmo.hemiSkyHex);
      targetHemiGround.setHex(atmo.hemiGroundHex);
      targetKeyColor.setHex(atmo.keyHex);
      hemiLight.color.lerp(targetHemiSky, Math.min(1, dt * 3));
      hemiLight.groundColor.lerp(targetHemiGround, Math.min(1, dt * 3));
      hemiLight.intensity = THREE.MathUtils.damp(hemiLight.intensity, atmo.hemiIntensity, 4, dt);
      keyLight.color.lerp(targetKeyColor, Math.min(1, dt * 3));
      keyLight.intensity = THREE.MathUtils.damp(keyLight.intensity, atmo.keyIntensity, 4, dt);
      keyLight.position.x = THREE.MathUtils.damp(keyLight.position.x, atmo.keyPos[0], 3.2, dt);
      keyLight.position.y = THREE.MathUtils.damp(keyLight.position.y, atmo.keyPos[1], 3.2, dt);
      keyLight.position.z = THREE.MathUtils.damp(keyLight.position.z, atmo.keyPos[2], 3.2, dt);
      rimLight.intensity = THREE.MathUtils.damp(rimLight.intensity, atmo.rimIntensity, 4, dt);
      const festiveBoost = christmasModeRef.current ? 1.28 : 1;
      deskLampFillLight.intensity = THREE.MathUtils.damp(
        deskLampFillLight.intensity,
        atmo.lampIntensity * festiveBoost,
        4,
        dt
      );
      loungeWarmLight.intensity = THREE.MathUtils.damp(
        loungeWarmLight.intensity,
        atmo.lampIntensity * 0.72 * festiveBoost,
        4,
        dt
      );

      // Subtle monitor light bounce on the focused/typing agent's face
      const bounceAgent =
        agentSims.find((s) => s.config.stationId === typingAgentIdRef.current) ||
        agentSims.find((s) => s.config.stationId === focusedIdRef.current);
      if (bounceAgent) {
        const bDesk = draggableGroups.get(bounceAgent.config.deskId)?.position;
        if (bDesk) {
          monitorBounceLight.position.x = THREE.MathUtils.damp(
            monitorBounceLight.position.x,
            bDesk.x,
            6,
            dt
          );
          monitorBounceLight.position.z = THREE.MathUtils.damp(
            monitorBounceLight.position.z,
            bDesk.z + 0.45,
            6,
            dt
          );
          monitorBounceLight.color.set(bounceAgent.config.accentHex);
          monitorBounceLight.intensity = THREE.MathUtils.damp(
            monitorBounceLight.intensity,
            0.3 + atmo.monitorGlow * 1.15,
            5,
            dt
          );
        }
      }

      const wifiSnap = snapshotsRef.current.find((s) => s.id === 'wifi-portal');
      for (const ws of workstationRigs) {
        ws.lampBulbMat.emissiveIntensity = THREE.MathUtils.damp(
          ws.lampBulbMat.emissiveIntensity,
          0.25 + atmo.lampIntensity * 0.9,
          4,
          dt
        );
        ws.lampGlowMat.opacity = THREE.MathUtils.damp(
          ws.lampGlowMat.opacity,
          atmo.lampIntensity * 0.16,
          4,
          dt
        );
        ws.screenMat.emissiveIntensity = THREE.MathUtils.damp(
          ws.screenMat.emissiveIntensity,
          atmo.monitorGlow,
          4,
          dt
        );
        if (ws.wifiBeaconMat) {
          const isWarn =
            wifiSnap?.status === 'Needs Triage' || wifiSnap?.status === 'New Deltas';
          const pulse = Math.sin(now * 0.008) > 0;
          ws.wifiBeaconMat.color.setHex(
            isWarn ? (pulse ? 0xf43f5e : 0xf97316) : pulse ? 0x22d3ee : 0x0284c7
          );
        }
      }

      wallDashboards.setGlowIntensity(0.42 + atmo.monitorGlow * 0.42);
      wallDashboards.animate(now, isSoftwareGl);
      christmasDecor.animate(now, dt, isSoftwareGl);
      mascotStage.setGlowIntensity(0.45 + atmo.monitorGlow * 0.45);
      mascotStage.animate(now, dt, camera.position);

      if (!draggingId) {
        for (const [, group] of draggableGroups.entries()) {
          const ring = group.getObjectByName('selection-ring');
          if (ring instanceof THREE.Mesh && ring.material instanceof THREE.MeshBasicMaterial) {
            if (!editLayoutModeRef.current && ring.material.visible) {
              ring.material.visible = false;
            } else if (editLayoutModeRef.current && !ring.material.visible) {
              ring.material.visible = true;
              ring.material.opacity = 0.4;
              ring.material.color.setHex(0x38bdf8);
            }
          }
        }
      }

      // Sync Core Crystal Animation
      const coreActive = deltaSyncingRef.current || now < syncBurstUntil;
      syncCoreRig.crystal.rotation.y += dt * (coreActive ? 2.8 : 0.9);
      syncCoreRig.crystal.position.y = 1.38 + Math.sin(now * 0.0032) * 0.08;
      syncCoreRig.innerRing.rotation.z += dt * (coreActive ? 2.1 : 0.7);
      syncCoreRig.outerRing.rotation.y -= dt * (coreActive ? 1.7 : 0.55);
      syncCoreRig.crystalMat.color.setHex(coreActive ? 0xf59e0b : 0x38bdf8);
      syncCoreRig.crystalMat.emissive.setHex(coreActive ? 0xea580c : 0x0ea5e9);
      syncCoreRig.coreLight.color.setHex(coreActive ? 0xf59e0b : 0x38bdf8);
      syncCoreRig.coreLight.intensity = coreActive
        ? 3.2 + Math.sin(now * 0.01) * 0.6
        : 2.0 + Math.sin(now * 0.004) * 0.25;

      rackRigs.forEach((rack, rIdx) => {
        rack.ledMeshes.forEach((led, lIdx) => {
          const mat = led.material;
          if (mat instanceof THREE.MeshBasicMaterial) {
            const wave = Math.sin(now * 0.006 + rIdx * 1.7 + lIdx * 0.9);
            mat.color.setHex(
              coreActive
                ? wave > 0
                  ? 0xf59e0b
                  : 0x38bdf8
                : wave > -0.3
                ? lIdx % 2 === 0
                  ? 0x22d3ee
                  : 0x10b981
                : 0x1e293b
            );
          }
        });
      });

      const currentHostWidth = renderer.domElement.clientWidth || 900;
      const currentHostHeight = renderer.domElement.clientHeight || 540;
      const zzzFrame = Math.floor(now / 650);
      let anyTypingSoundTrigger = false;

      // Agent state machine + locomotion
      agentSims.forEach((sim, idx) => {
        const snap = snapshotsRef.current.find((s) => s.id === sim.config.stationId);
        const isChatTyping = typingAgentIdRef.current === sim.config.stationId;
        const isStandUp = standUpModeRef.current;

        if (isChatTyping) {
          if (sim.destinationKind !== 'desk' && sim.destinationKind !== 'manual') {
            routeAgentTo(sim, 'desk', 'Typing', 'TYPING...');
          } else {
            sim.activity = 'Typing';
            sim.bubbleText = 'TYPING...';
            sim.emote = 'none';
          }
        } else if (isStandUp) {
          if (sim.destinationKind !== 'standup') {
            routeAgentTo(sim, 'standup', 'Stand-Up', 'STAND-UP');
          }
        } else if (sim.destinationKind === 'standup') {
          routeAgentTo(sim, 'desk', 'Working', 'WORKING');
        } else if (
          now >= sim.nextRoutineAt &&
          now >= sim.manualHoldUntil &&
          sim.waypoints.length === 0
        ) {
          sim.nextRoutineAt = now + 7500 + ((idx * 2300) % 5200);
          const roll = (idx + Math.floor(now / 6800)) % 8;
          if (roll === 0) {
            routeAgentTo(sim, 'synccore', 'Checking Core', 'CHECKING CORE');
          } else if (roll === 1) {
            routeAgentTo(sim, 'coffee', 'Coffee Break', 'COFFEE BREAK', 'coffee');
          } else if (roll === 2) {
            routeAgentTo(sim, 'water', 'Water Break', 'WATER BREAK', 'coffee');
          } else if (roll === 3) {
            routeAgentTo(sim, 'whiteboard', 'Planning', 'PLANNING');
          } else if (roll === 4) {
            routeAgentTo(sim, 'handover', 'Handover', 'HANDOVER', 'handover');
          } else if (sim.destinationKind !== 'desk') {
            routeAgentTo(sim, 'desk', 'Typing', 'TYPING...');
          } else if (roll === 5) {
            sim.activity = 'Typing';
            sim.bubbleText = 'TYPING...';
            sim.emote = 'none';
          } else if (roll === 6) {
            sim.activity = 'Working';
            sim.bubbleText =
              snap && snap.unacknowledgedCount > 0
                ? `${snap.unacknowledgedCount} ALERTS`
                : 'MONITORING';
            sim.emote = snap?.status === 'Needs Triage' ? 'warning' : 'none';
          } else {
            sim.activity = 'Idle';
            sim.bubbleText = snap?.status === 'Needs Triage' ? 'TRIAGE!' : '';
            sim.emote = snap?.status === 'Needs Triage' ? 'warning' : 'zzz';
          }
        }

        if (sim.activity === 'Typing' && focusedIdRef.current === sim.config.stationId) {
          anyTypingSoundTrigger = true;
        }

        // Advance along waypoints
        let isWalking = false;
        if (sim.waypointIdx < sim.waypoints.length) {
          isWalking = true;
          const [wx, wz] = sim.waypoints[sim.waypointIdx];
          const dx = wx - sim.x;
          const dz = wz - sim.z;
          const dist = Math.hypot(dx, dz);
          const speed = 2.45;

          if (dist < 0.08) {
            sim.x = wx;
            sim.z = wz;
            sim.waypointIdx += 1;
            if (sim.waypointIdx >= sim.waypoints.length) {
              sim.waypoints = [];
              if (sim.destinationKind === 'manual') {
                sim.waveUntil = now + 1400;
                sim.bubbleText = 'READY!';
                if (soundEnabledRef.current) {
                  playOfficeReadyChime();
                }
              }
            }
          } else {
            const step = Math.min(dist, speed * dt);
            sim.x += (dx / dist) * step;
            sim.z += (dz / dist) * step;
            const targetAngle = Math.atan2(dx, dz);
            const angleDiff = Math.atan2(
              Math.sin(targetAngle - sim.rotY),
              Math.cos(targetAngle - sim.rotY)
            );
            sim.rotY += angleDiff * Math.min(1, dt * 10);
          }
        } else {
          let desiredRot = Math.PI;
          if (now < sim.waveUntil) {
            desiredRot = Math.atan2(camera.position.x - sim.x, camera.position.z - sim.z);
          } else if (sim.destinationKind === 'standup') {
            const tablePos = draggableGroups.get('prop-conference')?.position;
            if (tablePos) {
              desiredRot = Math.atan2(tablePos.x - sim.x, tablePos.z - sim.z);
            }
          } else if (sim.destinationKind === 'synccore') {
            const corePos = draggableGroups.get('prop-synccore')?.position;
            if (corePos) {
              desiredRot = Math.atan2(corePos.x - sim.x, corePos.z - sim.z);
            }
          } else if (sim.destinationKind === 'coffee') {
            const barPos = draggableGroups.get('prop-coffee-bar')?.position;
            if (barPos) {
              desiredRot = Math.atan2(barPos.x - sim.x, barPos.z - sim.z);
            }
          } else if (sim.destinationKind === 'water') {
            const coolerPos = draggableGroups.get('prop-water-cooler')?.position;
            if (coolerPos) {
              desiredRot = Math.atan2(coolerPos.x - sim.x, coolerPos.z - sim.z);
            }
          } else if (sim.destinationKind === 'whiteboard') {
            desiredRot = Math.PI;
          } else if (sim.destinationKind === 'handover') {
            const peerPos = draggableGroups.get(`desk-${sim.config.handoverPeerId}`)?.position;
            if (peerPos) {
              desiredRot = Math.atan2(peerPos.x - sim.x, peerPos.z + 0.92 - sim.z);
            }
          }
          const angleDiff = Math.atan2(
            Math.sin(desiredRot - sim.rotY),
            Math.cos(desiredRot - sim.rotY)
          );
          sim.rotY += angleDiff * Math.min(1, dt * 7);
        }

        sim.rig.root.position.set(sim.x, 0, sim.z);
        sim.rig.root.rotation.y = sim.rotY;

        if (isWalking) {
          const swing = Math.sin(now * 0.011 + idx) * 0.62;
          sim.rig.leftLeg.rotation.x = swing;
          sim.rig.rightLeg.rotation.x = -swing;
          sim.rig.leftArm.rotation.x = -swing * 0.75;
          sim.rig.rightArm.rotation.x = swing * 0.75;
          sim.rig.rightArm.rotation.z = 0;
          sim.rig.bodyGroup.position.y = Math.abs(Math.sin(now * 0.011 + idx)) * 0.045;
        } else if (now < sim.waveUntil) {
          sim.rig.leftLeg.rotation.x = 0;
          sim.rig.rightLeg.rotation.x = 0;
          sim.rig.leftArm.rotation.x = 0;
          sim.rig.rightArm.rotation.x = -0.35;
          sim.rig.rightArm.rotation.z = -2.25 + Math.sin(now * 0.018) * 0.35;
          sim.rig.bodyGroup.position.y = Math.abs(Math.sin(now * 0.009)) * 0.035;
        } else if (sim.activity === 'Typing' || sim.activity === 'Working') {
          sim.rig.leftLeg.rotation.x = 0;
          sim.rig.rightLeg.rotation.x = 0;
          sim.rig.leftArm.rotation.x = -0.85 + Math.sin(now * 0.02 + idx) * 0.16;
          sim.rig.rightArm.rotation.x = -0.85 - Math.sin(now * 0.02 + idx) * 0.16;
          sim.rig.rightArm.rotation.z = 0;
          sim.rig.bodyGroup.position.y = Math.sin(now * 0.004 + idx) * 0.015;
        } else {
          sim.rig.leftLeg.rotation.x = 0;
          sim.rig.rightLeg.rotation.x = 0;
          sim.rig.leftArm.rotation.x = 0;
          sim.rig.rightArm.rotation.x = 0;
          sim.rig.rightArm.rotation.z = 0;
          sim.rig.bodyGroup.position.y = Math.sin(now * 0.003 + idx) * 0.02;
        }

        const isFocused = focusedIdRef.current === sim.config.stationId;
        const haloColor =
          snap?.status === 'Needs Triage'
            ? 0xf43f5e
            : snap?.status === 'New Deltas'
            ? 0xf97316
            : isFocused
            ? 0x38bdf8
            : 0x10b981;
        sim.rig.haloMaterial.color.setHex(haloColor);
        sim.rig.haloMaterial.opacity = isFocused ? 0.92 : 0.45;
        sim.rig.statusHalo.scale.setScalar(isFocused ? 1.24 : 1.0);

        // Compute initial screen projection into pre-allocated slot
        projVec.set(sim.x, 1.56, sim.z);
        projVec.project(camera);
        const slot = projectedLabels[idx];
        const isWifiIssue =
          sim.config.stationId === 'wifi-portal' &&
          (snap?.status === 'Needs Triage' || snap?.status === 'New Deltas');
        const activeEmote: AgentEmoteKind =
          now < sim.ideaUntil
            ? 'idea'
            : snap?.status === 'Needs Triage' || isWifiIssue
            ? 'warning'
            : sim.emote;
        const showBubble =
          Boolean(sim.bubbleText) &&
          (isChatTyping ||
            isStandUp ||
            now < sim.waveUntil ||
            now < sim.ideaUntil ||
            sim.activity === 'Checking Core' ||
            sim.activity === 'Typing' ||
            sim.activity === 'Coffee Break' ||
            sim.activity === 'Water Break' ||
            sim.activity === 'Planning' ||
            sim.activity === 'Handover' ||
            isFocused ||
            Boolean(snap && snap.unacknowledgedCount > 0));

        slot.visible = projVec.z <= 1 && projVec.z >= -1;
        slot.sx = (projVec.x * 0.5 + 0.5) * currentHostWidth;
        slot.sy = (-projVec.y * 0.5 + 0.5) * currentHostHeight;
        slot.hasBubble = showBubble;
        slot.hasEmote = activeEmote !== 'none';

        const bubbleEl = bubbleRefs.current[sim.config.stationId];
        if (bubbleEl) {
          bubbleEl.style.display = showBubble ? 'block' : 'none';
          if (showBubble && bubbleEl.textContent !== sim.bubbleText) {
            bubbleEl.textContent = sim.bubbleText;
          }
        }
        const emoteEl = emoteRefs.current[sim.config.stationId];
        if (emoteEl) {
          const emoteSpec = getEmoteVisuals(activeEmote, zzzFrame, isWifiIssue);
          emoteEl.style.display = emoteSpec.text ? 'inline-flex' : 'none';
          if (emoteSpec.text) {
            if (emoteEl.textContent !== emoteSpec.text) {
              emoteEl.textContent = emoteSpec.text;
            }
            if (emoteEl.className !== emoteSpec.className) {
              emoteEl.className = emoteSpec.className;
            }
          }
        }
      });

      // Dynamic Label Collision De-overlapping (calculates exact vertical height of stacked pill+bubble+emote)
      const sortedIndices = [0, 1, 2, 3, 4, 5].sort(
        (a, b) => projectedLabels[b].sy - projectedLabels[a].sy
      );
      for (let pass = 0; pass < 2; pass += 1) {
        for (let i = 0; i < sortedIndices.length; i += 1) {
          const cur = projectedLabels[sortedIndices[i]];
          if (!cur.visible) continue;
          for (let j = 0; j < i; j += 1) {
            const prev = projectedLabels[sortedIndices[j]];
            if (!prev.visible) continue;
            const prevStackHeight =
              26 + (prev.hasBubble ? 24 : 0) + (prev.hasEmote ? 22 : 0);
            const curStackHeight =
              26 + (cur.hasBubble ? 24 : 0) + (cur.hasEmote ? 22 : 0);
            if (Math.abs(cur.sx - prev.sx) < 118) {
              if (cur.sy <= prev.sy && prev.sy - cur.sy < prevStackHeight) {
                cur.sy = prev.sy - prevStackHeight;
              } else if (cur.sy > prev.sy && cur.sy - prev.sy < curStackHeight) {
                cur.sy = prev.sy - prevStackHeight;
              }
            }
          }
          cur.sy = Math.max(58, Math.min(currentHostHeight - 16, cur.sy));
        }
      }

      for (let i = 0; i < projectedLabels.length; i += 1) {
        const slot = projectedLabels[i];
        const btn = labelRefs.current[slot.stationId];
        if (!btn) continue;
        if (!slot.visible) {
          btn.style.opacity = '0';
          btn.style.pointerEvents = 'none';
        } else {
          btn.style.opacity = '1';
          btn.style.pointerEvents = editLayoutModeRef.current ? 'none' : 'auto';
          btn.style.transform = `translate3d(${slot.sx.toFixed(1)}px, ${slot.sy.toFixed(1)}px, 0) translate(-50%, -100%)`;
        }
      }

      // Project floating TRISTELLAR mascot nameplate & wave bubble
      const mascotBtn = mascotLabelRef.current;
      if (mascotBtn) {
        mascotStage.getWorldPosition(mascotWorldPos);
        projVec.set(mascotWorldPos.x, 1.68, mascotWorldPos.z);
        projVec.project(camera);
        const mascotVisible = projVec.z <= 1 && projVec.z >= -1;
        if (!mascotVisible) {
          mascotBtn.style.opacity = '0';
          mascotBtn.style.pointerEvents = 'none';
        } else {
          const msx = (projVec.x * 0.5 + 0.5) * currentHostWidth;
          const msy = Math.max(
            58,
            Math.min(currentHostHeight - 16, (-projVec.y * 0.5 + 0.5) * currentHostHeight)
          );
          mascotBtn.style.opacity = '1';
          mascotBtn.style.pointerEvents = editLayoutModeRef.current ? 'none' : 'auto';
          mascotBtn.style.transform = `translate3d(${msx.toFixed(1)}px, ${msy.toFixed(1)}px, 0) translate(-50%, -100%)`;
        }
        const mBubble = mascotBubbleRef.current;
        if (mBubble) {
          const isWaving = mascotStage.isWaving(now);
          const nextBubbleText = typingAgentIdRef.current
            ? 'ASSISTING OPS!'
            : isWaving
            ? 'MABUHAY OPS!'
            : '';
          mBubble.style.display = nextBubbleText ? 'block' : 'none';
          if (nextBubbleText && mBubble.textContent !== nextBubbleText) {
            mBubble.textContent = nextBubbleText;
          }
        }
      }

      // Throttled subtle keyboard click sound when focused agent is typing
      if (
        soundEnabledRef.current &&
        anyTypingSoundTrigger &&
        now - lastTypeClickAt > 240
      ) {
        lastTypeClickAt = now;
        playOfficeKeyClick();
      }

      // Floor waypoint pulse & live 3D data beam (Sync Core or Peer Handover)
      if (now < waypointPulseUntil) {
        const remain = (waypointPulseUntil - now) / 1800;
        waypointMat.opacity = remain * 0.85;
        waypointRing.scale.setScalar(1 + (1 - remain) * 0.65);
      } else {
        waypointMat.opacity = 0;
      }

      const activeCoreAgent = agentSims.find(
        (s) =>
          typingAgentIdRef.current === s.config.stationId ||
          s.activity === 'Checking Core'
      );
      const activeHandoverAgent = !activeCoreAgent
        ? agentSims.find((s) => s.activity === 'Handover')
        : undefined;

      if (activeCoreAgent) {
        const corePos = draggableGroups.get('prop-synccore')?.position;
        if (corePos) {
          beamPositions[0] = activeCoreAgent.x;
          beamPositions[1] = 1.25;
          beamPositions[2] = activeCoreAgent.z;
          beamPositions[3] = corePos.x;
          beamPositions[4] = 1.45;
          beamPositions[5] = corePos.z;
          beamGeo.attributes.position.needsUpdate = true;
          beamMat.color.setHex(typingAgentIdRef.current ? 0x38bdf8 : 0xf59e0b);
          beamMat.opacity = 0.45 + Math.abs(Math.sin(now * 0.008)) * 0.45;
          dataBeamLine.visible = true;
        }
      } else if (activeHandoverAgent) {
        const peerPos = draggableGroups.get(
          `desk-${activeHandoverAgent.config.handoverPeerId}`
        )?.position;
        if (peerPos) {
          beamPositions[0] = activeHandoverAgent.x;
          beamPositions[1] = 1.2;
          beamPositions[2] = activeHandoverAgent.z;
          beamPositions[3] = peerPos.x;
          beamPositions[4] = 1.2;
          beamPositions[5] = peerPos.z + 0.92;
          beamGeo.attributes.position.needsUpdate = true;
          beamMat.color.setHex(0x34d399);
          beamMat.opacity = 0.55;
          dataBeamLine.visible = true;
        }
      } else {
        dataBeamLine.visible = false;
      }

      if (now - lastStatusPushAt > 500) {
        lastStatusPushAt = now;
        setAgentLiveStatuses((prev) => {
          let changed = false;
          for (const sim of agentSims) {
            if (prev[sim.config.stationId] !== sim.activity) {
              changed = true;
              break;
            }
          }
          if (!changed) return prev;
          const next: Record<string, AgentActivityStatus> = {};
          for (const sim of agentSims) next[sim.config.stationId] = sim.activity;
          return next;
        });
      }

      if (cameraModeRef.current === 'follow' && !editLayoutModeRef.current) {
        const targetAgent = agentSims.find((s) => s.config.stationId === focusedIdRef.current);
        if (targetAgent) {
          targetLookAt.set(targetAgent.x, 0.9, targetAgent.z);
          controls.target.x = THREE.MathUtils.damp(controls.target.x, targetLookAt.x, 5.5, dt);
          controls.target.y = THREE.MathUtils.damp(controls.target.y, targetLookAt.y, 5.5, dt);
          controls.target.z = THREE.MathUtils.damp(controls.target.z, targetLookAt.z, 5.5, dt);

          if (!userOrbitInterrupted) {
            targetCamPos.set(
              targetAgent.x + followOffset.x,
              followOffset.y,
              targetAgent.z + followOffset.z
            );
            camera.position.x = THREE.MathUtils.damp(camera.position.x, targetCamPos.x, 4.5, dt);
            camera.position.y = THREE.MathUtils.damp(camera.position.y, targetCamPos.y, 4.5, dt);
            camera.position.z = THREE.MathUtils.damp(camera.position.z, targetCamPos.z, 4.5, dt);
          }
        }
      } else if (cameraAnimating) {
        camera.position.x = THREE.MathUtils.damp(camera.position.x, targetCamPos.x, 6.2, dt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, targetCamPos.y, 6.2, dt);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, targetCamPos.z, 6.2, dt);
        controls.target.x = THREE.MathUtils.damp(controls.target.x, targetLookAt.x, 6.2, dt);
        controls.target.y = THREE.MathUtils.damp(controls.target.y, targetLookAt.y, 6.2, dt);
        controls.target.z = THREE.MathUtils.damp(controls.target.z, targetLookAt.z, 6.2, dt);
        if (
          camera.position.distanceTo(targetCamPos) < 0.05 &&
          controls.target.distanceTo(targetLookAt) < 0.05
        ) {
          cameraAnimating = false;
        }
      }

      controls.update();
      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(() => {
          if (!disposed) tick(performance.now());
        });
      } else {
        rafId = requestAnimationFrame(tick);
      }
    };

    if (isSoftwareGl) {
      tick(performance.now());
    } else {
      rafId = requestAnimationFrame(tick);
    }

    return () => {
      disposed = true;
      wallDashboardRef.current = null;
      christmasDecorRef.current = null;
      mascotStageRef.current = null;
      cancelAnimationFrame(rafId);
      clearTimeout(swTimerId);
      resizeObserver.disconnect();
      controls.removeEventListener('start', onControlStart);
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', handleContextRestored);
      renderer.domElement.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      controls.dispose();
      mascotStage.dispose();
      christmasDecor.dispose();
      wallDashboards.dispose();
      envRT.dispose();
      pmremGenerator.dispose();
      scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh || obj instanceof THREE.Line) {
          obj.geometry?.dispose();
          if (Array.isArray(obj.material)) {
            obj.material.forEach((m) => {
              const std = m as THREE.MeshStandardMaterial;
              if (std.map) std.map.dispose();
              if (std.emissiveMap && std.emissiveMap !== std.map) std.emissiveMap.dispose();
              m.dispose();
            });
          } else if (obj.material) {
            const std = obj.material as THREE.MeshStandardMaterial;
            if (std.map) std.map.dispose();
            if (std.emissiveMap && std.emissiveMap !== std.map) std.emissiveMap.dispose();
            obj.material.dispose();
          }
        }
      });
      renderer.dispose();
      if (host.contains(renderer.domElement)) {
        host.removeChild(renderer.domElement);
      }
    };
  }, []);

  const focusedSnapshot = snapshotById.get(hoveredId || focusedId) || snapshots[0];
  const focusedConfig =
    AGENT_CONFIGS.find((a) => a.stationId === (hoveredId || focusedId)) ||
    AGENT_CONFIGS[0];
  const focusedActivity = agentLiveStatuses[focusedConfig.stationId] || 'Working';
  const drawerAgentId = (focusedId || 'assets-fleet') as AgentChatId;
  const drawerStation = snapshotById.get(drawerAgentId) || null;

  return (
    <div
      ref={containerRef}
      className={`relative rounded-xl border border-slate-800 bg-[#0b1220] overflow-hidden select-none ${
        isFullscreen
          ? 'h-screen w-screen rounded-none'
          : fillViewport
          ? 'h-[calc(100vh-7.5rem)] min-h-[580px]'
          : compact
          ? 'h-[470px]'
          : 'h-[580px] lg:h-[640px]'
      }`}
    >
      {/* Three.js Canvas Host */}
      <div ref={canvasHostRef} className="absolute inset-0 w-full h-full" />

      {/* Projected Screen-Space Agent Nameplates, Emotes & De-Overlapped Speech Bubbles */}
      <div className="absolute inset-0 pointer-events-none overflow-hidden z-10">
        {AGENT_CONFIGS.map((cfg) => {
          const snap = snapshotById.get(cfg.stationId);
          const isFocused = focusedId === cfg.stationId;
          const dotClass = getStationStatusDotClass(snap);

          return (
            <button
              key={cfg.stationId}
              ref={(el) => {
                labelRefs.current[cfg.stationId] = el;
              }}
              type="button"
              onClick={() => handleFocusAgent(cfg.stationId, true, true)}
              className="absolute top-0 left-0 flex flex-col items-center gap-0.5 focus:outline-none group"
              style={{ opacity: 0 }}
            >
              <span
                ref={(el) => {
                  emoteRefs.current[cfg.stationId] = el;
                }}
                className="px-1.5 py-0.5 rounded bg-amber-950/95 border border-amber-500/70 text-[9px] font-mono font-bold text-amber-200 shadow-sm whitespace-nowrap"
                style={{ display: 'none' }}
              />
              <div
                ref={(el) => {
                  bubbleRefs.current[cfg.stationId] = el;
                }}
                className="px-2 py-0.5 rounded-md bg-slate-950/95 border border-cyan-500/70 text-[10px] font-mono font-semibold text-cyan-200 shadow-md whitespace-nowrap"
                style={{ display: 'none' }}
              />
              <span
                className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border text-[10px] font-mono font-semibold tracking-wide whitespace-nowrap transition-colors ${
                  isFocused
                    ? 'bg-slate-900 border-cyan-400 text-white shadow-lg'
                    : 'bg-slate-950/90 border-slate-700/90 text-slate-200 group-hover:border-cyan-500/80'
                }`}
              >
                <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${dotClass}`} />
                <span>{cfg.nameplate}</span>
              </span>
            </button>
          );
        })}

        {/* Floating Mascot Nameplate */}
        <button
          ref={mascotLabelRef}
          type="button"
          onClick={() => {
            triggerMascotWaveRef.current(4200);
            if (soundEnabledRef.current) {
              unlockOfficeAudio();
              playOfficeReadyChime();
            }
            setStandUpMode(false);
            setCameraMode('mascot');
            applyPresetCameraRef.current('mascot');
          }}
          className="absolute top-0 left-0 flex flex-col items-center gap-0.5 focus:outline-none group"
          style={{ opacity: 0 }}
        >
          <div
            ref={mascotBubbleRef}
            className="px-2 py-0.5 rounded-md bg-amber-950/95 border border-amber-400/80 text-[10px] font-mono font-semibold text-amber-200 shadow-md whitespace-nowrap"
            style={{ display: 'none' }}
          />
          <span
            className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border text-[10px] font-mono font-semibold tracking-wide whitespace-nowrap transition-colors ${
              cameraMode === 'mascot'
                ? 'bg-amber-950 border-amber-400 text-amber-100 shadow-lg'
                : 'bg-slate-950/90 border-amber-500/60 text-amber-200 group-hover:border-amber-400'
            }`}
          >
            <Star className="w-2.5 h-2.5 text-amber-400 fill-amber-400 shrink-0" />
            <span>TRISTELLAR</span>
          </span>
        </button>
      </div>

      {/* Floating Top Agent Pill Bar + Follow / Lighting / Sound Controls */}
      <div className="absolute top-3 left-3 right-3 z-20 flex flex-wrap items-center justify-between gap-2 pointer-events-none">
        <div className="pointer-events-auto flex flex-wrap items-center gap-1.5 bg-slate-950/95 border border-slate-800 rounded-xl px-2.5 py-1.5 shadow-xl max-w-full overflow-x-auto">
          {AGENT_CONFIGS.map((cfg) => {
            const snap = snapshotById.get(cfg.stationId);
            const active = focusedId === cfg.stationId;
            const count = snap?.unacknowledgedCount ?? 0;

            return (
              <button
                key={cfg.stationId}
                type="button"
                onClick={() => handleFocusAgent(cfg.stationId, true)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-cyan-500/20 border border-cyan-400/80 text-white'
                    : 'border border-transparent text-slate-300 hover:bg-slate-800/80 hover:text-white'
                }`}
              >
                <span
                  className={`w-2 h-2 rounded-full shrink-0 ${getStationStatusDotClass(snap)}`}
                />
                <span>{cfg.shortName}</span>
                {count > 0 && (
                  <span className="px-1 rounded bg-orange-500/25 text-orange-300 font-mono text-[10px] tabular-nums">
                    {count}
                  </span>
                )}
              </button>
            );
          })}

          <div className="w-px h-4 bg-slate-800 mx-0.5 hidden sm:block" />

          <button
            type="button"
            onClick={() => {
              setCameraMode('synccore');
              applyPresetCameraRef.current('synccore');
            }}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors whitespace-nowrap ${
              cameraMode === 'synccore'
                ? 'bg-cyan-500/20 border border-cyan-400/80 text-cyan-200'
                : 'text-slate-300 hover:bg-slate-800/80 hover:text-white'
            }`}
          >
            <Sparkles className="w-3 h-3 text-cyan-400" />
            <span>Sync Core</span>
          </button>

          <button
            type="button"
            onClick={() => {
              triggerMascotWaveRef.current(4200);
              if (soundEnabledRef.current) {
                unlockOfficeAudio();
                playOfficeReadyChime();
              }
              setStandUpMode(false);
              setCameraMode('mascot');
              applyPresetCameraRef.current('mascot');
            }}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors whitespace-nowrap ${
              cameraMode === 'mascot'
                ? 'bg-amber-500/20 border border-amber-400/80 text-amber-200'
                : 'text-slate-300 hover:bg-slate-800/80 hover:text-white'
            }`}
          >
            <Star className="w-3 h-3 text-amber-400 fill-amber-400" />
            <span>Mascot</span>
          </button>
        </div>

        <div className="pointer-events-auto flex items-center gap-1.5">
          {/* Segmented HQ Isometric | Follow Agent Toggle */}
          <div className="inline-flex items-center p-1 rounded-xl bg-slate-950/95 border border-slate-800 shadow-xl">
            <button
              type="button"
              onClick={() => {
                setCameraMode('isometric');
                applyPresetCameraRef.current('isometric');
              }}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors whitespace-nowrap ${
                cameraMode === 'isometric'
                  ? 'bg-slate-800 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Compass className="w-3 h-3" />
              <span>HQ Isometric</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setCameraMode('follow');
                applyPresetCameraRef.current('follow');
              }}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors whitespace-nowrap ${
                cameraMode === 'follow'
                  ? 'bg-cyan-600 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Crosshair className="w-3 h-3" />
              <span>Follow Agent</span>
            </button>
          </div>

          {/* Lighting Cycle Toggle (Auto / Morning / Afternoon / Night) */}
          <button
            type="button"
            onClick={handleCycleLighting}
            title={`Atmosphere Lighting: ${
              lightingMode === 'auto'
                ? `Auto (${activeAtmosphere.periodLabel})`
                : activeAtmosphere.periodLabel
            }`}
            className="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-xl bg-slate-950/95 border border-slate-800 text-[11px] font-medium text-slate-300 hover:text-white hover:border-slate-700 shadow-xl transition-colors whitespace-nowrap"
          >
            {activeAtmosphere.periodLabel === 'Morning' ? (
              <Sunrise className="w-3.5 h-3.5 text-amber-300" />
            ) : activeAtmosphere.periodLabel === 'Afternoon' ? (
              <Sun className="w-3.5 h-3.5 text-orange-400" />
            ) : (
              <Moon className="w-3.5 h-3.5 text-cyan-300" />
            )}
            <span className="hidden sm:inline">
              {lightingMode === 'auto'
                ? `Auto · ${activeAtmosphere.periodLabel}`
                : activeAtmosphere.periodLabel}
            </span>
          </button>

          {/* Christmas Holiday Theme Toggle */}
          <button
            type="button"
            onClick={() => setChristmasMode((prev) => !prev)}
            title={
              christmasMode
                ? 'Christmas Theme Active (Click to hide holiday decor)'
                : 'Enable Christmas Holiday Theme'
            }
            className={`inline-flex items-center gap-1.5 px-2.5 py-2 rounded-xl border text-[11px] font-medium shadow-xl transition-colors whitespace-nowrap ${
              christmasMode
                ? 'bg-rose-950/95 border-rose-500/75 text-rose-100 hover:border-rose-400'
                : 'bg-slate-950/95 border-slate-800 text-slate-400 hover:text-white hover:border-slate-700'
            }`}
          >
            <TreePine
              className={`w-3.5 h-3.5 ${
                christmasMode ? 'text-emerald-400' : 'text-slate-400'
              }`}
            />
            <span className="hidden sm:inline">
              {christmasMode ? 'Christmas' : 'Holiday Off'}
            </span>
          </button>

          {db && (
            <button
              type="button"
              disabled={(db.wifiVouchers ?? []).length === 0}
              onClick={() => setPrintVoucherModalOpen(true)}
              title={
                (db.wifiVouchers ?? []).length > 0
                  ? 'Print Wi-Fi voucher slips'
                  : 'No Wi-Fi vouchers loaded yet'
              }
              className="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-xl bg-orange-600/95 hover:bg-orange-500 border border-orange-500/80 text-[11px] font-semibold text-white shadow-xl transition-colors whitespace-nowrap disabled:opacity-50"
            >
              <Printer className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Print Vouchers</span>
            </button>
          )}

          {/* Toggleable Sound FX */}
          <button
            type="button"
            onClick={handleToggleSound}
            title={soundEnabled ? 'Mute Office Audio FX' : 'Enable Subtle Office Audio FX'}
            className={`p-2 rounded-xl border shadow-xl transition-colors ${
              soundEnabled
                ? 'bg-cyan-950/95 border-cyan-600/80 text-cyan-200'
                : 'bg-slate-950/95 border-slate-800 text-slate-400 hover:text-white'
            }`}
          >
            {soundEnabled ? (
              <Volume2 className="w-3.5 h-3.5" />
            ) : (
              <VolumeX className="w-3.5 h-3.5" />
            )}
          </button>

          <button
            type="button"
            onClick={() => void handleToggleFullscreen()}
            title={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen 3D HQ'}
            className="p-2 rounded-xl bg-slate-950/95 border border-slate-800 text-slate-300 hover:text-white hover:border-slate-700 shadow-xl transition-colors"
          >
            {isFullscreen ? (
              <Minimize2 className="w-3.5 h-3.5" />
            ) : (
              <Maximize2 className="w-3.5 h-3.5" />
            )}
          </button>
        </div>
      </div>

      {/* Edit Layout Banner */}
      {editLayoutMode && (
        <div className="absolute top-16 left-3 z-20 flex flex-wrap items-center gap-2 bg-amber-950/95 border border-amber-600/80 text-amber-100 rounded-lg px-3 py-1.5 text-[11px] shadow-lg">
          <Move className="w-3.5 h-3.5 text-amber-400 shrink-0" />
          <span>
            Edit Layout Active: drag desks, crates, water cooler, plants, or Sync Core to rearrange.
          </span>
          <button
            type="button"
            onClick={handleResetLayout}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-500/20 border border-amber-500/60 text-amber-200 hover:bg-amber-500/30 font-medium"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Reset Layout</span>
          </button>
        </div>
      )}

      {/* WebGL Context Lost Notice */}
      {webglLost && (
        <div className="absolute inset-0 z-40 bg-slate-950/95 flex items-center justify-center p-6 text-center">
          <div className="space-y-2 max-w-sm">
            <p className="text-sm font-semibold text-white">3D Viewport Paused</p>
            <p className="text-xs text-slate-400">
              WebGL rendering context was interrupted. Wait a moment for automatic recovery.
            </p>
          </div>
        </div>
      )}

      {/* Bottom Floating Status Card + Room Switcher & Edit Layout Toolbar */}
      <div className="absolute bottom-3 left-3 right-3 z-20 flex flex-col lg:flex-row lg:items-end justify-between gap-2.5 pointer-events-none">
        {/* Focused Interactive Agent Status Card */}
        {focusedSnapshot && (
          <div className="pointer-events-auto bg-slate-950/95 border border-slate-800 rounded-xl px-3.5 py-2.5 shadow-xl max-w-2xl flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span
                  className={`w-2 h-2 rounded-full shrink-0 ${getStationStatusDotClass(
                    focusedSnapshot
                  )}`}
                />
                <h3 className="text-xs font-semibold text-white truncate">
                  {focusedSnapshot.name}
                </h3>
                <span className="text-[10px] font-mono text-cyan-300 shrink-0">
                  {focusedActivity}
                </span>
              </div>
              <p className="text-[11px] text-slate-400 truncate mt-0.5">
                {focusedSnapshot.latestDelta
                  ? focusedSnapshot.latestDelta.title
                  : `${focusedSnapshot.role} · Click agent to chat or floor to move`}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => handleOpenChatForFocused(focusedSnapshot.id)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-[11px] font-semibold transition-colors"
              >
                <MessageSquare className="w-3 h-3" />
                <span>Chat</span>
              </button>
              <button
                type="button"
                onClick={() => handleBriefFocusedAgent(focusedSnapshot.id)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-cyan-700/80 bg-cyan-950/60 hover:bg-cyan-900/60 text-cyan-200 text-[11px] font-medium transition-colors"
              >
                <Sparkles className="w-3 h-3" />
                <span>Brief Me</span>
              </button>
              <button
                type="button"
                onClick={() => commandAgentRef.current(focusedSnapshot.id, 'coffee')}
                title="Send agent to coffee machine"
                className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-200 text-[11px] font-medium transition-colors"
              >
                <Coffee className="w-3 h-3 text-amber-300" />
                <span>Break</span>
              </button>
              <button
                type="button"
                onClick={() => commandAgentRef.current(focusedSnapshot.id, 'huddle')}
                title="Gather agents around the whiteboard"
                className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-200 text-[11px] font-medium transition-colors"
              >
                <span>Huddle</span>
              </button>
              <button
                type="button"
                onClick={() => commandAgentRef.current(focusedSnapshot.id, 'handover')}
                title="Send agent to peer desk for handover"
                className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-200 text-[11px] font-medium transition-colors"
              >
                <span>Handover</span>
              </button>
              <button
                type="button"
                onClick={() => commandAgentRef.current(focusedSnapshot.id, 'synccore')}
                title="Send agent to inspect Sync Core"
                className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-200 text-[11px] font-medium transition-colors"
              >
                <span>Core</span>
              </button>
              <button
                type="button"
                onClick={() => commandAgentRef.current(focusedSnapshot.id, 'desk')}
                title="Return agent to desk"
                className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-200 text-[11px] font-medium transition-colors"
              >
                <span>Desk</span>
              </button>
            </div>
          </div>
        )}

        {/* Bottom Camera & Edit Controls Toolbar */}
        <div className="pointer-events-auto flex flex-col items-end gap-1.5">
          {!controlsCollapsed &&
            (cameraMode === 'wallboard' ||
              cameraMode === 'wallmain' ||
              cameraMode === 'wallinfra' ||
              cameraMode === 'wallnetwork' ||
              cameraMode === 'wallpriority' ||
              cameraMode === 'walltriage' ||
              cameraMode === 'wallcalendar') && (() => {
              const activeIdx = WALLBOARD_VIEWS.findIndex((v) => v.presetId === cameraMode);
              const activeView = activeIdx >= 0 ? WALLBOARD_VIEWS[activeIdx] : WALLBOARD_VIEWS[0];
              const prevView =
                WALLBOARD_VIEWS[
                  ((activeIdx >= 0 ? activeIdx : 0) - 1 + WALLBOARD_VIEWS.length) %
                    WALLBOARD_VIEWS.length
                ];
              const nextView =
                WALLBOARD_VIEWS[
                  ((activeIdx >= 0 ? activeIdx : 0) + 1) % WALLBOARD_VIEWS.length
                ];

              const focusIndividualWallboard = (presetId: WallboardCameraPresetId) => {
                setStandUpMode(false);
                setCameraMode(presetId);
                applyPresetCameraRef.current(presetId);
              };

              return (
                <div className="flex flex-wrap items-center gap-1 bg-slate-950/95 border border-cyan-500/40 rounded-xl p-1.5 shadow-xl">
                  <button
                    type="button"
                    onClick={() => focusIndividualWallboard(prevView.presetId)}
                    title={`Previous dashboard (${prevView.shortLabel})`}
                    className="p-1 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 transition-colors"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setStandUpMode(false);
                      setCameraMode('wallboard');
                      applyPresetCameraRef.current('wallboard');
                    }}
                    className={`px-2 py-1 rounded-lg text-[11px] font-medium transition-colors whitespace-nowrap ${
                      cameraMode === 'wallboard'
                        ? 'bg-slate-800 text-white border border-slate-600'
                        : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
                    }`}
                  >
                    All {WALLBOARD_VIEWS.length}
                  </button>

                  {WALLBOARD_VIEWS.map((view) => {
                    const active = cameraMode === view.presetId;
                    return (
                      <button
                        key={view.id}
                        type="button"
                        onClick={() => focusIndividualWallboard(view.presetId)}
                        className={`px-2 py-1 rounded-lg text-[11px] font-medium transition-colors whitespace-nowrap ${
                          active
                            ? 'bg-cyan-500/25 border border-cyan-400/80 text-white'
                            : 'text-slate-300 hover:text-white hover:bg-slate-900'
                        }`}
                      >
                        {view.shortLabel}
                      </button>
                    );
                  })}

                  <button
                    type="button"
                    onClick={() => focusIndividualWallboard(nextView.presetId)}
                    title={`Next dashboard (${nextView.shortLabel})`}
                    className="p-1 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 transition-colors"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>

                  <div className="w-px h-4 bg-slate-800 mx-0.5" />

                  <button
                    type="button"
                    onClick={() => setExpandedWallboardId(activeView.id)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-[11px] font-semibold transition-colors whitespace-nowrap"
                  >
                    <Expand className="w-3 h-3" />
                    <span>Inspect Screen</span>
                  </button>

                  {onOpenModule && (
                    <button
                      type="button"
                      onClick={() =>
                        onOpenModule(activeView.moduleTarget, activeView.moduleSubTab)
                      }
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-200 text-[11px] font-medium transition-colors whitespace-nowrap"
                    >
                      <span>Open Module</span>
                    </button>
                  )}
                </div>
              );
            })()}

          <button
            type="button"
            onClick={() => setControlsCollapsed((prev) => !prev)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-950/95 border border-slate-800 text-[11px] text-slate-300 hover:text-white shadow-lg"
          >
            {controlsCollapsed ? (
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

          {!controlsCollapsed && (
            <div className="flex flex-wrap items-center gap-1 bg-slate-950/95 border border-slate-800 rounded-xl p-1.5 shadow-xl">
              {(
                [
                  'isometric',
                  'mascot',
                  'wallmain',
                  'wallinfra',
                  'wallnetwork',
                  'wallpriority',
                  'walltriage',
                  'wallcalendar',
                  'wallboard',
                  'standup',
                  'server',
                  'lounge',
                  'synccore',
                ] as const
              ).map(
                (presetKey) => {
                  const preset = CAMERA_PRESETS[presetKey];
                  const isActive =
                    presetKey === 'standup'
                      ? standUpMode
                      : cameraMode === presetKey;

                  return (
                    <button
                      key={presetKey}
                      type="button"
                      onClick={() => {
                        if (presetKey === 'standup') {
                          setStandUpMode((prev) => !prev);
                        } else {
                          setStandUpMode(false);
                          setCameraMode(presetKey);
                          applyPresetCameraRef.current(presetKey);
                          if (presetKey === 'mascot') {
                            triggerMascotWaveRef.current(3800);
                          }
                        }
                      }}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors whitespace-nowrap ${
                        isActive
                          ? 'bg-slate-800 text-white border border-slate-600'
                          : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
                      }`}
                    >
                      {presetKey === 'standup' && <Users className="w-3 h-3" />}
                      {presetKey === 'mascot' && <Star className="w-3 h-3 text-amber-400 fill-amber-400" />}
                      {(presetKey === 'wallboard' || presetKey === 'wallmain' || presetKey === 'wallinfra' || presetKey === 'walltriage') && (
                        <LayoutDashboard className="w-3 h-3 text-cyan-400" />
                      )}
                      {presetKey === 'wallnetwork' && <Network className="w-3 h-3 text-emerald-400" />}
                      {presetKey === 'wallpriority' && <ListChecks className="w-3 h-3 text-amber-400" />}
                      {presetKey === 'wallcalendar' && <CalendarDays className="w-3 h-3 text-indigo-400" />}
                      <span>{preset.label}</span>
                    </button>
                  );
                }
              )}

              <div className="w-px h-4 bg-slate-800 mx-0.5" />

              <button
                type="button"
                onClick={() => {
                  setEditLayoutMode((prev) => !prev);
                }}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors whitespace-nowrap ${
                  editLayoutMode
                    ? 'bg-amber-500 text-slate-950 font-semibold'
                    : 'text-slate-300 hover:bg-slate-900 hover:text-white'
                }`}
              >
                <Wrench className="w-3 h-3" />
                <span>Edit Layout</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setStandUpMode(false);
                  setCameraMode('isometric');
                  applyPresetCameraRef.current('isometric');
                }}
                title="Reset Camera"
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] text-slate-400 hover:text-white hover:bg-slate-900 transition-colors"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Reset Cam</span>
              </button>

              {onTriggerSync && (
                <button
                  type="button"
                  onClick={onTriggerSync}
                  disabled={deltaSyncing}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 text-[11px] font-medium disabled:opacity-55 transition-colors whitespace-nowrap"
                >
                  <RefreshCw
                    className={`w-3 h-3 ${deltaSyncing ? 'animate-spin' : ''}`}
                  />
                  <span>{deltaSyncing ? 'Syncing...' : 'Sync Now'}</span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Crisp Full-Size Individual Wallboard Live Viewer Modal */}
      <WallboardInspectorModal
        screenId={expandedWallboardId}
        wallMetrics={wallMetrics}
        christmasMode={christmasMode}
        onSelectScreen={(screenId, presetId) => {
          setExpandedWallboardId(screenId);
          setStandUpMode(false);
          setCameraMode(presetId);
          applyPresetCameraRef.current(presetId);
        }}
        onClose={() => setExpandedWallboardId(null)}
        onOpenModule={onOpenModule}
      />

      {/* Right-Side Slide-Out Agent Chat Drawer */}
      <AgentChatDrawer
        isOpen={drawerOpen}
        agentId={drawerAgentId}
        station={drawerStation}
        operatorName={operatorName}
        autoSendRequest={autoSendRequest}
        onClose={() => setDrawerOpen(false)}
        onOpenTriageModal={(stationId) => onSelectStation(stationId)}
        onOpenModule={onOpenModule}
        onDataMutated={onDataMutated}
        onTypingStateChange={(agentId, isTyping) => {
          setTypingAgentId(isTyping ? agentId : null);
        }}
        onReplyCompleted={(agentId) => {
          triggerAgentIdeaRef.current(agentId);
          triggerMascotWaveRef.current(3600);
        }}
        onWaveMascot={() => {
          triggerMascotWaveRef.current(4200);
          if (soundEnabledRef.current) {
            unlockOfficeAudio();
            playOfficeReadyChime();
          }
        }}
      />
      <VoucherPrintModal
        isOpen={printVoucherModalOpen}
        onClose={() => setPrintVoucherModalOpen(false)}
        vouchers={db?.wifiVouchers ?? []}
        filteredVouchers={db?.wifiVouchers ?? []}
        onSaveVoucher={onSaveVoucher}
      />
    </div>
  );
};
