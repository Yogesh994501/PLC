import {
  LadderElement,
  LadderSeriesNode,
  PLCProject,
  SimulationState,
} from '../core/types';
import { getManufacturerAdapter } from '../manufacturers/registry';
import { collectRungElements, getActiveNetworkRungs } from '../core/ladder-ops';

export function createInitialSimulationState(project: PLCProject): SimulationState {
  const bits: Record<string, boolean> = {};
  const registers: Record<string, number> = {};

  for (const sym of project.symbols) {
    const addr = sym.address.toUpperCase();
    if (sym.dataType === 'BOOL') {
      bits[addr] = Boolean(sym.initialValue ?? false);
    } else if (sym.category === 'DATA') {
      registers[addr] = Number(sym.initialValue ?? 0);
    }
  }

  // Ensure every referenced address exists in state
  for (const rung of getActiveNetworkRungs(project)) {
    for (const el of collectRungElements(rung)) {
      const addr = el.address.toUpperCase();
      if (el.kind === 'contact' || el.kind === 'coil') {
        if (!(addr in bits)) bits[addr] = false;
      }
    }
  }

  // Special Mitsubishi FX5U relays (initial stopped pre-scan state)
  if (project.manufacturer === 'mitsubishi') {
    bits['SM400'] = true;
    bits['SM401'] = false;
    bits['SM402'] = false;
    bits['SM403'] = false;
    bits['SM412'] = false;
  }

  return {
    running: false,
    scanCount: 0,
    scanTimeMs: 100,
    elapsedMs: 0,
    bits,
    prevBits: { ...bits },
    registers,
    timers: {},
    counters: {},
    energizedElements: {},
    energizedRungs: {},
    energizedBranches: {},
    trace: [
      {
        scan: 0,
        event: 'PLC GENIUS simulator initialized (STOP mode).',
        timestamp: new Date().toLocaleTimeString(),
      },
    ],
  };
}

/**
 * Execute exactly one deterministic PLC scan cycle of deltaMs duration.
 * - Evaluates rungs sequentially top-to-bottom.
 * - Tracks energized elements, branches, and rungs for SVG power-flow highlighting.
 * - Updates timers (TON/TOF), counters (CTU/CTD), coils (OUT/SET/RST/NEG), comparators, and math.
 */
