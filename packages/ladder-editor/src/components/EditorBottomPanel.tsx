import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  History,
  Info,
  Pause,
  Play,
  RotateCcw,
  Square,
  StepForward,
  Table2,
  Terminal,
} from 'lucide-react';
import type {
  PLCProject,
  StructuralValidationIssue,
  StructuralValidationResult,
} from '../../../shared-types/src/index.ts';
import type { SimulatorSnapshot, SimulatorSpeedMultiplier } from '../../../plc-simulator/src/types.ts';
import { SIMULATION_SCENARIOS } from '../../../plc-simulator/src/scenarios.ts';
import { extractProjectDevices, findRungInProject } from '../operations.ts';
import type {
  EditorBottomTab,
  EditorConsoleEntry,
  EditorHistoryState,
} from '../types.ts';

export interface EditorBottomPanelProps {
  project: PLCProject;
  open: boolean;
  height?: number;
  activeTab: EditorBottomTab;
  validation: StructuralValidationResult;
  consoleLog: EditorConsoleEntry[];
  history: EditorHistoryState;
  simSnapshot?: SimulatorSnapshot | null;
  simSpeed?: SimulatorSpeedMultiplier;
  onStartSim?: () => void;
  onPauseSim?: () => void;
  onStopSim?: () => void;
  onStepSim?: () => void;
  onResetSim?: () => void;
  onChangeSimSpeed?: (speed: SimulatorSpeedMultiplier) => void;
  onToggleSimInput?: (address: string) => void;
  onSetSimRegister?: (address: string, value: number) => void;
  onLoadScenario?: (scenarioId: string) => void;
  onToggleOpen: () => void;
  onChangeTab: (tab: EditorBottomTab) => void;
  onFocusIssue: (issue: StructuralValidationIssue) => void;
  onFocusDevice: (rungId: string, elementId: string) => void;
  onJumpToHistory: (snapshotId: string) => void;
  onUndo: () => void;
  onRedo: () => void;
}

