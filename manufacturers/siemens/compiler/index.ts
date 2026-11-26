import type { PLCProject } from '../../../packages/shared-types/src/index.ts';
import { convertRungToLogicalExpressions, formatLogicalExpression } from '../../../packages/ladder-core/src/index.ts';

/**
 * Generates an educational Siemens TIA Portal SCL / LAD-equivalent preview listing.
 * Explicitly labeled as non-compiled engineering preview (never claims TIA Portal verification).
 */
export function compileSiemensPreview(
  project: PLCProject,
  options?: { cpuModel?: string }
): { format: string; text: string; warnings: string[] } {
  const cpuModel = options?.cpuModel || project.plcModel || 'CPU 1214C DC/DC/RLY';
  const lines: string[] = [
    `// PLC GENIUS — Siemens ${cpuModel} Structured Preview (Educational Reference Only)`,
    `// NOT compiled or verified in official Siemens TIA Portal.`,
    `ORGANIZATION_BLOCK "Main"`,
    `VAR_TEMP`,
    `END_VAR`,
    `BEGIN`,
  ];
  const warnings: string[] = [
    'Preview output is an educational SCL/LAD reference and not an official TIA Portal .ap18 archive.',
  ];

  for (const program of project.programs) {
    for (const network of program.networks) {
      lines.push(`  // Network: ${network.name}`);
      for (const rung of network.rungs) {
        lines.push(`  // Rung ${rung.rungNumber}: ${rung.label}`);
        if (!rung.enabled) {
          lines.push(`  // [DISABLED]`);
          continue;
        }
        const logic = convertRungToLogicalExpressions(rung);
        if (!logic.ok) {
          lines.push(`  // [ERROR] ${logic.message}`);
          warnings.push(`Rung ${rung.rungNumber}: ${logic.message}`);
          continue;
        }
        for (const out of logic.outputs) {
          const cond = formatLogicalExpression(out.condition);
          if (out.kind === 'coil') {
            if (out.coilType === 'SET') {
              lines.push(`  IF ${cond} THEN ${out.targetDevice.address} := TRUE; END_IF;`);
            } else if (out.coilType === 'RESET') {
              lines.push(`  IF ${cond} THEN ${out.targetDevice.address} := FALSE; END_IF;`);
            } else if (out.coilType === 'NEGATED') {
              lines.push(`  ${out.targetDevice.address} := NOT (${cond});`);
            } else {
              lines.push(`  ${out.targetDevice.address} := ${cond};`);
            }
          } else {
            lines.push(`  // Box ${out.opcode ?? 'INST'} (${out.targetDevice.address}) EN := ${cond};`);
          }
        }
      }
    }
  }

  lines.push(`END_ORGANIZATION_BLOCK`);
  return { format: 'Siemens SCL/LAD Preview', text: lines.join('\n'), warnings };
}
