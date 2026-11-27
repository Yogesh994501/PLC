import type {
  DeviceFamily,
  LadderRung,
  PLCProject,
  UniversalCoilElement,
  UniversalInstructionElement,
  UniversalLadderElement,
} from '../../shared-types/src/index.ts';
import type { ExternalPowerFlowState } from '../../ladder-renderer/src/types.ts';
import { validatePLCProject, type PLCValidationReport } from '../../plc-validation/src/index.ts';
import { manufacturerRegistry } from '../../../manufacturers/core/index.ts';
import {
  clampInt16,
  cloneMemorySnapshot,
  createEmptyMemorySnapshot,
  extractProjectDeviceCatalog,
  normalizeDeviceAddress,
  parseConstantValue,
  resolveSimulatorAddress,
  updateSpecialRelays,
} from './memory.ts';
import {
  SIMULATION_SAFETY_NOTICE,
  type CounterRuntimeState,
  type DeviceMemorySnapshot,
  type DeviceTransitionEvent,
  type ScanHistoryEntry,
  type SimulatorConfig,
  type SimulatorDeviceMetadata,
  type SimulatorFault,
  type SimulatorSnapshot,
  type SimulatorStatus,
  type TimerRuntimeState,
  type WatchTableRow,
} from './types.ts';

const DEFAULT_CONFIG: SimulatorConfig = {
  scanIntervalMs: 50,
  maxHistory: 200,
  maxEvents: 500,
  defaultTimerBaseMs: 100,
};

interface PendingPulse {
  address: string;
  remainingScans: number;
  restoreValue: boolean;
}

/**
 * Deterministic PLC Scan-Cycle Execution Engine (Phase 7 + Phase 8 Multi-Manufacturer Semantics).
 *
 * Strictly executes the Phase 2 structured PLCProject document (connectivity graph +
 * ordered programs/networks/rungs) without mutating project data or interpreting SVG geometry.
 *
 * Scan Cycle Stages per stepScan(dtMs):
 * 1. Read Input Image (latch physicalInputs -> inputImage, update SM special relays)
 * 2. Execute Program Logic in configured execution order (contacts, branches, comparators)
 * 3. Update Internal Memory & Output Image (coils, MOV, arithmetic, bit ops, RST)
 * 4. Process Timers and Counters using deterministic virtual clock dtMs
 * 5. Commit Output Image -> Physical Outputs
 * 6. Derive ExternalPowerFlowState for live ladder visualization
 * 7. Record bounded scan history and device transition events
 */
export class PLCSimulatorEngine {
  private readonly project: PLCProject;
  private readonly config: SimulatorConfig;
  private readonly validation: PLCValidationReport;
  private readonly devices: SimulatorDeviceMetadata[];

  private status: SimulatorStatus = 'STOPPED';
  private scanNumber = 0;
  private virtualClockMs = 0;
  private memory: DeviceMemorySnapshot;
  private previousScanBits: Record<string, boolean> = {};
  private previousScanMemory: DeviceMemorySnapshot;
  private powerFlow: ExternalPowerFlowState;
  private fault: SimulatorFault | null = null;
  private history: ScanHistoryEntry[] = [];
  private events: DeviceTransitionEvent[] = [];
  private eventSeq = 1;
  private pendingPulses: PendingPulse[] = [];

  constructor(project: PLCProject, config?: Partial<SimulatorConfig>) {
    this.project = project;
    const adapter =
      project.manufacturer !== 'universal'
        ? manufacturerRegistry.getAdapter(project.manufacturer)
        : undefined;
    const adapterTimebase = adapter?.simulatorSemantics.defaultTimerBaseMs;
    this.config = {
      ...DEFAULT_CONFIG,
      defaultTimerBaseMs:
        adapterTimebase ?? project.projectSettings.defaultTimebaseMs ?? 100,
      ...config,
    };
    this.validation = validatePLCProject(project);
    this.devices = extractProjectDeviceCatalog(project, this.config.defaultTimerBaseMs);
    this.memory = this.buildInitialMemory();
    this.previousScanMemory = cloneMemorySnapshot(this.memory);
    this.powerFlow = {
      active: false,
      energizedRungIds: {},
      energizedElementIds: {},
      energizedBranchIds: {},
      liveTimerValues: {},
      liveCounterValues: {},
    };

    if (
      adapter &&
      (adapter.simulatorSemantics.capabilityLevel === 'UNSUPPORTED' ||
        adapter.simulatorSemantics.capabilityLevel === 'DIAGNOSTIC_ONLY')
    ) {
      this.recordEvent(
        'VALIDATION',
        undefined,
        undefined,
        undefined,
        `Manufacturer "${adapter.name}" simulator support is ${adapter.simulatorSemantics.capabilityLevel}. ${adapter.simulatorSemantics.notes}`
      );
    }

    if (!this.validation.valid) {
      this.recordEvent(
        'VALIDATION',
        undefined,
        undefined,
        undefined,
        `Pre-run validation reported ${this.validation.summary.errors} definite error(s).`
      );
    }
  }

  private buildInitialMemory(): DeviceMemorySnapshot {
    const mem = createEmptyMemorySnapshot();
    for (const dev of this.devices) {
      if (dev.family === 'INPUT') {
        mem.physicalInputs[dev.address] = false;
        mem.inputImage[dev.address] = false;
      } else if (dev.family === 'OUTPUT') {
        mem.outputImage[dev.address] = false;
        mem.physicalOutputs[dev.address] = false;
      } else if (dev.family === 'INTERNAL_RELAY') {
        mem.internalBits[dev.address] = false;
      } else if (dev.family === 'DATA_REGISTER') {
        mem.registers[dev.address] = 0;
      }
    }

    // Pre-populate timers and counters from project instructions so they appear in Watch Table at Scan 0
    for (const program of this.project.programs) {
      for (const network of program.networks) {
        for (const rung of network.rungs) {
          for (const el of rung.elements) {
            if (el.kind !== 'instruction') continue;
            const op = el.opcode.toUpperCase();
            if (op === 'TON' || op === 'RTO' || op === 'ST' || op === 'TOF') {
              const addr = this.resolveTimerAddress(el);
              if (addr && !mem.timers[addr]) {
                const presetCounts = this.resolvePresetValue(el, mem, 10);
                const timebaseMs = this.config.defaultTimerBaseMs;
                const isRetentive = op === 'RTO' || op === 'ST' || addr.startsWith('ST');
                mem.timers[addr] = {
                  address: addr,
                  timerType: op === 'TOF' ? 'TOF' : isRetentive ? 'RTO' : 'TON',
                  timebaseMs,
                  presetCounts,
                  presetMs: presetCounts * timebaseMs,
                  accumulatedMs: 0,
                  accumulatedCounts: 0,
                  coilEnergized: false,
                  prevCoilEnergized: false,
                  done: false,
                  retentive: isRetentive,
                };
              }
            } else if (op === 'CTU' || op === 'CTD') {
              const addr = this.resolveCounterAddress(el);
              if (addr && !mem.counters[addr]) {
                const preset = this.resolvePresetValue(el, mem, 5);
                mem.counters[addr] = {
                  address: addr,
                  counterType: op === 'CTD' ? 'CTD' : 'CTU',
                  preset,
                  currentValue: op === 'CTD' ? preset : 0,
                  prevCountInput: false,
                  done: false,
                };
              }
            }
          }
        }
      }
    }

    return mem;
  }