export const EditorBottomPanel: React.FC<EditorBottomPanelProps> = ({
  project,
  open,
  height = 208,
  activeTab,
  validation,
  consoleLog,
  history,
  simSnapshot,
  simSpeed = 1,
  onStartSim,
  onPauseSim,
  onStopSim,
  onStepSim,
  onResetSim,
  onChangeSimSpeed,
  onToggleSimInput,
  onSetSimRegister,
  onLoadScenario,
  onToggleOpen,
  onChangeTab,
  onFocusIssue,
  onFocusDevice,
  onJumpToHistory,
  onUndo,
  onRedo,
}) => {
  const devices = useMemo(() => extractProjectDevices(project), [project]);
  const [regAddr, setRegAddr] = useState('D0');
  const [regVal, setRegVal] = useState('0');
  const [selectedScenario, setSelectedScenario] = useState<string>(SIMULATION_SCENARIOS[0]?.id ?? 'motor-start-stop');

  const resolveRungNumber = (rungId?: string): string => {
    if (!rungId) return 'Project';
    const lookup = findRungInProject(project, rungId);
    return lookup ? `Rung ${lookup.rung.rungNumber}` : rungId;
  };

  return (
    <section
      aria-label="Engineering Diagnostics and Output Dock"
      style={open ? { height } : undefined}
      className={`flex min-h-0 shrink-0 flex-col border-t border-white/[0.08] bg-[#131924] ${
        open ? 'max-h-[42vh]' : 'h-9'
      }`}
    >
      {/* Dock Tab Strip */}
      <div className="flex h-9 shrink-0 items-center justify-between border-b border-white/[0.08] bg-[#0B0F17] px-3 overflow-x-auto">
        <div role="tablist" aria-label="Bottom Engineering Panels" className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'validation'}
            onClick={() => onChangeTab('validation')}
            className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-[11px] font-medium whitespace-nowrap ${
              activeTab === 'validation'
                ? 'bg-[#252D3B] text-white'
                : 'text-[#8F9BAE] hover:text-white'
            }`}
          >
            <AlertCircle className="h-3.5 w-3.5 text-blue-400" />
            <span className="hidden sm:inline">Validation</span>
            <span className="sm:hidden">Val</span> ({validation.errorCount}E · {validation.warningCount}W)
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'console'}
            onClick={() => onChangeTab('console')}
            className={`inline-flex items-center gap-1.5 rounded px-2 sm:px-2.5 py-1 text-[11px] font-medium whitespace-nowrap ${
              activeTab === 'console'
                ? 'bg-[#252D3B] text-white'
                : 'text-[#8F9BAE] hover:text-white'
            }`}
          >
            <Terminal className="h-3.5 w-3.5 text-blue-400" />
            <span className="hidden sm:inline">Output Console</span>
            <span className="sm:hidden">Out</span> ({consoleLog.length})
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'history'}
            onClick={() => onChangeTab('history')}
            className={`inline-flex items-center gap-1.5 rounded px-2 sm:px-2.5 py-1 text-[11px] font-medium whitespace-nowrap ${
              activeTab === 'history'
                ? 'bg-[#252D3B] text-white'
                : 'text-[#8F9BAE] hover:text-white'
            }`}
          >
            <History className="h-3.5 w-3.5 text-blue-400" />
            <span className="hidden sm:inline">Operation History</span>
            <span className="sm:hidden">Hist</span> ({history.past.length})
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'watch'}
            onClick={() => onChangeTab('watch')}
            className={`inline-flex items-center gap-1.5 rounded px-2 sm:px-2.5 py-1 text-[11px] font-medium whitespace-nowrap ${
              activeTab === 'watch'
                ? 'bg-[#252D3B] text-white'
                : 'text-[#8F9BAE] hover:text-white'
            }`}
          >
            <Table2 className="h-3.5 w-3.5 text-blue-400" />
            <span className="hidden sm:inline">Device Watch</span>
            <span className="sm:hidden">Watch</span> ({devices.length})
          </button>
        </div>

        <button
          type="button"
          onClick={onToggleOpen}
          aria-label={open ? 'Collapse bottom panel' : 'Expand bottom panel'}
          className="rounded p-1 text-[#8F9BAE] hover:bg-[#252D3B] hover:text-white"
        >
          {open ? <ChevronDown className="h-4 w-4" /> : <ChevronUp className="h-4 w-4" />}
        </button>
      </div>

      {open && (
        <div className="flex-1 overflow-y-auto p-2.5 text-xs">
          {/* Tab 1: Validation Messages */}
          {activeTab === 'validation' && (
            <div className="space-y-1.5" data-testid="editor-validation-list">
              {validation.issues.length === 0 ? (
                <p className="px-2 py-4 text-[#9AA6B8]">
                  Structural validation passed with zero issues.
                </p>
              ) : (
                validation.issues.map((issue, idx) => {
                  const Icon =
                    issue.severity === 'error'
                      ? AlertCircle
                      : issue.severity === 'warning'
                        ? AlertTriangle
                        : Info;
                  const tone =
                    issue.severity === 'error'
                      ? 'text-red-300'
                      : issue.severity === 'warning'
                        ? 'text-amber-300'
                        : 'text-blue-300';
                  const focusable = Boolean(issue.rungId || issue.elementId);

                  return (
                    <button
                      key={`${issue.errorCode}-${issue.elementId ?? ''}-${idx}`}
                      type="button"
                      disabled={!focusable}
                      onClick={() => onFocusIssue(issue)}
                      className={`flex w-full items-start gap-2.5 rounded border border-[#262D38] bg-[#12151B] px-3 py-2 text-left transition-colors ${
                        focusable ? 'hover:border-blue-500 cursor-pointer' : 'cursor-default'
                      }`}
                    >
                      <Icon className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${tone}`} />
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className={`font-mono text-[10.5px] font-bold uppercase ${tone}`}>
                            {issue.severity}
                          </span>
                          <span className="font-mono text-[10.5px] text-[#9AA6B8]">
                            {issue.errorCode}
                          </span>
                          <span aria-hidden="true" className="text-[#566275]">
                            ·
                          </span>
                          <span className="font-mono text-[10.5px] text-[#D7DEE8] tabular-nums">
                            {resolveRungNumber(issue.rungId)}
                            {issue.elementId ? ` / ${issue.elementId}` : ''}
                          </span>
                        </div>
                        <div className="text-[11.5px] text-[#E6EAF0]">{issue.message}</div>
                        {issue.suggestions[0] && (
                          <div className="text-[10.5px] text-[#8F9BAE]">
                            Suggestion: {issue.suggestions[0]}
                          </div>
                        )}
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          )}

          {/* Tab 2: Output Console */}
          {activeTab === 'console' && (
            <div className="space-y-1 font-mono text-[11px]" data-testid="editor-console-list">
              {consoleLog.map((entry) => {
                const color =
                  entry.level === 'error'
                    ? 'text-red-300'
                    : entry.level === 'warning'
                      ? 'text-amber-300'
                      : entry.level === 'success'
                        ? 'text-emerald-300'
                        : 'text-[#C2CBD8]';
                return (
                  <div
                    key={entry.id}
                    className="flex items-start gap-2.5 border-b border-[#202631] py-1"
                  >
                    <span className="text-[#7C889C] tabular-nums shrink-0">{entry.timestamp}</span>
                    <span className={`uppercase font-semibold w-14 shrink-0 ${color}`}>
                      {entry.level}
                    </span>
                    <span className="text-[#DCE3ED]">{entry.message}</span>
                  </div>
                );
              })}
            </div>
          )}

          {/* Tab 3: Operation History */}
          {activeTab === 'history' && (
            <div className="space-y-2" data-testid="editor-history-list">
              <div className="flex items-center justify-between text-[11px] text-[#9AA6B8]">
                <span>
                  Undo stack: {history.past.length} · Redo stack: {history.future.length}
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={history.past.length === 0}
                    onClick={onUndo}
                    className="rounded border border-[#2E3744] bg-[#1E2430] px-2 py-0.5 text-[11px] text-white disabled:opacity-40"
                  >
                    Undo Last
                  </button>
                  <button
                    type="button"
                    disabled={history.future.length === 0}
                    onClick={onRedo}
                    className="rounded border border-[#2E3744] bg-[#1E2430] px-2 py-0.5 text-[11px] text-white disabled:opacity-40"
                  >
                    Redo Next
                  </button>
                </div>
              </div>
              {history.past.length === 0 ? (
                <p className="py-3 text-[#8F9BAE]">
                  No edits recorded yet. Every structural modification creates a complete document
                  snapshot.
                </p>
              ) : (
                <div className="space-y-1">
                  {[...history.past].reverse().map((snap, revIdx) => (
                    <div
                      key={snap.id}
                      className="flex items-center justify-between gap-2 rounded border border-[#262D38] bg-[#12151B] px-2.5 py-1.5"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-mono text-[10.5px] text-[#7C889C] tabular-nums shrink-0">
                          #{history.past.length - revIdx}
                        </span>
                        <span className="font-mono text-[10.5px] text-[#8F9BAE] tabular-nums shrink-0">
                          {snap.timestamp}
                        </span>
                        <span className="truncate text-[11.5px] text-[#E2E8F0]">{snap.label}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => onJumpToHistory(snap.id)}
                        className="inline-flex items-center gap-1 rounded border border-[#2E3744] px-2 py-0.5 text-[10.5px] text-blue-300 hover:border-blue-500 whitespace-nowrap shrink-0"
                      >
                        <RotateCcw className="h-3 w-3" />
                        Restore Prior
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Tab 4: Live Simulation & Device Watch Table (Phase 7) */}
          {activeTab === 'watch' && (
            <div className="space-y-2.5" data-testid="editor-live-simulation-panel">
              {/* Simulation Control Strip */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#262D38] bg-[#12151B] p-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {simSnapshot?.status === 'RUNNING' ? (
                    <button
                      type="button"
                      onClick={onPauseSim}
                      className="inline-flex items-center gap-1 rounded bg-amber-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-amber-700"
                    >
                      <Pause className="h-3 w-3" />
                      Pause
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={onStartSim}
                      className="inline-flex items-center gap-1 rounded bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
                    >
                      <Play className="h-3 w-3" />
                      Run Scan
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onStopSim}
                    className="inline-flex items-center gap-1 rounded border border-[#2E3744] bg-[#1E2430] px-2 py-1 text-[11px] text-[#E2E8F0] hover:border-blue-500"
                  >
                    <Square className="h-3 w-3" />
                    Stop
                  </button>
                  <button
                    type="button"
                    onClick={onStepSim}
                    className="inline-flex items-center gap-1 rounded border border-[#2E3744] bg-[#1E2430] px-2 py-1 text-[11px] text-[#E2E8F0] hover:border-blue-500"
                  >
                    <StepForward className="h-3 w-3" />
                    Single Scan
                  </button>
                  <button
                    type="button"
                    onClick={onResetSim}
                    className="inline-flex items-center gap-1 rounded border border-[#2E3744] bg-[#1E2430] px-2 py-1 text-[11px] text-[#E2E8F0] hover:border-blue-500"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Reset
                  </button>
                  {onChangeSimSpeed && (
                    <select
                      aria-label="Simulation speed"
                      value={simSpeed}
                      onChange={(e) => onChangeSimSpeed(Number(e.target.value) as SimulatorSpeedMultiplier)}
                      className="rounded border border-[#2E3744] bg-[#1A202B] px-1.5 py-1 font-mono text-[10.5px] text-white"
                    >
                      <option value={0.5}>0.5x</option>
                      <option value={1}>1x</option>
                      <option value={2}>2x</option>
                    </select>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 text-[10.5px] font-mono text-[#9AA6B8]">
                  <span
                    className={`rounded px-1.5 py-0.5 font-semibold ${
                      simSnapshot?.status === 'RUNNING'
                        ? 'bg-emerald-950/60 text-emerald-300'
                        : simSnapshot?.status === 'FAULTED'
                          ? 'bg-red-950/60 text-red-300'
                          : 'bg-[#1D232E] text-[#C2CBD8]'
                    }`}
                  >
                    {simSnapshot?.status ?? 'STOPPED'}
                  </span>
                  <span>Scans: {simSnapshot?.scanNumber ?? 0}</span>
                  <span>SM402: {simSnapshot?.memory.specialRelays['SM402'] ? '1(Scan1)' : '0'}</span>
                  {onLoadScenario && (
                    <div className="flex items-center gap-1 font-sans">
                      <select
                        aria-label="Load simulation scenario"
                        value={selectedScenario}
                        onChange={(e) => setSelectedScenario(e.target.value)}
                        className="rounded border border-[#2E3744] bg-[#1A202B] px-1.5 py-0.5 text-[10.5px] text-white"
                      >
                        {SIMULATION_SCENARIOS.map((sc) => (
                          <option key={sc.id} value={sc.id}>
                            {sc.code}: {sc.title}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => onLoadScenario(selectedScenario)}
                        className="rounded border border-blue-500/70 bg-blue-600/20 px-2 py-0.5 text-[10.5px] font-medium text-blue-200 hover:bg-blue-600 hover:text-white"
                      >
                        Load Scenario
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {simSnapshot?.fault && (
                <div
                  role="alert"
                  className="flex flex-wrap items-center justify-between gap-2 rounded border border-red-700/70 bg-red-950/50 px-3 py-1.5 text-[11px] text-red-200"
                >
                  <span>
                    <strong>[{simSnapshot.fault.code}]</strong> {simSnapshot.fault.message}
                  </span>
                  <button
                    type="button"
                    onClick={() => onChangeTab('validation')}
                    className="rounded bg-red-800/70 px-2 py-0.5 text-[10.5px] font-semibold text-white hover:bg-red-700"
                  >
                    Inspect Validation
                  </button>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-amber-300/90">
                <span>
                  Software Simulation Only — does not certify physical machinery or hardwired safety circuits.
                </span>
                {onSetSimRegister && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const v = Number.parseInt(regVal, 10);
                      if (regAddr.trim() && !Number.isNaN(v)) {
                        onSetSimRegister(regAddr.trim().toUpperCase(), v);
                      }
                    }}
                    className="flex items-center gap-1"
                  >
                    <input
                      type="text"
                      aria-label="Editor simulator register"
                      value={regAddr}
                      onChange={(e) => setRegAddr(e.target.value)}
                      className="w-14 rounded border border-[#2E3744] bg-[#12151B] px-1.5 py-0.5 font-mono text-[10.5px] text-white"
                    />
                    <input
                      type="number"
                      aria-label="Editor simulator register value"
                      value={regVal}
                      onChange={(e) => setRegVal(e.target.value)}
                      className="w-14 rounded border border-[#2E3744] bg-[#12151B] px-1.5 py-0.5 font-mono text-[10.5px] text-white"
                    />
                    <button
                      type="submit"
                      className="rounded border border-[#2E3744] bg-[#212733] px-2 py-0.5 text-[10.5px] text-white hover:border-blue-500"
                    >
                      Write D*
                    </button>
                  </form>
                )}
              </div>

              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-[11px]">
                  <thead>
                    <tr className="border-b border-[#262D38] text-[#8F9BAE]">
                      <th className="py-1.5 pr-3 font-medium">Device</th>
                      <th className="py-1.5 pr-3 font-medium">Symbol</th>
                      <th className="py-1.5 pr-3 font-medium">Family</th>
                      <th className="py-1.5 pr-3 font-medium text-right">Refs</th>
                      <th className="py-1.5 font-medium text-right">Live State / Force</th>
                    </tr>
                  </thead>
                  <tbody>
                    {devices.map((dev) => {
                      const addr = dev.address.trim().toUpperCase();
                      const snap = simSnapshot?.memory;
                      const isInput = dev.deviceFamily === 'INPUT';
                      const boolVal = snap
                        ? Boolean(
                            snap.physicalInputs[addr] ??
                              snap.physicalOutputs[addr] ??
                              snap.internalBits[addr] ??
                              snap.specialRelays[addr] ??
                              snap.timers[addr]?.done ??
                              snap.counters[addr]?.done
                          )
                        : false;
                      const tmr = snap?.timers[addr];
                      const cnt = snap?.counters[addr];
                      const reg = snap?.registers[addr];

                      return (
                        <tr
                          key={`${dev.deviceFamily}:${dev.address}`}
                          onClick={() => onFocusDevice(dev.firstRungId, dev.firstElementId)}
                          className="border-b border-[#1E2430] hover:bg-[#1C222E] cursor-pointer"
                        >
                          <td className="py-1.5 pr-3 font-mono font-semibold text-blue-300">
                            {dev.address}
                          </td>
                          <td className="py-1.5 pr-3 text-[#E2E8F0]">{dev.symbol || '—'}</td>
                          <td className="py-1.5 pr-3 font-mono text-[#9AA6B8]">{dev.deviceFamily}</td>
                          <td className="py-1.5 pr-3 text-right font-mono tabular-nums text-[#C2CBD8]">
                            {dev.usageCount}
                          </td>
                          <td className="py-1.5 text-right font-mono">
                            {isInput && onToggleSimInput ? (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onToggleSimInput(addr);
                                }}
                                className={`rounded border px-2 py-0.5 text-[10.5px] font-bold ${
                                  boolVal
                                    ? 'border-emerald-500 bg-emerald-950/60 text-emerald-300'
                                    : 'border-[#2E3744] bg-[#1A202B] text-[#9AA6B8] hover:border-blue-500'
                                }`}
                              >
                                {boolVal ? 'ON (Toggle)' : 'OFF (Toggle)'}
                              </button>
                            ) : tmr ? (
                              <span className={tmr.done ? 'text-emerald-300 font-bold' : 'text-blue-200'}>
                                {(tmr.accumulatedMs / 1000).toFixed(1)}s / {(tmr.presetMs / 1000).toFixed(1)}s
                              </span>
                            ) : cnt ? (
                              <span className={cnt.done ? 'text-emerald-300 font-bold' : 'text-blue-200'}>
                                CV:{cnt.currentValue} / PV:{cnt.preset}
                              </span>
                            ) : reg !== undefined ? (
                              <span className="text-indigo-300 font-semibold">{reg}</span>
                            ) : (
                              <span className={boolVal ? 'text-emerald-400 font-bold' : 'text-[#7C889C]'}>
                                {boolVal ? 'ENERGIZED' : simSnapshot ? 'OFF' : 'IDLE'}
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
};
