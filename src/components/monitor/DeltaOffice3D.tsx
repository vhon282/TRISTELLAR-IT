import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  ChevronDown,
  ChevronUp,
  Compass,
  Crosshair,
  Maximize2,
  Minimize2,
  MessageSquare,
  Move,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Users,
  Wrench,
} from 'lucide-react';
import type {
  ActiveModule,
  AgentChatId,
  CmmsDelta,
  MonitorState,
  MonitorStationSnapshot,
} from '../../types/cmms';
import { buildStationSnapshots } from '../../services/deltaMonitor';
import { AgentChatDrawer } from './office3d/AgentChatDrawer';
import {
  type AgentRig,
  type ServerRackRig,
  type SyncCoreRig,
  createAgentMesh,
  createConferenceTableGroup,
  createEspressoCounterGroup,
  createLoungeCoffeeTableGroup,
  createPlantGroup,
  createServerRackGroup,
  createSofaGroup,
  createSyncCoreGroup,
  createWorkstationGroup,
} from './office3d/officeBuilders';
import {
  AGENT_CONFIGS,
  type AgentActivityStatus,
  type AgentOfficeConfig,
  CAMERA_PRESETS,
  type CameraPresetId,
  type OfficeLayoutPositions,
  buildWorldWaypoints,
  clampOfficePos,
  createServerTileTexture,
  createWhiteboardTexture,
  createWoodFloorTexture,
  createWovenRugTexture,
  getDefaultLayoutPositions,
  loadSavedOfficeLayout,
  saveOfficeLayout,
} from './office3d/officeConfig';

interface DeltaOffice3DProps {
  deltas: CmmsDelta[];
  monitorState: MonitorState | null;
  selectedStationId?: string | null;
  deltaSyncing?: boolean;
  compact?: boolean;
  operatorName?: string;
  onSelectStation: (stationId: string) => void;
  onTriggerSync?: () => void;
  onOpenModule?: (module: ActiveModule, subTab?: string) => void;
  onDataMutated?: () => Promise<void> | void;
}