  private resolveTimerAddress(el: UniversalInstructionElement): string {
    const op = el.operands.find((o) => o.name === 'T' || o.name === 'TARGET');
    return normalizeDeviceAddress(op?.reference.address || el.device.address);
  }

  private resolveCounterAddress(el: UniversalInstructionElement): string {
    const op = el.operands.find((o) => o.name === 'C' || o.name === 'TARGET');
    return normalizeDeviceAddress(op?.reference.address || el.device.address);
  }

  private resolvePresetValue(
    el: UniversalInstructionElement,
    mem: DeviceMemorySnapshot,
    fallback: number
  ): number {
    const op =
      el.operands.find((o) => o.name === 'PT' || o.name === 'PV' || o.name === 'K' || o.name === 'PRESET') ??
      el.operands[1];
    if (!op) return fallback;
    const val = this.readNumericOperand(op.reference.address, mem);
    return val !== null ? Math.max(0, val) : fallback;
  }

  private recordEvent(
    category: DeviceTransitionEvent['category'],
    device: string | undefined,
    previousValue: string | undefined,
    newValue: string | undefined,
    message: string
  ): DeviceTransitionEvent {
    const evt: DeviceTransitionEvent = {
      id: `sim-evt-${this.eventSeq++}`,
      scanNumber: this.scanNumber,
      virtualClockMs: this.virtualClockMs,
      category,
      device,
      previousValue,
      newValue,
      message,
    };
    this.events.push(evt);
    if (this.events.length > this.config.maxEvents) {
      this.events.splice(0, this.events.length - this.config.maxEvents);
    }
    return evt;
  }

  // ---------------- Lifecycle Controls ----------------

  public start(): SimulatorSnapshot {
    if (this.status === 'FAULTED') {
      return this.getSnapshot();
    }
    if (!this.validation.valid) {
      this.fault = {
        code: 'SIM-BLOCKED-VALIDATION-ERROR',
        message: `Cannot start simulation: ${this.validation.summary.errors} definite validation error(s) must be fixed first.`,
        scanNumber: this.scanNumber,
        virtualClockMs: this.virtualClockMs,
      };
      this.status = 'FAULTED';
      this.recordEvent('FAULT', undefined, undefined, 'FAULTED', this.fault.message);
      return this.getSnapshot();
    }
    const prev = this.status;
    this.status = 'RUNNING';
    this.powerFlow.active = true;
    this.recordEvent('CONTROL', undefined, prev, 'RUNNING', 'Simulation started.');
    return this.getSnapshot();
  }

  public pause(): SimulatorSnapshot {
    if (this.status === 'RUNNING') {
      this.status = 'PAUSED';
      this.recordEvent('CONTROL', undefined, 'RUNNING', 'PAUSED', 'Simulation paused.');
    }
    return this.getSnapshot();
  }

  public resume(): SimulatorSnapshot {
    if (this.status === 'PAUSED') {
      this.status = 'RUNNING';
      this.powerFlow.active = true;
      this.recordEvent('CONTROL', undefined, 'PAUSED', 'RUNNING', 'Simulation resumed.');
    }
    return this.getSnapshot();
  }

  public stop(): SimulatorSnapshot {
    const prev = this.status;
    this.status = 'STOPPED';
    this.powerFlow.active = false;
    this.recordEvent('CONTROL', undefined, prev, 'STOPPED', 'Simulation stopped.');
    return this.getSnapshot();
  }

  public reset(): SimulatorSnapshot {
    this.status = 'STOPPED';
    this.scanNumber = 0;
    this.virtualClockMs = 0;
    this.fault = null;
    this.pendingPulses = [];
    this.memory = this.buildInitialMemory();
    this.previousScanMemory = cloneMemorySnapshot(this.memory);
    this.previousScanBits = {};
    this.history = [];
    this.events = [];
    this.eventSeq = 1;
    this.powerFlow = {
      active: false,
      energizedRungIds: {},
      energizedElementIds: {},
      energizedBranchIds: {},
      liveTimerValues: {},
      liveCounterValues: {},
    };
    this.recordEvent('CONTROL', undefined, undefined, 'STOPPED', 'Simulation reset to Scan #0.');
    return this.getSnapshot();
  }

  // ---------------- External Stimulus Controls ----------------

  public setPhysicalInput(address: string, value: boolean): SimulatorSnapshot {
    const resolved = resolveSimulatorAddress(address, this.project.manufacturer, 'INPUT');
    if (resolved.region !== 'INPUT') {
      this.recordEvent(
        'VALIDATION',
        resolved.normalized,
        undefined,
        undefined,
        `Rejected physical input write to non-input address "${address}".`
      );
      return this.getSnapshot();
    }
    const prev = Boolean(this.memory.physicalInputs[resolved.normalized]);
    this.memory.physicalInputs[resolved.normalized] = Boolean(value);
    if (prev !== Boolean(value)) {
      this.recordEvent(
        'INPUT',
        resolved.normalized,
        prev ? 'ON' : 'OFF',
        value ? 'ON' : 'OFF',
        `Physical input ${resolved.normalized} set to ${value ? 'ON' : 'OFF'}.`
      );
    }
    return this.getSnapshot();
  }

  public togglePhysicalInput(address: string): SimulatorSnapshot {
    const norm = normalizeDeviceAddress(address);
    const current = Boolean(this.memory.physicalInputs[norm]);
    return this.setPhysicalInput(norm, !current);
  }

  public pulsePhysicalInput(address: string, durationScans = 1): SimulatorSnapshot {
    const resolved = resolveSimulatorAddress(address, this.project.manufacturer, 'INPUT');
    if (resolved.region !== 'INPUT') return this.getSnapshot();
    const restoreValue = Boolean(this.memory.physicalInputs[resolved.normalized]);
    this.setPhysicalInput(resolved.normalized, true);
    this.pendingPulses.push({
      address: resolved.normalized,
      remainingScans: Math.max(1, Math.min(20, Math.trunc(durationScans))),
      restoreValue,
    });
    return this.getSnapshot();
  }

