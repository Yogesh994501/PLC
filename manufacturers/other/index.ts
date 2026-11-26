import type { ManufacturerIdentifier, PLCProject } from '../../packages/shared-types/src/index.ts';
import type {
  ImplementationStatus,
  ManufacturerValidationResult,
  ParsedManufacturerAddress,
  UniversalManufacturerAdapter,
} from '../core/types.ts';

interface ScaffoldVendorInput {
  id: ManufacturerIdentifier;
  name: string;
  shortName: string;
  engineeringSoftware: string;
  status: Extract<ImplementationStatus, 'PLANNED' | 'SCAFFOLDED'>;
  familyId: string;
  familyName: string;
  modelId: string;
  modelName: string;
  summary: string;
  docTitle: string;
  docScope: string;
}

function createHonestScaffoldAdapter(spec: ScaffoldVendorInput): UniversalManufacturerAdapter {
  return {
    id: spec.id,
    name: spec.name,
    shortName: spec.shortName,
    engineeringSoftware: spec.engineeringSoftware,
    status: spec.status,
    priorityTier: 3,
    summary: spec.summary,
    families: [
      {
        id: spec.familyId,
        name: spec.familyName,
        description: `${spec.name} ${spec.familyName} (${spec.status.toLowerCase()} capability placeholder — device & instruction rules not yet verified).`,
        engineeringSoftware: spec.engineeringSoftware,
        programmingStyle: 'IEC_VARIABLE',
        status: spec.status,
        models: [
          {
            id: spec.modelId,
            familyId: spec.familyId,
            name: spec.modelName,
            description: `Target placeholder model for ${spec.name}; full vendor address/instruction validation is ${spec.status.toLowerCase()}.`,
            defaultFirmware: 'TBD',
            firmwareVersions: [
              {
                version: 'TBD',
                releaseNotes: 'Adapter scaffolded — firmware-specific limits not yet encoded.',
                supportedFeatures: ['Universal IEC 61131-3 model authoring only'],
                limitations: ['Vendor-specific addressing, compilation, and simulation are NOT implemented yet.'],
              },
            ],
            status: spec.status,
            limitations: [
              `${spec.name} adapter is currently ${spec.status}; do not assume verified device ranges or native ${spec.engineeringSoftware} compatibility.`,
            ],
          },
        ],
      },
    ],
    capabilities: {
      addressParsing: 'UNSUPPORTED',
      validation: 'DIAGNOSTIC_ONLY',
      instructionMapping: 'UNSUPPORTED',
      compilationPreview: 'UNSUPPORTED',
      rendererConvention: 'UNSUPPORTED',
      simulation: 'UNSUPPORTED',
      importSupport: 'UNSUPPORTED',
      exportSupport: 'UNSUPPORTED',
      aiPromptConstraints: 'DIAGNOSTIC_ONLY',
      conversionSupport: 'UNSUPPORTED',
    },
    deviceCatalogue: [],
    instructionCatalogue: [],
    rendererConfig: {
      modeId: 'universal',
      implemented: false,
      displayName: `Universal Engineering (${spec.shortName} mode not implemented)`,
      railAccentColor: '#475569',
      coilNotation: 'PARENTHESES',
      addressPlacement: 'ABOVE_SYMBOL',
      timerBoxLabel: 'TON',
      counterBoxLabel: 'CTU',
      notes: `Dedicated ${spec.name} visual convention is not implemented yet; falls back to Universal Engineering mode.`,
    },
    simulatorSemantics: {
      capabilityLevel: 'UNSUPPORTED',
      defaultTimerBaseMs: 100,
      supportsNativeTON: false,
      supportsNativeTOF: false,
      supportsNativeRTO: false,
      supportsEdgeSensitiveCTU: false,
      addressingModel: 'IEC_GENERIC',
      notes: `${spec.name} simulator semantics are NOT implemented yet.`,
      unsupportedNotes: [
        `Do not simulate ${spec.name} programs assuming Mitsubishi FX5U or Siemens behavior.`,
      ],
    },
    unsupportedFeatureWarnings: [
      `${spec.name} (${spec.familyName}) is currently ${spec.status}. Vendor-specific device ranges, instruction validation, simulation, and ${spec.engineeringSoftware} export are NOT implemented.`,
    ],
    documentationLinks: [
      {
        title: spec.docTitle,
        scope: spec.docScope,
      },
    ],
    aiAddressingPrompt: `${spec.name} adapter is ${spec.status}: do not fabricate vendor-specific memory limits; stick to standard IEC 61131-3 symbols and explicitly warn the user that ${spec.name} validation is not yet implemented.`,

    parseAddress(address: string): ParsedManufacturerAddress {
      return {
        valid: false,
        raw: address,
        normalized: address.trim(),
        errorCode: `${spec.id.toUpperCase()}-ADAPTER-NOT-IMPLEMENTED`,
        errorMessage: `${spec.name} address parser is ${spec.status} and not yet implemented.`,
        suggestion: 'Select Mitsubishi FX5U or Siemens S7-1200/S7-1500 for full vendor validation.',
      };
    },

    validateProject(project: PLCProject, options?: { cpuModel?: string }): ManufacturerValidationResult {
      return {
        valid: true,
        manufacturer: spec.id,
        cpuModel: options?.cpuModel || project.plcModel || spec.modelId,
        checkedAt: new Date().toISOString(),
        errorCount: 0,
        warningCount: 1,
        infoCount: 0,
        issues: [
          {
            errorCode: `${spec.id.toUpperCase()}-ADAPTER-${spec.status}`,
            severity: 'warning',
            definiteFailure: false,
            message: `${spec.name} (${spec.familyName}) manufacturer validation is currently ${spec.status}. Only universal structural checks were performed.`,
            suggestion: `Use Mitsubishi FX5U or Siemens S7-1200/S7-1500 for full vendor-specific validation.`,
          },
        ],
      };
    },
  };
}