export function executeScanCycle(
  project: PLCProject,
  current: SimulationState,
  deltaMs = 100
): SimulationState {
  const adapter = getManufacturerAdapter(project.manufacturer);
  const bits: Record<string, boolean> = { ...current.bits };
  const prevBits: Record<string, boolean> = { ...current.prevBits };
  const registers: Record<string, number> = { ...current.registers };
  const timers = JSON.parse(JSON.stringify(current.timers)) as SimulationState['timers'];
  const counters = JSON.parse(JSON.stringify(current.counters)) as SimulationState['counters'];
  const energizedElements: Record<string, boolean> = {};
  const energizedRungs: Record<string, boolean> = {};
  const energizedBranches: Record<string, boolean> = {};
  const trace = [...current.trace];
  const nextScan = current.scanCount + 1;
  const nextElapsedMs = (current.elapsedMs ?? 0) + deltaMs;

  // Mitsubishi FX5U special relay semantics:
  // SM400: Always ON | SM401: Always OFF | SM402: Initial scan pulse (1 scan ONLY) | SM403: After initial scan | SM412: 1s clock
  if (project.manufacturer === 'mitsubishi') {
    bits['SM400'] = true;
    bits['SM401'] = false;
    bits['SM402'] = nextScan === 1;
    bits['SM403'] = nextScan > 1;
    bits['SM412'] = Math.floor(nextElapsedMs / 500) % 2 === 1;
  }

  const readBit = (address: string): boolean => {
    const addr = address.trim().toUpperCase();
    if (addr in timers) return timers[addr].done;
    if (addr in counters) return counters[addr].done;
    return Boolean(bits[addr]);
  };

  const readPrevBit = (address: string): boolean => {
    const addr = address.trim().toUpperCase();
    return Boolean(prevBits[addr]);
  };

  const readNumeric = (token: string): number => {
    const clean = token.trim().toUpperCase();
    if (clean in registers) return registers[clean];
    if (clean in timers) return Math.floor(timers[clean].elapsedMs / adapter.timerTimebaseMs);
    if (clean in counters) return counters[clean].current;
    const parsed = adapter.parsePresetNumeric(clean);
    return parsed ?? 0;
  };

  const evaluateElement = (el: LadderElement, powerIn: boolean): boolean => {
    if (!powerIn) {
      energizedElements[el.id] = false;
      return false;
    }

    if (el.kind === 'contact') {
      const val = readBit(el.address);
      const prev = readPrevBit(el.address);
      let conducts = false;
      if (el.contactType === 'NO') conducts = val;
      else if (el.contactType === 'NC') conducts = !val;
      else if (el.contactType === 'POS_EDGE') conducts = val && !prev;
      else if (el.contactType === 'NEG_EDGE') conducts = !val && prev;

      energizedElements[el.id] = conducts;
      return conducts;
    }

    if (el.kind === 'instruction') {
      if (el.op === 'CMP_EQ' || el.op === 'CMP_GT' || el.op === 'CMP_LT') {
        const a = readNumeric(el.params.presetOrSrcA);
        const b = readNumeric(el.params.srcB ?? '0');
        const conducts =
          el.op === 'CMP_EQ' ? a === b : el.op === 'CMP_GT' ? a > b : a < b;
        energizedElements[el.id] = conducts;
        return conducts;
      }
    }

    energizedElements[el.id] = powerIn;
    return powerIn;
  };

  const evaluateSeries = (nodes: LadderSeriesNode[], powerIn: boolean): boolean => {
    let flow = powerIn;
    for (const node of nodes) {
      if (node.nodeType === 'element') {
        flow = evaluateElement(node.element, flow);
      } else {
        let anyBranchConducts = false;
        node.branches.forEach((branch, idx) => {
          const branchFlow = evaluateSeries(branch, flow);
          energizedBranches[`${node.id}:${idx}`] = branchFlow;
          if (branchFlow) anyBranchConducts = true;
        });
        flow = anyBranchConducts;
      }
    }
    return flow;
  };

  const logEvent = (event: string) => {
    trace.unshift({
      scan: nextScan,
      event,
      timestamp: new Date().toLocaleTimeString(),
    });
    if (trace.length > 60) trace.pop();
  };

  const rungs = getActiveNetworkRungs(project);
  for (const rung of rungs) {
    const rungPower = evaluateSeries(rung.inputNodes, true);
    energizedRungs[rung.id] = rungPower;

    for (const out of rung.outputs) {
      const addr = out.address.trim().toUpperCase();
      if (out.kind === 'coil') {
        const prevVal = Boolean(bits[addr]);
        if (out.coilType === 'OUT') {
          bits[addr] = rungPower;
          energizedElements[out.id] = rungPower;
        } else if (out.coilType === 'NEG') {
          bits[addr] = !rungPower;
          energizedElements[out.id] = !rungPower;
        } else if (out.coilType === 'SET') {
          if (rungPower) bits[addr] = true;
          energizedElements[out.id] = rungPower;
        } else if (out.coilType === 'RST') {
          if (rungPower) {
            bits[addr] = false;
            if (addr in timers) {
              timers[addr].elapsedMs = 0;
              timers[addr].done = false;
              timers[addr].timing = false;
            }
            if (addr in counters) {
              counters[addr].current = 0;
              counters[addr].done = false;
              logEvent(`Counter ${addr} reset to 0.`);
            }
          }
          energizedElements[out.id] = rungPower;
        }

        if (prevVal !== Boolean(bits[addr])) {
          logEvent(`${addr}${out.symbol ? ` (${out.symbol})` : ''} -> ${bits[addr] ? 'ON' : 'OFF'}`);
        }
      } else if (out.kind === 'instruction') {
        if (out.op === 'TON') {
          const rawPreset = adapter.parsePresetNumeric(out.params.presetOrSrcA) ?? 10;
          const timebase = out.params.timebaseMs ?? adapter.timerTimebaseMs;
          const presetMs =
            out.params.presetOrSrcA.trim().toUpperCase().startsWith('T#')
              ? rawPreset
              : rawPreset * timebase;
          const tState = timers[addr] ?? {
            elapsedMs: 0,
            presetMs,
            done: false,
            timing: false,
          };
          tState.presetMs = presetMs;
          if (rungPower) {
            tState.timing = true;
            tState.elapsedMs = Math.min(presetMs, tState.elapsedMs + deltaMs);
            const wasDone = tState.done;
            tState.done = tState.elapsedMs >= presetMs;
            if (!wasDone && tState.done) {
              logEvent(`Timer ${addr} DONE (${(presetMs / 1000).toFixed(1)}s elapsed).`);
            }
          } else {
            tState.elapsedMs = 0;
            tState.done = false;
            tState.timing = false;
          }
          timers[addr] = tState;
          bits[addr] = tState.done;
          energizedElements[out.id] = rungPower;
        } else if (out.op === 'TOF') {
          const rawPreset = adapter.parsePresetNumeric(out.params.presetOrSrcA) ?? 10;
          const timebase = out.params.timebaseMs ?? adapter.timerTimebaseMs;
          const presetMs =
            out.params.presetOrSrcA.trim().toUpperCase().startsWith('T#')
              ? rawPreset
              : rawPreset * timebase;
          const tState = timers[addr] ?? {
            elapsedMs: 0,
            presetMs,
            done: false,
            timing: false,
          };
          tState.presetMs = presetMs;
          if (rungPower) {
            tState.done = true;
            tState.elapsedMs = 0;
            tState.timing = false;
          } else if (tState.done) {
            tState.timing = true;
            tState.elapsedMs = Math.min(presetMs, tState.elapsedMs + deltaMs);
            if (tState.elapsedMs >= presetMs) {
              tState.done = false;
              tState.timing = false;
              logEvent(`Off-Delay Timer ${addr} expired.`);
            }
          }
          timers[addr] = tState;
          bits[addr] = tState.done;
          energizedElements[out.id] = tState.done;
        } else if (out.op === 'CTU' || out.op === 'CTD') {
          const preset = adapter.parsePresetNumeric(out.params.presetOrSrcA) ?? 10;
          const cState = counters[addr] ?? {
            current: 0,
            preset,
            done: false,
            lastInput: false,
          };
          cState.preset = preset;
          if (rungPower && !cState.lastInput) {
            cState.current =
              out.op === 'CTU'
                ? cState.current + 1
                : Math.max(0, cState.current - 1);
            cState.done = out.op === 'CTU' ? cState.current >= preset : cState.current === 0;
            logEvent(`Counter ${addr} = ${cState.current} / ${preset}`);
          }
          cState.lastInput = rungPower;
          counters[addr] = cState;
          bits[addr] = cState.done;
          energizedElements[out.id] = rungPower;
        } else if (out.op === 'MOV' && rungPower) {
          registers[addr] = readNumeric(out.params.presetOrSrcA);
          energizedElements[out.id] = true;
        } else if (out.op === 'ADD' && rungPower) {
          registers[addr] =
            readNumeric(out.params.presetOrSrcA) + readNumeric(out.params.srcB ?? '0');
          energizedElements[out.id] = true;
        } else if (out.op === 'SUB' && rungPower) {
          registers[addr] =
            readNumeric(out.params.presetOrSrcA) - readNumeric(out.params.srcB ?? '0');
          energizedElements[out.id] = true;
        } else if (out.op === 'MUL' && rungPower) {
          registers[addr] =
            readNumeric(out.params.presetOrSrcA) * readNumeric(out.params.srcB ?? '1');
          energizedElements[out.id] = true;
        } else if (out.op === 'DIV' && rungPower) {
          const numerator = readNumeric(out.params.presetOrSrcA);
          const denominator = readNumeric(out.params.srcB ?? '1');
          if (denominator === 0) {
            logEvent(`DIV by zero prevented on ${addr} (Rung ${rung.number}).`);
          } else {
            registers[addr] = Math.trunc(numerator / denominator);
          }
          energizedElements[out.id] = denominator !== 0;
        } else {
          energizedElements[out.id] = rungPower;
        }
      }
    }
  }

  // Snapshot current bits as prevBits for next scan edge detection
  const nextPrevBits: Record<string, boolean> = { ...current.bits };
  for (const [k, v] of Object.entries(bits)) {
    // Preserve edge transitions cleanly: next scan's prevBits = end-of-this-scan bits
    nextPrevBits[k] = v;
  }

  return {
    ...current,
    scanCount: nextScan,
    scanTimeMs: deltaMs,
    elapsedMs: nextElapsedMs,
    bits,
    prevBits: nextPrevBits,
    registers,
    timers,
    counters,
    energizedElements,
    energizedRungs,
    energizedBranches,
    trace,
  };
}