  public setRegisterValue(address: string, value: number): SimulatorSnapshot {
    const resolved = resolveSimulatorAddress(address, this.project.manufacturer, 'DATA_REGISTER');
    if (resolved.region !== 'REGISTER') {
      this.recordEvent(
        'VALIDATION',
        resolved.normalized,
        undefined,
        undefined,
        `Rejected register write to non-register address "${address}".`
      );
      return this.getSnapshot();
    }
    const clamped = clampInt16(value);
    const prev = this.memory.registers[resolved.normalized] ?? 0;
    this.memory.registers[resolved.normalized] = clamped;
    if (prev !== clamped) {
      this.recordEvent(
        'REGISTER',
        resolved.normalized,
        String(prev),
        String(clamped),
        `Register ${resolved.normalized} set to ${clamped}.`
      );
    }
    return this.getSnapshot();
  }

  public resetRegisterValue(address: string): SimulatorSnapshot {
    return this.setRegisterValue(address, 0);
  }

  // ---------------- Core 7-Stage Deterministic Scan Cycle ----------------

  public stepScan(dtMs?: number): SimulatorSnapshot {
    if (this.status === 'FAULTED') {
      // Never continue simulation after a fatal runtime error until explicitly reset
      return this.getSnapshot();
    }

    if (!this.validation.valid) {
      this.fault = {
        code: 'SIM-BLOCKED-VALIDATION-ERROR',
        message: `Scan blocked: ${this.validation.summary.errors} definite validation error(s) detected.`,
        scanNumber: this.scanNumber,
        virtualClockMs: this.virtualClockMs,
      };
      this.status = 'FAULTED';
      this.recordEvent('FAULT', undefined, undefined, 'FAULTED', this.fault.message);
      return this.getSnapshot();
    }

    const scanDeltaMs = Math.max(1, Math.trunc(dtMs ?? this.config.scanIntervalMs));
    this.previousScanMemory = cloneMemorySnapshot(this.memory);

    // Advance virtual scan number & virtual clock
    this.scanNumber += 1;
    this.virtualClockMs += scanDeltaMs;
    if (this.status === 'STOPPED') {
      this.status = 'PAUSED';
    }

    // STAGE 1: Read Input Image & Update System Special Relays
    for (const [addr, val] of Object.entries(this.memory.physicalInputs)) {
      this.memory.inputImage[addr] = val;
    }
    updateSpecialRelays(this.memory, this.scanNumber, this.virtualClockMs);

    const energizedRungIds: Record<string, boolean> = {};
    const energizedElementIds: Record<string, boolean> = {};
    const energizedBranchIds: Record<string, boolean> = {};
    const liveTimerValues: Record<string, { elapsed: string; preset: string; done?: boolean }> = {};
    const liveCounterValues: Record<string, { current: number; preset: number; done?: boolean }> = {};

    // Track timer/counter devices touched during this scan
    const timerDriveStates = new Map<
      string,
      { element: UniversalInstructionElement; energized: boolean; rung: LadderRung }
    >();
    const counterDriveStates = new Map<
      string,
      { element: UniversalInstructionElement; energized: boolean; rung: LadderRung }
    >();

    // STAGE 2 & 3: Execute Program Logic in Configured Execution Order & Update Internal Memory / Output Image
    const sortedPrograms = [...this.project.programs].sort(
      (a, b) => a.executionOrder - b.executionOrder
    );

    let endEncountered = false;

    for (const program of sortedPrograms) {
      if (endEncountered || this.fault) break;
      const sortedNetworks = [...program.networks].sort(
        (a, b) => a.executionOrder - b.executionOrder
      );

      for (const network of sortedNetworks) {
        if (endEncountered || this.fault) break;
        const sortedRungs = [...network.rungs].sort((a, b) => a.rungNumber - b.rungNumber);

        for (const rung of sortedRungs) {
          if (endEncountered || this.fault) break;
          if (!rung.enabled) {
            energizedRungIds[rung.id] = false;
            continue;
          }

          const stopProgram = this.executeRung(
            rung,
            energizedRungIds,
            energizedElementIds,
            energizedBranchIds,
            timerDriveStates,
            counterDriveStates
          );

          if (stopProgram) {
            endEncountered = true;
          }
        }
      }
    }

    // STAGE 4: Process Timers & Counters deterministically using scanDeltaMs
    if (!this.fault) {
      this.processTimers(timerDriveStates, scanDeltaMs);
      this.processCounters(counterDriveStates);
    }

    // STAGE 5: Commit Output Image -> Physical Outputs
    if (!this.fault) {
      for (const [addr, val] of Object.entries(this.memory.outputImage)) {
        this.memory.physicalOutputs[addr] = val;
      }
    }

    // Build live timer/counter labels for Phase 3 <LadderRenderer />
    for (const [addr, t] of Object.entries(this.memory.timers)) {
      const elapsedSec = (t.accumulatedMs / 1000).toFixed(1);
      const presetSec = (t.presetMs / 1000).toFixed(1);
      liveTimerValues[addr] = {
        elapsed: `${elapsedSec}s`,
        preset: `${presetSec}s`,
        done: t.done,
      };
    }
    for (const [addr, c] of Object.entries(this.memory.counters)) {
      liveCounterValues[addr] = {
        current: c.currentValue,
        preset: c.preset,
        done: c.done,
      };
    }

    // STAGE 6: Publish Power Flow (strictly separate from project structure)
    this.powerFlow = {
      active: true,
      energizedRungIds,
      energizedElementIds,
      energizedBranchIds,
      liveTimerValues,
      liveCounterValues,
    };

    // Snapshot current bit image for next scan's edge detection (POSITIVE_EDGE / NEGATIVE_EDGE)
    this.previousScanBits = this.captureAllReadableBits();

    // Decrement momentary pulses after scan has consumed them
    if (this.pendingPulses.length > 0) {
      const remaining: PendingPulse[] = [];
      for (const pulse of this.pendingPulses) {
        const nextRemaining = pulse.remainingScans - 1;
        if (nextRemaining <= 0) {
          this.memory.physicalInputs[pulse.address] = pulse.restoreValue;
        } else {
          remaining.push({ ...pulse, remainingScans: nextRemaining });
        }
      }
      this.pendingPulses = remaining;
    }

    // STAGE 7: Record Bounded Scan History & Transition Events
    const scanChanges = this.diffAndRecordScanChanges();
    const entry: ScanHistoryEntry = {
      scanNumber: this.scanNumber,
      virtualClockMs: this.virtualClockMs,
      scanIntervalMs: scanDeltaMs,
      status: this.status,
      physicalInputs: { ...this.memory.physicalInputs },
      inputImage: { ...this.memory.inputImage },
      physicalOutputs: { ...this.memory.physicalOutputs },
      internalBits: { ...this.memory.internalBits },
      registers: { ...this.memory.registers },
      timers: Object.fromEntries(
        Object.entries(this.memory.timers).map(([k, t]) => [
          k,
          { accumulatedMs: t.accumulatedMs, presetMs: t.presetMs, done: t.done },
        ])
      ),
      counters: Object.fromEntries(
        Object.entries(this.memory.counters).map(([k, c]) => [
          k,
          { currentValue: c.currentValue, preset: c.preset, done: c.done },
        ])
      ),
      changeCount: scanChanges.length,
      changes: scanChanges,
    };

    this.history.push(entry);
    if (this.history.length > this.config.maxHistory) {
      this.history.splice(0, this.history.length - this.config.maxHistory);
    }

    return this.getSnapshot();
  }

