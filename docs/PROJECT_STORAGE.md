# Project Storage & JSON Serialization Architecture

## Storage Abstraction (`ProjectStorageAdapter`)

Persistence in `packages/ladder-editor/src/storage.ts` is isolated behind the `ProjectStorageAdapter` interface so browser storage, Firebase Firestore, or desktop filesystem storage can be swapped without modifying any editor logic:

```ts
export interface ProjectStorageAdapter {
  readonly adapterName: string;
  listProjects(): SavedProjectRecord[];
  saveProject(project: PLCProject, documentVersion?: string): {
    ok: boolean;
    record?: SavedProjectRecord;
    error?: string;
  };
  loadProject(projectId: string): {
    ok: boolean;
    project?: PLCProject;
    documentVersion?: string;
    warnings: string[];
    error?: string;
  };
  deleteProject(projectId: string): boolean;
}
```

### Built-In Implementations

1. **`LocalStorageProjectAdapter`**: Default adapter for the web application. Persists serialized project records under `plc_genius_universal_editor_projects_v2` in `window.localStorage`, with graceful fallback if storage is unavailable or quota-limited.
2. **`InMemoryProjectStorageAdapter`**: Deterministic adapter used by automated unit/integration tests and non-browser environments.

## JSON Export & Import Format

Export (`exportProjectToJson`) and Import (`importProjectFromJson`) reuse Phase 2's `serializeProject()` and `deserializeProject()` envelopes directly:

- Preserves `schemaVersion` (`"2.0.0"`), `documentVersion`, FNV-1a integrity `checksum`, `serializedAt`, and the full `PLCProject` payload.
- Preserves all explicit `connectivity.nodes`, `connectivity.connections`, `branches`, `nestedBranchIds`, and `manufacturerMetadata` (including custom/vendor attributes on instructions that are not natively executed by the universal core).
- Legacy `schemaVersion: "1.0.0"` payloads are automatically migrated to `"2.0.0"` with an informational warning.

## Graceful Malformed File Handling

When importing a `.json` file or pasted JSON payload:

- Empty input, invalid JSON syntax, missing `schemaVersion`, unsupported schema versions, or tampered checksums return `{ ok: false, error: '...' }` and display an inline alert inside the Open/Import modal without overwriting the currently open project.
- Structural validation warnings discovered on a valid imported document are surfaced transparently to the engineer in the status banner, Output Console, and Validation panel.
