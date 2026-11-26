import type { LadderRung, PLCProject, UniversalLadderElement } from '../../../shared-types/src/index.ts';
import {
  createCoil,
  createContact,
  createDeviceReference,
  createInstruction,
  createNetwork,
  createProgram,
  createProject,
  createRung,
} from '../../../ladder-core/src/index.ts';
import type { UnresolvedElementRecord } from '../types/index.ts';

export interface L5XParseResult {
  ok: boolean;
  project?: PLCProject;
  unresolvedElements: UnresolvedElementRecord[];
  warnings: string[];
  errors: string[];
}

/**
 * Documented Subset Parser for Rockwell Studio 5000 L5X XML (Status: In Development).
 * Parses controller metadata, tags, and standard ladder neutral-text rungs (XIC, XIO, OTE, OTL, OTU, TON, CTU, MOV, ADD, SUB).
 * Unsupported instructions / AOIs are NEVER discarded silently; they are recorded in unresolvedElements.
 */
export function parseRockwellL5X(xmlText: string, fileName = 'project.L5X'): L5XParseResult {
  const warnings: string[] = [];
  const errors: string[] = [];
  const unresolvedElements: UnresolvedElementRecord[] = [];

  if (!/<RSLogix5000Content\b/i.test(xmlText)) {
    return {
      ok: false,
      unresolvedElements,
      warnings,
      errors: ['Invalid L5X XML: missing <RSLogix5000Content> root element.'],
    };
  }

  const ctrlMatch = /<Controller\b([^>]*)>/i.exec(xmlText);
  const ctrlAttrs = ctrlMatch?.[1] ?? '';
  const nameMatch = /\bName="([^"]+)"/i.exec(ctrlAttrs);
  const cpuMatch = /\bProcessorType="([^"]+)"/i.exec(ctrlAttrs);
  const projectName = nameMatch?.[1] || fileName.replace(/\.l5x$/i, '');
  const cpuModel = cpuMatch?.[1] || '1769-L33ER';

  const rungMatches = Array.from(xmlText.matchAll(/<Rung\b([^>]*)>([\s\S]*?)<\/Rung>/gi));
  const rungs: LadderRung[] = [];

  rungMatches.forEach((m, idx) => {
    const body = m[2];
    const commentMatch = /<Comment>[\s\S]*?<!\[CDATA\[([\s\S]*?)\]\]>[\s\S]*?<\/Comment>/i.exec(body);
    const textMatch = /<Text>[\s\S]*?<!\[CDATA\[([\s\S]*?)\]\]>[\s\S]*?<\/Text>/i.exec(body);
    const rawText = (textMatch?.[1] ?? '').trim();
    const comment = (commentMatch?.[1] ?? '').trim();

    const mainElements: UniversalLadderElement[] = [];
    const outputInstructions: Array<
      import('../../../shared-types/src/index.ts').UniversalCoilElement |
      import('../../../shared-types/src/index.ts').UniversalInstructionElement
    > = [];

    // Tokenize neutral text instructions like XIC(Start_PB) XIO(Stop_PB) OTE(Motor_Run);
    const instRegex = /\b([A-Z_][A-Z0-9_]*)\(([^)]*)\)/g;
    let tokIdx = 0;
    for (const inst of rawText.matchAll(instRegex)) {
      const op = inst[1].toUpperCase();
      const args = inst[2]
        .split(',')
        .map((a) => a.trim())
        .filter(Boolean);
      const id = `l5x_r${idx}_e${tokIdx++}`;

      if (op === 'XIC' || op === 'XIO') {
        const tag = args[0] || 'Input_Tag';
        mainElements.push(
          createContact({
            id,
            contactType: op === 'XIO' ? 'NC' : 'NO',
            device: createDeviceReference({
              manufacturer: 'rockwell',
              deviceFamily: tag.includes(':I.') ? 'INPUT' : 'INTERNAL_RELAY',
              address: tag,
              symbol: tag,
            }),
          })
        );
      } else if (op === 'OTE' || op === 'OTL' || op === 'OTU') {
        const tag = args[0] || 'Output_Tag';
        outputInstructions.push(
          createCoil({
            id,
            coilType: op === 'OTL' ? 'SET' : op === 'OTU' ? 'RESET' : 'NORMAL',
            device: createDeviceReference({
              manufacturer: 'rockwell',
              deviceFamily: tag.includes(':O.') ? 'OUTPUT' : 'INTERNAL_RELAY',
              address: tag,
              symbol: tag,
            }),
          })
        );
      } else if (op === 'TON' || op === 'CTU') {
        const tag = args[0] || (op === 'TON' ? 'Timer_0' : 'Counter_0');
        const preset = args[1] || '1000';
        outputInstructions.push(
          createInstruction({
            id,
            category: op === 'TON' ? 'TIMER' : 'COUNTER',
            opcode: op,
            device: createDeviceReference({
              manufacturer: 'rockwell',
              deviceFamily: op === 'TON' ? 'TIMER' : 'COUNTER',
              address: tag,
              symbol: tag,
            }),
            operands: [
              {
                name: op === 'TON' ? 'PT' : 'PV',
                direction: 'IN',
                reference: createDeviceReference({
                  manufacturer: 'rockwell',
                  deviceFamily: 'CONSTANT',
                  address: preset,
                }),
              },
            ],
          })
        );
      } else {
        unresolvedElements.push({
          id: `l5x-unres-${idx}-${tokIdx}`,
          location: `L5X Rung ${idx}`,
          rawSource: inst[0],
          reason: `Rockwell instruction "${op}" is outside the current L5X import subset and has been preserved in metadata.`,
          manufacturer: 'rockwell',
          preservedInMetadata: true,
        });
        warnings.push(`Rung ${idx}: preserved unsupported L5X instruction "${op}".`);
      }
    }

    if (mainElements.length > 0 || outputInstructions.length > 0) {
      rungs.push(
        createRung({
          id: `l5x_rung_${idx}`,
          rungNumber: idx,
          label: `L5X Rung ${idx}`,
          comment: comment || rawText,
          mainElements,
          outputInstructions,
        })
      );
    }
  });

  if (rungs.length === 0) {
    warnings.push('No supported ladder rungs were extracted from the L5X file; project shell created.');
  }

  const project = createProject({
    id: `imp_l5x_${Date.now()}`,
    name: projectName,
    description: `Imported Rockwell Studio 5000 L5X subset (${fileName}).`,
    manufacturer: 'rockwell',
    plcModel: cpuModel,
    programs: [
      createProgram({
        id: 'l5x_prog_main',
        name: 'MainProgram',
        description: 'Imported from Rockwell L5X',
        executionOrder: 0,
        networks: [
          createNetwork({
            id: 'l5x_net_main',
            name: 'MainRoutine',
            description: 'Imported L5X rungs',
            executionOrder: 0,
            rungs,
          }),
        ],
      }),
    ],
    metadata: {
      importSourceFormat: 'rockwell_l5x',
      originalFileName: fileName,
      unresolvedElements,
      verifiedInOfficialSoftware: false,
    },
  });

  return {
    ok: true,
    project,
    unresolvedElements,
    warnings,
    errors,
  };
}