  private executeRung(
    rung: LadderRung,
    energizedRungIds: Record<string, boolean>,
    energizedElementIds: Record<string, boolean>,
    energizedBranchIds: Record<string, boolean>,
    timerDriveStates: Map<string, { element: UniversalInstructionElement; energized: boolean; rung: LadderRung }>,
    counterDriveStates: Map<string, { element: UniversalInstructionElement; energized: boolean; rung: LadderRung }>
  ): boolean {
    const elementMap = new Map<string, UniversalLadderElement>(rung.elements.map((e) => [e.id, e]));
    const nodeMap = new Map(rung.connectivity.nodes.map((n) => [n.id, n]));
    const incoming = new Map<string, Array<{ fromNodeId: string; branchId?: string }>>();

    for (const conn of rung.connectivity.connections) {
      const arr = incoming.get(conn.toNodeId) ?? [];
      arr.push({ fromNodeId: conn.fromNodeId, branchId: conn.branchId });
      incoming.set(conn.toNodeId, arr);
    }

    const nodeOutMemo = new Map<string, boolean>();
    const nodeInMemo = new Map<string, boolean>();
    const visiting = new Set<string>();

    const evalNodeInput = (nodeId: string): boolean => {
      if (nodeInMemo.has(nodeId)) return nodeInMemo.get(nodeId)!;
      if (nodeId === rung.connectivity.leftRailNodeId) {
        nodeInMemo.set(nodeId, true);
        return true;
      }
      if (visiting.has(nodeId)) return false;
      visiting.add(nodeId);

      const preds = incoming.get(nodeId) ?? [];
      let energized = false;
      for (const p of preds) {
        const predHot = evalNodeOutput(p.fromNodeId);
        if (predHot) {
          energized = true;
          if (p.branchId) {
            energizedBranchIds[p.branchId] = true;
          }
        }
      }

      visiting.delete(nodeId);
      nodeInMemo.set(nodeId, energized);
      return energized;
    };

    const evalNodeOutput = (nodeId: string): boolean => {
      if (nodeOutMemo.has(nodeId)) return nodeOutMemo.get(nodeId)!;
      if (nodeId === rung.connectivity.leftRailNodeId) {
        nodeOutMemo.set(nodeId, true);
        return true;
      }

      const powerIn = evalNodeInput(nodeId);
      const node = nodeMap.get(nodeId);
      let powerOut = powerIn;

      if (node?.nodeKind === 'ELEMENT' && node.elementId) {
        const el = elementMap.get(node.elementId);
        if (el) {
          if (el.kind === 'contact') {
            const conducts = this.evaluateContact(el);
            powerOut = powerIn && conducts;
            energizedElementIds[el.id] = powerOut;
          } else if (el.kind === 'instruction' && !this.isOutputInstruction(el)) {
            const cond = powerIn ? this.evaluateInputInstruction(el, rung) : false;
            powerOut = powerIn && cond;
            energizedElementIds[el.id] = powerOut;
          }
        }
      }

      nodeOutMemo.set(nodeId, powerOut);
      return powerOut;
    };

    // Evaluate all parallel branch elements so branch power-flow highlights accurately
    for (const branch of rung.branches) {
      let branchAnyHot = false;
      for (const elId of branch.elementIds) {
        const hot = evalNodeOutput(`node_${elId}`);
        if (hot) branchAnyHot = true;
      }
      if (branchAnyHot) {
        energizedBranchIds[branch.id] = true;
      }
    }

    // Evaluate each output coil / output instruction in order
    let anyOutputEnergized = false;
    let endEncountered = false;

    for (const outEl of rung.outputInstructions) {
      if (this.fault) break;
      const powerIn = evalNodeInput(`node_${outEl.id}`);
      if (powerIn) anyOutputEnergized = true;

      if (outEl.kind === 'coil') {
        this.executeCoil(outEl, powerIn, rung);
        const bitHot =
          outEl.coilType === 'NEGATED'
            ? !powerIn
            : outEl.coilType === 'RESET'
              ? powerIn
              : this.readBit(outEl.device.address);
        energizedElementIds[outEl.id] = powerIn || bitHot;
      } else if (outEl.kind === 'instruction') {
        const op = outEl.opcode.toUpperCase();
        if (op === 'TON' || op === 'RTO' || op === 'ST' || op === 'TOF') {
          const tAddr = this.resolveTimerAddress(outEl);
          timerDriveStates.set(tAddr, { element: outEl, energized: powerIn, rung });
          energizedElementIds[outEl.id] = powerIn || Boolean(this.memory.timers[tAddr]?.done);
        } else if (op === 'CTU' || op === 'CTD') {
          const cAddr = this.resolveCounterAddress(outEl);
          counterDriveStates.set(cAddr, { element: outEl, energized: powerIn, rung });
          energizedElementIds[outEl.id] = powerIn || Boolean(this.memory.counters[cAddr]?.done);
        } else if (op === 'END') {
          energizedElementIds[outEl.id] = powerIn;
          if (powerIn) endEncountered = true;
        } else {
          energizedElementIds[outEl.id] = powerIn;
          if (powerIn) {
            this.executeOutputInstruction(outEl, rung);
          }
        }
      }
    }

    energizedRungIds[rung.id] = anyOutputEnergized;
    return endEncountered;
  }

  private isOutputInstruction(el: UniversalInstructionElement): boolean {
    const op = el.opcode.toUpperCase();
    return !(
      op === 'CMP_EQ' ||
      op === 'CMP_NE' ||
      op === 'CMP_GT' ||
      op === 'CMP_GE' ||
      op === 'CMP_LT' ||
      op === 'CMP_LE' ||
      op === 'EQ' ||
      op === 'NE' ||
      op === 'GT' ||
      op === 'GE' ||
      op === 'LT' ||
      op === 'LE' ||
      op === 'LD=' ||
      op === 'LD<>' ||
      op === 'LD>' ||
      op === 'LD>=' ||
      op === 'LD<' ||
      op === 'LD<=' ||
      op === 'AND=' ||
      op === 'AND<>' ||
      op === 'AND>' ||
      op === 'AND>=' ||
      op === 'AND<' ||
      op === 'AND<=' ||
      op === 'OR=' ||
      op === 'OR<>' ||
      op === 'OR>' ||
      op === 'OR>=' ||
      op === 'OR<' ||
      op === 'OR<='
    );
  }

