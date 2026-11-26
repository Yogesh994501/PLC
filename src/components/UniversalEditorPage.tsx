import React, { useMemo } from 'react';
import type { PLCProject as UniversalPLCProject } from '../../packages/shared-types/src/index';
import {
  LadderEditorWorkspace,
  LocalStorageProjectAdapter,
} from '../../packages/ladder-editor/src/index';

export interface UniversalEditorPageProps {
  importedProject?: { project: UniversalPLCProject; token: number; sourceLabel?: string } | null;
  aiAssistantOpen?: boolean;
  onToggleAiAssistant?: () => void;
  isVisible?: boolean;
  onDirtyChange?: (dirty: boolean) => void;
  onProjectSaved?: (project: UniversalPLCProject) => void;
}

export const UniversalEditorPage: React.FC<UniversalEditorPageProps> = ({
  importedProject,
  aiAssistantOpen,
  onToggleAiAssistant,
  isVisible = true,
  onDirtyChange,
  onProjectSaved,
}) => {
  const storageAdapter = useMemo(() => new LocalStorageProjectAdapter(), []);
  return (
    <LadderEditorWorkspace
      storageAdapter={storageAdapter}
      importedProject={importedProject}
      aiAssistantOpen={aiAssistantOpen}
      onToggleAiAssistant={onToggleAiAssistant}
      isVisible={isVisible}
      onDirtyChange={onDirtyChange}
      onProjectSaved={onProjectSaved}
    />
  );
};
