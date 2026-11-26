import React, { useEffect, useMemo, useRef, useState } from 'react';
import { SegmentedPillGroup, SpecularButton, SquishSwitch } from './ui/MicroButtons';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  Cpu,
  Download,
  FileCode2,
  FileSpreadsheet,
  FileText,
  History,
  Layers,
  Loader2,
  Pause,
  Play,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  StepForward,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import type {
  DeviceFamily,
  ManufacturerIdentifier,
  PLCProject as UniversalPLCProject,
  UniversalDataType,
} from '../../packages/shared-types/src/index';
import { validateUniversalProject } from '../../packages/ladder-core/src/index';
import { manufacturerRegistry } from '../../manufacturers/core/index';
import {
  buildGXWorks3CompatibilityReport,
  compileProjectToMitsubishiIR,
  formatMitsubishiInstructionList,
  validateFX5UProject,
  type FX5UCpuModel,
} from '../../manufacturers/mitsubishi/index';
import {
  PLCSimulatorEngine,
  SIMULATION_SAFETY_NOTICE,
  type SimulatorSnapshot,
} from '../../packages/plc-simulator/src/index';
import {
  exportProjectFile,
  resolveDefaultTargetSelection,
  type ProjectFormatId,
} from '../../packages/plc-import-export/src/index';
import { LadderRenderer } from '../../packages/ladder-renderer/src/index';
import type { LadderRenderThemeName } from '../../packages/ladder-renderer/src/types';
import type {
  AIProviderId,
  ClarificationQuestion,
  ExtractedIOItem,
  GenerationPreviewResponse,
  ProviderDescriptor,
  RequirementAnalysis,
} from '../../services/api/app/ai/schemas/index';
import {
  MANDATORY_AI_SAFETY_DISCLAIMER,
  MANDATORY_GX3_HONESTY_NOTICE,
  validateIOAssignments,
} from '../../services/api/app/ai/safety/index';
import { UnifiedExportModal, printHtmlSafely, triggerDownload } from './UnifiedExportModal';
import { VoiceRequirementInput } from './VoiceRequirementInput';

const HISTORY_STORAGE_KEY = 'plc_genius_ai_gen_history_v1';

interface GenerationHistoryItem {
  id: string;
  generatedAt: string;
  projectName: string;
  manufacturer: ManufacturerIdentifier;
  plcModel: string;
  rungCount: number;
  providerUsed: AIProviderId;
  preview: GenerationPreviewResponse;
}

const EXAMPLE_REQUIREMENTS = [
  {
    id: 'water-tank',
    label: 'Water Tank Filling',
    projectName: 'Automatic_Water_Tank_Filling',
    text: 'Create an automatic water tank filling system. When the water level becomes low, start the pump. Stop the pump when the tank becomes full. Include manual start and stop controls.',
  },
  {
    id: 'conveyor-counter',
    label: 'Conveyor Batch Counter',
    projectName: 'Conveyor_Batch_Counter_FX5U',
    text: 'Build a conveyor control system with Start and Stop pushbuttons, a photo-eye sensor counting bottles up to 10, a 5-second delay timer before stopping the conveyor once the batch is complete, and a batch reset button.',
  },
  {
    id: 'motor-fan',
    label: 'Motor + Delayed Cooling Fan',
    projectName: 'Motor_Cooling_Fan_Sequence',
    text: 'Start a main drive motor with Start and Stop pushbuttons and thermal overload interlock. Run a cooling fan whenever the motor runs, and keep the cooling fan running for 5 seconds after the motor stops.',
  },
];

const AI_MANUFACTURER_LIST: Array<{ id: ManufacturerIdentifier; label: string }> = [
  { id: 'mitsubishi', label: 'Mitsubishi Electric (MELSEC iQ-F / FX5U)' },
  { id: 'siemens', label: 'Siemens (SIMATIC S7-1200 / S7-1500)' },
  { id: 'rockwell', label: 'Rockwell Automation (CompactLogix / ControlLogix)' },
  { id: 'omron', label: 'Omron (Sysmac NX / NJ)' },
  { id: 'schneider', label: 'Schneider Electric (Modicon M241 / M251)' },
  { id: 'universal', label: 'Universal IEC 61131-3' },
];

function getPlcModelsForManufacturer(mfg: ManufacturerIdentifier): string[] {
  const adapter = manufacturerRegistry.getAdapter(mfg);
  if (adapter && adapter.families.length > 0) {
    const models = adapter.families.flatMap((f) => f.models.map((m) => m.id));
    if (models.length > 0) return models;
  }
  return ['Generic IEC 61131-3 PLC'];
}

function defaultFamilyForIOType(ioType: ExtractedIOItem['ioType']): {
  deviceFamily: DeviceFamily;
  dataType: UniversalDataType;
  defaultAddr: (mfg: ManufacturerIdentifier, idx: number) => string;
} {
  switch (ioType) {
    case 'OUTPUT':
      return {
        deviceFamily: 'OUTPUT',
        dataType: 'BOOL',
        defaultAddr: (m, i) => {
          if (m === 'mitsubishi') return `Y${i.toString(8)}`;
          if (m === 'siemens' || m === 'schneider') return `%Q0.${i % 8}`;
          if (m === 'omron') return `100.${String(i % 16).padStart(2, '0')}`;
          if (m === 'rockwell') return `Out_${i}`;
          return `Q_${i}`;
        },
      };
    case 'INTERNAL_RELAY':
      return {
        deviceFamily: 'INTERNAL_RELAY',
        dataType: 'BOOL',
        defaultAddr: (m, i) => {
          if (m === 'mitsubishi') return `M${i}`;
          if (m === 'siemens') return `%M0.${i % 8}`;
          if (m === 'schneider') return `%M${i}`;
          if (m === 'omron') return `W0.${String(i % 16).padStart(2, '0')}`;
          return `M_${i}`;
        },
      };
    case 'TIMER':
      return {
        deviceFamily: 'TIMER',
        dataType: 'TIME',
        defaultAddr: (m, i) => {
          if (m === 'mitsubishi') return `T${i}`;
          if (m === 'schneider') return `%TM${i}`;
          if (m === 'omron') return `T${String(i).padStart(4, '0')}`;
          return `TON_${i}`;
        },
      };
    case 'COUNTER':
      return {
        deviceFamily: 'COUNTER',
        dataType: 'INT',
        defaultAddr: (m, i) => {
          if (m === 'mitsubishi') return `C${i}`;
          if (m === 'schneider') return `%C${i}`;
          if (m === 'omron') return `C${String(i).padStart(4, '0')}`;
          return `CTU_${i}`;
        },
      };
    case 'DATA_REGISTER':
      return {
        deviceFamily: 'DATA_REGISTER',
        dataType: 'INT',
        defaultAddr: (m, i) => {
          if (m === 'mitsubishi' || m === 'omron') return `D${i}`;
          if (m === 'siemens' || m === 'schneider') return `%MW${i}`;
          return `D_${i}`;
        },
      };
    case 'INPUT':
    default:
      return {
        deviceFamily: 'INPUT',
        dataType: 'BOOL',
        defaultAddr: (m, i) => {
          if (m === 'mitsubishi') return `X${i.toString(8)}`;
          if (m === 'siemens' || m === 'schneider') return `%I0.${i % 8}`;
          if (m === 'omron') return `0.${String(i % 16).padStart(2, '0')}`;
          if (m === 'rockwell') return `In_${i}`;
          return `I_${i}`;
        },
      };
  }
}

function loadHistory(): GenerationHistoryItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as GenerationHistoryItem[];
    return Array.isArray(parsed) ? parsed.slice(0, 8) : [];
  } catch {
    return [];
  }
}

function saveHistory(items: GenerationHistoryItem[]) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(items.slice(0, 8)));
  } catch {
    // ignore storage quota errors
  }
}

export interface AIGeneratorPageProps {
  onImportIntoEditor: (project: UniversalPLCProject) => void;
}

/**
 * Phase 6 Dedicated AI-Powered PLC Ladder Generation Workspace.
 * Industrial 3-column layout:
 * - LEFT: Project details, Manufacturer, PLC Model, AI Provider, Generation History
 * - CENTER: Natural Language & Voice Input, Structured Requirement Analysis, Interactive Clarifications
 * - RIGHT: Interactive I/O Mapping Table with real-time validation & explicit confirmation gate
 * - AFTER GENERATION: Full-width Generation Preview with actual Phase 3 SVG renderer & Mitsubishi IL view
 */
