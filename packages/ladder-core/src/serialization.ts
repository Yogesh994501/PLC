import {
  UNIVERSAL_SCHEMA_VERSION,
  type DeserializationResult,
  type PLCProject,
  type SerializedPLCProject,
} from '../../shared-types/src/index.ts';
import { validateUniversalProject } from './validation.ts';

/** Deterministic FNV-1a 32-bit hex checksum for serialization integrity checks */
export function computeProjectChecksum(project: PLCProject): string {
  const canonical = JSON.stringify(project);
  let hash = 0x811c9dc5;
  for (let i = 0; i < canonical.length; i++) {
    hash ^= canonical.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `fnv1a_${(hash >>> 0).toString(16).padStart(8, '0')}`;
}

export function serializeProject(
  project: PLCProject,
  documentVersion = '1.0.0'
): string {
  const envelope: SerializedPLCProject = {
    schemaVersion: UNIVERSAL_SCHEMA_VERSION,
    documentVersion,
    checksum: computeProjectChecksum(project),
    serializedAt: new Date().toISOString(),
    project,
  };
  return JSON.stringify(envelope, null, 2);
}

interface LegacyV1Envelope {
  schemaVersion: '1.0.0';
  documentVersion?: string;
  project: Partial<PLCProject>;
}

function hydrateDefaults(raw: Partial<PLCProject>): PLCProject {
  const now = new Date().toISOString();
  return {
    id: raw.id ?? 'proj_recovered',
    name: raw.name ?? 'Untitled Project',
    description: raw.description ?? '',
    manufacturer: raw.manufacturer ?? 'universal',
    plcModel: raw.plcModel ?? 'GENERIC_IEC_61131_3',
    firmwareVersion: raw.firmwareVersion ?? '1.0.0',
    createdAt: raw.createdAt ?? now,
    updatedAt: raw.updatedAt ?? now,
    programs: Array.isArray(raw.programs) ? raw.programs : [],
    projectSettings: {
      scanCycleWatchdogMs: raw.projectSettings?.scanCycleWatchdogMs ?? 200,
      strictStructuralValidation: raw.projectSettings?.strictStructuralValidation ?? true,
      defaultTimebaseMs: raw.projectSettings?.defaultTimebaseMs ?? 100,
      ...(raw.projectSettings?.educationalSafetyBanner !== undefined
        ? { educationalSafetyBanner: raw.projectSettings.educationalSafetyBanner }
        : {}),
      ...(raw.projectSettings?.customProperties !== undefined
        ? { customProperties: raw.projectSettings.customProperties }
        : {}),
    },
  };
}

export function deserializeProject(jsonText: string): DeserializationResult {
  const warnings: string[] = [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch (err) {
    return {
      ok: false,
      warnings,
      error: `Invalid JSON payload: ${(err as Error).message}`,
    };
  }

  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, warnings, error: 'Serialized project must be a JSON object.' };
  }

  const record = parsed as Record<string, unknown>;
  const schemaVersion = typeof record.schemaVersion === 'string' ? record.schemaVersion : '';

  if (!schemaVersion) {
    return {
      ok: false,
      warnings,
      error: 'Missing required "schemaVersion" field in serialized project envelope.',
    };
  }

  if (schemaVersion === '1.0.0') {
    const legacy = parsed as LegacyV1Envelope;
    const migrated = hydrateDefaults(legacy.project ?? {});
    warnings.push('Migrated project document from legacy schemaVersion 1.0.0 to 2.0.0 with default projectSettings.');
    return {
      ok: true,
      project: migrated,
      migratedFrom: '1.0.0',
      warnings,
    };
  }

  if (schemaVersion !== UNIVERSAL_SCHEMA_VERSION) {
    return {
      ok: false,
      warnings,
      error: `Unsupported schemaVersion "${schemaVersion}". Supported versions: 1.0.0, ${UNIVERSAL_SCHEMA_VERSION}.`,
    };
  }

  const envelope = parsed as SerializedPLCProject;
  if (!envelope.project || typeof envelope.project !== 'object') {
    return { ok: false, warnings, error: 'Envelope is missing the "project" document payload.' };
  }

  const expectedChecksum = computeProjectChecksum(envelope.project);
  if (envelope.checksum && envelope.checksum !== expectedChecksum) {
    return {
      ok: false,
      warnings,
      error: `Data integrity check failed: expected checksum ${envelope.checksum} but computed ${expectedChecksum}.`,
    };
  }

  const hydrated = hydrateDefaults(envelope.project);
  const validation = validateUniversalProject(hydrated);
  if (!validation.valid) {
    warnings.push(
      `Deserialized project contains ${validation.errorCount} structural validation error(s). Inspect validation report.`
    );
  }

  return {
    ok: true,
    project: hydrated,
    warnings,
  };
}
