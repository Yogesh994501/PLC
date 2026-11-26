# Project Serialization & Backward Compatibility

## Envelope Format (`schemaVersion: "2.0.0"`)

`serializeProject(project, documentVersion)` wraps the `PLCProject` document in a versioned JSON envelope with a deterministic FNV-1a integrity checksum:

```json
{
  "schemaVersion": "2.0.0",
  "documentVersion": "1.0.0",
  "checksum": "fnv1a_a1b2c3d4",
  "serializedAt": "2026-11-24T19:00:00.000Z",
  "project": {
    "id": "proj_basic_motor_universal",
    "name": "Mitsubishi FX5U — Basic Motor Control"
  }
}
```

## Deserialization & Integrity Verification

`deserializeProject(jsonText)` executes the following steps:

1. Parses JSON safely without throwing uncaught exceptions.
2. Checks `schemaVersion`.
3. If `schemaVersion === "1.0.0"`, applies deterministic backward-compatible migration to `2.0.0` by hydrating default `projectSettings` (`scanCycleWatchdogMs: 200`, `strictStructuralValidation: true`, `defaultTimebaseMs: 100`).
4. For `schemaVersion === "2.0.0"`, recomputes the FNV-1a checksum and rejects tampered or corrupted payloads with an explicit integrity error.
5. Hydrates defaults and runs `validateUniversalProject()`, attaching any structural warnings to the returned `DeserializationResult`.
