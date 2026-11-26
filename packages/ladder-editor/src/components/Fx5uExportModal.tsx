import React from 'react';
import type { PLCProject } from '../../../shared-types/src/index.ts';
import { UnifiedExportModal } from '../../../../src/components/UnifiedExportModal.tsx';

export interface Fx5uExportModalProps {
  project: PLCProject;
  documentVersion: string;
  onClose: () => void;
  onImportProject?: (project: PLCProject, summary: string) => void;
}

export const Fx5uExportModal: React.FC<Fx5uExportModalProps> = ({
  project,
  documentVersion,
  onClose,
  onImportProject,
}) => {
  return (
    <UnifiedExportModal
      project={project}
      documentVersion={documentVersion}
      onClose={onClose}
      onApplyConvertedProject={onImportProject}
      onImportProject={onImportProject}
    />
  );
};
