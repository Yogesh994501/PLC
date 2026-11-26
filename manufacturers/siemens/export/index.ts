import type { PLCProject } from '../../../packages/shared-types/src/index.ts';
import { compileSiemensPreview } from '../compiler/index.ts';

export interface SiemensExportBundle {
  format: 'SIEMENS_SCL_LAD_PREVIEW_JSON';
  disclaimer: string;
  sclPreview: string;
  warnings: string[];
  projectJson: string;
}

export function exportSiemensPreviewBundle(project: PLCProject): SiemensExportBundle {
  const compiled = compileSiemensPreview(project);
  return {
    format: 'SIEMENS_SCL_LAD_PREVIEW_JSON',
    disclaimer:
      'Educational structured preview only — NOT a native Siemens TIA Portal .ap18 project archive and NOT verified in official TIA Portal software.',
    sclPreview: compiled.text,
    warnings: compiled.warnings,
    projectJson: JSON.stringify(project, null, 2),
  };
}