  private evaluateContact(el: Extract<UniversalLadderElement, { kind: 'contact' }>): boolean {
    const addr = normalizeDeviceAddress(el.device.address);
    const curr = this.readBit(addr);
    const prev = Boolean(this.previousScanBits[addr]);

    switch (el.contactType) {
      case 'NO':
        return curr;
      case 'NC':
        return !curr;
      case 'POSITIVE_EDGE':
        return curr && !prev;
      case 'NEGATIVE_EDGE':
        return !curr && prev;
    }
  }

  private evaluateInputInstruction(el: UniversalInstructionElement, rung: LadderRung): boolean {
    const op = el.opcode.toUpperCase();
    const a = this.readNumericOperand(el.operands[0]?.reference.address, this.memory);
    const b = this.readNumericOperand(el.operands[1]?.reference.address, this.memory);
    if (a === null || b === null) {
      this.raiseFault(
        'SIM-INVALID-OPERAND',
        `Comparison "${el.opcode}" in Rung ${rung.rungNumber} has invalid numeric operand(s).`,
        rung,
        el
      );
      return false;
    }
    switch (op) {
      case 'CMP_EQ':
      case 'EQ':
      case 'LD=':
      case 'AND=':
      case 'OR=':
        return a === b;
      case 'CMP_NE':
      case 'NE':
      case 'LD<>':
      case 'AND<>':
      case 'OR<>':
        return a !== b;
      case 'CMP_GT':
      case 'GT':
      case 'LD>':
      case 'AND>':
      case 'OR>':
        return a > b;
      case 'CMP_GE':
      case 'GE':
      case 'LD>=':
      case 'AND>=':
      case 'OR>=':
        return a >= b;
      case 'CMP_LT':
      case 'LT':
      case 'LD<':
      case 'AND<':
      case 'OR<':
        return a < b;
      case 'CMP_LE':
      case 'LE':
      case 'LD<=':
      case 'AND<=':
      case 'OR<=':
        return a <= b;
      default:
        return false;
    }
  }

  private executeCoil(el: UniversalCoilElement, powerIn: boolean, rung: LadderRung): void {
    const resolved = resolveSimulatorAddress(
      el.device.address,
      this.project.manufacturer,
      el.device.deviceFamily
    );
    if (resolved.region === 'INPUT' || resolved.region === 'SPECIAL_RELAY' || resolved.region === 'UNSUPPORTED') {
      this.raiseFault(
        'SIM-INVALID-COIL-TARGET',
        `Cannot write coil "${el.device.address}" in Rung ${rung.rungNumber}: ${resolved.error || 'target is read-only or unsupported.'}`,
        rung,
        el
      );
      return;
    }

    switch (el.coilType) {
      case 'NORMAL':
        this.writeBit(resolved.normalized, powerIn, resolved.region);
        break;
      case 'NEGATED':
        this.writeBit(resolved.normalized, !powerIn, resolved.region);
        break;
      case 'SET':
        if (powerIn) {
          this.writeBit(resolved.normalized, true, resolved.region);
        }
        break;
      case 'RESET':
        if (powerIn) {
          this.writeBit(resolved.normalized, false, resolved.region);
        }
        break;
    }
  }

