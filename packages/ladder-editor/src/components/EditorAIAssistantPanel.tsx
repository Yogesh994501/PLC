import React, { useState } from 'react';
import { SpecularButton } from '../../../../src/components/ui/MicroButtons.tsx';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Loader2,
  RefreshCw,
  Send,
  Sparkles,
  Undo2,
  X,
} from 'lucide-react';
import type {
  LadderRung,
  PLCProject,
  UniversalLadderElement,
} from '../../../shared-types/src/index.ts';
import type {
  AIEditProposalResponse,
  RungExplanationResponse,
} from '../../../../services/api/app/ai/schemas/index.ts';

const QUICK_COMMANDS: Array<{ id: string; label: string; command: string; mode: 'edit' | 'explain' }> = [
  {
    id: 'add-no-contact',
    label: 'Add NO contact before output coil',
    command: 'Add a normally open interlock contact before the output coil on the selected rung.',
    mode: 'edit',
  },
  {
    id: 'add-5s-timer',
    label: 'Add 5-second delay timer',
    command: 'Add a 5-second on-delay timer (K50 on 100ms timebase for FX5U) for the selected logic.',
    mode: 'edit',
  },
  {
    id: 'add-holding-branch',
    label: 'Create parallel holding branch',
    command: 'Create a parallel holding (seal-in) branch on the selected rung.',
    mode: 'edit',
  },
  {
    id: 'change-motor-addr',
    label: 'Change motor output address',
    command: 'Change the main motor output coil address to the next available output address.',
    mode: 'edit',
  },
  {
    id: 'explain-rung',
    label: 'Explain selected rung',
    command: 'Explain the selected rung.',
    mode: 'explain',
  },
  {
    id: 'find-errors',
    label: 'Find possible logic errors',
    command: 'Review the selected rung and explain any possible logic errors, coil conflicts, or safety issues.',
    mode: 'explain',
  },
  {
    id: 'add-running-lamp',
    label: 'Add running indicator lamp',
    command: 'Append a rung that drives a running indicator output lamp when the main output is ON.',
    mode: 'edit',
  },
  {
    id: 'second-mode',
    label: 'Generate second operating mode',
    command: 'Append a second operating mode rung (e.g., Manual/Auto mode selector relay) consistent with existing I/O.',
    mode: 'edit',
  },
];

export interface EditorAIAssistantPanelProps {
  project: PLCProject;
  selectedRung: LadderRung | null;
  selectedElement: UniversalLadderElement | null;
  canUndo: boolean;
  onAcceptProposal: (nextProject: PLCProject, summary: string, warnings?: string[]) => void;
  onUndo: () => void;
  onClose: () => void;
}

/**
 * Collapsible Phase 6 AI Assistant embedded inside the Phase 4 Ladder Editor.
 * Approval-first design: NEVER mutates the active PLC project without explicit user acceptance.
 * Accepted proposals push onto Phase 4's undo stack so Undo cleanly reverts any AI edit.
 */
