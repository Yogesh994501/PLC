import type { PLCProject } from '../../shared-types/src/index.ts';
import {
  deserializeProject,
  serializeProject,
  validateUniversalProject,
} from '../../ladder-core/src/index.ts';
import type { ProjectStorageAdapter, SavedProjectRecord } from './types.ts';

const LOCAL_STORAGE_KEY = 'plc_genius_universal_editor_projects_v2';

export interface ExportProjectResult {
  ok: boolean;
  json: string;
  fileName: string;
  documentVersion: string;
}

export interface ImportProjectResult {
  ok: boolean;
  project?: PLCProject;
  documentVersion: string;
  warnings: string[];
  error?: string;
}

export function exportProjectToJson(
  project: PLCProject,
  documentVersion = '1.0.0'
): ExportProjectResult {
  const json = serializeProject(project, documentVersion);
  const safeName =
    project.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '') || 'plc_project';
  return {
    ok: true,
    json,
    fileName: `${safeName}.plc.json`,
    documentVersion,
  };
}

/**
 * Safely parses, checksum-verifies, and structurally validates an imported JSON project.
 * Preserves schemaVersion, documentVersion, all branches/connections, and unsupported vendor metadata.
 */
export function importProjectFromJson(jsonText: string): ImportProjectResult {
  if (!jsonText || !jsonText.trim()) {
    return {
      ok: false,
      documentVersion: '1.0.0',
      warnings: [],
      error: 'Import failed: JSON input is empty.',
    };
  }

  let extractedDocVersion = '1.0.0';
  try {
    const raw = JSON.parse(jsonText) as Record<string, unknown>;
    if (typeof raw?.documentVersion === 'string' && raw.documentVersion.trim()) {
      extractedDocVersion = raw.documentVersion.trim();
    }
  } catch {
    // Let deserializeProject report structured JSON syntax error
  }

  const parsed = deserializeProject(jsonText);
  if (!parsed.ok || !parsed.project) {
    return {
      ok: false,
      documentVersion: extractedDocVersion,
      warnings: parsed.warnings,
      error: parsed.error ?? 'Malformed or unsupported project file.',
    };
  }

  const validation = validateUniversalProject(parsed.project);
  const warnings = [...parsed.warnings];
  if (validation.warningCount > 0) {
    warnings.push(
      `Imported project has ${validation.warningCount} validation warning(s). Review the Validation panel.`
    );
  }

  return {
    ok: true,
    project: parsed.project,
    documentVersion: extractedDocVersion,
    warnings,
  };
}

/**
 * In-memory storage adapter for deterministic automated testing and non-browser runtimes.
 */
export class InMemoryProjectStorageAdapter implements ProjectStorageAdapter {
  public readonly adapterName = 'in-memory';
  private readonly records = new Map<string, SavedProjectRecord>();

  public listProjects(): SavedProjectRecord[] {
    return Array.from(this.records.values()).sort((a, b) =>
      b.savedAt.localeCompare(a.savedAt)
    );
  }

  public saveProject(
    project: PLCProject,
    documentVersion = '1.0.0'
  ): ReturnType<ProjectStorageAdapter['saveProject']> {
    const stamped: PLCProject = {
      ...project,
      updatedAt: new Date().toISOString(),
    };
    const serializedJson = serializeProject(stamped, documentVersion);
    const record: SavedProjectRecord = {
      id: stamped.id,
      name: stamped.name,
      plcModel: stamped.plcModel,
      manufacturer: stamped.manufacturer,
      documentVersion,
      updatedAt: stamped.updatedAt,
      savedAt: new Date().toISOString(),
      serializedJson,
    };
    this.records.set(record.id, record);
    return { ok: true, record };
  }

  public loadProject(projectId: string): ReturnType<ProjectStorageAdapter['loadProject']> {
    const record = this.records.get(projectId);
    if (!record) {
      return {
        ok: false,
        warnings: [],
        error: `Saved project "${projectId}" was not found.`,
      };
    }
    const imported = importProjectFromJson(record.serializedJson);
    return {
      ok: imported.ok,
      project: imported.project,
      documentVersion: imported.documentVersion,
      warnings: imported.warnings,
      error: imported.error,
    };
  }