  private executeOutputInstruction(el: UniversalInstructionElement, rung: LadderRung): void {
    const op = el.opcode.toUpperCase();

    if (op === 'RST') {
      const targetAddr = normalizeDeviceAddress(el.operands[0]?.reference.address || el.device.address);
      const resolved = resolveSimulatorAddress(targetAddr, this.project.manufacturer);
      if (resolved.region === 'TIMER') {
        const t = this.memory.timers[resolved.normalized];
        if (t) {
          t.accumulatedMs = 0;
          t.accumulatedCounts = 0;
          t.done = false;
          t.coilEnergized = false;
        }
        return;
      }
      if (resolved.region === 'COUNTER') {
        const c = this.memory.counters[resolved.normalized];
        if (c) {
          c.currentValue = 0;
          c.done = false;
        }
        return;
      }
      if (resolved.region === 'REGISTER') {
        this.memory.registers[resolved.normalized] = 0;
        return;
      }
      if (resolved.region === 'OUTPUT' || resolved.region === 'INTERNAL') {
        this.writeBit(resolved.normalized, false, resolved.region);
        return;
      }
      return;
    }

    if (op === 'MOV' || op === 'DMOV') {
      const srcVal = this.readNumericOperand(el.operands[0]?.reference.address, this.memory);
      const dstAddr = normalizeDeviceAddress(el.operands[1]?.reference.address || el.device.address);
      if (srcVal === null) {
        this.raiseFault('SIM-INVALID-OPERAND', `${op} source operand invalid in Rung ${rung.rungNumber}.`, rung, el);
        return;
      }
      if (op === 'DMOV') {
        const low16 = srcVal & 0xffff;
        const high16 = (srcVal >> 16) & 0xffff;
        this.writeRegister(dstAddr, low16 > 0x7fff ? low16 - 0x10000 : low16, rung, el);
        const regMatch = /^([A-Z]+)(\d+)$/.exec(dstAddr);
        if (regMatch) {
          this.writeRegister(`${regMatch[1]}${Number(regMatch[2]) + 1}`, high16 > 0x7fff ? high16 - 0x10000 : high16, rung, el);
        }
      } else {
        this.writeRegister(dstAddr, srcVal, rung, el);
      }
      return;
    }

    if (op === 'XCH') {
      const aAddr = normalizeDeviceAddress(el.operands[0]?.reference.address || el.device.address);
      const bAddr = normalizeDeviceAddress(el.operands[1]?.reference.address);
      const valA = this.readNumericOperand(aAddr, this.memory) ?? 0;
      const valB = this.readNumericOperand(bAddr, this.memory) ?? 0;
      this.writeRegister(aAddr, valB, rung, el);
      this.writeRegister(bAddr, valA, rung, el);
      return;
    }

    if (op === 'FMOV' || op === 'BMOV') {
      const srcAddr = normalizeDeviceAddress(el.operands[0]?.reference.address);
      const dstAddr = normalizeDeviceAddress(el.operands[1]?.reference.address || el.device.address);
      const count = this.readNumericOperand(el.operands[2]?.reference.address, this.memory) ?? 1;
      const dstM = /^([A-Z]+)(\d+)$/.exec(dstAddr);
      const srcM = /^([A-Z]+)(\d+)$/.exec(srcAddr);
      if (dstM) {
        for (let idx = 0; idx < Math.max(1, Math.min(32, count)); idx += 1) {
          const val =
            op === 'BMOV' && srcM
              ? this.readNumericOperand(`${srcM[1]}${Number(srcM[2]) + idx}`, this.memory) ?? 0
              : this.readNumericOperand(srcAddr, this.memory) ?? 0;
          this.writeRegister(`${dstM[1]}${Number(dstM[2]) + idx}`, val, rung, el);
        }
      }
      return;
    }

    if ((op === 'SFTL' || op === 'SFTR') && el.operands.length >= 4) {
      const srcBit = this.readBit(el.operands[0]?.reference.address ?? '');
      const dstBitAddr = normalizeDeviceAddress(el.operands[1]?.reference.address || el.device.address);
      const dstM = /^([A-Z]+)(\d+)$/.exec(dstBitAddr);
      if (dstM) {
        const len = Math.max(1, Math.min(32, this.readNumericOperand(el.operands[2]?.reference.address, this.memory) ?? 1));
        const shift = Math.max(1, Math.min(len, this.readNumericOperand(el.operands[3]?.reference.address, this.memory) ?? 1));
        const prefix = dstM[1];
        const baseIdx = Number(dstM[2]);
        if (op === 'SFTL') {
          for (let i = len - 1; i >= shift; i -= 1) {
            const bitVal = this.readBit(`${prefix}${baseIdx + i - shift}`);
            this.writeBit(`${prefix}${baseIdx + i}`, bitVal, 'INTERNAL');
          }
          for (let i = 0; i < shift; i += 1) {
            this.writeBit(`${prefix}${baseIdx + i}`, srcBit, 'INTERNAL');
          }
        } else {
          for (let i = 0; i < len - shift; i += 1) {
            const bitVal = this.readBit(`${prefix}${baseIdx + i + shift}`);
            this.writeBit(`${prefix}${baseIdx + i}`, bitVal, 'INTERNAL');
          }
          for (let i = len - shift; i < len; i += 1) {
            this.writeBit(`${prefix}${baseIdx + i}`, srcBit, 'INTERNAL');
          }
        }
      }
      return;
    }

    if (op === 'INC' || op === 'DEC') {
      const targetAddr = normalizeDeviceAddress(el.operands[0]?.reference.address || el.device.address);
      const curr = this.readNumericOperand(targetAddr, this.memory) ?? 0;
      this.writeRegister(targetAddr, op === 'INC' ? curr + 1 : curr - 1, rung, el);
      return;
    }

    if (
      op === 'ADD' ||
      op === 'SUB' ||
      op === 'MUL' ||
      op === 'DIV' ||
      op === 'BIT_AND' ||
      op === 'WAND' ||
      op === 'BIT_OR' ||
      op === 'WOR' ||
      op === 'BIT_XOR' ||
      op === 'WXOR' ||
      op === 'SHL' ||
      op === 'SFTL' ||
      op === 'SHR' ||
      op === 'SFTR'
    ) {
      const a = this.readNumericOperand(el.operands[0]?.reference.address, this.memory);
      const b = this.readNumericOperand(el.operands[1]?.reference.address, this.memory);
      const dstAddr = normalizeDeviceAddress(el.operands[2]?.reference.address || el.device.address);
      if (a === null || b === null) {
        this.raiseFault(
          'SIM-INVALID-OPERAND',
          `Instruction "${el.opcode}" in Rung ${rung.rungNumber} has invalid numeric operands.`,
          rung,
          el
        );
        return;
      }

      if (op === 'DIV') {
        if (b === 0) {
          this.raiseFault(
            'SIM-RUNTIME-DIV-BY-ZERO',
            `Fatal runtime error in Rung ${rung.rungNumber}: Division by zero (${el.operands[0]?.reference.address} / ${el.operands[1]?.reference.address} where divisor = 0). Simulation halted.`,
            rung,
            el
          );
          return;
        }
        this.writeRegister(dstAddr, Math.trunc(a / b), rung, el);
        const divMatch = /^([DW])(\d+)$/i.exec(dstAddr.trim());
        if (divMatch && this.project.manufacturer === 'mitsubishi') {
          const nextReg = `${divMatch[1].toUpperCase()}${Number(divMatch[2]) + 1}`;
          this.writeRegister(nextReg, a % b, rung, el);
        }
        return;
      }

      let result = 0;
      switch (op) {
        case 'ADD':
          result = a + b;
          break;
        case 'SUB':
          result = a - b;
          break;
        case 'MUL':
          result = a * b;
          break;
        case 'BIT_AND':
        case 'WAND':
          result = a & b;
          break;
        case 'BIT_OR':
        case 'WOR':
          result = a | b;
          break;
        case 'BIT_XOR':
        case 'WXOR':
          result = a ^ b;
          break;
        case 'SHL':
        case 'SFTL':
          result = (a << Math.max(0, Math.min(15, b))) & 0xffff;
          break;
        case 'SHR':
        case 'SFTR':
          result = (a & 0xffff) >>> Math.max(0, Math.min(15, b));
          break;
      }
      this.writeRegister(dstAddr, result, rung, el);
      return;
    }

    this.raiseFault(
      'SIM-UNSUPPORTED-INSTRUCTION',
      `Instruction "${el.opcode}" in Rung ${rung.rungNumber} is not implemented in the simulator.`,
      rung,
      el
    );
  }

  private processTimers(
    timerDriveStates: Map<string, { element: UniversalInstructionElement; energized: boolean; rung: LadderRung }>,
    dtMs: number
  ): void {
    for (const [addr, info] of timerDriveStates.entries()) {
      const op = info.element.opcode.toUpperCase();

      if (op === 'TOF' && this.project.manufacturer === 'mitsubishi') {
        this.recordEvent(
          'VALIDATION',
          addr,
          undefined,
          undefined,
          `Timer ${addr}: Mitsubishi FX5U has no native basic TOF coil instruction; TOF behavior is only simulated in universal IEC mode.`
        );
        continue;
      }

      const presetCounts = this.resolvePresetValue(info.element, this.memory, 10);
      const timebaseMs = this.config.defaultTimerBaseMs;
      const presetMs = presetCounts * timebaseMs;
      const isRetentive = op === 'RTO' || op === 'ST' || addr.startsWith('ST');

      let state = this.memory.timers[addr];
      if (!state) {
        state = {
          address: addr,
          timerType: op === 'TOF' ? 'TOF' : isRetentive ? 'RTO' : 'TON',
          timebaseMs,
          presetCounts,
          presetMs,
          accumulatedMs: 0,
          accumulatedCounts: 0,
          coilEnergized: false,
          prevCoilEnergized: false,
          done: false,
          retentive: isRetentive,
        };
        this.memory.timers[addr] = state;
      }

      state.presetCounts = presetCounts;
      state.presetMs = presetMs;
      state.prevCoilEnergized = state.coilEnergized;
      state.coilEnergized = info.energized;

      if (state.timerType === 'TON') {
        if (info.energized) {
          state.accumulatedMs = Math.min(state.presetMs, state.accumulatedMs + dtMs);
          state.accumulatedCounts = Math.floor(state.accumulatedMs / state.timebaseMs);
          state.done = state.accumulatedMs >= state.presetMs;
        } else {
          state.accumulatedMs = 0;
          state.accumulatedCounts = 0;
          state.done = false;
        }
      } else if (state.timerType === 'RTO') {
        // Retentive timer keeps elapsed time when rung de-energizes; cleared only by RST
        if (info.energized) {
          state.accumulatedMs = Math.min(state.presetMs, state.accumulatedMs + dtMs);
          state.accumulatedCounts = Math.floor(state.accumulatedMs / state.timebaseMs);
          if (state.accumulatedMs >= state.presetMs) {
            state.done = true;
          }
        }
      } else if (state.timerType === 'TOF') {
        if (info.energized) {
          state.accumulatedMs = 0;
          state.accumulatedCounts = 0;
          state.done = true;
        } else if (state.done) {
          state.accumulatedMs = Math.min(state.presetMs, state.accumulatedMs + dtMs);
          state.accumulatedCounts = Math.floor(state.accumulatedMs / state.timebaseMs);
          if (state.accumulatedMs >= state.presetMs) {
            state.done = false;
          }
        }
      }
    }
  }

