import type { PLCProject } from '../../../packages/shared-types/src/index.ts';
import { compileSiemensPreview } from '../compiler/index.ts';

export interface SiemensExportBundle {
  format: 'SIEMENS_TIA_EXTERNAL_SCL_SOURCE';
  disclaimer: string;
  sclSource: string;
  sclPreview: string;
  warnings: string[];
}

export function exportSiemensPreviewBundle(project: PLCProject): SiemensExportBundle {
  const compiled = compileSiemensPreview(project);
  return {
    format: 'SIEMENS_TIA_EXTERNAL_SCL_SOURCE',
    disclaimer:
      'TIA Portal External SCL Source (.scl) — NOT a native Siemens TIA Portal .ap18/.zap18 binary archive and NOT verified in official TIA Portal software.',
    sclSource: compiled.text,
    sclPreview: compiled.text,
    warnings: compiled.warnings,
  };
}
