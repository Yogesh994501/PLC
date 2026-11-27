import React from 'react';
import type { PLCProject } from '../../../shared-types/src/index.ts';
import { UnifiedExportModal } from '../../../../src/components/UnifiedExportModal.tsx';

export interface Fx5uExportModalProps {
  project: PLCProject;
  documentVersion: string;
  svgElement?: SVGSVGElement | null;
  onClose: () => void;
  onImportProject?: (project: PLCProject, summary: string) => void;
}

export const Fx5uExportModal: React.FC<Fx5uExportModalProps> = ({
  project,
  documentVersion,
  svgElement = null,
  onClose,
  onImportProject,
}) => {
  return (
    <UnifiedExportModal
      project={project}
      documentVersion={documentVersion}
      svgElement={svgElement}
      onClose={onClose}
      onApplyConvertedProject={onImportProject}
      onImportProject={onImportProject}
    />
  );
};
