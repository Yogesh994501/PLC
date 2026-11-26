import type {
  AIProviderId,
  AnalyzeRequirementRequest,
  ExplainRungRequest,
  GenerateLadderRequest,
  ProviderDescriptor,
  SuggestEditRequest,
  ValidateGenerationRequest,
} from '../schemas/index.ts';
import {
  defaultProviderRegistry,
  type AIProviderRegistry,
} from '../providers/registry.ts';
import {
  runExplainRungAgent,
  runLadderGenerationAgent,
  runRequirementAnalysisAgent,
  runSuggestEditAgent,
  validateGeneratedProject,
} from '../agents/index.ts';

export interface AIOrchestratorOptions {
  registry?: AIProviderRegistry;
}

/**
 * Provider-independent AI orchestration facade used by Express API routes and tests.
 */
export class PLCAIGenerationOrchestrator {
  private readonly registry: AIProviderRegistry;

  constructor(options: AIOrchestratorOptions = {}) {
    this.registry = options.registry ?? defaultProviderRegistry;
  }

  public listProviders(): { defaultProvider: AIProviderId; providers: ProviderDescriptor[] } {
    return {
      defaultProvider: this.registry.getDefaultProviderId(),
      providers: this.registry.listProviders(),
    };
  }

  public async analyzeRequirement(req: AnalyzeRequirementRequest) {
    const provider = this.registry.resolve(req.provider);
    return runRequirementAnalysisAgent(provider, {
      requirement: req.requirement,
      manufacturer: req.manufacturer,
      plcModel: req.plcModel,
      previousAnswers: req.previousAnswers,
    });
  }

  public async extractIO(req: AnalyzeRequirementRequest) {
    const res = await this.analyzeRequirement(req);
    return {
      ioTable: res.ioTable,
      ioValidationIssues: res.ioValidationIssues,
      illustrativeDisclaimer:
        'Extracted I/O addresses are illustrative placeholders only. Confirm and adjust to match your physical electrical drawings before generation.',
      providerUsed: res.providerUsed,
      modelUsed: res.modelUsed,
    };
  }

  public async clarifyRequirement(req: AnalyzeRequirementRequest) {
    const res = await this.analyzeRequirement(req);
    return {
      clarificationQuestions: res.analysis.clarificationQuestions,
      missingInformation: res.analysis.missingInformation,
      readyForGeneration: res.analysis.readyForGeneration,
      safetyConsiderations: res.analysis.safetyConsiderations,
      providerUsed: res.providerUsed,
      modelUsed: res.modelUsed,
    };
  }

  public async generateLadder(req: GenerateLadderRequest) {
    const provider = this.registry.resolve(req.provider);
    return runLadderGenerationAgent(provider, {
      requirement: req.requirement,
      manufacturer: req.manufacturer,
      plcModel: req.plcModel,
      ioTable: req.ioTable,
      clarifications: req.clarifications,
      analysis: req.analysis,
    });
  }

  public async explainRung(req: ExplainRungRequest) {
    const provider = this.registry.resolve(req.provider);
    return runExplainRungAgent(provider, {
      project: req.project,
      rungId: req.rungId,
    });
  }

  public async suggestEdit(req: SuggestEditRequest) {
    const provider = this.registry.resolve(req.provider);
    return runSuggestEditAgent(provider, {
      project: req.project,
      command: req.command,
      selectedRungId: req.selectedRungId,
      selectedElementId: req.selectedElementId,
    });
  }

  public validateGeneration(req: ValidateGenerationRequest) {
    return validateGeneratedProject(req.project, req.ioTable);
  }
}

export const defaultAIOrchestrator = new PLCAIGenerationOrchestrator();