interface AgentSimRuntime {
  config: AgentOfficeConfig;
  rig: AgentRig;
  x: number;
  z: number;
  rotY: number;
  waypoints: Array<[number, number]>;
  waypointIdx: number;
  destinationKind: 'desk' | 'standup' | 'synccore';
  activity: AgentActivityStatus;
  bubbleText: string;
  nextRoutineAt: number;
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

export const DeltaOffice3D: React.FC<DeltaOffice3DProps> = ({
  deltas,
  monitorState,
  selectedStationId = null,
  deltaSyncing = false,
  compact = false,
  operatorName = 'IT Operator',
  onSelectStation,
  onTriggerSync,
  onOpenModule,
  onDataMutated,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const labelRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const bubbleRefs = useRef<Record<string, HTMLDivElement | null>>({});

  const snapshots = useMemo(
    () => buildStationSnapshots(deltas, monitorState),
    [deltas, monitorState]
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
  const [controlsCollapsed, setControlsCollapsed] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [typingAgentId, setTypingAgentId] = useState<string | null>(null);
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

  // Sync external selectedStationId if passed
  useEffect(() => {
    if (
      selectedStationId &&
      AGENT_CONFIGS.some((a) => a.stationId === selectedStationId)
    ) {
      setFocusedId(selectedStationId);
    }
  }, [selectedStationId]);

  // Mutable refs for the single-mount Three.js animation loop
  const focusedIdRef = useRef(focusedId);
  const hoveredIdRef = useRef(hoveredId);
  const cameraModeRef = useRef<CameraPresetId>(cameraMode);
  const standUpModeRef = useRef(standUpMode);
  const editLayoutModeRef = useRef(editLayoutMode);
  const deltaSyncingRef = useRef(deltaSyncing);
  const typingAgentIdRef = useRef(typingAgentId);
  const snapshotsRef = useRef(snapshots);
  const layoutPositionsRef = useRef(layoutPositions);

  focusedIdRef.current = focusedId;
  hoveredIdRef.current = hoveredId;
  cameraModeRef.current = cameraMode;
  standUpModeRef.current = standUpMode;
  editLayoutModeRef.current = editLayoutMode;
  deltaSyncingRef.current = deltaSyncing;
  typingAgentIdRef.current = typingAgentId;
  snapshotsRef.current = snapshots;
  layoutPositionsRef.current = layoutPositions;

  // Imperative bridge into the Three.js scene
  const applyPresetCameraRef = useRef<(preset: CameraPresetId) => void>(() => undefined);
  const applyLayoutPositionsToSceneRef = useRef<(pos: OfficeLayoutPositions) => void>(
    () => undefined
  );
  const triggerSyncPulseRef = useRef<() => void>(() => undefined);

  const handleFocusAgent = (stationId: string, engageFollow = true) => {
    setFocusedId(stationId);
    if (engageFollow) {
      setCameraMode('follow');
      applyPresetCameraRef.current('follow');
    }
  };

  const handleOpenChatForFocused = (stationId?: string) => {
    const target = stationId || focusedId;
    setFocusedId(target);
    setCameraMode('follow');
    applyPresetCameraRef.current('follow');
    setDrawerOpen(true);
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

  // Re-route agents immediately when Stand-Up Mode or Delta Syncing changes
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

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0b1220);
    scene.fog = new THREE.FogExp2(0x0b1220, 0.013);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envRT = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envRT.texture;

    const camera = new THREE.PerspectiveCamera(39, width / height, 0.1, 120);
    const isoPreset = CAMERA_PRESETS.isometric;
    camera.position.set(...isoPreset.position);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.075;
    controls.minDistance = 5.5;
    controls.maxDistance = 28;
    controls.maxPolarAngle = Math.PI / 2 - 0.08;
    controls.target.set(...isoPreset.target);
    controls.update();

    // Lighting
    const hemiLight = new THREE.HemisphereLight(0xc7d2fe, 0x3f2e21, 0.72);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff1dc, 1.85);
    keyLight.position.set(11, 16, 10);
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

    const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.55);
    rimLight.position.set(-12, 8, -10);
    scene.add(rimLight);

    // Procedural Textures
    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const woodTex = createWoodFloorTexture(maxAniso);
    const serverTex = createServerTileTexture(maxAniso);
    const standupRugTex = createWovenRugTexture('#334155', '#475569', '#ea580c');
    const loungeRugTex = createWovenRugTexture('#1e293b', '#0f766e', '#38bdf8');
    const whiteboardTex = createWhiteboardTexture();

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

    // Server room slate floor overlay ([+3.8..+10, -7..0.2])
    const serverFloor = new THREE.Mesh(
      new THREE.PlaneGeometry(6.15, 7.15),
      new THREE.MeshStandardMaterial({ map: serverTex, roughness: 0.45, metalness: 0.2 })
    );
    serverFloor.rotation.x = -Math.PI / 2;
    serverFloor.position.set(6.9, 0.006, -3.4);
    serverFloor.receiveShadow = true;
    roomGroup.add(serverFloor);

    // Zone rugs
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

    // North Wall Telemetry Whiteboard + Framed Art + AC Unit
    const boardFrame = new THREE.Mesh(new THREE.BoxGeometry(4.2, 2.0, 0.08), trimMat);
    boardFrame.position.set(-2.8, 2.0, -6.94);
    const boardFace = new THREE.Mesh(
      new THREE.PlaneGeometry(3.96, 1.78),
      new THREE.MeshStandardMaterial({ map: whiteboardTex, roughness: 0.35 })
    );
    boardFace.position.set(-2.8, 2.0, -6.89);
    roomGroup.add(boardFrame, boardFace);

    const acUnit = new THREE.Mesh(
      new THREE.BoxGeometry(1.75, 0.52, 0.36),
      new THREE.MeshStandardMaterial({ color: '#e2e8f0', roughness: 0.4 })
    );
    acUnit.position.set(1.5, 3.05, -6.8);
    roomGroup.add(acUnit);

    const artFrame = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.1, 0.06), trimMat);
    artFrame.position.set(-7.6, 2.05, -6.94);
    const artCanvas = new THREE.Mesh(
      new THREE.PlaneGeometry(1.22, 0.92),
      new THREE.MeshStandardMaterial({ color: '#ea580c', roughness: 0.7 })
    );
    artCanvas.position.set(-7.6, 2.05, -6.9);
    roomGroup.add(artFrame, artCanvas);

    // Server Room Glass Divider at x = 3.8 with open doorway z ∈ [-3.2, -1.2]
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: '#38bdf8',
      transparent: true,
      opacity: 0.22,
      roughness: 0.12,
      metalness: 0.1,
    });
    const mullionMat = new THREE.MeshStandardMaterial({ color: '#0f172a', metalness: 0.65, roughness: 0.35 });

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

    // Draggable Furniture Registry
    const initialPositions = layoutPositionsRef.current;
    const draggableGroups = new Map<string, THREE.Group>();
    const syncCoreRig = createSyncCoreGroup();

    const registerDraggable = (id: string, group: THREE.Group) => {
      const pos = initialPositions[id] || { x: 0, z: 0 };
      group.position.set(pos.x, 0, pos.z);
      draggableGroups.set(id, group);
      scene.add(group);
    };

    for (const cfg of AGENT_CONFIGS) {
      registerDraggable(cfg.deskId, createWorkstationGroup(cfg));
    }
    registerDraggable('prop-conference', createConferenceTableGroup());
    registerDraggable('prop-synccore', syncCoreRig.root);
    registerDraggable('prop-lounge-table', createLoungeCoffeeTableGroup());
    registerDraggable('prop-coffee-bar', createEspressoCounterGroup());
    registerDraggable('plant-nw', createPlantGroup('plant-nw'));
    registerDraggable('plant-mid', createPlantGroup('plant-mid'));
    registerDraggable('plant-sw', createPlantGroup('plant-sw'));
    registerDraggable('plant-se', createPlantGroup('plant-se'));

    // Agents Runtime Simulation
    const agentSims: AgentSimRuntime[] = AGENT_CONFIGS.map((cfg, idx) => {
      const deskGroup = draggableGroups.get(cfg.deskId);
      const startX = (deskGroup?.position.x ?? 0);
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
        nextRoutineAt: performance.now() + 5500 + idx * 3200,
      };
    });

    const getDestinationCoords = (
      sim: AgentSimRuntime,
      kind: 'desk' | 'standup' | 'synccore'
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
      const deskPos = draggableGroups.get(sim.config.deskId)?.position;
      return [deskPos?.x ?? 0, (deskPos?.z ?? 0) + 0.92];
    };

    const routeAgentTo = (
      sim: AgentSimRuntime,
      kind: 'desk' | 'standup' | 'synccore',
      status: AgentActivityStatus,
      bubble: string
    ) => {
      const [tx, tz] = getDestinationCoords(sim, kind);
      sim.destinationKind = kind;
      sim.waypoints = buildWorldWaypoints(sim.x, sim.z, tx, tz);
      sim.waypointIdx = 0;
      sim.activity = status;
      sim.bubbleText = bubble;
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

    const setSelectionRingsVisible = (activeId: string | null) => {
      for (const [id, group] of draggableGroups.entries()) {
        const ring = group.getObjectByName('selection-ring');
        if (ring instanceof THREE.Mesh && ring.material instanceof THREE.MeshBasicMaterial) {
          ring.material.visible = editLayoutModeRef.current && (activeId === null || id === activeId);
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

          // If dragging a desk, gently keep seated agent synced with desk
          const matchingSim = agentSims.find((s) => s.config.deskId === draggingId);
          if (matchingSim && matchingSim.destinationKind === 'desk' && matchingSim.waypoints.length === 0) {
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

      // Hover detection on agents & desks
      const agentHits = raycaster.intersectObjects([...agentPickRoots, ...draggableRoots], true);
      const hoveredStation =
        agentHits.length > 0 ? findStationIdUpward(agentHits[0].object) : null;
      if (hoveredStation !== hoveredIdRef.current) {
        setHoveredId(hoveredStation);
      }
      renderer.domElement.style.cursor = hoveredStation ? 'pointer' : 'grab';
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
        const hits = raycaster.intersectObjects([...agentPickRoots, ...draggableRoots], true);
        if (hits.length > 0) {
          const stId = findStationIdUpward(hits[0].object);
          if (stId) {
            setFocusedId(stId);
            setCameraMode('follow');
            applyPresetCameraRef.current('follow');
          }
        }
      }
    };

    renderer.domElement.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);

    // ResizeObserver for crisp responsive viewport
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

    // Pre-allocated scratch vectors (zero allocations inside rAF)
    const projVec = new THREE.Vector3();
    let prevTime = performance.now();
    let lastStatusPushAt = 0;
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

      // Update selection ring visibility cleanly if editLayoutMode toggled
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

      // Server Rack LED subtle activity blink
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

      // Agent state machine + locomotion
      agentSims.forEach((sim, idx) => {
        const snap = snapshotsRef.current.find((s) => s.id === sim.config.stationId);
        const isChatTyping = typingAgentIdRef.current === sim.config.stationId;
        const isStandUp = standUpModeRef.current;

        // Enforce priority overrides: Chat Typing -> Stand-Up -> Periodic Routines
        if (isChatTyping) {
          if (sim.destinationKind !== 'desk') {
            routeAgentTo(sim, 'desk', 'Typing', 'TYPING...');
          } else {
            sim.activity = 'Typing';
            sim.bubbleText = 'TYPING...';
          }
        } else if (isStandUp) {
          if (sim.destinationKind !== 'standup') {
            routeAgentTo(sim, 'standup', 'Stand-Up', 'STAND-UP');
          }
        } else if (sim.destinationKind === 'standup') {
          routeAgentTo(sim, 'desk', 'Working', 'WORKING');
        } else if (now >= sim.nextRoutineAt && sim.waypoints.length === 0) {
          sim.nextRoutineAt = now + 7500 + ((idx * 1900) % 5000);
          const roll = (idx + Math.floor(now / 7000)) % 4;
          if (roll === 0 && sim.destinationKind !== 'synccore') {
            routeAgentTo(sim, 'synccore', 'Checking Core', 'CHECKING CORE');
          } else if (sim.destinationKind !== 'desk') {
            routeAgentTo(sim, 'desk', 'Typing', 'TYPING...');
          } else if (roll === 1) {
            sim.activity = 'Typing';
            sim.bubbleText = 'TYPING...';
          } else if (roll === 2) {
            sim.activity = 'Working';
            sim.bubbleText = snap && snap.unacknowledgedCount > 0 ? `${snap.unacknowledgedCount} ALERTS` : 'MONITORING';
          } else {
            sim.activity = 'Idle';
            sim.bubbleText = snap?.status === 'Needs Triage' ? 'TRIAGE!' : '';
          }
        }

        // Advance along waypoints
        let isWalking = false;
        if (sim.waypointIdx < sim.waypoints.length) {
          isWalking = true;
          const [wx, wz] = sim.waypoints[sim.waypointIdx];
          const dx = wx - sim.x;
          const dz = wz - sim.z;
          const dist = Math.hypot(dx, dz);
          const speed = 2.35;

          if (dist < 0.08) {
            sim.x = wx;
            sim.z = wz;
            sim.waypointIdx += 1;
            if (sim.waypointIdx >= sim.waypoints.length) {
              sim.waypoints = [];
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
          // Face target station naturally when arrived
          let desiredRot = Math.PI;
          if (sim.destinationKind === 'standup') {
            const tablePos = draggableGroups.get('prop-conference')?.position;
            if (tablePos) {
              desiredRot = Math.atan2(tablePos.x - sim.x, tablePos.z - sim.z);
            }
          } else if (sim.destinationKind === 'synccore') {
            const corePos = draggableGroups.get('prop-synccore')?.position;
            if (corePos) {
              desiredRot = Math.atan2(corePos.x - sim.x, corePos.z - sim.z);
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

        // Articulated Walk vs Typing vs Idle Pose
        if (isWalking) {
          const swing = Math.sin(now * 0.011 + idx) * 0.62;
          sim.rig.leftLeg.rotation.x = swing;
          sim.rig.rightLeg.rotation.x = -swing;
          sim.rig.leftArm.rotation.x = -swing * 0.75;
          sim.rig.rightArm.rotation.x = swing * 0.75;
          sim.rig.bodyGroup.position.y = Math.abs(Math.sin(now * 0.011 + idx)) * 0.045;
        } else if (sim.activity === 'Typing' || sim.activity === 'Working') {
          sim.rig.leftLeg.rotation.x = 0;
          sim.rig.rightLeg.rotation.x = 0;
          sim.rig.leftArm.rotation.x = -0.85 + Math.sin(now * 0.02 + idx) * 0.16;
          sim.rig.rightArm.rotation.x = -0.85 - Math.sin(now * 0.02 + idx) * 0.16;
          sim.rig.bodyGroup.position.y = Math.sin(now * 0.004 + idx) * 0.015;
        } else {
          sim.rig.leftLeg.rotation.x = 0;
          sim.rig.rightLeg.rotation.x = 0;
          sim.rig.leftArm.rotation.x = 0;
          sim.rig.rightArm.rotation.x = 0;
          sim.rig.bodyGroup.position.y = Math.sin(now * 0.003 + idx) * 0.02;
        }

        // Halo color reflecting triage urgency or focus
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

        // Update Projected HTML Nameplate & Speech Bubble without React re-renders
        projVec.set(sim.x, 1.56, sim.z);
        projVec.project(camera);
        const btn = labelRefs.current[sim.config.stationId];
        if (btn) {
          if (projVec.z > 1 || projVec.z < -1) {
            btn.style.opacity = '0';
            btn.style.pointerEvents = 'none';
          } else {
            const sx = (projVec.x * 0.5 + 0.5) * currentHostWidth;
            const sy = (-projVec.y * 0.5 + 0.5) * currentHostHeight;
            btn.style.opacity = '1';
            btn.style.pointerEvents = editLayoutModeRef.current ? 'none' : 'auto';
            btn.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -100%)`;
          }
        }
        const bubbleEl = bubbleRefs.current[sim.config.stationId];
        if (bubbleEl) {
          const showBubble = Boolean(sim.bubbleText) && (
            isChatTyping ||
            isStandUp ||
            sim.activity === 'Checking Core' ||
            sim.activity === 'Typing' ||
            isFocused ||
            (snap && snap.unacknowledgedCount > 0)
          );
          bubbleEl.style.display = showBubble ? 'block' : 'none';
          if (showBubble && bubbleEl.textContent !== sim.bubbleText) {
            bubbleEl.textContent = sim.bubbleText;
          }
        }
      });

      // Push subtle live status badges to React card HUD every ~500ms only when changed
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

      // Smooth Camera Follow or Preset Lerp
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
      envRT.dispose();
      pmremGenerator.dispose();
      scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry?.dispose();
          if (Array.isArray(obj.material)) {
            obj.material.forEach((m) => {
              const maybeMap = (m as THREE.MeshStandardMaterial).map;
              if (maybeMap) maybeMap.dispose();
              m.dispose();
            });
          } else if (obj.material) {
            const maybeMap = (obj.material as THREE.MeshStandardMaterial).map;
            if (maybeMap) maybeMap.dispose();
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
          : compact
          ? 'h-[470px]'
          : 'h-[580px] lg:h-[640px]'
      }`}
    >
      {/* Three.js Canvas Host */}
      <div ref={canvasHostRef} className="absolute inset-0 w-full h-full" />

      {/* Projected Screen-Space Agent Nameplates & Speech Bubbles */}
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
              onClick={() => handleFocusAgent(cfg.stationId, true)}
              className="absolute top-0 left-0 flex flex-col items-center gap-1 focus:outline-none group"
              style={{ opacity: 0 }}
            >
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
      </div>

      {/* Floating Top Agent Pill Bar + Follow / Overview Toggle */}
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
            Edit Layout Active: drag desks, tables, plants, or Sync Core to rearrange.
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
              WebGL rendering context was interrupted. Wait a moment for automatic recovery or switch to Card View.
            </p>
          </div>
        </div>
      )}

      {/* Bottom Floating Status Card + Room Switcher & Edit Layout Toolbar */}
      <div className="absolute bottom-3 left-3 right-3 z-20 flex flex-col lg:flex-row lg:items-end justify-between gap-2.5 pointer-events-none">
        {/* Focused Agent Status Card */}
        {focusedSnapshot && (
          <div className="pointer-events-auto bg-slate-950/95 border border-slate-800 rounded-xl px-3.5 py-2.5 shadow-xl max-w-md flex items-center justify-between gap-3">
            <div className="min-w-0">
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
                  : focusedSnapshot.role}
              </p>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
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
                onClick={() => handleOpenChatForFocused(focusedSnapshot.id)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-200 text-[11px] font-medium transition-colors"
              >
                <span>Triage</span>
              </button>
            </div>
          </div>
        )}

        {/* Bottom Camera & Edit Controls Toolbar */}
        <div className="pointer-events-auto flex flex-col items-end gap-1.5">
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
              {(['isometric', 'standup', 'server', 'lounge', 'synccore'] as const).map(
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
                        }
                      }}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors whitespace-nowrap ${
                        isActive
                          ? 'bg-slate-800 text-white border border-slate-600'
                          : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
                      }`}
                    >
                      {presetKey === 'standup' && <Users className="w-3 h-3" />}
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

      {/* Right-Side Slide-Out Agent Chat Drawer */}
      <AgentChatDrawer
        isOpen={drawerOpen}
        agentId={drawerAgentId}
        station={drawerStation}
        operatorName={operatorName}
        onClose={() => setDrawerOpen(false)}
        onOpenTriageModal={(stationId) => onSelectStation(stationId)}
        onOpenModule={onOpenModule}
        onDataMutated={onDataMutated}
        onTypingStateChange={(agentId, isTyping) => {
          setTypingAgentId(isTyping ? agentId : null);
        }}
      />
    </div>
  );
};