  public deleteProject(projectId: string): boolean {
    return this.records.delete(projectId);
  }
}

/**
 * Browser localStorage persistence adapter behind the ProjectStorageAdapter interface.
 * Can later be swapped with a Firebase Firestore or Desktop FS adapter without touching editor logic.
 */
export class LocalStorageProjectAdapter implements ProjectStorageAdapter {
  public readonly adapterName = 'browser-local-storage';
  private readonly storageKey: string;
  private readonly fallback = new InMemoryProjectStorageAdapter();

  constructor(storageKey = LOCAL_STORAGE_KEY) {
    this.storageKey = storageKey;
  }

  private getStorage(): Storage | null {
    if (typeof window === 'undefined') return null;
    try {
      return window.localStorage;
    } catch {
      return null;
    }
  }

  private readAll(): SavedProjectRecord[] {
    const storage = this.getStorage();
    if (!storage) return this.fallback.listProjects();
    try {
      const raw = storage.getItem(this.storageKey);
      if (!raw) return [];
      const parsed = JSON.parse(raw) as unknown;
      if (!Array.isArray(parsed)) return [];
      return parsed.filter(
        (item): item is SavedProjectRecord =>
          Boolean(item) &&
          typeof item === 'object' &&
          typeof (item as SavedProjectRecord).id === 'string' &&
          typeof (item as SavedProjectRecord).serializedJson === 'string'
      );
    } catch {
      return [];
    }
  }

  private writeAll(records: SavedProjectRecord[]): boolean {
    const storage = this.getStorage();
    if (!storage) return false;
    try {
      storage.setItem(this.storageKey, JSON.stringify(records));
      return true;
    } catch {
      return false;
    }
  }

  public listProjects(): SavedProjectRecord[] {
    return this.readAll().sort((a, b) => b.savedAt.localeCompare(a.savedAt));
  }

  public saveProject(
    project: PLCProject,
    documentVersion = '1.0.0'
  ): ReturnType<ProjectStorageAdapter['saveProject']> {
    const storage = this.getStorage();
    if (!storage) {
      return this.fallback.saveProject(project, documentVersion);
    }
    const stamped: PLCProject = {
      ...project,
      updatedAt: new Date().toISOString(),
    };
    const serializedJson = serializeProject(stamped, documentVersion);
    const record: SavedProjectRecord = {
      id: stamped.id,
      name: stamped.name,
      plcModel: stamped.plcModel,
      manufacturer: stamped.manufacturer,
      documentVersion,
      updatedAt: stamped.updatedAt,
      savedAt: new Date().toISOString(),
      serializedJson,
    };

    const existing = this.readAll().filter((r) => r.id !== record.id);
    const written = this.writeAll([record, ...existing]);
    if (!written) {
      return {
        ok: false,
        error: 'Unable to save project to browser storage (quota exceeded or storage blocked).',
      };
    }
    return { ok: true, record };
  }

  public loadProject(projectId: string): ReturnType<ProjectStorageAdapter['loadProject']> {
    const storage = this.getStorage();
    if (!storage) {
      return this.fallback.loadProject(projectId);
    }
    const record = this.readAll().find((r) => r.id === projectId);
    if (!record) {
      return {
        ok: false,
        warnings: [],
        error: `Saved project "${projectId}" was not found in local storage.`,
      };
    }
    const imported = importProjectFromJson(record.serializedJson);
    return {
      ok: imported.ok,
      project: imported.project,
      documentVersion: imported.documentVersion,
      warnings: imported.warnings,
      error: imported.error,
    };
  }

  public deleteProject(projectId: string): boolean {
    const storage = this.getStorage();
    if (!storage) {
      return this.fallback.deleteProject(projectId);
    }
    const current = this.readAll();
    const next = current.filter((r) => r.id !== projectId);
    if (next.length === current.length) return false;
    return this.writeAll(next);
  }
}