export const EditorAIAssistantPanel: React.FC<EditorAIAssistantPanelProps> = ({
  project,
  selectedRung,
  selectedElement,
  canUndo,
  onAcceptProposal,
  onUndo,
  onClose,
}) => {
  const [command, setCommand] = useState('');
  const [loading, setLoading] = useState(false);
  const [lastCommand, setLastCommand] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [explanation, setExplanation] = useState<RungExplanationResponse | null>(null);
  const [proposal, setProposal] = useState<AIEditProposalResponse | null>(null);

  const runExplainRung = async () => {
    const targetRung = selectedRung ?? project.programs[0]?.networks[0]?.rungs[0] ?? null;
    if (!targetRung) {
      setError('Select a rung first to explain its logic.');
      return;
    }
    setError(null);
    setProposal(null);
    setLoading(true);
    try {
      const res = await fetch('/api/v1/ai/explain-rung', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          project,
          rungId: targetRung.id,
        }),
      });
      const data = (await res.json()) as RungExplanationResponse & { error?: string };
      if (!res.ok || !data.summary) {
        throw new Error(data.error || 'Unable to explain selected rung.');
      }
      setExplanation(data);
    } catch (err) {
      const e = err as Error;
      setError(e.message || 'Rung explanation request failed.');
    } finally {
      setLoading(false);
    }
  };

  const runSuggestEdit = async (instructionText: string) => {
    const trimmed = instructionText.trim();
    if (!trimmed) return;
    setError(null);
    setExplanation(null);
    setLastCommand(trimmed);
    setLoading(true);

    try {
      const res = await fetch('/api/v1/ai/suggest-edit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          project,
          command: trimmed,
          selectedRungId: selectedRung?.id ?? null,
          selectedElementId: selectedElement?.id ?? null,
        }),
      });
      const data = (await res.json()) as AIEditProposalResponse & { error?: string };
      if (!res.ok || !data.previewProject) {
        throw new Error(data.error || 'AI edit suggestion failed.');
      }
      setProposal(data);
    } catch (err) {
      const e = err as Error;
      setError(e.message || 'Unable to generate edit proposal.');
    } finally {
      setLoading(false);
    }
  };

  const handleAccept = () => {
    if (!proposal || !proposal.canApply) return;
    onAcceptProposal(proposal.previewProject, proposal.summary, proposal.safetyWarnings);
    setProposal(null);
    setCommand('');
  };

  return (
    <aside
      data-testid="editor-ai-assistant-panel"
      aria-label="Ladder Editor AI Assistant"
      className="flex w-[360px] shrink-0 flex-col border-l border-white/[0.08] bg-[#141B26] text-xs text-[#E6ECF5]"
    >
      {/* Header */}
      <div className="flex h-10 shrink-0 items-center justify-between border-b border-white/[0.08] bg-[#0B0F17] px-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
        <div className="flex items-center gap-1.5 font-semibold text-white">
          <Sparkles className="h-3.5 w-3.5 text-blue-400" />
          Editor AI Assistant
        </div>
        <div className="flex items-center gap-1">
          {canUndo && (
            <button
              type="button"
              onClick={onUndo}
              title="Undo Last Accepted Edit (Ctrl+Z)"
              className="inline-flex items-center gap-1 rounded border border-[#2F3947] bg-[#212835] px-2 py-0.5 text-[10.5px] text-[#D7DEE8] hover:border-blue-500"
            >
              <Undo2 className="h-3 w-3" />
              Undo
            </button>
          )}
          <button
            type="button"
            aria-label="Close AI Assistant"
            onClick={onClose}
            className="rounded p-1 text-[#9AA6B8] hover:bg-[#252D3B] hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Active Context Banner */}
      <div className="border-b border-white/[0.08] bg-[#10151F] px-3 py-2 text-[11px] space-y-1">
        <div className="flex items-center justify-between">
          <span className="text-[#8F9BAE]">Target PLC</span>
          <span className="font-mono text-blue-300">
            {project.manufacturer.toUpperCase()} · {project.plcModel}
          </span>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-[#8F9BAE]">Active Context</span>
          <span className="font-mono text-[#E6ECF5]">
            {selectedRung ? `Rung ${selectedRung.rungNumber}` : 'Project Level'}
            {selectedElement ? ` · ${selectedElement.device.address}` : ''}
          </span>
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto bg-[#141B26] p-3 space-y-3">
        {/* Quick Engineering Actions */}
        <div>
          <div className="text-[10.5px] font-bold uppercase tracking-wider text-[#9AA6B8] mb-1.5">
            Context-Aware Commands
          </div>
          <div className="grid grid-cols-1 gap-1.5">
            {QUICK_COMMANDS.map((item) => (
              <button
                key={item.id}
                type="button"
                disabled={loading}
                onClick={() => {
                  if (item.mode === 'explain') {
                    void runExplainRung();
                  } else {
                    setCommand(item.command);
                    void runSuggestEdit(item.command);
                  }
                }}
                className="rounded-md border border-white/[0.09] bg-[#10151F] px-2.5 py-1.5 text-left text-[11px] text-[#D7DEE8] transition-colors hover:border-blue-400/50 hover:bg-[#192231] hover:text-white disabled:opacity-40"
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        {/* Custom Natural Language Edit Form */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void runSuggestEdit(command);
          }}
          className="space-y-2 border-t border-white/[0.08] pt-3"
        >
          <label
            htmlFor="editor-ai-command-input"
            className="block text-[10.5px] font-bold uppercase tracking-wider text-[#9AA6B8]"
          >
            Propose Structured Edit
          </label>
          <textarea
            id="editor-ai-command-input"
            data-testid="editor-ai-command-input"
            rows={3}
            value={command}
            onChange={(e) => setCommand(e.target.value)}
            placeholder="e.g., Add NO contact X4 (PRESSURE_OK) before output coil Y0, or add a 5s delay timer..."
            className="w-full rounded-md border border-white/[0.1] bg-[#0B0F17] p-2 text-xs text-white focus:border-blue-500 focus:outline-none"
          />
          <div className="flex items-center justify-between gap-2">
            <SpecularButton
              variant="surface"
              size="xs"
              disabled={loading}
              onClick={() => void runExplainRung()}
              className="font-medium"
            >
              Explain Rung
            </SpecularButton>
            <SpecularButton
              type="submit"
              variant="primary"
              size="xs"
              data-testid="editor-ai-propose-btn"
              disabled={loading || !command.trim()}
              className="font-semibold"
            >
              {loading ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Working...
                </>
              ) : (
                <>
                  <Send className="h-3 w-3" />
                  Propose Edit
                </>
              )}
            </SpecularButton>
          </div>
        </form>

        {error && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded border border-red-800/60 bg-red-950/40 p-2.5 text-[11px] text-red-200"
          >
            <AlertTriangle className="h-3.5 w-3.5 text-red-400 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {/* Rung Explanation Output */}
        {explanation && (
          <div
            data-testid="editor-ai-explanation-card"
            className="rounded border border-blue-700/50 bg-[#131924] p-3 space-y-2.5"
          >
            <div className="flex items-center justify-between">
              <span className="font-bold text-blue-300">
                Rung {explanation.rungNumber} Explanation
              </span>
              <button
                type="button"
                onClick={() => setExplanation(null)}
                className="text-[10.5px] text-[#8F9BAE] hover:text-white"
              >
                Clear
              </button>
            </div>
            <p className="text-[#E6EAF0] leading-relaxed">{explanation.summary}</p>
            {explanation.stepByStepLogic.length > 0 && (
              <div>
                <div className="text-[10.5px] font-bold uppercase text-[#9AA6B8]">
                  Scan Execution Flow
                </div>
                <ol className="mt-1 list-decimal pl-4 space-y-0.5 text-[#D7DEE8]">
                  {explanation.stepByStepLogic.map((s, i) => (
                    <li key={i}>{s}</li>
                  ))}
                </ol>
              </div>
            )}
            {explanation.potentialIssues.length > 0 && (
              <div>
                <div className="text-[10.5px] font-bold uppercase text-amber-300">
                  Potential Logic Issues
                </div>
                <ul className="mt-1 list-disc pl-4 space-y-0.5 text-amber-200">
                  {explanation.potentialIssues.map((p, i) => (
                    <li key={i}>{p}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}

        {/* Approval-First Edit Proposal Preview */}
        {proposal && (
          <div
            data-testid="editor-ai-proposal-card"
            className="rounded border border-blue-600/60 bg-[#131924] p-3 space-y-2.5"
          >
            <div className="flex items-center justify-between">
              <span className="font-bold text-white">Proposed Edit Preview</span>
              <span
                className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                  proposal.canApply
                    ? 'border border-emerald-600/60 bg-emerald-950/50 text-emerald-300'
                    : 'border border-red-600/60 bg-red-950/50 text-red-300'
                }`}
              >
                {proposal.canApply ? 'VALIDATED' : 'BLOCKED'}
              </span>
            </div>

            <p className="text-[#E2E8F0]">{proposal.summary}</p>

            {proposal.changeDescriptions.length > 0 && (
              <div>
                <div className="text-[10.5px] font-bold uppercase text-[#9AA6B8]">
                  Structured Changes ({proposal.operations.length})
                </div>
                <ul className="mt-1 list-disc pl-4 space-y-0.5 text-[#D7DEE8]">
                  {proposal.changeDescriptions.map((c, i) => (
                    <li key={i}>{c}</li>
                  ))}
                </ul>
              </div>
            )}

            {proposal.blockingReasons.length > 0 && (
              <div className="rounded border border-red-700/60 bg-red-950/40 p-2 text-[11px] text-red-200">
                {proposal.blockingReasons.join(' ')}
              </div>
            )}

            {proposal.canApply && (
              <div className="flex items-center gap-1.5 text-[11px] text-emerald-300">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                <span>
                  Structural &amp; {project.manufacturer === 'mitsubishi' ? 'FX5U ' : ''}validation passed. Click Accept to apply (reversible via Undo).
                </span>
              </div>
            )}

            <div className="flex items-center gap-1.5 pt-1">
              <button
                type="button"
                data-testid="editor-ai-accept-btn"
                disabled={!proposal.canApply}
                onClick={handleAccept}
                className="flex-1 inline-flex items-center justify-center gap-1 rounded bg-blue-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-blue-700 disabled:opacity-40"
              >
                <Check className="h-3.5 w-3.5" />
                Accept
              </button>
              <button
                type="button"
                data-testid="editor-ai-reject-btn"
                onClick={() => setProposal(null)}
                className="rounded border border-[#364152] bg-[#1F2632] px-2.5 py-1.5 text-[11px] font-medium text-[#D7DEE8] hover:border-red-500 hover:text-red-200"
              >
                Reject
              </button>
              <button
                type="button"
                disabled={loading || !lastCommand}
                onClick={() => lastCommand && void runSuggestEdit(lastCommand)}
                title="Regenerate Proposal"
                className="rounded border border-[#364152] bg-[#1F2632] p-1.5 text-[#D7DEE8] hover:border-blue-500 disabled:opacity-40"
              >
                <RefreshCw className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="border-t border-[#262E3A] bg-[#12161D] px-3 py-2 text-[10.5px] text-[#8F9BAE]">
        AI edits are never applied automatically. Review every change and verify with vendor tools before commissioning.
      </div>
    </aside>
  );
};