  private processCounters(
    counterDriveStates: Map<string, { element: UniversalInstructionElement; energized: boolean; rung: LadderRung }>
  ): void {
    for (const [addr, info] of counterDriveStates.entries()) {
      const op = info.element.opcode.toUpperCase();
      const preset = this.resolvePresetValue(info.element, this.memory, 5);
      let state = this.memory.counters[addr];
      if (!state) {
        state = {
          address: addr,
          counterType: op === 'CTD' ? 'CTD' : 'CTU',
          preset,
          currentValue: op === 'CTD' ? preset : 0,
          prevCountInput: false,
          done: false,
        };
        this.memory.counters[addr] = state;
      }

      state.preset = preset;
      const risingEdge = info.energized && !state.prevCountInput;
      state.prevCountInput = info.energized;

      // Strictly edge-sensitive: continuous active input NEVER causes repeated counts
      if (risingEdge) {
        if (state.counterType === 'CTU') {
          state.currentValue = clampInt16(state.currentValue + 1);
        } else {
          state.currentValue = Math.max(0, state.currentValue - 1);
        }
      }

      state.done =
        state.counterType === 'CTU'
          ? state.currentValue >= state.preset
          : state.currentValue <= 0;
    }
  }

  private raiseFault(
    code: string,
    message: string,
    rung: LadderRung,
    el: UniversalLadderElement
  ): void {
    this.fault = {
      code,
      message,
      rungId: rung.id,
      rungNumber: rung.rungNumber,
      elementId: el.id,
      deviceAddress: normalizeDeviceAddress(el.device.address),
      scanNumber: this.scanNumber,
      virtualClockMs: this.virtualClockMs,
    };
    this.status = 'FAULTED';
    this.recordEvent('FAULT', this.fault.deviceAddress, undefined, 'FAULTED', message);
  }

  private readBit(rawAddress: string): boolean {
    const resolved = resolveSimulatorAddress(rawAddress, this.project.manufacturer);
    const addr = resolved.normalized;
    switch (resolved.region) {
      case 'INPUT':
        return Boolean(this.memory.inputImage[addr]);
      case 'OUTPUT':
        return Boolean(this.memory.outputImage[addr]);
      case 'INTERNAL':
        return Boolean(this.memory.internalBits[addr]);
      case 'SPECIAL_RELAY':
        return Boolean(this.memory.specialRelays[addr]);
      case 'TIMER':
        return Boolean(this.memory.timers[addr]?.done);
      case 'COUNTER':
        return Boolean(this.memory.counters[addr]?.done);
      default:
        return false;
    }
  }

  private writeBit(
    address: string,
    value: boolean,
    region: 'OUTPUT' | 'INTERNAL' | 'TIMER' | 'COUNTER' | 'REGISTER' | 'CONSTANT'
  ): void {
    if (region === 'OUTPUT') {
      this.memory.outputImage[address] = value;
    } else if (region === 'INTERNAL') {
      this.memory.internalBits[address] = value;
    }
  }

  private readNumericOperand(rawAddress: string | undefined, mem: DeviceMemorySnapshot): number | null {
    if (!rawAddress) return null;
    const constVal = parseConstantValue(rawAddress);
    if (constVal !== null) return constVal;

    const resolved = resolveSimulatorAddress(rawAddress, this.project.manufacturer);
    const addr = resolved.normalized;
    if (resolved.region === 'REGISTER') {
      return mem.registers[addr] ?? 0;
    }
    if (resolved.region === 'TIMER') {
      return mem.timers[addr]?.accumulatedCounts ?? 0;
    }
    if (resolved.region === 'COUNTER') {
      return mem.counters[addr]?.currentValue ?? 0;
    }
    if (resolved.region === 'INPUT') return mem.inputImage[addr] ? 1 : 0;
    if (resolved.region === 'OUTPUT') return mem.outputImage[addr] ? 1 : 0;
    if (resolved.region === 'INTERNAL') return mem.internalBits[addr] ? 1 : 0;
    return null;
  }

  private writeRegister(
    address: string,
    value: number,
    rung: LadderRung,
    el: UniversalInstructionElement
  ): void {
    const resolved = resolveSimulatorAddress(address, this.project.manufacturer, 'DATA_REGISTER');
    if (resolved.region !== 'REGISTER') {
      this.raiseFault(
        'SIM-INVALID-REGISTER-TARGET',
        `Cannot write numeric result to "${address}" in Rung ${rung.rungNumber}: ${resolved.error || 'not a writable register.'}`,
        rung,
        el
      );
      return;
    }
    this.memory.registers[resolved.normalized] = clampInt16(value);
  }

  private captureAllReadableBits(): Record<string, boolean> {
    const bits: Record<string, boolean> = {};
    for (const [k, v] of Object.entries(this.memory.inputImage)) bits[k] = v;
    for (const [k, v] of Object.entries(this.memory.outputImage)) bits[k] = v;
    for (const [k, v] of Object.entries(this.memory.internalBits)) bits[k] = v;
    for (const [k, v] of Object.entries(this.memory.specialRelays)) bits[k] = v;
    for (const [k, t] of Object.entries(this.memory.timers)) bits[k] = t.done;
    for (const [k, c] of Object.entries(this.memory.counters)) bits[k] = c.done;
    return bits;
  }

