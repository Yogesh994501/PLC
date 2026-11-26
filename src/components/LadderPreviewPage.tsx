import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Eye,
  Grid,
  Layers,
  Maximize2,
  MessageSquareText,
  RotateCcw,
  Tag,
  Zap,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  computeFitToContentTransform,
  createAdvancedElementsRendererDemo,
  createMotorControlRendererDemo,
  LadderRenderer,
  MOTOR_CONTROL_SAMPLE_POWER_FLOW,
  type ExternalPowerFlowState,
  type LadderRenderThemeName,
  type NetworkLayout,
} from '../../packages/ladder-renderer/src/index';
import type { PLCProject } from '../../packages/shared-types/src/index';
import { SegmentedPillGroup } from './ui/MicroButtons';

export const LadderPreviewPage: React.FC = () => {
  const demoProjects: PLCProject[] = useMemo(
    () => [createMotorControlRendererDemo(), createAdvancedElementsRendererDemo()],
    []
  );

  const [selectedProjectId, setSelectedProjectId] = useState<string>(demoProjects[0].id);
  const activeProject = useMemo(
    () => demoProjects.find((p) => p.id === selectedProjectId) ?? demoProjects[0],
    [demoProjects, selectedProjectId]
  );

  const allNetworks = useMemo(
    () =>
      activeProject.programs.flatMap((prog) =>
        prog.networks.map((net) => ({ programName: prog.name, network: net }))
      ),
    [activeProject]
  );

  const [selectedNetworkId, setSelectedNetworkId] = useState<string>(
    allNetworks[0]?.network.id ?? ''
  );
  const activeNetworkEntry = useMemo(
    () =>
      allNetworks.find((entry) => entry.network.id === selectedNetworkId) ?? allNetworks[0],
    [allNetworks, selectedNetworkId]
  );
  const activeNetwork = activeNetworkEntry.network;

  // Pure UI / interaction state (strictly decoupled from PLC document)
  const [theme, setTheme] = useState<LadderRenderThemeName>('engineering');
  const [showGrid, setShowGrid] = useState(true);
  const [showDeviceLabels, setShowDeviceLabels] = useState(true);
  const [showComments, setShowComments] = useState(true);
  const [showPowerFlow, setShowPowerFlow] = useState(false);

  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 16, y: 16 });
  const [selectedRungId, setSelectedRungId] = useState<string | null>(
    activeNetwork.rungs[0]?.id ?? null
  );
  const [selectedElementId, setSelectedElementId] = useState<string | null>(null);

  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const latestLayoutRef = useRef<NetworkLayout | null>(null);

  const handleSelectProject = (projectId: string) => {
    const nextProj = demoProjects.find((p) => p.id === projectId);
    if (!nextProj) return;
    const firstNet = nextProj.programs[0]?.networks[0];
    setSelectedProjectId(nextProj.id);
    setSelectedNetworkId(firstNet?.id ?? '');
    setSelectedRungId(firstNet?.rungs[0]?.id ?? null);
    setSelectedElementId(null);
    setZoom(1);
    setPan({ x: 16, y: 16 });
  };

  const handleSelectNetwork = (networkId: string) => {
    const entry = allNetworks.find((e) => e.network.id === networkId);
    if (!entry) return;
    setSelectedNetworkId(networkId);
    setSelectedRungId(entry.network.rungs[0]?.id ?? null);
    setSelectedElementId(null);
    setZoom(1);
    setPan({ x: 16, y: 16 });
  };

  const handleFitToScreen = useCallback(() => {
    const host = canvasHostRef.current;
    const layout = latestLayoutRef.current;
    if (!host || !layout) return;
    const fit = computeFitToContentTransform(layout, host.clientWidth, host.clientHeight, 24);
    setZoom(fit.zoom);
    setPan({ x: fit.panX, y: fit.panY });
  }, []);

  const handleResetView = useCallback(() => {
    setZoom(1);
    setPan({ x: 16, y: 16 });
  }, []);

  const handleLayoutComputed = useCallback((layout: NetworkLayout) => {
    const prevNetworkId = latestLayoutRef.current?.network.id;
    latestLayoutRef.current = layout;
    if (prevNetworkId !== layout.network.id && canvasHostRef.current) {
      const host = canvasHostRef.current;
      if (host.clientWidth > 0 && host.clientHeight > 0) {
        const fit = computeFitToContentTransform(layout, host.clientWidth, host.clientHeight, 20, 0.35, 1.0);
        setZoom(fit.zoom);
        setPan({ x: fit.panX, y: fit.panY });
      }
    }
  }, []);

  // Optional externally supplied power flow state (only for visual preview; never computed inside renderer)
  const externalPowerFlow: ExternalPowerFlowState | undefined = useMemo(() => {
    if (!showPowerFlow) return undefined;
    if (activeProject.id === 'proj_basic_motor_universal') {
      const holdBranchId = activeNetwork.rungs[0]?.branches[0]?.id;
      return {
        ...MOTOR_CONTROL_SAMPLE_POWER_FLOW,
        energizedBranchIds: holdBranchId ? { [holdBranchId]: true } : {},
      };
    }
    return {
      active: true,
      energizedRungIds: { adv_rung_1: true, adv_rung_2: true },
      energizedElementIds: {
        adv_c_auto: true,
        adv_c_guard: true,
        adv_c_part: true,
        adv_out_set_cycle: true,
        adv_out_valve: true,
        adv_c_latch_tmr: true,
        adv_inst_ton: true,
      },
      liveTimerValues: {
        TMR_DWELL: { elapsed: '3.2s', preset: '5.0s', done: false },
      },
      liveCounterValues: {
        CNT_BATCH: { current: 4, preset: 10, done: false },
      },
    };
  }, [showPowerFlow, activeProject.id, activeNetwork]);

  const selectedRung = useMemo(
    () => activeNetwork.rungs.find((r) => r.id === selectedRungId) ?? null,
    [activeNetwork, selectedRungId]
  );

  const selectedElement = useMemo(() => {
    if (!selectedElementId) return null;
    for (const r of activeNetwork.rungs) {
      const found = r.elements.find((e) => e.id === selectedElementId);
      if (found) return { rung: r, element: found };
    }
    return null;
  }, [activeNetwork, selectedElementId]);

  const displayOptions = useMemo(
    () => ({
      theme,
      showGrid,
      showDeviceLabels,
      showComments,
      showRightRail: true,
      minCanvasWidth: 860,
    }),
    [theme, showGrid, showDeviceLabels, showComments]
  );

  return (
    <main className="flex flex-1 flex-col overflow-hidden bg-[#0B0F17] text-[#D7DEE8]">
      {/* Compact Responsive Renderer Preview Toolbar */}
      <div
        role="toolbar"
        aria-label="Universal Ladder Renderer Controls"
        className="flex flex-wrap items-center justify-between gap-1.5 border-b border-white/[0.08] bg-[#10151F] px-3 py-1.5 text-xs"
      >
        {/* Left: Theme Selector + Display Toggles */}
        <div className="flex flex-wrap items-center gap-1.5">
          <SegmentedPillGroup
            layoutId="preview-theme-mode"
            ariaLabel="Renderer Preview Theme"
            size="sm"
            value={theme}
            onChange={setTheme}
            items={[
              { id: 'engineering', label: 'Engineering Mode' },
              { id: 'modern', label: 'Modern Mode' },
            ]}
          />

          <span className="h-4 w-px bg-white/[0.1]" aria-hidden="true" />

          <button
            type="button"
            onClick={() => setShowGrid((v) => !v)}
            aria-pressed={showGrid}
            className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
              showGrid
                ? 'border-blue-500/70 bg-[#252D3B] text-white'
                : 'border-[#2E3744] bg-[#1D232E] text-[#8F9BAE] hover:text-white'
            }`}
          >
            <Grid className="h-3.5 w-3.5" />
            Grid
          </button>

          <button
            type="button"
            onClick={() => setShowDeviceLabels((v) => !v)}
            aria-pressed={showDeviceLabels}
            className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
              showDeviceLabels
                ? 'border-blue-500/70 bg-[#252D3B] text-white'
                : 'border-[#2E3744] bg-[#1D232E] text-[#8F9BAE] hover:text-white'
            }`}
          >
            <Tag className="h-3.5 w-3.5" />
            Device Labels
          </button>

          <button
            type="button"
            onClick={() => setShowComments((v) => !v)}
            aria-pressed={showComments}
            className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
              showComments
                ? 'border-blue-500/70 bg-[#252D3B] text-white'
                : 'border-[#2E3744] bg-[#1D232E] text-[#8F9BAE] hover:text-white'
            }`}
          >
            <MessageSquareText className="h-3.5 w-3.5" />
            Comments
          </button>

          <button
            type="button"
            onClick={() => setShowPowerFlow((v) => !v)}
            aria-pressed={showPowerFlow}
            title="Preview external energized-path state visualization"
            className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
              showPowerFlow
                ? 'border-emerald-500/80 bg-emerald-950/60 text-emerald-200'
                : 'border-[#2E3744] bg-[#1D232E] text-[#8F9BAE] hover:text-white'
            }`}
          >
            <Zap className="h-3.5 w-3.5" />
            Power Flow Preview
          </button>
        </div>

        {/* Right: Zoom + Fit-to-Screen + Reset Pan */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            aria-label="Zoom out preview"
            onClick={() => setZoom((z) => Math.max(0.35, Number((z - 0.1).toFixed(2))))}
            className="rounded p-1.5 text-[#C2CBD8] hover:bg-[#252D3B] hover:text-white"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <span
            data-testid="preview-zoom-value"
            className="w-11 text-center font-mono text-[11px] text-[#B8C4D4] tabular-nums"
          >
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            aria-label="Zoom in preview"
            onClick={() => setZoom((z) => Math.min(2.0, Number((z + 0.1).toFixed(2))))}
            className="rounded p-1.5 text-[#C2CBD8] hover:bg-[#252D3B] hover:text-white"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>

          <span className="mx-0.5 h-4 w-px bg-[#2E3744]" aria-hidden="true" />

          <button
            type="button"
            onClick={handleFitToScreen}
            className="inline-flex items-center gap-1.5 rounded border border-[#2E3744] bg-[#212733] px-2.5 py-1 text-[11px] font-medium text-[#E2E8F0] hover:border-blue-500 whitespace-nowrap"
          >
            <Maximize2 className="h-3.5 w-3.5 text-blue-400" />
            Fit to Screen
          </button>
          <button
            type="button"
            onClick={handleResetView}
            title="Reset Zoom & Pan"
            className="inline-flex items-center gap-1 rounded border border-[#2E3744] bg-[#212733] px-2 py-1 text-[11px] text-[#C2CBD8] hover:border-blue-500 hover:text-white whitespace-nowrap"
          >
            <RotateCcw className="h-3 w-3" />
            100%
          </button>
        </div>
      </div>

      {/* Main 3-Pane Preview Layout (stacks cleanly below lg so mobile/tablet canvas never squashes) */}
      <div className="flex flex-1 flex-col overflow-y-auto lg:flex-row lg:overflow-hidden">
        {/* Left Navigation: Universal Demo Projects, Networks & Rungs */}
        <aside
          aria-label="Universal Document Navigator"
          className="flex w-full shrink-0 flex-col border-b border-[#2A313C] bg-[#161A22] lg:w-64 lg:border-b-0 lg:border-r lg:overflow-y-auto"
        >
          <div className="border-b border-[#262D38] p-3 space-y-2">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#8F9BAE]">
              <Layers className="h-3.5 w-3.5 text-blue-400" />
              Universal Documents
            </div>
            <div className="space-y-1.5">
              {demoProjects.map((proj) => {
                const isActive = proj.id === activeProject.id;
                return (
                  <button
                    key={proj.id}
                    type="button"
                    onClick={() => handleSelectProject(proj.id)}
                    className={`w-full rounded border px-2.5 py-2 text-left transition-colors ${
                      isActive
                        ? 'border-blue-500 bg-[#1F2736] text-white'
                        : 'border-[#262D38] bg-[#12151B] text-[#B8C4D4] hover:border-[#3A4556]'
                    }`}
                  >
                    <div className="text-xs font-semibold leading-snug">{proj.name}</div>
                    <div className="mt-0.5 font-mono text-[10px] text-[#8F9BAE]">
                      {proj.plcModel}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="border-b border-[#262D38] p-3 space-y-2">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[#8F9BAE]">
              Networks ({allNetworks.length})
            </div>
            <div className="space-y-1">
              {allNetworks.map(({ programName, network }) => {
                const isActive = network.id === activeNetwork.id;
                return (
                  <button
                    key={network.id}
                    type="button"
                    onClick={() => handleSelectNetwork(network.id)}
                    className={`w-full rounded px-2.5 py-1.5 text-left text-xs transition-colors ${
                      isActive
                        ? 'bg-blue-600/20 text-blue-200 border border-blue-500/60'
                        : 'text-[#B8C4D4] hover:bg-[#1E242F]'
                    }`}
                  >
                    <div className="font-mono text-[11px] font-semibold">{network.name}</div>
                    <div className="text-[10px] text-[#8F9BAE]">
                      {programName} · {network.rungs.length} rung(s)
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="p-3 space-y-2 flex-1">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[#8F9BAE]">
              Rungs ({activeNetwork.rungs.length})
            </div>
            <div className="space-y-1">
              {activeNetwork.rungs.map((r) => {
                const isSel = selectedRungId === r.id;
                return (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => {
                      setSelectedRungId(r.id);
                      setSelectedElementId(null);
                    }}
                    className={`flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs transition-colors ${
                      isSel
                        ? 'bg-[#252D3B] text-white'
                        : 'text-[#B8C4D4] hover:bg-[#1E242F]'
                    }`}
                  >
                    <span className="font-mono text-[11px] font-bold text-blue-400 shrink-0">
                      R{r.rungNumber}
                    </span>
                    <span className="truncate">{r.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </aside>

        {/* Center Dominant White Engineering Canvas */}
        <div
          ref={canvasHostRef}
          className="relative flex min-h-[360px] min-w-0 flex-1 flex-col overflow-hidden"
        >
          {activeProject.projectSettings.educationalSafetyBanner && (
            <div className="flex items-center gap-2 border-b border-amber-300/40 bg-[#1B1F27] px-4 py-1.5 text-[11px] text-amber-200">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400" />
              <span>{activeProject.projectSettings.educationalSafetyBanner}</span>
            </div>
          )}

          <LadderRenderer
            network={activeNetwork}
            display={displayOptions}
            selection={{ selectedRungId, selectedElementId }}
            powerFlow={externalPowerFlow}
            zoom={zoom}
            panX={pan.x}
            panY={pan.y}
            onZoomChange={setZoom}
            onPanChange={(x, y) => setPan({ x, y })}
            onSelectRung={(id) => {
              setSelectedRungId(id);
              setSelectedElementId(null);
            }}
            onSelectElement={(rungId, elementId) => {
              setSelectedRungId(rungId);
              setSelectedElementId(elementId);
            }}
            onLayoutComputed={handleLayoutComputed}
          />
        </div>

        {/* Right Read-Only Properties Preview Panel */}
        <aside
          aria-label="Selected Element Properties Preview"
          className="flex w-full shrink-0 flex-col border-t border-[#2A313C] bg-[#161A22] lg:w-72 lg:border-t-0 lg:border-l lg:overflow-y-auto"
        >
          <div className="flex items-center justify-between border-b border-[#262D38] bg-[#12151B] px-3.5 py-2.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
              <Eye className="h-3.5 w-3.5 text-blue-400" />
              Properties Preview
            </div>
            <span className="font-mono text-[10px] text-[#8F9BAE]">READ-ONLY</span>
          </div>

          <div className="p-3.5 space-y-4 text-xs">
            {selectedElement ? (
              <>
                <div className="space-y-1">
                  <div className="text-[10.5px] font-semibold uppercase tracking-wider text-[#8F9BAE]">
                    Selected Element
                  </div>
                  <div className="font-mono text-sm font-bold text-blue-300">
                    {selectedElement.element.device.address || 'MISSING DEVICE'}
                  </div>
                  <div className="text-xs font-medium text-white">
                    {selectedElement.element.symbol ||
                      selectedElement.element.device.symbol ||
                      'Unnamed Symbol'}
                  </div>
                </div>

                <dl className="space-y-2 rounded border border-[#262D38] bg-[#12151B] p-2.5 text-[11px]">
                  <div className="flex justify-between gap-2">
                    <dt className="text-[#8F9BAE]">Element ID</dt>
                    <dd className="font-mono text-[#E2E8F0]">{selectedElement.element.id}</dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-[#8F9BAE]">Kind</dt>
                    <dd className="font-mono uppercase text-[#E2E8F0]">
                      {selectedElement.element.kind}
                    </dd>
                  </div>
                  {selectedElement.element.kind === 'contact' && (
                    <div className="flex justify-between gap-2">
                      <dt className="text-[#8F9BAE]">Contact Type</dt>
                      <dd className="font-mono text-blue-300">
                        {selectedElement.element.contactType}
                      </dd>
                    </div>
                  )}
                  {selectedElement.element.kind === 'coil' && (
                    <div className="flex justify-between gap-2">
                      <dt className="text-[#8F9BAE]">Coil Type</dt>
                      <dd className="font-mono text-blue-300">
                        {selectedElement.element.coilType}
                      </dd>
                    </div>
                  )}
                  {selectedElement.element.kind === 'instruction' && (
                    <>
                      <div className="flex justify-between gap-2">
                        <dt className="text-[#8F9BAE]">Category</dt>
                        <dd className="font-mono text-blue-300">
                          {selectedElement.element.category}
                        </dd>
                      </div>
                      <div className="flex justify-between gap-2">
                        <dt className="text-[#8F9BAE]">Opcode</dt>
                        <dd className="font-mono text-white">{selectedElement.element.opcode}</dd>
                      </div>
                    </>
                  )}
                  <div className="flex justify-between gap-2">
                    <dt className="text-[#8F9BAE]">Device Family</dt>
                    <dd className="font-mono text-[#E2E8F0]">
                      {selectedElement.element.device.deviceFamily}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-[#8F9BAE]">Data Type</dt>
                    <dd className="font-mono text-[#E2E8F0]">
                      {selectedElement.element.device.dataType}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-[#8F9BAE]">Rung</dt>
                    <dd className="font-mono text-[#E2E8F0]">
                      R{selectedElement.rung.rungNumber}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-[#8F9BAE]">Graph Node</dt>
                    <dd className="font-mono text-[#9AA6B8]">
                      node_{selectedElement.element.id}
                    </dd>
                  </div>
                </dl>

                {selectedElement.element.kind === 'instruction' &&
                  selectedElement.element.operands.length > 0 && (
                    <div className="space-y-1.5">
                      <div className="text-[10.5px] font-semibold uppercase tracking-wider text-[#8F9BAE]">
                        Operands
                      </div>
                      <div className="space-y-1">
                        {selectedElement.element.operands.map((op) => (
                          <div
                            key={`${op.name}-${op.reference.address}`}
                            className="flex items-center justify-between rounded border border-[#262D38] bg-[#12151B] px-2.5 py-1.5 font-mono text-[11px]"
                          >
                            <span className="text-[#8F9BAE]">
                              {op.name} ({op.direction})
                            </span>
                            <span className="text-blue-300">{op.reference.address}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                {(selectedElement.element.comment ||
                  selectedElement.element.device.description) && (
                  <div className="space-y-1">
                    <div className="text-[10.5px] font-semibold uppercase tracking-wider text-[#8F9BAE]">
                      Description / Comment
                    </div>
                    <p className="rounded border border-[#262D38] bg-[#12151B] p-2.5 text-[11.5px] text-[#C2CBD8] leading-relaxed">
                      {selectedElement.element.comment ||
                        selectedElement.element.device.description}
                    </p>
                  </div>
                )}
              </>
            ) : selectedRung ? (
              <div className="space-y-3">
                <div>
                  <div className="text-[10.5px] font-semibold uppercase tracking-wider text-[#8F9BAE]">
                    Selected Rung
                  </div>
                  <div className="mt-1 font-mono text-sm font-bold text-white">
                    Rung {selectedRung.rungNumber} · {selectedRung.label}
                  </div>
                </div>
                <p className="text-[11.5px] text-[#B8C4D4] leading-relaxed">
                  {selectedRung.comment || 'No rung comment.'}
                </p>
                <dl className="space-y-2 rounded border border-[#262D38] bg-[#12151B] p-2.5 text-[11px]">
                  <div className="flex justify-between">
                    <dt className="text-[#8F9BAE]">Elements</dt>
                    <dd className="font-mono text-white">{selectedRung.elements.length}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-[#8F9BAE]">Parallel Branches</dt>
                    <dd className="font-mono text-white">{selectedRung.branches.length}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-[#8F9BAE]">Outputs</dt>
                    <dd className="font-mono text-white">
                      {selectedRung.outputInstructions.length}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-[#8F9BAE]">Graph Nodes / Edges</dt>
                    <dd className="font-mono text-white">
                      {selectedRung.connectivity.nodes.length} /{' '}
                      {selectedRung.connectivity.connections.length}
                    </dd>
                  </div>
                </dl>
                <p className="text-[11px] text-[#8F9BAE]">
                  Click any contact, coil, or instruction block on the SVG canvas to inspect its
                  universal device reference and connectivity metadata. Drag canvas background to
                  pan.
                </p>
              </div>
            ) : (
              <p className="text-xs text-[#8F9BAE]">
                Click any rung or ladder symbol on the canvas to inspect its structured properties.
                Drag the canvas background to pan, or use Fit to Screen.
              </p>
            )}
          </div>
        </aside>
      </div>
    </main>
  );
};
