import React, { useMemo } from 'react';
import { PLCProject } from '../core/types';
import { workspaceProjectToUniversalProject } from '../core/universal-bridge';
import type { PLCProject as UniversalPLCProject } from '../../packages/shared-types/src/index';
import { UnifiedExportModal } from './UnifiedExportModal';

interface ExportSafetyModalProps {
  project: PLCProject;
  svgElement: SVGSVGElement | null;
  onClose: () => void;
  onApplyConvertedProject?: (universalProj: UniversalPLCProject, summary: string) => void;
  onImportProject?: (universalProj: UniversalPLCProject, summary: string) => void;
}

export const ExportSafetyModal: React.FC<ExportSafetyModalProps> = ({
  project,
  svgElement,
  onClose,
  onApplyConvertedProject,
  onImportProject,
}) => {
  const universalProject = useMemo(() => workspaceProjectToUniversalProject(project), [project]);

  return (
    <UnifiedExportModal
      project={universalProject}
      documentVersion={project.version}
      svgElement={svgElement}
      onClose={onClose}
      onApplyConvertedProject={onApplyConvertedProject}
      onImportProject={onImportProject}
    />
  );
};
