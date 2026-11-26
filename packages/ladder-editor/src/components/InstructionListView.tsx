import React, { useMemo, useState } from 'react';
import { Check, Code2, Copy, CornerDownRight, AlertTriangle } from 'lucide-react';
import type { LadderNetwork, PLCProject } from '../../../shared-types/src/index.ts';
import {
  compileProjectToMitsubishiIR,
  formatMitsubishiInstructionList,
  getSpecialRelayDefinition,
} from '../../../../manufacturers/mitsubishi/index.ts';

export interface InstructionListViewProps {
  project: PLCProject;
  network: LadderNetwork;
  selectedRungId: string | null;
  selectedElementId: string | null;
  onFocusRungInLadder: (rungId: string, elementId?: string) => void;
}

/**
 * Mitsubishi FX5U Instruction List (IL) View (Phase 5).
 * Always compiled live from the structured PLCProject document (single source of truth).
 */
export const InstructionListView: React.FC<InstructionListViewProps> = ({
  project,
  network,
  selectedRungId,
  selectedElementId,
  onFocusRungInLadder,
}) => {
  const [copied, setCopied] = useState(false);

  const ir = useMemo(
    () => compileProjectToMitsubishiIR(project, network),
    [project, network]
  );

  const formattedText = useMemo(() => formatMitsubishiInstructionList(ir), [ir]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(formattedText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard blocked in restricted sandbox
    }
  };

  return (
    <div
      data-testid="mitsubishi-il-view"
      className="flex min-w-0 flex-1 flex-col overflow-hidden bg-[#12161E] text-[#E6EAF0]"
    >
      {/* Top Educational Safety Disclaimer */}
      {project.projectSettings.educationalSafetyBanner && (
        <div className="flex items-center gap-2 border-b border-amber-500/30 bg-[#1B1F27] px-4 py-1.5 text-[11px] text-amber-200">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400" />
          <span>{project.projectSettings.educationalSafetyBanner}</span>
        </div>
      )}

      {/* IL Header Strip */}
      <div className="flex items-center justify-between gap-3 border-b border-[#262D38] bg-[#161B24] px-4 py-2 text-xs">
        <div className="flex items-center gap-3 min-w-0">
          <span className="inline-flex items-center gap-1.5 font-semibold text-white whitespace-nowrap">
            <Code2 className="h-3.5 w-3.5 text-blue-400" />
            Mitsubishi FX5U Instruction List (IL)
          </span>
          <span className="text-[#8F9BAE] truncate text-[11px]">
            {ir.cpuModel} · {ir.programName} / {ir.networkName} · {ir.totalSteps} est. steps · Synced live with Ladder Model
          </span>
        </div>

        <button
          type="button"
          onClick={() => void handleCopy()}
          className="inline-flex items-center gap-1.5 rounded border border-[#2E3744] bg-[#212733] px-2.5 py-1 text-[11px] font-medium text-[#E2E8F0] hover:border-blue-500 whitespace-nowrap shrink-0"
        >
          {copied ? (
            <>
              <Check className="h-3.5 w-3.5 text-emerald-400" />
              Copied IL
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5 text-blue-400" />
              Copy IL
            </>
          )}
        </button>
      </div>

      {/* Compiler Warnings if any */}
      {ir.warnings.length > 0 && (
        <div className="border-b border-amber-600/40 bg-amber-950/35 px-4 py-1.5 text-[11px] text-amber-200 space-y-0.5">
          {ir.warnings.map((w, idx) => (
            <div key={idx}>{w}</div>
          ))}
        </div>
      )}

      {/* Structured Instruction Table */}
      <div className="flex-1 overflow-auto">
        <table className="w-full border-collapse text-left text-xs">
          <thead className="sticky top-0 z-10 border-b border-[#2A313C] bg-[#171C26] text-[11px] font-semibold text-[#9AA6B8]">
            <tr>
              <th className="w-20 px-4 py-2 font-mono">Step</th>
              <th className="w-36 px-3 py-2 font-mono">Instruction</th>
              <th className="w-48 px-3 py-2 font-mono">Operand</th>
              <th className="w-24 px-3 py-2">Source Rung</th>
              <th className="px-3 py-2">Description</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#1F2530]">
            {ir.steps.map((step, idx) => {
              const isSelected =
                (selectedElementId && step.sourceElementId === selectedElementId) ||
                (!selectedElementId && selectedRungId === step.sourceRungId);
              const isRungStart =
                idx === 0 || ir.steps[idx - 1].sourceRungId !== step.sourceRungId;
              const isEnd = step.sourceRungId === 'end';
              const hasSm402 = step.operands.some((op) => op === 'SM402');
              const smDef = hasSm402 ? getSpecialRelayDefinition('SM402') : undefined;

              return (
                <tr
                  key={`${step.stepNumber}-${idx}`}
                  onClick={() => {
                    if (!isEnd) {
                      onFocusRungInLadder(step.sourceRungId, step.sourceElementId);
                    }
                  }}
                  className={`transition-colors ${
                    isRungStart && idx > 0 ? 'border-t border-[#2E3744]' : ''
                  } ${
                    isSelected
                      ? 'bg-blue-950/45'
                      : step.unsupported
                        ? 'bg-red-950/30 hover:bg-red-950/45'
                        : 'hover:bg-[#1B2230]'
                  } ${isEnd ? '' : 'cursor-pointer'}`}
                >
                  <td className="px-4 py-1.5 font-mono text-[11px] text-[#8F9BAE] tabular-nums">
                    {step.stepNumber}
                  </td>
                  <td
                    className={`px-3 py-1.5 font-mono text-[11.5px] font-bold ${
                      step.unsupported
                        ? 'text-red-300'
                        : isEnd
                          ? 'text-emerald-300'
                          : ['OUT', 'SET', 'RST'].includes(step.instruction)
                            ? 'text-amber-300'
                            : ['MOV', 'DMOV', 'FMOV', 'BMOV', 'XCH', 'ADD', 'SUB', 'MUL', 'DIV', 'INC', 'DEC', 'SFTL', 'SFTR'].includes(
                                  step.instruction
                                )
                              ? 'text-sky-300'
                              : 'text-blue-300'
                    }`}
                  >
                    {step.instruction}
                  </td>
                  <td className="px-3 py-1.5 font-mono text-[11.5px] text-white">
                    {step.operandText || <span className="text-[#5C677A]">—</span>}
                    {smDef && (
                      <span
                        title={smDef.behaviorSummary}
                        className="ml-2 text-[10px] font-sans text-amber-300"
                      >
                        (1-scan init)
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-1.5 font-mono text-[11px] text-[#9AA6B8] tabular-nums">
                    {isEnd ? (
                      'END'
                    ) : (
                      <span className="inline-flex items-center gap-1 text-blue-300">
                        <CornerDownRight className="h-3 w-3 opacity-70" />
                        R{step.sourceRungNumber}
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-1.5 text-[11.5px] text-[#C8D1DE]">
                    <div>{step.description}</div>
                    {step.comment && (
                      <div className="text-[10.5px] text-[#8F9BAE]">{step.comment}</div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};
