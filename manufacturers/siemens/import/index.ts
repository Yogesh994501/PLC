export interface SiemensImportInspection {
  supported: boolean;
  formatDetected: string;
  message: string;
}

export function inspectSiemensImportFile(fileName: string): SiemensImportInspection {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.ap16') || lower.endsWith('.ap17') || lower.endsWith('.ap18') || lower.endsWith('.zap18')) {
    return {
      supported: false,
      formatDetected: 'TIA Portal Proprietary Binary Archive',
      message:
        'Proprietary TIA Portal .ap/.zap project archives require Siemens TIA Portal Openness XML export; direct binary import is not supported.',
    };
  }
  if (lower.endsWith('.xml')) {
    return {
      supported: false,
      formatDetected: 'XML (TIA Openness / PLCopen)',
      message:
        'Siemens TIA Openness XML import is scaffolded and not yet verified for lossless round-trip.',
    };
  }
  return {
    supported: false,
    formatDetected: 'Unknown',
    message: `File "${fileName}" is not a supported Siemens import format.`,
  };
}
