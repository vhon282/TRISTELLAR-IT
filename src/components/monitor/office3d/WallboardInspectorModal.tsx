import React, { useEffect, useMemo, useRef } from 'react';
import {
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Monitor,
  X,
} from 'lucide-react';
import type { ActiveModule } from '../../../types/cmms';
import {
  type OfficeWallMetrics,
  WALLBOARD_VIEWS,
  type WallboardCameraPresetId,
  type WallboardScreenId,
  renderWallboardCanvas,
} from './wallDashboards';

interface WallboardInspectorModalProps {
  screenId: WallboardScreenId | null;
  wallMetrics: OfficeWallMetrics;
  christmasMode: boolean;
  onSelectScreen: (screenId: WallboardScreenId, presetId: WallboardCameraPresetId) => void;
  onClose: () => void;
  onOpenModule?: (module: ActiveModule, subTab?: string) => void;
}

export const WallboardInspectorModal: React.FC<WallboardInspectorModalProps> = ({
  screenId,
  wallMetrics,
  christmasMode,
  onSelectScreen,
  onClose,
  onOpenModule,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const metricsRef = useRef(wallMetrics);
  const christmasRef = useRef(christmasMode);
  metricsRef.current = wallMetrics;
  christmasRef.current = christmasMode;

  const activeIndex = useMemo(() => {
    if (!screenId) return -1;
    return WALLBOARD_VIEWS.findIndex((v) => v.id === screenId);
  }, [screenId]);

  const activeMeta = activeIndex >= 0 ? WALLBOARD_VIEWS[activeIndex] : null;

  useEffect(() => {
    if (!screenId || !activeMeta) return undefined;
    const canvas = canvasRef.current;
    if (!canvas) return undefined;

    let rafId = 0;
    let lastDrawAt = 0;

    const drawFrame = (now: number) => {
      renderWallboardCanvas(
        screenId,
        canvas,
        metricsRef.current,
        now,
        christmasRef.current
      );
    };

    drawFrame(performance.now());

    const isAnimated = screenId === 'north-topology' || screenId === 'west-calendar';
    if (isAnimated) {
      const loop = (now: number) => {
        if (now - lastDrawAt >= 60) {
          lastDrawAt = now;
          drawFrame(now);
        }
        rafId = window.requestAnimationFrame(loop);
      };
      rafId = window.requestAnimationFrame(loop);
    }

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [screenId, activeMeta, wallMetrics, christmasMode]);

  useEffect(() => {
    if (!screenId) return undefined;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === 'ArrowLeft' && activeIndex >= 0) {
        const prev =
          WALLBOARD_VIEWS[(activeIndex - 1 + WALLBOARD_VIEWS.length) % WALLBOARD_VIEWS.length];
        onSelectScreen(prev.id, prev.presetId);
      } else if (e.key === 'ArrowRight' && activeIndex >= 0) {
        const next = WALLBOARD_VIEWS[(activeIndex + 1) % WALLBOARD_VIEWS.length];
        onSelectScreen(next.id, next.presetId);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [screenId, activeIndex, onClose, onSelectScreen]);

  if (!screenId || !activeMeta) return null;

  const prevMeta =
    WALLBOARD_VIEWS[(activeIndex - 1 + WALLBOARD_VIEWS.length) % WALLBOARD_VIEWS.length];
  const nextMeta = WALLBOARD_VIEWS[(activeIndex + 1) % WALLBOARD_VIEWS.length];

  return (
    <div
      className="absolute inset-0 z-30 bg-[#050a14]/95 flex flex-col p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={activeMeta.title}
    >
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-800 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-slate-900 border border-slate-700 text-cyan-300 flex items-center justify-center shrink-0">
            <Monitor className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h3 className="text-xs sm:text-sm font-semibold text-white truncate">
                {activeMeta.title}
              </h3>
              <span className="text-[10px] font-mono text-cyan-300 shrink-0">
                Screen {activeIndex + 1} / {WALLBOARD_VIEWS.length}
              </span>
            </div>
            <p className="text-[11px] text-slate-400 truncate">{activeMeta.subtitle}</p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => onSelectScreen(prevMeta.id, prevMeta.presetId)}
            title={`Previous: ${prevMeta.shortLabel}`}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-200 text-[11px] font-medium transition-colors"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{prevMeta.shortLabel}</span>
          </button>
          <button
            type="button"
            onClick={() => onSelectScreen(nextMeta.id, nextMeta.presetId)}
            title={`Next: ${nextMeta.shortLabel}`}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-200 text-[11px] font-medium transition-colors"
          >
            <span className="hidden sm:inline">{nextMeta.shortLabel}</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>

          {onOpenModule && (
            <button
              type="button"
              onClick={() => onOpenModule(activeMeta.moduleTarget, activeMeta.moduleSubTab)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-[11px] font-semibold transition-colors"
            >
              <span>Open Full Module</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          )}

          <button
            type="button"
            onClick={onClose}
            title="Return to 3D AI Office"
            className="p-1.5 rounded-lg border border-slate-700 bg-slate-900 text-slate-300 hover:text-white hover:bg-slate-800 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Individual Screen Selector Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 py-2 shrink-0">
        {WALLBOARD_VIEWS.map((view) => {
          const active = view.id === screenId;
          return (
            <button
              key={view.id}
              type="button"
              onClick={() => onSelectScreen(view.id, view.presetId)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors ${
                active
                  ? 'bg-cyan-500/20 border border-cyan-400/80 text-white'
                  : 'border border-slate-800 bg-slate-900/90 text-slate-400 hover:text-white hover:border-slate-700'
              }`}
            >
              {view.shortLabel}
            </button>
          );
        })}
      </div>

      {/* Live Individual Canvas Stage */}
      <div className="flex-1 min-h-0 flex items-center justify-center rounded-xl border border-slate-800 bg-[#080d1a] p-2 sm:p-3 overflow-hidden">
        <canvas
          ref={canvasRef}
          width={activeMeta.canvasWidth}
          height={activeMeta.canvasHeight}
          className="max-w-full max-h-full w-auto h-auto rounded-lg border border-slate-700/80 shadow-2xl"
        />
      </div>
    </div>
  );
};