  private diffAndRecordScanChanges(): DeviceTransitionEvent[] {
    const scanChanges: DeviceTransitionEvent[] = [];
    const prev = this.previousScanMemory;
    const curr = this.memory;

    const recordDiff = (
      category: DeviceTransitionEvent['category'],
      device: string,
      oldVal: string,
      newVal: string
    ) => {
      if (oldVal === newVal) return;
      const evt = this.recordEvent(
        category,
        device,
        oldVal,
        newVal,
        `Scan #${this.scanNumber}: ${device} changed ${oldVal} -> ${newVal}`
      );
      scanChanges.push(evt);
    };

    for (const addr of new Set([...Object.keys(prev.inputImage), ...Object.keys(curr.inputImage)])) {
      recordDiff('INPUT', addr, prev.inputImage[addr] ? 'ON' : 'OFF', curr.inputImage[addr] ? 'ON' : 'OFF');
    }
    for (const addr of new Set([...Object.keys(prev.physicalOutputs), ...Object.keys(curr.physicalOutputs)])) {
      recordDiff(
        'OUTPUT',
        addr,
        prev.physicalOutputs[addr] ? 'ON' : 'OFF',
        curr.physicalOutputs[addr] ? 'ON' : 'OFF'
      );
    }
    for (const addr of new Set([...Object.keys(prev.internalBits), ...Object.keys(curr.internalBits)])) {
      recordDiff('INTERNAL', addr, prev.internalBits[addr] ? 'ON' : 'OFF', curr.internalBits[addr] ? 'ON' : 'OFF');
    }
    for (const addr of new Set([...Object.keys(prev.registers), ...Object.keys(curr.registers)])) {
      recordDiff('REGISTER', addr, String(prev.registers[addr] ?? 0), String(curr.registers[addr] ?? 0));
    }
    for (const addr of new Set([...Object.keys(prev.timers), ...Object.keys(curr.timers)])) {
      const pT = prev.timers[addr];
      const cT = curr.timers[addr];
      if (!cT) continue;
      if (!pT || pT.done !== cT.done) {
        recordDiff('TIMER', addr, pT?.done ? 'DONE' : 'TIMING', cT.done ? 'DONE' : 'IDLE');
      }
    }
    for (const addr of new Set([...Object.keys(prev.counters), ...Object.keys(curr.counters)])) {
      const pC = prev.counters[addr];
      const cC = curr.counters[addr];
      if (!cC) continue;
      if (!pC || pC.currentValue !== cC.currentValue || pC.done !== cC.done) {
        recordDiff(
          'COUNTER',
          addr,
          `${pC?.currentValue ?? 0}/${pC?.preset ?? cC.preset}`,
          `${cC.currentValue}/${cC.preset}${cC.done ? ' (DN)' : ''}`
        );
      }
    }

    return scanChanges;
  }

  // ---------------- Watch Table Builder ----------------

  private formatDeviceValue(addr: string, mem: DeviceMemorySnapshot): string {
    const resolved = resolveSimulatorAddress(addr, this.project.manufacturer);
    const norm = resolved.normalized;
    switch (resolved.region) {
      case 'INPUT':
        return mem.inputImage[norm] ? 'TRUE' : 'FALSE';
      case 'OUTPUT':
        return mem.physicalOutputs[norm] ? 'TRUE' : 'FALSE';
      case 'INTERNAL':
        return mem.internalBits[norm] ? 'TRUE' : 'FALSE';
      case 'SPECIAL_RELAY':
        return mem.specialRelays[norm] ? 'TRUE' : 'FALSE';
      case 'REGISTER':
        return String(mem.registers[norm] ?? 0);
      case 'TIMER': {
        const t = mem.timers[norm];
        return t
          ? `${(t.accumulatedMs / 1000).toFixed(1)}s / ${(t.presetMs / 1000).toFixed(1)}s${t.done ? ' [DN]' : ''}`
          : '0.0s';
      }
      case 'COUNTER': {
        const c = mem.counters[norm];
        return c ? `${c.currentValue} / ${c.preset}${c.done ? ' [DN]' : ''}` : '0';
      }
      default:
        return 'N/A';
    }
  }

  public getWatchTableRows(options?: {
    addresses?: string[];
    pinned?: string[];
    familyFilter?: DeviceFamily | 'ALL';
    searchQuery?: string;
  }): WatchTableRow[] {
    const pinnedSet = new Set((options?.pinned ?? []).map((a) => normalizeDeviceAddress(a)));
    const metaByAddr = new Map(this.devices.map((d) => [d.address, d]));

    const addrList =
      options?.addresses && options.addresses.length > 0
        ? Array.from(new Set(options.addresses.map((a) => normalizeDeviceAddress(a)).filter(Boolean)))
        : this.devices.map((d) => d.address);

    const query = (options?.searchQuery ?? '').trim().toLowerCase();
    const familyFilter = options?.familyFilter ?? 'ALL';

    const rows: WatchTableRow[] = [];
    for (const addr of addrList) {
      const meta = metaByAddr.get(addr);
      const resolved = resolveSimulatorAddress(addr, this.project.manufacturer);
      const family = meta?.family ?? resolved.family;
      if (familyFilter !== 'ALL' && family !== familyFilter) continue;

      const symbol = meta?.symbol ?? '';
      const description = meta?.description ?? '';
      if (query) {
        const hay = `${addr} ${symbol} ${description} ${family}`.toLowerCase();
        if (!hay.includes(query)) continue;
      }

      const currentValue = this.formatDeviceValue(addr, this.memory);
      const previousValue = this.formatDeviceValue(addr, this.previousScanMemory);
      rows.push({
        device: addr,
        symbol,
        description,
        family,
        dataType: meta?.dataType ?? resolved.dataType,
        currentValue,
        previousValue,
        changed: currentValue !== previousValue,
        pinned: pinnedSet.has(addr),
      });
    }

    // Pinned rows float to the top deterministically
    return rows.sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return 0;
    });
  }

  public getSnapshot(): SimulatorSnapshot {
    return {
      status: this.status,
      manufacturer: this.project.manufacturer,
      plcModel: this.project.plcModel,
      scanNumber: this.scanNumber,
      virtualClockMs: this.virtualClockMs,
      scanIntervalMs: this.config.scanIntervalMs,
      memory: cloneMemorySnapshot(this.memory),
      powerFlow: {
        active: this.powerFlow.active,
        energizedRungIds: { ...this.powerFlow.energizedRungIds },
        energizedElementIds: { ...this.powerFlow.energizedElementIds },
        energizedBranchIds: { ...this.powerFlow.energizedBranchIds },
        liveTimerValues: { ...this.powerFlow.liveTimerValues },
        liveCounterValues: { ...this.powerFlow.liveCounterValues },
      },
      devices: this.devices.map((d) => ({ ...d })),
      fault: this.fault ? { ...this.fault } : null,
      validation: this.validation,
      history: this.history.slice(),
      events: this.events.slice(),
      simulationNotice: SIMULATION_SAFETY_NOTICE,
    };
  }
}