export const AIGeneratorPage: React.FC<AIGeneratorPageProps> = ({ onImportIntoEditor }) => {
  // Left Panel Config
  const [projectName, setProjectName] = useState(EXAMPLE_REQUIREMENTS[0].projectName);
  const [manufacturer, setManufacturer] = useState<ManufacturerIdentifier>('mitsubishi');
  const [plcModel, setPlcModel] = useState('FX5U-32MR/ES');
  const [providers, setProviders] = useState<ProviderDescriptor[]>([]);
  const [selectedProvider, setSelectedProvider] = useState<AIProviderId>('gemini');
  const [history, setHistory] = useState<GenerationHistoryItem[]>(() => loadHistory());

  // Center Panel State
  const [requirement, setRequirement] = useState(EXAMPLE_REQUIREMENTS[0].text);
  const [analyzing, setAnalyzing] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [analysis, setAnalysis] = useState<RequirementAnalysis | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  // Right Panel I/O State
  const [ioTable, setIoTable] = useState<ExtractedIOItem[]>([]);
  const [ioConfirmed, setIoConfirmed] = useState(false);

  // Generation Preview (Diagram-First) & Interactive Simulator/Export State
  const previewSvgRef = useRef<SVGSVGElement | null>(null);
  const simEngineRef = useRef<PLCSimulatorEngine | null>(null);
  const [preview, setPreview] = useState<GenerationPreviewResponse | null>(null);
  const [activeStage, setActiveStage] = useState<'requirements' | 'preview'>('requirements');
  const [previewTab, setPreviewTab] = useState<'diagram' | 'il'>('diagram');
  const [diagramTheme, setDiagramTheme] = useState<LadderRenderThemeName>('engineering');
  const [previewZoom, setPreviewZoom] = useState(0.95);
  const [previewPan, setPreviewPan] = useState({ x: 16, y: 16 });
  const [previewSelection, setPreviewSelection] = useState<{
    selectedRungId: string | null;
    selectedElementId: string | null;
  }>({ selectedRungId: null, selectedElementId: null });
  const [simActive, setSimActive] = useState(false);
  const [simSnapshot, setSimSnapshot] = useState<SimulatorSnapshot | null>(null);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [docsMenuOpen, setDocsMenuOpen] = useState(false);
  const [advancedMenuOpen, setAdvancedMenuOpen] = useState(false);
  const [stageNotice, setStageNotice] = useState<string | null>(null);

  // Load server-configured AI providers (zero credentials sent to frontend)
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch('/api/v1/ai/providers');
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as {
          defaultProvider: AIProviderId;
          providers: ProviderDescriptor[];
        };
        if (cancelled) return;
        setProviders(data.providers ?? []);
        if (data.defaultProvider) {
          setSelectedProvider(data.defaultProvider);
        }
      } catch {
        // Handled cleanly in UI if server unreachable
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Keep PLC model synced when manufacturer switches
  const handleManufacturerChange = (nextMfg: ManufacturerIdentifier) => {
    setManufacturer(nextMfg);
    const models = getPlcModelsForManufacturer(nextMfg);
    setPlcModel(models[0]);
    setIoConfirmed(false);
  };

  // Run simulator scan loop cleanly while Stage 2 simulator is active & running
  useEffect(() => {
    if (!simActive || simSnapshot?.status !== 'RUNNING') return;
    const handle = window.setInterval(() => {
      const engine = simEngineRef.current;
      if (!engine) return;
      setSimSnapshot(engine.stepScan());
    }, 120);
    return () => window.clearInterval(handle);
  }, [simActive, simSnapshot?.status]);

  // Real-time deterministic I/O validation (identical rules as server)
  const ioIssues = useMemo(
    () => validateIOAssignments(ioTable, manufacturer),
    [ioTable, manufacturer]
  );
  const ioErrorCount = useMemo(
    () => ioIssues.filter((i) => i.severity === 'error').length,
    [ioIssues]
  );
  const ioWarningCount = useMemo(
    () => ioIssues.filter((i) => i.severity === 'warning').length,
    [ioIssues]
  );

  const unansweredRequiredCount = useMemo(() => {
    if (!analysis) return 0;
    return analysis.clarificationQuestions.filter(
      (q) => q.required && !(answers[q.id]?.trim())
    ).length;
  }, [analysis, answers]);

  const handleAnalyze = async (includeAnswers = false) => {
    if (!requirement.trim()) {
      setErrorBanner('Enter an automation requirement before analyzing.');
      return;
    }
    setErrorBanner(null);
    setAnalyzing(true);
    setIoConfirmed(false);

    try {
      const previousAnswers =
        includeAnswers && analysis
          ? analysis.clarificationQuestions
              .filter((q) => answers[q.id]?.trim())
              .map((q) => ({
                questionId: q.id,
                question: q.question,
                answer: answers[q.id].trim(),
              }))
          : [];

      const res = await fetch('/api/v1/ai/analyze-requirement', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          requirement: requirement.trim(),
          manufacturer,
          plcModel,
          provider: selectedProvider,
          previousAnswers,
        }),
      });
      const data = (await res.json()) as {
        analysis?: RequirementAnalysis;
        error?: string;
        validationErrors?: Array<{ message: string }>;
      };

      if (!res.ok || !data.analysis) {
        throw new Error(
          data.error ||
            data.validationErrors?.[0]?.message ||
            'Requirement analysis failed.'
        );
      }

      const nextAnalysis = data.analysis;
      setAnalysis(nextAnalysis);
      if (nextAnalysis.projectName) {
        setProjectName(nextAnalysis.projectName);
      }

      // Combine extracted inputs, outputs, and internal relays into the editable I/O table
      const combinedIO: ExtractedIOItem[] = [
        ...nextAnalysis.inputs,
        ...nextAnalysis.outputs,
        ...nextAnalysis.internalRelays,
      ];
      setIoTable(combinedIO);

      // Preserve existing answers by question id
      setAnswers((prev) => {
        const next: Record<string, string> = {};
        for (const q of nextAnalysis.clarificationQuestions) {
          next[q.id] = prev[q.id] ?? q.answer ?? '';
        }
        return next;
      });
    } catch (err) {
      const e = err as Error;
      setErrorBanner(e.message || 'Unable to analyze requirement.');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleGenerateLadder = async () => {
    setErrorBanner(null);
    if (!ioConfirmed) {
      setErrorBanner('Please review and confirm the I/O mapping table before generating ladder logic.');
      return;
    }
    if (ioTable.length === 0) {
      setErrorBanner('At least one I/O device is required before generating ladder logic.');
      return;
    }
    if (ioErrorCount > 0) {
      setErrorBanner('Resolve all red I/O mapping errors (duplicates or invalid device addresses) first.');
      return;
    }

    setGenerating(true);
    try {
      const clarifications = (analysis?.clarificationQuestions ?? []).map((q) => ({
        questionId: q.id,
        question: q.question,
        answer: (answers[q.id] ?? '').trim(),
        required: q.required,
      }));

      const res = await fetch('/api/v1/ai/generate-ladder', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          requirement: requirement.trim(),
          manufacturer,
          plcModel,
          provider: selectedProvider,
          analysis: analysis
            ? { ...analysis, projectName: projectName.trim() || analysis.projectName }
            : undefined,
          ioTable,
          ioConfirmed: true,
          clarifications,
          allowUnansweredOptional: true,
        }),
      });

      const data = (await res.json()) as GenerationPreviewResponse & {
        error?: string;
        validationErrors?: Array<{ message: string }>;
      };

      if (!res.ok || !data.project) {
        throw new Error(
          data.error ||
            data.validationErrors?.[0]?.message ||
            'Ladder generation failed.'
        );
      }

      // Override project name if engineer edited it in the left sidebar
      if (projectName.trim()) {
        data.project.name = projectName.trim();
      }

      setPreview(data);
      setActiveStage('preview');
      setPreviewTab('diagram');
      simEngineRef.current = null;
      setSimActive(false);
      setSimSnapshot(null);
      setDocsMenuOpen(false);
      setAdvancedMenuOpen(false);
      setStageNotice(null);

      const nextHistory: GenerationHistoryItem[] = [
        {
          id: data.generationId,
          generatedAt: data.generatedAt,
          projectName: data.project.name,
          manufacturer: data.manufacturer,
          plcModel: data.plcModel,
          rungCount: data.rungCount,
          providerUsed: data.providerUsed,
          preview: data,
        },
        ...history.filter((h) => h.id !== data.generationId),
      ].slice(0, 8);
      setHistory(nextHistory);
      saveHistory(nextHistory);
    } catch (err) {
      const e = err as Error;
      setErrorBanner(e.message || 'Structured ladder generation failed.');
    } finally {
      setGenerating(false);
    }
  };

  const updateIORow = (id: string, patch: Partial<ExtractedIOItem>) => {
    setIoConfirmed(false);
    setIoTable((prev) =>
      prev.map((row) => {
        if (row.id !== id) return row;
        const nextRow = { ...row, ...patch };
        if (patch.ioType && patch.ioType !== row.ioType) {
          const meta = defaultFamilyForIOType(patch.ioType);
          nextRow.deviceFamily = meta.deviceFamily;
          nextRow.dataType = meta.dataType;
        }
        return nextRow;
      })
    );
  };

  const addIORow = () => {
    setIoConfirmed(false);
    const nextIdx = ioTable.length;
    const meta = defaultFamilyForIOType('INPUT');
    const newRow: ExtractedIOItem = {
      id: `io_manual_${Date.now().toString(36)}_${nextIdx}`,
      symbol: `SIGNAL_${nextIdx + 1}`,
      description: 'Custom I/O device',
      ioType: 'INPUT',
      deviceFamily: meta.deviceFamily,
      dataType: meta.dataType,
      suggestedAddress: meta.defaultAddr(manufacturer, nextIdx),
      illustrativeOnly: true,
    };
    setIoTable((prev) => [...prev, newRow]);
  };

  const removeIORow = (id: string) => {
    setIoConfirmed(false);
    setIoTable((prev) => prev.filter((r) => r.id !== id));
  };

  const applyPreset = (preset: (typeof EXAMPLE_REQUIREMENTS)[number]) => {
    setProjectName(preset.projectName);
    setRequirement(preset.text);
    setAnalysis(null);
    setIoTable([]);
    setIoConfirmed(false);
    setAnswers({});
    setErrorBanner(null);
    setActiveStage('requirements');
  };

  const previewNetwork = preview?.project.programs[0]?.networks[0] ?? null;

  const previewListing = useMemo(() => {
    if (!preview) return null;
    if (preview.mitsubishiILText) {
      return {
        label: 'FX5U Instruction List (IL)',
        text: preview.mitsubishiILText,
      };
    }
    const adapter = manufacturerRegistry.getAdapter(preview.project.manufacturer);
    const compiled = adapter?.compilePreview?.(preview.project);
    if (compiled?.text) {
      return {
        label: `${adapter?.name ?? preview.project.manufacturer.toUpperCase()} Exchange Preview`,
        text: compiled.text,
      };
    }
    return null;
  }, [preview]);

  const handleValidateLogic = () => {
    if (!preview) return;
    const structuralValidation = validateUniversalProject(preview.project);
    const ioIssues = validateIOAssignments(preview.ioTable, preview.project.manufacturer);
    const fx5uCpu = (preview.plcModel || preview.project.plcModel || 'FX5U-32MR/ES') as FX5UCpuModel;
    const mitsubishiValidation =
      preview.project.manufacturer === 'mitsubishi'
        ? validateFX5UProject(preview.project, fx5uCpu)
        : undefined;
    const mitsubishiIR =
      preview.project.manufacturer === 'mitsubishi'
        ? compileProjectToMitsubishiIR(preview.project, undefined, fx5uCpu)
        : undefined;
    const mitsubishiILText = mitsubishiIR ? formatMitsubishiInstructionList(mitsubishiIR) : undefined;
    const compatibilityReport =
      preview.project.manufacturer === 'mitsubishi'
        ? buildGXWorks3CompatibilityReport(preview.project, fx5uCpu)
        : undefined;

    const mfgValidation =
      preview.project.manufacturer !== 'mitsubishi' && preview.project.manufacturer !== 'universal'
        ? manufacturerRegistry.validateForManufacturer(
            preview.project,
            preview.project.manufacturer,
            preview.plcModel,
            preview.project.firmwareVersion
          )
        : undefined;

    const blockingReasons: string[] = [];
    if (!structuralValidation.valid) {
      blockingReasons.push(
        `Universal structural validation found ${structuralValidation.errorCount} error(s).`
      );
    }
    const ioErrors = ioIssues.filter((i) => i.severity === 'error');
    if (ioErrors.length > 0) {
      blockingReasons.push(`Confirmed I/O table has ${ioErrors.length} blocking error(s).`);
    }
    if (mitsubishiValidation && !mitsubishiValidation.valid) {
      blockingReasons.push(
        `Mitsubishi FX5U validation found ${mitsubishiValidation.errorCount} error(s).`
      );
    }
    if (mitsubishiValidation && mitsubishiValidation.unsupportedInstructions.length > 0) {
      blockingReasons.push(
        `Detected ${mitsubishiValidation.unsupportedInstructions.length} unsupported FX5U instruction(s).`
      );
    }
    if (mfgValidation && !mfgValidation.valid) {
      blockingReasons.push(
        `${preview.project.manufacturer.toUpperCase()} (${mfgValidation.cpuModel}) validation found ${mfgValidation.errorCount} error(s).`
      );
    }

    const updated: GenerationPreviewResponse = {
      ...preview,
      structuralValidation,
      mitsubishiValidation,
      mitsubishiIR,
      mitsubishiILText,
      compatibilityReport,
      manufacturerValidationErrorCount: mfgValidation?.errorCount,
      manufacturerValidationWarningCount: mfgValidation?.warningCount,
      manufacturerValidationMessages: mfgValidation?.issues.map((iss) => ({
        code: iss.errorCode,
        severity: iss.severity,
        message: iss.message,
        suggestion: iss.suggestion,
      })),
      canImport: blockingReasons.length === 0,
      blockingReasons,
    };
    setPreview(updated);
    const totalErrors =
      structuralValidation.errorCount +
      ioErrors.length +
      (mitsubishiValidation?.errorCount ?? mfgValidation?.errorCount ?? 0);
    const totalWarnings =
      structuralValidation.warningCount +
      (mitsubishiValidation?.warningCount ?? mfgValidation?.warningCount ?? 0);
    setStageNotice(
      totalErrors === 0
        ? `Validation passed cleanly (${totalErrors} errors, ${totalWarnings} warnings). Ready to edit, simulate, or export.`
        : `Validation found ${totalErrors} blocking error(s) and ${totalWarnings} warning(s). Review diagnostics on the right.`
    );
  };

  const ensureSimEngine = (proj: UniversalPLCProject): PLCSimulatorEngine => {
    if (!simEngineRef.current) {
      simEngineRef.current = new PLCSimulatorEngine(proj);
    }
    return simEngineRef.current;
  };

  const handleStartOrToggleSimulation = () => {
    if (!preview) return;
    const engine = ensureSimEngine(preview.project);
    if (!simActive) {
      setSimActive(true);
      const snap = engine.start();
      setSimSnapshot(engine.stepScan());
      setStageNotice(
        `Interactive PLC scan simulation started (${snap.plcModel}). Toggle physical inputs below to test logic.`
      );
      return;
    }
    const current = engine.getSnapshot();
    const nextSnap = current.status === 'RUNNING' ? engine.pause() : engine.start();
    setSimSnapshot(nextSnap);
  };

  const handleStepSimulation = () => {
    if (!preview) return;
    const engine = ensureSimEngine(preview.project);
    setSimActive(true);
    setSimSnapshot(engine.stepScan());
  };

  const handleResetSimulation = () => {
    if (!preview) return;
    const engine = ensureSimEngine(preview.project);
    setSimSnapshot(engine.reset());
  };

  const handleStopSimulation = () => {
    simEngineRef.current?.stop();
    setSimActive(false);
    setSimSnapshot(null);
  };

  const handleToggleSimInput = (address: string) => {
    if (!preview) return;
    const engine = ensureSimEngine(preview.project);
    engine.togglePhysicalInput(address);
    const snap = engine.stepScan();
    setSimSnapshot(snap);
  };

  const serializePreviewSvg = (): string | undefined => {
    const svg = previewSvgRef.current;
    if (!svg || typeof XMLSerializer === 'undefined') return undefined;
    try {
      return new XMLSerializer().serializeToString(svg);
    } catch {
      return undefined;
    }
  };

  const handleExportDoc = (format: ProjectFormatId) => {
    if (!preview) return;
    setDocsMenuOpen(false);
    setAdvancedMenuOpen(false);
    const res = exportProjectFile({
      project: preview.project,
      format,
      targetSelection: resolveDefaultTargetSelection(preview.project),
      svgMarkup: format === 'ladder_svg' ? serializePreviewSvg() : undefined,
    });
    if (!res.ok || !res.artifact) {
      setErrorBanner(res.errors[0] || res.honestyNotice || 'Documentation export failed.');
      return;
    }
    if (format === 'generic_html_doc' && printHtmlSafely(res.artifact.content)) {
      setStageNotice(`Opened printable documentation view for ${preview.project.name}.`);
      return;
    }
    triggerDownload(
      res.artifact.fileName,
      res.artifact.binaryBytes ?? res.artifact.content,
      res.artifact.mimeType
    );
    setStageNotice(`Downloaded documentation artifact: ${res.artifact.fileName}`);
  };

  const handleExportAdvanced = (format: ProjectFormatId) => {
    if (!preview) return;
    setAdvancedMenuOpen(false);
    setDocsMenuOpen(false);
    const res = exportProjectFile({
      project: preview.project,
      format,
      targetSelection: resolveDefaultTargetSelection(preview.project),
    });
    if (!res.ok || !res.artifact) {
      setErrorBanner(res.errors[0] || res.honestyNotice || 'Internal backup export failed.');
      return;
    }
    triggerDownload(
      res.artifact.fileName,
      res.artifact.binaryBytes ?? res.artifact.content,
      res.artifact.mimeType
    );
    setStageNotice(
      `Exported internal backup ${res.artifact.fileName} (not a vendor PLC project file).`
    );
  };

  return (
    <main
      data-testid="ai-generator-workspace"
      className="flex flex-1 flex-col overflow-hidden bg-[#0B0F17] text-[#E6ECF5]"
    >
      {/* Top Stage Bar */}
      <div className="flex min-h-10 shrink-0 flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] bg-[#10151F] px-3 sm:px-4 py-1.5 text-xs shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
          <div className="flex items-center gap-1.5 font-semibold text-white whitespace-nowrap">
            <Sparkles className="h-4 w-4 text-blue-400" />
            AI Ladder Generation Engine
          </div>
          <span className="hidden sm:inline h-4 w-px bg-white/[0.12]" aria-hidden="true" />
          <SegmentedPillGroup
            layoutId="ai-stage-tabs"
            role="tablist"
            ariaLabel="Generation Workflow Stage"
            size="xs"
            value={activeStage}
            onChange={setActiveStage}
            items={[
              { id: 'requirements', label: '1. Requirements & I/O' },
              {
                id: 'preview',
                label: `2. Generation Preview ${preview ? `(${preview.rungCount} Rungs)` : ''}`,
                disabled: !preview,
              },
            ]}
          />
        </div>

        <div className="flex min-w-0 items-start sm:items-center gap-2 text-[11px] text-amber-200/90">
          <ShieldAlert className="mt-0.5 sm:mt-0 h-3.5 w-3.5 text-amber-400 shrink-0" />
          <span className="leading-snug">
            Educational PLC generation only — never substitutes certified safety relays or vendor verification.
          </span>
        </div>
      </div>

      {errorBanner && (
        <div
          role="alert"
          data-testid="ai-generator-error"
          className="flex items-center justify-between gap-3 border-b border-red-800/60 bg-red-950/60 px-4 py-2 text-xs text-red-200"
        >
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-red-400 shrink-0" />
            <span>{errorBanner}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorBanner(null)}
            className="font-semibold text-red-100 hover:underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* STAGE 2: FULL-WIDTH GENERATION PREVIEW */}
      {activeStage === 'preview' && preview ? (
        <div
          data-testid="ai-generation-preview"
          className="flex flex-1 flex-col overflow-hidden"
        >
          {/* Preview Action Header (Diagram-First Workspace with 6 Core Engineering Actions) */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] bg-[#141B26] px-4 py-2.5">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-bold text-white">{preview.project.name}</h2>
                <span className="rounded border border-white/[0.1] bg-[#1B2331] px-2 py-0.5 font-mono text-[10px] text-blue-300">
                  {preview.manufacturer.toUpperCase()} · {preview.plcModel}
                </span>
                <span className="font-mono text-[11px] text-[#8F9BAE]">
                  via {preview.providerUsed} ({preview.modelUsed})
                </span>
              </div>
              <p className="mt-0.5 text-[11px] text-[#9AA6B8]">
                {preview.manufacturer === 'mitsubishi'
                  ? MANDATORY_GX3_HONESTY_NOTICE
                  : preview.educationalDisclaimer}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <SpecularButton
                variant="primary"
                size="sm"
                data-testid="ai-edit-diagram-btn"
                onClick={() => onImportIntoEditor(preview.project)}
                className="font-semibold"
              >
                Edit Diagram
                <ArrowRight className="h-3.5 w-3.5" />
              </SpecularButton>

              <SpecularButton
                variant="surface"
                size="sm"
                data-testid="ai-validate-logic-btn"
                onClick={handleValidateLogic}
                className="font-medium"
              >
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                Validate Logic
              </SpecularButton>

              <SpecularButton
                variant="surface"
                size="sm"
                data-testid="ai-run-sim-btn"
                onClick={handleStartOrToggleSimulation}
                className={`font-medium ${simActive && simSnapshot?.status === 'RUNNING' ? '!border-emerald-500/60 !text-emerald-300' : ''}`}
              >
                {simActive && simSnapshot?.status === 'RUNNING' ? (
                  <Pause className="h-3.5 w-3.5 text-emerald-400" />
                ) : (
                  <Play className="h-3.5 w-3.5 text-cyan-400" />
                )}
                {simActive
                  ? simSnapshot?.status === 'RUNNING'
                    ? 'Pause Simulation'
                    : 'Resume Simulation'
                  : 'Run Simulation'}
              </SpecularButton>

              <SpecularButton
                variant="surface"
                size="sm"
                data-testid="ai-export-plc-btn"
                onClick={() => {
                  setDocsMenuOpen(false);
                  setAdvancedMenuOpen(false);
                  setExportModalOpen(true);
                }}
                className="font-medium !border-blue-500/50 !text-blue-200"
              >
                <Download className="h-3.5 w-3.5 text-blue-400" />
                Export PLC Project
              </SpecularButton>

              {/* Documentation Export Dropdown */}
              <div className="relative">
                <SpecularButton
                  variant="surface"
                  size="sm"
                  data-testid="ai-export-docs-btn"
                  onClick={() => {
                    setAdvancedMenuOpen(false);
                    setDocsMenuOpen((o) => !o);
                  }}
                  className="font-medium"
                >
                  <FileText className="h-3.5 w-3.5 text-indigo-300" />
                  Export Ladder Documentation
                  <ChevronDown className="h-3 w-3 opacity-70" />
                </SpecularButton>
                {docsMenuOpen && (
                  <div
                    role="menu"
                    aria-label="Export Ladder Documentation Formats"
                    className="absolute right-0 z-30 mt-1 w-64 rounded-lg border border-white/[0.12] bg-[#141A24] p-1.5 text-xs shadow-2xl"
                  >
                    <button
                      type="button"
                      onClick={() => handleExportDoc('generic_pdf_doc')}
                      className="flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-[#E2E8F0] hover:bg-[#1E2736]"
                    >
                      <FileText className="h-3.5 w-3.5 text-blue-400" />
                      Engineering Package PDF (.pdf)
                    </button>
                    <button
                      type="button"
                      onClick={() => handleExportDoc('generic_html_doc')}
                      className="flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-[#E2E8F0] hover:bg-[#1E2736]"
                    >
                      <Printer className="h-3.5 w-3.5 text-indigo-400" />
                      Printable Ladder Report (HTML/Print)
                    </button>
                    <button
                      type="button"
                      onClick={() => handleExportDoc('ladder_svg')}
                      className="flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-[#E2E8F0] hover:bg-[#1E2736]"
                    >
                      <Layers className="h-3.5 w-3.5 text-emerald-400" />
                      Vector Ladder Diagram (.ladder.svg)
                    </button>
                    <button
                      type="button"
                      onClick={() => handleExportDoc('human_report')}
                      className="flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-[#E2E8F0] hover:bg-[#1E2736]"
                    >
                      <FileText className="h-3.5 w-3.5 text-amber-300" />
                      Verification Report (.report.txt)
                    </button>
                    <button
                      type="button"
                      onClick={() => handleExportDoc('generic_csv_io')}
                      className="flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-[#E2E8F0] hover:bg-[#1E2736]"
                    >
                      <FileSpreadsheet className="h-3.5 w-3.5 text-cyan-300" />
                      I/O Assignment Table (.io.csv)
                    </button>
                    <button
                      type="button"
                      onClick={() => handleExportDoc('generic_csv_symbols')}
                      className="flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-[#E2E8F0] hover:bg-[#1E2736]"
                    >
                      <FileSpreadsheet className="h-3.5 w-3.5 text-purple-300" />
                      Symbol &amp; Tag Table (.symbols.csv)
                    </button>
                  </div>
                )}
              </div>

              {/* Advanced / Developer Export Dropdown (Optional JSON backups only) */}
              <div className="relative">
                <SpecularButton
                  variant="surface"
                  size="sm"
                  data-testid="ai-advanced-export-btn"
                  onClick={() => {
                    setDocsMenuOpen(false);
                    setAdvancedMenuOpen((o) => !o);
                  }}
                  className="font-medium text-[#B8C4D4]"
                >
                  <Wrench className="h-3.5 w-3.5 text-slate-400" />
                  Advanced Export
                  <ChevronDown className="h-3 w-3 opacity-70" />
                </SpecularButton>
                {advancedMenuOpen && (
                  <div
                    role="menu"
                    aria-label="Advanced Developer Backup Formats"
                    className="absolute right-0 z-30 mt-1 w-64 rounded-lg border border-amber-500/30 bg-[#141A24] p-1.5 text-xs shadow-2xl"
                  >
                    <div className="border-b border-white/[0.08] px-2.5 py-1 text-[10px] text-amber-300">
                      Internal backups only — never vendor PLC files.
                    </div>
                    <button
                      type="button"
                      onClick={() => handleExportAdvanced('plcgenius_json')}
                      className="mt-1 flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-[#E2E8F0] hover:bg-[#1E2736]"
                    >
                      <FileCode2 className="h-3.5 w-3.5 text-amber-300" />
                      Internal Project Backup (.plc.json)
                    </button>
                    <button
                      type="button"
                      onClick={() => handleExportAdvanced('compat_json')}
                      className="flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-[#E2E8F0] hover:bg-[#1E2736]"
                    >
                      <FileCode2 className="h-3.5 w-3.5 text-slate-300" />
                      Compatibility Report JSON (.compat.json)
                    </button>
                  </div>
                )}
              </div>

              <span className="hidden sm:inline h-5 w-px bg-white/[0.12] mx-0.5" aria-hidden="true" />

              <SpecularButton
                variant="surface"
                size="sm"
                onClick={() => setActiveStage('requirements')}
                className="font-medium"
              >
                Edit Requirements
              </SpecularButton>
              <SpecularButton
                variant="surface"
                size="sm"
                disabled={generating}
                onClick={() => void handleGenerateLadder()}
                className="font-medium"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${generating ? 'animate-spin' : ''}`} />
                Regenerate
              </SpecularButton>
            </div>
          </div>

          {stageNotice && (
            <div
              data-testid="ai-stage-notice"
              className="flex items-center justify-between gap-2 border-b border-blue-500/30 bg-blue-950/35 px-4 py-1.5 text-xs text-blue-100"
            >
              <span>{stageNotice}</span>
              <button
                type="button"
                onClick={() => setStageNotice(null)}
                className="text-blue-200 hover:text-white"
                aria-label="Dismiss stage notice"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* Key Engineering Metrics Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-px border-b border-[#2A313C] bg-[#2A313C] text-xs">
            <div className="bg-[#161B23] px-3.5 py-2">
              <div className="text-[10px] uppercase tracking-wider text-[#8F9BAE]">Rungs Generated</div>
              <div className="mt-0.5 font-mono text-sm font-bold text-white tabular-nums">
                {preview.rungCount}
              </div>
            </div>
            <div className="bg-[#161B23] px-3.5 py-2">
              <div className="text-[10px] uppercase tracking-wider text-[#8F9BAE]">Confirmed I/O</div>
              <div className="mt-0.5 font-mono text-sm font-bold text-white tabular-nums">
                {preview.ioTable.length} devices
              </div>
            </div>
            <div className="bg-[#161B23] px-3.5 py-2">
              <div className="text-[10px] uppercase tracking-wider text-[#8F9BAE]">Clarifications</div>
              <div className="mt-0.5 font-mono text-sm font-bold text-white tabular-nums">
                {preview.clarificationStatus.answeredQuestions} / {preview.clarificationStatus.totalQuestions}
              </div>
            </div>
            <div className="bg-[#161B23] px-3.5 py-2">
              <div className="text-[10px] uppercase tracking-wider text-[#8F9BAE]">Structural Check</div>
              <div
                className={`mt-0.5 font-mono text-sm font-bold tabular-nums ${
                  preview.structuralValidation.valid ? 'text-emerald-400' : 'text-red-400'
                }`}
              >
                {preview.structuralValidation.valid
                  ? `PASS (${preview.structuralValidation.warningCount}W)`
                  : `FAIL (${preview.structuralValidation.errorCount}E)`}
              </div>
            </div>
            <div className="bg-[#161B23] px-3.5 py-2">
              <div className="text-[10px] uppercase tracking-wider text-[#8F9BAE]">
                {preview.manufacturer === 'mitsubishi'
                  ? 'FX5U Validation'
                  : `${preview.manufacturer.toUpperCase()} Validation`}
              </div>
              <div
                className={`mt-0.5 font-mono text-sm font-bold tabular-nums ${
                  preview.canImport ? 'text-emerald-400' : 'text-red-400'
                }`}
              >
                {preview.mitsubishiValidation
                  ? preview.mitsubishiValidation.valid
                    ? `PASS (${preview.mitsubishiValidation.warningCount}W)`
                    : `FAIL (${preview.mitsubishiValidation.errorCount}E)`
                  : typeof preview.manufacturerValidationErrorCount === 'number'
                    ? preview.manufacturerValidationErrorCount === 0
                      ? `PASS (${preview.manufacturerValidationWarningCount ?? 0}W)`
                      : `FAIL (${preview.manufacturerValidationErrorCount}E)`
                    : preview.canImport
                      ? 'READY TO EDIT'
                      : 'BLOCKED'}
              </div>
            </div>
          </div>

          {!preview.canImport && preview.blockingReasons.length > 0 && (
            <div className="border-b border-red-800/70 bg-red-950/50 px-4 py-2 text-xs text-red-200">
              <span className="font-semibold">Import blocked by deterministic validation: </span>
              {preview.blockingReasons.join(' ')}
            </div>
          )}

          {/* Split Preview Body: SVG Diagram / IL on Left + Engineering Summary & Diagnostics on Right */}
          <div className="flex flex-1 flex-col overflow-y-auto lg:flex-row lg:overflow-hidden">
            {/* Left Dominant Engineering Diagram Canvas */}
            <div className="flex min-h-[340px] min-w-0 flex-1 flex-col overflow-hidden border-b border-white/[0.08] lg:border-b-0 lg:border-r">
              <div className="flex h-9 shrink-0 items-center justify-between border-b border-white/[0.08] bg-[#10151F] px-3 text-xs">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setPreviewTab('diagram')}
                    className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-[11px] font-medium transition-colors ${
                      previewTab === 'diagram'
                        ? 'bg-[#212B3D] text-white'
                        : 'text-[#8F9BAE] hover:text-white'
                    }`}
                  >
                    <Layers className="h-3.5 w-3.5" />
                    Visual Ladder Diagram
                  </button>
                  {previewListing && (
                    <button
                      type="button"
                      onClick={() => setPreviewTab('il')}
                      className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-[11px] font-medium transition-colors ${
                        previewTab === 'il'
                          ? 'bg-[#212B3D] text-white'
                          : 'text-[#8F9BAE] hover:text-white'
                      }`}
                    >
                      <FileCode2 className="h-3.5 w-3.5" />
                      {previewListing.label}
                    </button>
                  )}
                </div>

                {previewTab === 'diagram' && (
                  <SegmentedPillGroup
                    layoutId="ai-preview-theme"
                    role="group"
                    ariaLabel="Preview Diagram Theme"
                    size="xs"
                    value={diagramTheme}
                    onChange={setDiagramTheme}
                    items={[
                      { id: 'engineering', label: 'Engineering' },
                      { id: 'modern', label: 'Modern' },
                    ]}
                  />
                )}
              </div>

              {/* Inline Interactive Simulator Control Bar when Simulation is Active */}
              {simActive && simSnapshot && (
                <div
                  data-testid="ai-sim-strip"
                  className="flex flex-wrap items-center justify-between gap-2 border-b border-emerald-500/30 bg-[#0D1622] px-3 py-2 text-[11px]"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded border border-amber-500/40 bg-amber-950/50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-200">
                      {SIMULATION_SAFETY_NOTICE}
                    </span>
                    <span className="font-mono text-emerald-300 tabular-nums">
                      Scan #{simSnapshot.scanNumber} · {simSnapshot.virtualClockMs}ms
                    </span>
                    <button
                      type="button"
                      data-testid="ai-sim-step-btn"
                      onClick={handleStepSimulation}
                      className="inline-flex items-center gap-1 rounded border border-[#2F3947] bg-[#161F2D] px-2 py-0.5 text-white hover:border-blue-500"
                    >
                      <StepForward className="h-3 w-3 text-cyan-300" />
                      Single Scan
                    </button>
                    <button
                      type="button"
                      data-testid="ai-sim-reset-btn"
                      onClick={handleResetSimulation}
                      className="inline-flex items-center gap-1 rounded border border-[#2F3947] bg-[#161F2D] px-2 py-0.5 text-[#D7DEE8] hover:border-blue-500"
                    >
                      <RotateCcw className="h-3 w-3" />
                      Reset
                    </button>
                    <button
                      type="button"
                      onClick={handleStopSimulation}
                      className="inline-flex items-center gap-1 rounded border border-[#2F3947] bg-[#161F2D] px-2 py-0.5 text-[#9AA6B8] hover:text-white"
                    >
                      Stop
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[10px] uppercase tracking-wider text-[#8F9BAE]">
                      Inputs:
                    </span>
                    {simSnapshot.devices
                      .filter((d) => d.writableInput)
                      .map((dev) => {
                        const on = Boolean(simSnapshot.memory.physicalInputs[dev.address]);
                        return (
                          <button
                            key={dev.address}
                            type="button"
                            data-testid={`ai-sim-input-${dev.address}`}
                            onClick={() => handleToggleSimInput(dev.address)}
                            className={`rounded border px-2 py-0.5 font-mono text-[10px] font-semibold transition-colors ${
                              on
                                ? 'border-emerald-400 bg-emerald-600/30 text-emerald-200'
                                : 'border-[#313B4A] bg-[#141B26] text-[#9AA6B8] hover:border-blue-500 hover:text-white'
                            }`}
                          >
                            {dev.address} ({dev.symbol || dev.address}): {on ? 'ON' : 'OFF'}
                          </button>
                        );
                      })}
                    <span className="ml-2 text-[10px] uppercase tracking-wider text-[#8F9BAE]">
                      Outputs:
                    </span>
                    {Object.entries(simSnapshot.memory.physicalOutputs).map(([addr, val]) => (
                      <span
                        key={addr}
                        data-testid={`ai-sim-output-${addr}`}
                        className={`rounded border px-2 py-0.5 font-mono text-[10px] font-semibold ${
                          val
                            ? 'border-emerald-400 bg-emerald-950/60 text-emerald-300'
                            : 'border-[#2B3340] bg-[#11151C] text-[#7F8C9F]'
                        }`}
                      >
                        {addr}: {val ? 'ON' : 'OFF'}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              <div
                className={`flex-1 overflow-hidden ${
                  previewTab === 'diagram' && diagramTheme === 'engineering'
                    ? 'bg-white'
                    : 'bg-[#12161E]'
                }`}
              >
                {previewTab === 'diagram' && previewNetwork ? (
                  <LadderRenderer
                    network={previewNetwork}
                    svgRef={previewSvgRef}
                    powerFlow={simActive ? simSnapshot?.powerFlow : undefined}
                    display={{
                      theme: diagramTheme,
                      showGrid: true,
                      showDeviceLabels: true,
                      showComments: true,
                      showRightRail: true,
                    }}
                    selection={{
                      selectedRungId: previewSelection.selectedRungId,
                      selectedElementId: previewSelection.selectedElementId,
                    }}
                    zoom={previewZoom}
                    panX={previewPan.x}
                    panY={previewPan.y}
                    onZoomChange={setPreviewZoom}
                    onPanChange={(x, y) => setPreviewPan({ x, y })}
                    onSelectRung={(rungId) =>
                      setPreviewSelection({ selectedRungId: rungId, selectedElementId: null })
                    }
                    onSelectElement={(rungId, elementId) =>
                      setPreviewSelection({ selectedRungId: rungId, selectedElementId: elementId })
                    }
                  />
                ) : (
                  <div className="h-full overflow-auto p-4">
                    <pre className="rounded border border-[#2A313C] bg-[#0F131A] p-4 font-mono text-xs leading-relaxed text-[#D7E3F4] whitespace-pre-wrap">
                      {previewListing?.text ||
                        'Vendor code listing is not generated for generic IEC projects; open Export PLC Project for PLCopen XML.'}
                    </pre>
                  </div>
                )}
              </div>
            </div>

            {/* Right Engineering Summary & Validation Inspector */}
            <aside className="w-full shrink-0 bg-[#171C24] p-4 space-y-4 text-xs lg:w-[380px] lg:overflow-y-auto">
              <section>
                <h3 className="text-[11px] font-bold uppercase tracking-wider text-[#9AA6B8]">
                  Requirement Summary
                </h3>
                <p className="mt-1.5 text-[#E2E8F0] leading-relaxed">
                  {preview.requirementSummary}
                </p>
              </section>

              {preview.operatingSequence.length > 0 && (
                <section className="border-t border-[#262E3A] pt-3">
                  <h3 className="text-[11px] font-bold uppercase tracking-wider text-[#9AA6B8]">
                    Operating Sequence
                  </h3>
                  <ol className="mt-1.5 list-decimal pl-4 space-y-1 text-[#D7DEE8]">
                    {preview.operatingSequence.map((step, i) => (
                      <li key={i}>{step}</li>
                    ))}
                  </ol>
                </section>
              )}

              <section className="border-t border-[#262E3A] pt-3">
                <h3 className="text-[11px] font-bold uppercase tracking-wider text-[#9AA6B8]">
                  Confirmed I/O Assignments (Illustrative)
                </h3>
                <div className="mt-1.5 rounded border border-[#2A313C] overflow-hidden">
                  <table className="w-full text-left text-[11px]">
                    <thead className="bg-[#1E2430] text-[#9AA6B8]">
                      <tr>
                        <th className="px-2 py-1 font-semibold">Addr</th>
                        <th className="px-2 py-1 font-semibold">Symbol</th>
                        <th className="px-2 py-1 font-semibold">Type</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#252C38]">
                      {preview.ioTable.map((item) => (
                        <tr key={item.id}>
                          <td className="px-2 py-1 font-mono text-blue-300">
                            {item.suggestedAddress}
                          </td>
                          <td className="px-2 py-1 font-mono text-[#E6EAF0]">{item.symbol}</td>
                          <td className="px-2 py-1 text-[#9AA6B8]">{item.ioType}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>

              {preview.unsupportedFeatures.length > 0 && (
                <section className="border-t border-[#262E3A] pt-3">
                  <h3 className="text-[11px] font-bold uppercase tracking-wider text-amber-300">
                    Unsupported Requested Features
                  </h3>
                  <ul className="mt-1.5 space-y-1 text-amber-200">
                    {preview.unsupportedFeatures.map((u, i) => (
                      <li
                        key={i}
                        className="rounded border border-amber-700/50 bg-amber-950/40 px-2 py-1"
                      >
                        {u}
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              {preview.assumptions.length > 0 && (
                <section className="border-t border-[#262E3A] pt-3">
                  <h3 className="text-[11px] font-bold uppercase tracking-wider text-[#9AA6B8]">
                    Engineering Assumptions
                  </h3>
                  <ul className="mt-1.5 list-disc pl-4 space-y-1 text-[#C2CBD8]">
                    {preview.assumptions.map((a, i) => (
                      <li key={i}>{a}</li>
                    ))}
                  </ul>
                </section>
              )}

              <section className="border-t border-[#262E3A] pt-3">
                <h3 className="text-[11px] font-bold uppercase tracking-wider text-[#9AA6B8]">
                  Validation Results
                </h3>
                <div className="mt-1.5 space-y-1.5">
                  {preview.structuralValidation.issues.length === 0 &&
                  (!preview.mitsubishiValidation ||
                    preview.mitsubishiValidation.diagnostics.length === 0) &&
                  (!preview.manufacturerValidationMessages ||
                    preview.manufacturerValidationMessages.length === 0) ? (
                    <div className="flex items-center gap-2 rounded border border-emerald-700/50 bg-emerald-950/30 px-2.5 py-2 text-emerald-200">
                      <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
                      <span>All structural and manufacturer checks passed cleanly.</span>
                    </div>
                  ) : (
                    <>
                      {preview.structuralValidation.issues.map((iss, idx) => (
                        <div
                          key={`s_${idx}`}
                          className={`rounded border px-2.5 py-1.5 ${
                            iss.severity === 'error'
                              ? 'border-red-700/60 bg-red-950/40 text-red-200'
                              : 'border-amber-700/50 bg-amber-950/30 text-amber-200'
                          }`}
                        >
                          <div className="font-mono text-[10px] font-bold">{iss.errorCode}</div>
                          <div>{iss.message}</div>
                        </div>
                      ))}
                      {preview.mitsubishiValidation?.diagnostics.map((d, idx) => (
                        <div
                          key={`m_${idx}`}
                          className={`rounded border px-2.5 py-1.5 ${
                            d.severity === 'error'
                              ? 'border-red-700/60 bg-red-950/40 text-red-200'
                              : 'border-amber-700/50 bg-amber-950/30 text-amber-200'
                          }`}
                        >
                          <div className="font-mono text-[10px] font-bold">{d.errorCode}</div>
                          <div>{d.message}</div>
                        </div>
                      ))}
                      {preview.manufacturerValidationMessages?.map((m, idx) => (
                        <div
                          key={`v_${idx}`}
                          className={`rounded border px-2.5 py-1.5 ${
                            m.severity === 'error'
                              ? 'border-red-700/60 bg-red-950/40 text-red-200'
                              : 'border-amber-700/50 bg-amber-950/30 text-amber-200'
                          }`}
                        >
                          <div className="font-mono text-[10px] font-bold">{m.code}</div>
                          <div>{m.message}</div>
                        </div>
                      ))}
                    </>
                  )}
                </div>
              </section>
            </aside>
          </div>
        </div>
      ) : (
        /* STAGE 1: 3-COLUMN INDUSTRIAL AI GENERATION WORKSPACE (stacks cleanly < lg) */
        <div className="flex flex-1 flex-col overflow-y-auto lg:flex-row lg:overflow-hidden">
          {/* LEFT COLUMN: Project Setup, Manufacturer, PLC Model, AI Provider, History */}
          <aside className="flex w-full shrink-0 flex-col border-b border-[#2A313C] bg-[#171C24] p-3.5 space-y-4 text-xs lg:w-[264px] lg:border-b-0 lg:border-r lg:overflow-y-auto">
            <section className="space-y-2.5">
              <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#9AA6B8]">
                <Cpu className="h-3.5 w-3.5 text-blue-400" />
                Target PLC Configuration
              </div>

              <div>
                <label
                  htmlFor="ai-project-name"
                  className="block text-[11px] font-medium text-[#C2CBD8] mb-1"
                >
                  Project Name
                </label>
                <input
                  id="ai-project-name"
                  type="text"
                  value={projectName}
                  onChange={(e) => setProjectName(e.target.value)}
                  className="w-full rounded border border-[#2F3947] bg-[#11151C] px-2.5 py-1.5 text-xs text-white focus:border-blue-500 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="ai-manufacturer"
                  className="block text-[11px] font-medium text-[#C2CBD8] mb-1"
                >
                  Manufacturer
                </label>
                <select
                  id="ai-manufacturer"
                  value={manufacturer}
                  onChange={(e) =>
                    handleManufacturerChange(e.target.value as ManufacturerIdentifier)
                  }
                  className="w-full rounded border border-[#2F3947] bg-[#11151C] px-2.5 py-1.5 text-xs text-white focus:border-blue-500 focus:outline-none"
                >
                  {AI_MANUFACTURER_LIST.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="ai-plc-model"
                  className="block text-[11px] font-medium text-[#C2CBD8] mb-1"
                >
                  PLC Model
                </label>
                <select
                  id="ai-plc-model"
                  value={plcModel}
                  onChange={(e) => setPlcModel(e.target.value)}
                  className="w-full rounded border border-[#2F3947] bg-[#11151C] px-2.5 py-1.5 text-xs text-white focus:border-blue-500 focus:outline-none"
                >
                  {getPlcModelsForManufacturer(manufacturer).map((model) => (
                    <option key={model} value={model}>
                      {model}
                    </option>
                  ))}
                </select>
              </div>
            </section>

            <section className="border-t border-[#262E3A] pt-3.5 space-y-2">
              <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#9AA6B8]">
                <Wrench className="h-3.5 w-3.5 text-blue-400" />
                AI Provider (Server-Side)
              </div>

              <select
                aria-label="AI Provider"
                value={selectedProvider}
                onChange={(e) => setSelectedProvider(e.target.value as AIProviderId)}
                className="w-full rounded border border-[#2F3947] bg-[#11151C] px-2.5 py-1.5 text-xs text-white focus:border-blue-500 focus:outline-none"
              >
                {(providers.length > 0
                  ? providers
                  : [
                      {
                        id: 'gemini' as AIProviderId,
                        name: 'Google Gemini',
                        defaultModel: 'gemini-4-hydrogen',
                        configured: true,
                        envVarName: 'GEMINI_API_KEY',
                        supportsStructuredJson: true,
                        supportsVoiceTranscription: true,
                        statusMessage: 'Ready',
                      },
                    ]
                ).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.defaultModel}) {p.configured ? '' : '[Not Configured]'}
                  </option>
                ))}
              </select>

              {providers.length > 0 && (
                <div className="space-y-1 text-[11px]">
                  {providers.map((p) => (
                    <div
                      key={p.id}
                      className={`flex items-center justify-between rounded border px-2 py-1 ${
                        p.id === selectedProvider
                          ? 'border-blue-600/60 bg-blue-950/25'
                          : 'border-[#252D3A] bg-[#13171F]'
                      }`}
                    >
                      <span className="font-medium text-[#D7DEE8]">{p.name}</span>
                      <span
                        className={`font-mono text-[10px] ${
                          p.configured ? 'text-emerald-400' : 'text-[#7F8C9F]'
                        }`}
                      >
                        {p.configured ? 'READY' : p.envVarName}
                      </span>
                    </div>
                  ))}
                </div>
              )}
              <p className="text-[10.5px] text-[#8F9BAE] leading-snug">
                Credentials are managed strictly via server environment variables and never exposed to the browser.
              </p>
            </section>

            <section className="border-t border-[#262E3A] pt-3.5 space-y-2 flex-1">
              <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#9AA6B8]">
                <History className="h-3.5 w-3.5 text-blue-400" />
                Recent Generation History
              </div>
              {history.length === 0 ? (
                <p className="text-[11px] text-[#7F8C9F]">
                  No generated ladder diagrams yet. Analyze a requirement and generate a structured diagram to see it here.
                </p>
              ) : (
                <div className="space-y-1.5">
                  {history.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setPreview(item.preview);
                        setActiveStage('preview');
                        setPreviewTab('diagram');
                        simEngineRef.current = null;
                        setSimActive(false);
                        setSimSnapshot(null);
                        setStageNotice(null);
                      }}
                      className="w-full rounded border border-[#28313E] bg-[#13171F] p-2 text-left hover:border-blue-500"
                    >
                      <div className="truncate font-semibold text-[#E6EAF0]">
                        {item.projectName}
                      </div>
                      <div className="mt-0.5 flex items-center justify-between font-mono text-[10px] text-[#8F9BAE]">
                        <span>{item.plcModel}</span>
                        <span>{item.rungCount} rungs</span>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </section>
          </aside>

          {/* CENTER COLUMN: Requirement Editor, Voice Input, Structured Analysis, Clarifications */}
          <section className="flex min-w-0 flex-1 flex-col p-4 space-y-4 lg:overflow-y-auto">
            {/* Requirement Input Card */}
            <div className="rounded border border-[#2A313C] bg-[#191E27] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h1 className="text-sm font-bold text-white">
                    Automation Requirement Specification
                  </h1>
                  <p className="text-[11px] text-[#9AA6B8]">
                    Describe the machine sequence, inputs, outputs, interlocks, timers, or counters in plain engineering English.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {EXAMPLE_REQUIREMENTS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => applyPreset(preset)}
                      className="rounded border border-[#313B4A] bg-[#212835] px-2 py-1 text-[11px] font-medium text-[#D7DEE8] hover:border-blue-500 hover:text-white"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>

              <textarea
                data-testid="ai-requirement-textarea"
                aria-label="Automation Requirement Description"
                rows={4}
                value={requirement}
                onChange={(e) => setRequirement(e.target.value)}
                placeholder="Example: Create an automatic water tank filling system. When the water level becomes low, start the pump. Stop the pump when the tank becomes full. Include manual start and stop controls."
                className="w-full rounded border border-[#323C4B] bg-[#11151C] p-3 text-xs leading-relaxed text-[#E6EAF0] focus:border-blue-500 focus:outline-none"
              />

              <VoiceRequirementInput
                currentRequirement={requirement}
                onApplyTranscript={(next) => setRequirement(next)}
                disabled={analyzing || generating}
              />

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <span className="text-[11px] text-[#8F9BAE]">
                  Pipeline: Requirement Analysis → I/O Extraction → Clarification → Confirmed I/O → Universal Model → FX5U Validation
                </span>
                <SpecularButton
                  variant="primary"
                  size="sm"
                  data-testid="analyze-requirement-btn"
                  disabled={analyzing || !requirement.trim()}
                  onClick={() => void handleAnalyze(false)}
                  className="font-semibold"
                >
                  {analyzing ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Analyzing Requirement...
                    </>
                  ) : (
                    <>
                      <Sparkles className="h-3.5 w-3.5" />
                      Analyze Requirement &amp; Extract I/O
                    </>
                  )}
                </SpecularButton>
              </div>
            </div>

            {/* Structured Requirement Analysis View */}
            {analysis && (
              <div
                data-testid="structured-analysis-card"
                className="rounded border border-[#2A313C] bg-[#191E27] p-4 space-y-3 text-xs"
              >
                <div className="flex items-center justify-between border-b border-[#262E3A] pb-2">
                  <div>
                    <h2 className="text-sm font-bold text-white">
                      Structured Requirement Analysis
                    </h2>
                    <p className="text-[11px] text-[#9AA6B8]">{analysis.automationObjective}</p>
                  </div>
                  <span className="font-mono text-[11px] text-blue-300 tabular-nums">
                    {analysis.operatingSequence.length} steps · {ioTable.length} I/O
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div className="rounded border border-[#262E3A] bg-[#141820] p-3">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-[#9AA6B8]">
                      Operating Sequence
                    </div>
                    <ol className="mt-1.5 list-decimal pl-4 space-y-1 text-[#E2E8F0]">
                      {analysis.operatingSequence.map((step, i) => (
                        <li key={i}>{step}</li>
                      ))}
                    </ol>
                  </div>

                  <div className="rounded border border-[#262E3A] bg-[#141820] p-3 space-y-2">
                    <div>
                      <div className="text-[11px] font-bold uppercase tracking-wider text-[#9AA6B8]">
                        Interlocks &amp; Safety Considerations
                      </div>
                      <ul className="mt-1 list-disc pl-4 space-y-0.5 text-[#D7DEE8]">
                        {[...analysis.interlocks, ...analysis.safetyConsiderations]
                          .slice(0, 6)
                          .map((item, i) => (
                            <li key={i}>{item}</li>
                          ))}
                      </ul>
                    </div>
                    {analysis.missingInformation.length > 0 && (
                      <div className="border-t border-[#252D3A] pt-2">
                        <div className="text-[11px] font-bold uppercase tracking-wider text-amber-300">
                          Missing Information Detected
                        </div>
                        <ul className="mt-1 list-disc pl-4 space-y-0.5 text-amber-200">
                          {analysis.missingInformation.map((m, i) => (
                            <li key={i}>{m}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                </div>

                {/* Interactive Clarification Questions */}
                {analysis.clarificationQuestions.length > 0 && (
                  <div
                    data-testid="clarification-questions-panel"
                    className="rounded border border-[#2F3A4B] bg-[#141820] p-3.5 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-xs font-bold text-white">
                          Clarification Questions ({analysis.clarificationQuestions.length})
                        </h3>
                        <p className="text-[11px] text-[#9AA6B8]">
                          Answer wiring polarity, sensor logic, and fault recovery questions before generating ladder logic.
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={analyzing}
                        onClick={() => void handleAnalyze(true)}
                        className="inline-flex items-center gap-1 rounded border border-[#344052] bg-[#1F2735] px-2.5 py-1 text-[11px] font-medium text-[#E2E8F0] hover:border-blue-500 disabled:opacity-40"
                      >
                        <RefreshCw className={`h-3 w-3 ${analyzing ? 'animate-spin' : ''}`} />
                        Re-analyze with Answers
                      </button>
                    </div>

                    <div className="space-y-2.5">
                      {analysis.clarificationQuestions.map((q: ClarificationQuestion, idx) => (
                        <div
                          key={q.id}
                          className="rounded border border-[#262F3D] bg-[#191F29] p-3 space-y-2"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="font-semibold text-[#E6EAF0]">
                              <span className="font-mono text-blue-400 mr-1.5">Q{idx + 1}.</span>
                              {q.question}
                            </div>
                            <span
                              className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                                q.required
                                  ? 'border border-amber-600/60 bg-amber-950/50 text-amber-300'
                                  : 'border border-[#333F52] bg-[#222936] text-[#9AA6B8]'
                              }`}
                            >
                              {q.required ? 'REQUIRED' : 'OPTIONAL'}
                            </span>
                          </div>
                          <p className="text-[11px] text-[#8F9BAE]">{q.whyItMatters}</p>

                          {q.suggestedOptions.length > 0 && (
                            <div className="flex flex-wrap gap-1.5">
                              {q.suggestedOptions.map((opt) => {
                                const selected = answers[q.id] === opt;
                                return (
                                  <button
                                    key={opt}
                                    type="button"
                                    onClick={() =>
                                      setAnswers((prev) => ({ ...prev, [q.id]: opt }))
                                    }
                                    className={`rounded border px-2 py-1 text-[11px] transition-colors ${
                                      selected
                                        ? 'border-blue-500 bg-blue-600/25 text-white font-semibold'
                                        : 'border-[#313B4C] bg-[#13171F] text-[#C2CBD8] hover:border-blue-500'
                                    }`}
                                  >
                                    {opt}
                                  </button>
                                );
                              })}
                            </div>
                          )}

                          <input
                            type="text"
                            aria-label={`Answer for ${q.question}`}
                            value={answers[q.id] ?? ''}
                            onChange={(e) =>
                              setAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))
                            }
                            placeholder="Type or edit your engineering answer..."
                            className="w-full rounded border border-[#2F3947] bg-[#11151C] px-2.5 py-1.5 text-xs text-white focus:border-blue-500 focus:outline-none"
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="rounded border border-amber-800/40 bg-amber-950/20 px-3 py-2 text-[11px] text-amber-200/90">
                  {MANDATORY_AI_SAFETY_DISCLAIMER}
                </div>
              </div>
            )}
          </section>

          {/* RIGHT COLUMN: Interactive I/O Mapping Table + Validation + Generate Gate */}
          <aside className="flex w-full shrink-0 flex-col border-t border-[#2A313C] bg-[#171C24] text-xs lg:w-[400px] lg:border-t-0 lg:border-l lg:overflow-hidden">
            <div className="flex items-center justify-between border-b border-[#2A313C] px-3.5 py-2.5">
              <div>
                <h2 className="text-xs font-bold text-white">I/O Mapping &amp; Device Confirmation</h2>
                <p className="text-[10.5px] text-[#8F9BAE]">
                  Addresses are illustrative only — edit and confirm before generation.
                </p>
              </div>
              <button
                type="button"
                onClick={addIORow}
                className="inline-flex items-center gap-1 rounded border border-[#323C4C] bg-[#212835] px-2 py-1 text-[11px] font-medium text-[#E2E8F0] hover:border-blue-500 whitespace-nowrap shrink-0"
              >
                <Plus className="h-3.5 w-3.5 text-blue-400 shrink-0" />
                Add I/O
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
              {ioTable.length === 0 ? (
                <div className="rounded border border-dashed border-[#323D4E] bg-[#13171F] p-5 text-center text-[#8F9BAE]">
                  Click <strong className="text-white">Analyze Requirement &amp; Extract I/O</strong>{' '}
                  or <strong className="text-white">Add I/O</strong> to populate the editable device mapping table.
                </div>
              ) : (
                <div className="space-y-2" data-testid="io-mapping-table">
                  {ioTable.map((row) => {
                    const rowIssues = ioIssues.filter(
                      (iss) =>
                        iss.itemId === row.id ||
                        (iss.address &&
                          iss.address.toUpperCase() === row.suggestedAddress.trim().toUpperCase())
                    );
                    const hasErr = rowIssues.some((i) => i.severity === 'error');
                    return (
                      <div
                        key={row.id}
                        className={`rounded border p-2.5 space-y-1.5 ${
                          hasErr
                            ? 'border-red-500/70 bg-red-950/25'
                            : 'border-[#2A3240] bg-[#13171F]'
                        }`}
                      >
                        <div className="grid grid-cols-12 gap-1.5 items-center">
                          <input
                            type="text"
                            aria-label={`Device address for ${row.symbol}`}
                            value={row.suggestedAddress}
                            onChange={(e) =>
                              updateIORow(row.id, { suggestedAddress: e.target.value.toUpperCase() })
                            }
                            placeholder="X0"
                            className="col-span-3 rounded border border-[#323C4C] bg-[#0F131A] px-2 py-1 font-mono text-[11px] font-semibold text-blue-300 focus:border-blue-500 focus:outline-none"
                          />
                          <input
                            type="text"
                            aria-label={`Symbol name for ${row.suggestedAddress}`}
                            value={row.symbol}
                            onChange={(e) =>
                              updateIORow(row.id, { symbol: e.target.value.toUpperCase().replace(/\s+/g, '_') })
                            }
                            placeholder="SYMBOL"
                            className="col-span-4 rounded border border-[#323C4C] bg-[#0F131A] px-2 py-1 font-mono text-[11px] text-white focus:border-blue-500 focus:outline-none"
                          />
                          <select
                            aria-label={`I/O Type for ${row.symbol}`}
                            value={row.ioType}
                            onChange={(e) =>
                              updateIORow(row.id, {
                                ioType: e.target.value as ExtractedIOItem['ioType'],
                              })
                            }
                            className="col-span-4 rounded border border-[#323C4C] bg-[#0F131A] px-1.5 py-1 text-[10.5px] text-[#D7DEE8] focus:border-blue-500 focus:outline-none"
                          >
                            <option value="INPUT">INPUT</option>
                            <option value="OUTPUT">OUTPUT</option>
                            <option value="INTERNAL_RELAY">RELAY</option>
                            <option value="TIMER">TIMER</option>
                            <option value="COUNTER">COUNTER</option>
                            <option value="DATA_REGISTER">REG</option>
                          </select>
                          <button
                            type="button"
                            aria-label={`Remove ${row.symbol}`}
                            onClick={() => removeIORow(row.id)}
                            className="col-span-1 flex justify-center rounded p-1 text-[#8F9BAE] hover:bg-red-950/50 hover:text-red-300"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>

                        <input
                          type="text"
                          aria-label={`Description for ${row.symbol}`}
                          value={row.description}
                          onChange={(e) => updateIORow(row.id, { description: e.target.value })}
                          placeholder="Device engineering description..."
                          className="w-full rounded border border-[#252D3A] bg-[#10141C] px-2 py-1 text-[11px] text-[#C2CBD8] focus:border-blue-500 focus:outline-none"
                        />

                        {rowIssues.map((iss, i) => (
                          <div
                            key={i}
                            className={`text-[10.5px] leading-snug ${
                              iss.severity === 'error' ? 'text-red-300' : 'text-amber-300'
                            }`}
                          >
                            <span className="font-mono font-bold">[{iss.code}]</span> {iss.message}
                          </div>
                        ))}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Validation Summary Card */}
              {ioTable.length > 0 && (
                <div
                  data-testid="io-validation-summary"
                  className={`rounded border p-2.5 text-[11px] ${
                    ioErrorCount > 0
                      ? 'border-red-700/60 bg-red-950/35 text-red-200'
                      : ioWarningCount > 0
                        ? 'border-amber-700/50 bg-amber-950/30 text-amber-200'
                        : 'border-emerald-700/50 bg-emerald-950/30 text-emerald-200'
                  }`}
                >
                  <div className="font-semibold">
                    I/O Validation: {ioErrorCount} error(s), {ioWarningCount} warning(s)
                  </div>
                  {ioErrorCount === 0 && (
                    <div className="mt-0.5 text-[10.5px] opacity-90">
                      {manufacturer === 'mitsubishi'
                        ? 'All X/Y octal addresses, device families, and symbol assignments pass FX5U pre-check.'
                        : 'All device addresses and symbols are unique and ready.'}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Bottom Confirmation & Generation Gate */}
            <div className="border-t border-white/[0.08] bg-[#10151F] p-3.5 space-y-3">
              <SquishSwitch
                testId="confirm-io-checkbox"
                checked={ioConfirmed}
                disabled={ioTable.length === 0 || ioErrorCount > 0}
                onChange={setIoConfirmed}
                accentColor="blue"
                ariaLabel="Confirm I/O assignments"
                className="!items-start"
                label={
                  <span className="text-[11px] font-normal leading-snug text-[#D7DEE8]">
                    I confirm these illustrative I/O assignments are reviewed and ready for structured ladder generation.
                  </span>
                }
              />

              {unansweredRequiredCount > 0 && (
                <div className="rounded border border-amber-700/50 bg-amber-950/30 px-2.5 py-1.5 text-[11px] text-amber-200">
                  {unansweredRequiredCount} required clarification question(s) are still unanswered. Answering them improves wiring polarity and safety accuracy.
                </div>
              )}

              <SpecularButton
                variant="primary"
                size="md"
                data-testid="generate-ladder-btn"
                disabled={generating || !ioConfirmed || ioTable.length === 0 || ioErrorCount > 0}
                onClick={() => void handleGenerateLadder()}
                className="w-full font-semibold"
              >
                {generating ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Generating &amp; Validating Ladder...
                  </>
                ) : (
                  <>
                    <Sparkles className="h-4 w-4" />
                    Generate Structured Ladder Diagram
                  </>
                )}
              </SpecularButton>
            </div>
          </aside>
        </div>
      )}

      {exportModalOpen && preview && (
        <UnifiedExportModal
          project={preview.project}
          documentVersion={preview.project.schemaVersion || '2.0.0'}
          svgElement={previewSvgRef.current}
          onClose={() => setExportModalOpen(false)}
          onApplyConvertedProject={(convertedProj, summary) => {
            setPreview((prev) =>
              prev
                ? {
                    ...prev,
                    project: convertedProj,
                    manufacturer: convertedProj.manufacturer,
                    plcModel: convertedProj.plcModel,
                    mitsubishiILText: undefined,
                    mitsubishiIR: undefined,
                    mitsubishiValidation: undefined,
                    compatibilityReport: undefined,
                  }
                : null
            );
            simEngineRef.current = null;
            setSimActive(false);
            setSimSnapshot(null);
            setStageNotice(summary);
          }}
        />
      )}
    </main>
  );
};