export const TIER3_SCAFFOLD_ADAPTERS: UniversalManufacturerAdapter[] = [
  createHonestScaffoldAdapter({
    id: 'beckhoff',
    name: 'Beckhoff Automation',
    shortName: 'Beckhoff',
    engineeringSoftware: 'TwinCAT 3',
    status: 'SCAFFOLDED',
    familyId: 'twincat3-cx',
    familyName: 'TwinCAT 3 / CX Embedded PC',
    modelId: 'CX9020',
    modelName: 'CX9020 Embedded PC',
    summary: 'Scaffolded IEC 61131-3 TwinCAT 3 capability placeholder (not yet implemented).',
    docTitle: 'Beckhoff Information System — TwinCAT 3 PLC IEC 61131-3',
    docScope: 'TwinCAT 3 PLC variables, EtherCAT I/O mapping, and LD/ST semantics',
  }),
  createHonestScaffoldAdapter({
    id: 'abb',
    name: 'ABB Automation',
    shortName: 'ABB',
    engineeringSoftware: 'Automation Builder',
    status: 'SCAFFOLDED',
    familyId: 'ac500',
    familyName: 'AC500 PLC Series',
    modelId: 'PM5630-2ETH',
    modelName: 'AC500 PM5630-2ETH',
    summary: 'Scaffolded ABB AC500 capability placeholder (not yet implemented).',
    docTitle: 'ABB Automation Builder / AC500 Documentation',
    docScope: 'AC500 CODESYS-based IEC 61131-3 programming reference',
  }),
  createHonestScaffoldAdapter({
    id: 'delta',
    name: 'Delta Electronics',
    shortName: 'Delta',
    engineeringSoftware: 'ISPSoft',
    status: 'SCAFFOLDED',
    familyId: 'delta-as',
    familyName: 'AS / DVP Series',
    modelId: 'AS228P-A',
    modelName: 'Delta AS228P-A',
    summary: 'Scaffolded Delta AS/DVP ISPSoft capability placeholder (not yet implemented).',
    docTitle: 'Delta AS Series Programming Manual',
    docScope: 'Delta ISPSoft device addressing and instruction set',
  }),
  createHonestScaffoldAdapter({
    id: 'keyence',
    name: 'Keyence Corporation',
    shortName: 'Keyence',
    engineeringSoftware: 'KV STUDIO',
    status: 'PLANNED',
    familyId: 'kv-8000',
    familyName: 'KV-8000 Series',
    modelId: 'KV-8000',
    modelName: 'Keyence KV-8000',
    summary: 'Planned Keyence KV-8000 adapter (not yet implemented).',
    docTitle: 'Keyence KV-8000 Series User\'s Manual',
    docScope: 'KV STUDIO device memory and ladder instruction reference',
  }),
  createHonestScaffoldAdapter({
    id: 'panasonic',
    name: 'Panasonic Industry',
    shortName: 'Panasonic',
    engineeringSoftware: 'FPWIN Pro7',
    status: 'PLANNED',
    familyId: 'fp7',
    familyName: 'FP7 Series',
    modelId: 'AFP7CPS31E',
    modelName: 'Panasonic FP7 CPS31E',
    summary: 'Planned Panasonic FP7 adapter (not yet implemented).',
    docTitle: 'Panasonic FPWIN Pro7 / FP7 Programming Manual',
    docScope: 'FP7 IEC 61131-3 addressing and instruction semantics',
  }),
  createHonestScaffoldAdapter({
    id: 'wago',
    name: 'WAGO Corporation',
    shortName: 'WAGO',
    engineeringSoftware: 'CODESYS V3.5 / e!COCKPIT',
    status: 'PLANNED',
    familyId: 'pfc200',
    familyName: 'PFC200 Controller Series',
    modelId: '750-8212',
    modelName: 'WAGO PFC200 750-8212',
    summary: 'Planned WAGO PFC200 CODESYS adapter (not yet implemented).',
    docTitle: 'WAGO PFC200 Manual & CODESYS V3.5 Reference',
    docScope: 'WAGO 750-series I/O and IEC 61131-3 programming',
  }),
  createHonestScaffoldAdapter({
    id: 'phoenix-contact',
    name: 'Phoenix Contact',
    shortName: 'Phoenix Contact',
    engineeringSoftware: 'PLCnext Engineer',
    status: 'PLANNED',
    familyId: 'plcnext-axc',
    familyName: 'PLCnext Control (AXC F)',
    modelId: 'AXC F 2152',
    modelName: 'Phoenix Contact AXC F 2152',
    summary: 'Planned Phoenix Contact PLCnext Engineer adapter (not yet implemented).',
    docTitle: 'Phoenix Contact PLCnext Technology Info Center',
    docScope: 'AXC F 2152 IEC 61131-3 and Axioline I/O documentation',
  }),
  createHonestScaffoldAdapter({
    id: 'ls-electric',
    name: 'LS Electric',
    shortName: 'LS Electric',
    engineeringSoftware: 'XG5000',
    status: 'PLANNED',
    familyId: 'xgt-xgb',
    familyName: 'XGT / XGB Series',
    modelId: 'XBC-DN32H',
    modelName: 'LS Electric XGB XBC-DN32H',
    summary: 'Planned LS Electric XG5000 adapter (not yet implemented).',
    docTitle: 'LS Electric XGB/XGT Instruction & Programming Manual',
    docScope: 'XG5000 P/M/D/T/C device addressing and ladder instructions',
  }),
];
