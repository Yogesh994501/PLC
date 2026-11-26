import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  Code2,
  Copy,
  Info,
  Pause,
  Play,
  RotateCcw,
  ShieldCheck,
  StepForward,
} from 'lucide-react';
import {
  PLCProject,
  SimulationState,
  ValidationIssue,
  ValidationReport,
} from '../core/types';
import { BottomPanelTab } from '../store/usePlcStore';
import { collectRungElements, getActiveNetworkRungs } from '../core/ladder-ops';
import { generateMitsubishiIL, generateStructuredText } from '../export/exporters';

interface BottomEngineeringDockProps {
  project: PLCProject;
  open: boolean;
  hidden: boolean;
  height: number;
  activeTab: BottomPanelTab;
  validation: ValidationReport;
  simulation: SimulationState;
  onToggleOpen: () => void;
  onChangeTab: (tab: BottomPanelTab) => void;
  onSelectIssue: (issue: ValidationIssue) => void;
  onRunSim: () => void;
  onPauseSim: () => void;
  onStepSim: () => void;
  onResetSim: () => void;
  onToggleInput: (address: string) => void;
  onSetRegister?: (address: string, value: number) => void;
}

export const BottomEngineeringDock: React.FC<BottomEngineeringDockProps> = ({
  project,
  open,
  hidden,
  height,
  activeTab,
  validation,
  simulation,
  onToggleOpen,
  onChangeTab,
  onSelectIssue,
  onRunSim,
  onPauseSim,
  onStepSim,
  onResetSim,
  onToggleInput,
  onSetRegister,
}) => {
  const [codeFormat, setCodeFormat] = useState<'il' | 'st'>('il');
  const [copied, setCopied] = useState(false);
  const [regAddrDraft, setRegAddrDraft] = useState('D0');
  const [regValDraft, setRegValDraft] = useState('0');

  const rungs = getActiveNetworkRungs(project);

  // Collect cross-reference I/O entries
  const ioSummary = useMemo(() => {
    const map = new Map<
      string,
      { address: string; symbol: string; category: string; readRungs: number[]; writeRungs: number[] }
    >();
    for (const sym of project.symbols) {
      const addr = sym.address.toUpperCase();
      map.set(addr, {
        address: addr,
        symbol: sym.symbol,
        category: sym.category,
        readRungs: [],
        writeRungs: [],
      });
    }
    for (const rung of rungs) {
      for (const el of collectRungElements(rung)) {
        const addr = el.address.toUpperCase();
        const entry = map.get(addr) ?? {
          address: addr,
          symbol: el.symbol ?? '',
          category: /^(X|%I|LOCAL:1:I|I_)/i.test(addr)
            ? 'INPUT'
            : /^(Y|%Q|LOCAL:2:O|Q_)/i.test(addr)
              ? 'OUTPUT'
              : addr.startsWith('T')
                ? 'TIMER'
                : addr.startsWith('C')
                  ? 'COUNTER'
                  : 'INTERNAL',
          readRungs: [],
          writeRungs: [],
        };
        if (el.kind === 'contact') {
          if (!entry.readRungs.includes(rung.number)) entry.readRungs.push(rung.number);
        } else {
          if (!entry.writeRungs.includes(rung.number)) entry.writeRungs.push(rung.number);
        }
        map.set(addr, entry);
      }
    }
    return Array.from(map.values()).sort((a, b) => a.address.localeCompare(b.address));
  }, [project.symbols, rungs]);

  const inputDevices = ioSummary.filter((d) => d.category === 'INPUT');
  const outputAndInternal = ioSummary.filter(
    (d) => d.category === 'OUTPUT' || d.category === 'INTERNAL'
  );

  const dataDevices = useMemo(() => {
    const known = new Set<string>(Object.keys(simulation.registers));
    for (const d of ioSummary) {
      if (d.category === 'DATA' || /^(D|R|W|Z|%MW|%MD)\d+/i.test(d.address)) {
        known.add(d.address);
      }
    }
    return Array.from(known).sort();
  }, [ioSummary, simulation.registers]);

  const codeOutput = useMemo(
    () => (codeFormat === 'il' ? generateMitsubishiIL(project) : generateStructuredText(project)),
    [project, codeFormat]
  );

  const handleCopyCode = () => {
    navigator.clipboard?.writeText(codeOutput).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  if (hidden) {
    return null;
  }

  return (
    <section
      aria-label="Engineering Diagnostics and Simulation Dock"
      data-testid="bottom-engineering-dock"
      data-state={open ? 'expanded' : 'collapsed'}
      style={open ? { height } : undefined}
      className={`flex min-h-0 shrink-0 flex-col border-t border-white/[0.08] bg-[#131924] text-[#D7DEE8] ${
        open ? 'max-h-[42vh]' : 'h-8'
      }`}
    >
      {/* Dock Header / Compact Collapsed Status Bar */}
      <div
        className={`flex shrink-0 items-center justify-between gap-2 bg-[#0B0F17] px-3 ${
          open ? 'h-9 border-b border-white/[0.08]' : 'h-8'
        }`}
      >
        <div className="flex min-w-0 items-center gap-1 overflow-x-auto">
          {!open && (
            <div
              data-testid="bottom-collapsed-status"
              className="mr-2 flex items-center gap-1.5 sm:gap-2 border-r border-[#262D38] pr-2 sm:pr-2.5 text-[11px] whitespace-nowrap shrink-0"
            >
              <span
                className={`font-mono font-semibold tabular-nums ${
                  validation.errors > 0
                    ? 'text-red-400'
                    : validation.warnings > 0
                      ? 'text-amber-400'
                      : 'text-emerald-400'
                }`}
              >
                <span className="hidden sm:inline">
                  Validation: {validation.errors} {validation.errors === 1 ? 'Error' : 'Errors'} |{' '}
                  {validation.warnings} {validation.warnings === 1 ? 'Warning' : 'Warnings'}
                </span>
                <span className="sm:hidden">
                  {validation.errors}E·{validation.warnings}W
                </span>
              </span>
              <span aria-hidden="true" className="text-[#4B5565]">·</span>
              <span
                className={`font-mono tabular-nums ${
                  simulation.running ? 'text-emerald-400 font-semibold' : 'text-[#8F9BAE]'
                }`}
              >
                <span className="hidden sm:inline">
                  Sim: {simulation.running ? `RUN (#${simulation.scanCount})` : 'STOP'}
                </span>
                <span className="sm:hidden">
                  {simulation.running ? `RUN#${simulation.scanCount}` : 'STOP'}
                </span>
              </span>
            </div>
          )}

          <button
            type="button"
            onClick={() => onChangeTab('validation')}
            className={`px-2 sm:px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'validation' && open
                ? 'border-b-2 border-blue-500 text-white'
                : 'text-[#8F9BAE] hover:text-white'
            }`}
          >
            {open ? (
              `Validation (${validation.errors} err · ${validation.warnings} warn)`
            ) : (
              <>
                <span className="hidden sm:inline">Validation</span>
                <span className="sm:hidden">Val</span>
              </>
            )}
          </button>
          <button
            type="button"
            onClick={() => onChangeTab('simulation')}
            className={`px-2 sm:px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'simulation' && open
                ? 'border-b-2 border-emerald-500 text-white'
                : 'text-[#8F9BAE] hover:text-white'
            }`}
          >
            <span className="hidden sm:inline">Simulation &amp; Watch Table</span>
            <span className="sm:hidden">Sim</span>
          </button>
          <button
            type="button"
            onClick={() => onChangeTab('io')}
            className={`px-2 sm:px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'io' && open
                ? 'border-b-2 border-blue-500 text-white'
                : 'text-[#8F9BAE] hover:text-white'
            }`}
          >
            <span className="hidden sm:inline">I/O Cross-Reference</span>
            <span className="sm:hidden">I/O</span>
          </button>
          <button
            type="button"
            onClick={() => onChangeTab('code')}
            className={`px-2 sm:px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'code' && open
                ? 'border-b-2 border-blue-500 text-white'
                : 'text-[#8F9BAE] hover:text-white'
            }`}
          >
            <span className="hidden sm:inline">IL / Structured Text</span>
            <span className="sm:hidden">Code</span>
          </button>
        </div>

        <button
          type="button"
          onClick={onToggleOpen}
          aria-label={open ? 'Collapse bottom panel' : 'Expand bottom panel'}
          title={open ? 'Collapse Bottom Panel (Ctrl+Shift+B)' : 'Expand Bottom Panel (Ctrl+Shift+B)'}
          data-testid="bottom-panel-toggle-btn"
          className="inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-1 text-[11px] font-medium text-[#9AA6B8] hover:bg-[#232A36] hover:text-white transition-colors"
        >
          {open ? (
            <>
              <span className="hidden sm:inline">Collapse</span>
              <ChevronDown className="h-3.5 w-3.5" />
            </>
          ) : (
            <>
              <span className="hidden sm:inline">Expand</span>
              <ChevronUp className="h-3.5 w-3.5" />
            </>
          )}
        </button>
      </div>

      {/* Dock Content */}
      {open && (
        <div className="min-h-0 flex-1 overflow-y-auto">
          {/* VALIDATION TAB */}
          {activeTab === 'validation' && (
            <div className="p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#8F9BAE] pb-1 border-b border-[#242B36]">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="h-3.5 w-3.5 text-blue-400" />
                  <span>
                    Deterministic Internal Validation · {validation.plcModel} · Not official
                    manufacturer software compilation
                  </span>
                </div>
                <span className="font-mono tabular-nums">
                  {validation.errors} Errors · {validation.warnings} Warnings · {validation.infos}{' '}
                  Notes
                </span>
              </div>

              <div className="divide-y divide-[#222833]">
                {validation.issues.map((issue) => (
                  <button
                    key={issue.id}
                    type="button"
                    onClick={() => onSelectIssue(issue)}
                    className="flex w-full items-start gap-2.5 py-2 px-2 text-left hover:bg-[#1E242F] transition-colors rounded"
                  >
                    {issue.severity === 'error' ? (
                      <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-400" />
                    ) : issue.severity === 'warning' ? (
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                    ) : (
                      <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-blue-400" />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 text-xs">
                        <span
                          className={`font-mono text-[11px] font-semibold ${
                            issue.severity === 'error'
                              ? 'text-red-400'
                              : issue.severity === 'warning'
                                ? 'text-amber-400'
                                : 'text-blue-400'
                          }`}
                        >
                          {issue.code}
                        </span>
                        {issue.rungNumber !== undefined && (
                          <span className="font-mono text-[11px] text-[#8F9BAE]">
                            Rung {issue.rungNumber}
                          </span>
                        )}
                        {issue.address && (
                          <span className="font-mono text-[11px] text-white">
                            {issue.address}
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-xs text-[#D7DEE8]">{issue.message}</p>
                      {issue.suggestion && (
                        <p className="mt-0.5 text-[11px] text-[#8F9BAE]">{issue.suggestion}</p>
                      )}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* SIMULATION & WATCH TABLE TAB */}
          {activeTab === 'simulation' && (
            <div className="flex h-full flex-col">
              {/* Sim Controls Strip */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#242B36] bg-[#14171D] px-3 py-2">
                <div className="flex items-center gap-2">
                  {simulation.running ? (
                    <button
                      type="button"
                      onClick={onPauseSim}
                      className="inline-flex items-center gap-1.5 rounded bg-amber-600 px-3 py-1 text-xs font-semibold text-white hover:bg-amber-700 whitespace-nowrap"
                    >
                      <Pause className="h-3.5 w-3.5" />
                      Pause
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={onRunSim}
                      className="inline-flex items-center gap-1.5 rounded bg-emerald-600 px-3 py-1 text-xs font-semibold text-white hover:bg-emerald-700 whitespace-nowrap"
                    >
                      <Play className="h-3.5 w-3.5" />
                      Run Scan
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onStepSim}
                    className="inline-flex items-center gap-1.5 rounded border border-[#323C4B] bg-[#1E242F] px-2.5 py-1 text-xs font-medium text-[#E2E8F0] hover:bg-[#272F3D] whitespace-nowrap"
                  >
                    <StepForward className="h-3.5 w-3.5" />
                    Step (+100ms)
                  </button>
                  <button
                    type="button"
                    onClick={onResetSim}
                    className="inline-flex items-center gap-1.5 rounded border border-[#323C4B] bg-[#1E242F] px-2.5 py-1 text-xs font-medium text-[#E2E8F0] hover:bg-[#272F3D] whitespace-nowrap"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Reset
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#9AA6B8] font-mono tabular-nums">
                  <span>Mode: {simulation.running ? 'RUN' : 'STOP/STEP'}</span>
                  <span>·</span>
                  <span>Scans: {simulation.scanCount}</span>
                  {project.manufacturer === 'mitsubishi' && (
                    <>
                      <span>·</span>
                      <span
                        data-testid="fx5u-sm-flags"
                        className="rounded border border-[#2E3744] bg-[#1A202B] px-1.5 py-0.5 text-[10px]"
                      >
                        SM400:{simulation.bits['SM400'] ? '1' : '0'} · SM402:{simulation.bits['SM402'] ? '1(Scan1)' : '0'}
                      </span>
                    </>
                  )}
                  <span>·</span>
                  <span className="font-sans text-amber-300/90">
                    Simulation Only — does NOT verify physical machinery safety
                  </span>
                </div>
              </div>

              {/* Scan-Cycle Stage Indicator */}
              <div className="flex flex-wrap items-center gap-2 border-b border-[#202631] bg-[#13171F] px-3 py-1 text-[10.5px] text-[#8F9BAE]">
                <span className="font-semibold text-[#C2CBD8]">Scan Cycle:</span>
                {['1. Input Latch', '2. Logic & SM Update', '3. Timer/Counter Update', '4. Output Commit'].map(
                  (stage, i) => (
                    <span
                      key={stage}
                      className={`rounded px-1.5 py-0.5 ${
                        simulation.scanCount > 0 && i === 3
                          ? 'bg-emerald-950/60 text-emerald-300 border border-emerald-700/50'
                          : 'bg-[#1B2029] text-[#9AA6B8]'
                      }`}
                    >
                      {stage}
                    </span>
                  )
                )}
              </div>

              {/* 3-Column Watch Table: Inputs | Outputs & Relays + Timers | Trace */}
              <div className="grid flex-1 grid-cols-1 gap-3 overflow-y-auto p-3 md:grid-cols-3">
                {/* Interactive Input Toggles */}
                <div>
                  <h4 className="mb-1.5 text-[11px] font-semibold text-[#9AA6B8]">
                    Physical Inputs (Click to Toggle)
                  </h4>
                  <div className="grid grid-cols-2 gap-1.5">
                    {inputDevices.length === 0 ? (
                      <p className="col-span-2 text-xs text-[#7D899C]">
                        No input devices referenced in current program.
                      </p>
                    ) : (
                      inputDevices.map((inp) => {
                        const isOn = Boolean(simulation.bits[inp.address]);
                        return (
                          <button
                            key={inp.address}
                            type="button"
                            onClick={() => onToggleInput(inp.address)}
                            aria-pressed={isOn}
                            aria-label={`Toggle input ${inp.address} ${inp.symbol}`}
                            className={`flex items-center justify-between rounded border px-2.5 py-1.5 text-left transition-colors ${
                              isOn
                                ? 'border-emerald-500 bg-emerald-950/60 text-emerald-200'
                                : 'border-[#2E3744] bg-[#1C212B] text-[#C2CBD8] hover:border-blue-500'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="font-mono text-xs font-bold">{inp.address}</div>
                              <div className="truncate text-[10px] text-[#8F9BAE]">
                                {inp.symbol || 'INPUT'}
                              </div>
                            </div>
                            <span
                              className={`ml-2 font-mono text-[10px] font-bold ${
                                isOn ? 'text-emerald-400' : 'text-[#6F7C91]'
                              }`}
                            >
                              {isOn ? 'ON' : 'OFF'}
                            </span>
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>

                {/* Outputs, Internal Relays, Timers & Counters */}
                <div>
                  <h4 className="mb-1.5 text-[11px] font-semibold text-[#9AA6B8]">
                    Outputs, Relays, Timers & Counters
                  </h4>
                  <div className="space-y-1 text-xs">
                    {outputAndInternal.map((dev) => {
                      const isOn = Boolean(simulation.bits[dev.address]);
                      return (
                        <div
                          key={dev.address}
                          className="flex items-center justify-between border-b border-[#222833] py-1"
                        >
                          <span className="font-mono text-[#E2E8F0]">
                            {dev.address}{' '}
                            <span className="font-sans text-[11px] text-[#8F9BAE]">
                              {dev.symbol}
                            </span>
                          </span>
                          <span
                            className={`font-mono text-[11px] font-bold ${
                              isOn ? 'text-emerald-400' : 'text-[#6F7C91]'
                            }`}
                          >
                            {isOn ? 'ENERGIZED' : 'OFF'}
                          </span>
                        </div>
                      );
                    })}

                    {Object.entries(simulation.timers).map(([addr, t]) => (
                      <div
                        key={addr}
                        className="flex items-center justify-between border-b border-[#222833] py-1 font-mono tabular-nums"
                      >
                        <span className="text-blue-300">{addr} (TMR)</span>
                        <span className={t.done ? 'font-bold text-emerald-400' : 'text-[#C2CBD8]'}>
                          {(t.elapsedMs / 1000).toFixed(1)}s / {(t.presetMs / 1000).toFixed(1)}s{' '}
                          {t.done ? 'DONE' : t.timing ? 'RUN' : 'IDLE'}
                        </span>
                      </div>
                    ))}

                    {Object.entries(simulation.counters).map(([addr, c]) => (
                      <div
                        key={addr}
                        className="flex items-center justify-between border-b border-[#222833] py-1 font-mono tabular-nums"
                      >
                        <span className="text-blue-300">{addr} (CNT)</span>
                        <span className={c.done ? 'font-bold text-emerald-400' : 'text-[#C2CBD8]'}>
                          {c.current} / {c.preset} {c.done ? 'DONE' : ''}
                        </span>
                      </div>
                    ))}

                    {/* Data Registers Watch & Override */}
                    <div className="mt-2 border-t border-[#262D38] pt-2">
                      <div className="mb-1 text-[10.5px] font-semibold text-[#9AA6B8]">
                        Data Registers ({dataDevices.length})
                      </div>
                      {dataDevices.slice(0, 8).map((addr) => (
                        <div key={addr} className="flex items-center justify-between py-0.5 font-mono text-[11px]">
                          <span className="text-indigo-300">{addr}</span>
                          <span className="text-white tabular-nums">{simulation.registers[addr] ?? 0}</span>
                        </div>
                      ))}
                      {onSetRegister && (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            const n = Number.parseInt(regValDraft, 10);
                            if (regAddrDraft.trim() && !Number.isNaN(n)) {
                              onSetRegister(regAddrDraft.trim().toUpperCase(), n);
                            }
                          }}
                          className="mt-1.5 flex items-center gap-1"
                        >
                          <input
                            type="text"
                            aria-label="Register address to write"
                            value={regAddrDraft}
                            onChange={(e) => setRegAddrDraft(e.target.value)}
                            className="w-16 rounded border border-[#2E3744] bg-[#12151B] px-1.5 py-0.5 font-mono text-[11px] text-white"
                            placeholder="D0"
                          />
                          <input
                            type="number"
                            aria-label="Register value to write"
                            value={regValDraft}
                            onChange={(e) => setRegValDraft(e.target.value)}
                            className="w-16 rounded border border-[#2E3744] bg-[#12151B] px-1.5 py-0.5 font-mono text-[11px] text-white"
                          />
                          <button
                            type="submit"
                            className="rounded border border-[#2E3744] bg-[#212733] px-2 py-0.5 text-[10.5px] font-medium text-[#E2E8F0] hover:border-blue-500"
                          >
                            Set
                          </button>
                        </form>
                      )}
                    </div>
                  </div>
                </div>

                {/* Execution History Trace */}
                <div>
                  <h4 className="mb-1.5 text-[11px] font-semibold text-[#9AA6B8]">
                    Execution Trace
                  </h4>
                  <div className="space-y-1 font-mono text-[11px] text-[#9AA6B8]">
                    {simulation.trace.slice(0, 12).map((entry, idx) => (
                      <div key={idx} className="truncate">
                        <span className="text-[#647185] tabular-nums">#{entry.scan}</span>{' '}
                        <span className="text-[#D7DEE8]">{entry.event}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* I/O CROSS-REFERENCE TAB */}
          {activeTab === 'io' && (
            <div className="p-3">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[#2A313C] text-[11px] text-[#8F9BAE]">
                    <th className="pb-2 font-medium">Address</th>
                    <th className="pb-2 font-medium">Symbol</th>
                    <th className="pb-2 font-medium">Category</th>
                    <th className="pb-2 font-medium">Read (Contacts)</th>
                    <th className="pb-2 font-medium">Write (Coils / Blocks)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#222833] font-mono tabular-nums">
                  {ioSummary.map((item) => (
                    <tr key={item.address} className="hover:bg-[#1D232E]">
                      <td className="py-1.5 font-semibold text-blue-300">{item.address}</td>
                      <td className="py-1.5 font-sans text-[#E2E8F0]">{item.symbol || '—'}</td>
                      <td className="py-1.5 text-[11px] text-[#8F9BAE]">{item.category}</td>
                      <td className="py-1.5 text-[11px] text-[#C2CBD8]">
                        {item.readRungs.length > 0
                          ? item.readRungs.map((n) => `R${n}`).join(', ')
                          : '—'}
                      </td>
                      <td className="py-1.5 text-[11px] text-[#C2CBD8]">
                        {item.writeRungs.length > 0
                          ? item.writeRungs.map((n) => `R${n}`).join(', ')
                          : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* IL / STRUCTURED TEXT TAB */}
          {activeTab === 'code' && (
            <div className="flex h-full flex-col">
              <div className="flex items-center justify-between border-b border-[#242B36] bg-[#14171D] px-3 py-1.5">
                <div className="flex items-center gap-2">
                  <Code2 className="h-3.5 w-3.5 text-blue-400" />
                  <button
                    type="button"
                    onClick={() => setCodeFormat('il')}
                    className={`rounded px-2 py-0.5 text-xs font-medium ${
                      codeFormat === 'il'
                        ? 'bg-blue-600 text-white'
                        : 'text-[#8F9BAE] hover:text-white'
                    }`}
                  >
                    Mitsubishi IL Mnemonics
                  </button>
                  <button
                    type="button"
                    onClick={() => setCodeFormat('st')}
                    className={`rounded px-2 py-0.5 text-xs font-medium ${
                      codeFormat === 'st'
                        ? 'bg-blue-600 text-white'
                        : 'text-[#8F9BAE] hover:text-white'
                    }`}
                  >
                    IEC Structured Text (ST)
                  </button>
                </div>
                <button
                  type="button"
                  onClick={handleCopyCode}
                  className="inline-flex items-center gap-1 rounded border border-[#323C4B] px-2.5 py-0.5 text-xs text-[#D7DEE8] hover:bg-[#232A36]"
                >
                  {copied ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                  {copied ? 'Copied' : 'Copy'}
                </button>
              </div>
              <pre className="flex-1 overflow-auto p-3 font-mono text-[11.5px] leading-relaxed text-[#CBD5E1]">
                {codeOutput}
              </pre>
            </div>
          )}
        </div>
      )}
    </section>
  );
};
