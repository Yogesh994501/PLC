# PLC GENIUS — Voice-to-Ladder Input Architecture

## Overview

`src/components/VoiceRequirementInput.tsx` and `src/utils/voiceTranscript.ts` provide controlled voice dictation for describing industrial automation requirements directly inside the **AI Generator** workspace.

## Capture Modes & Browser Compatibility

1. **Primary Mode — Browser Web Speech API (`SpeechRecognition` / `webkitSpeechRecognition`)**:
   - Supported in Chromium-based browsers (Chrome, Edge) and Safari.
   - Provides real-time interim and final transcription directly in the browser without uploading audio payloads.
2. **Fallback Mode — Explicit `MediaRecorder` → Server Transcription (`POST /api/audio/transcribe`)**:
   - Used automatically when Web Speech API is unavailable (e.g., Firefox or restricted environments) and `navigator.mediaDevices.getUserMedia` + `MediaRecorder` are available.
   - Encodes the short recorded clip on stop and submits it to `/api/audio/transcribe` (backed by server-side Gemini audio transcription `gemini-3.5-transcribe`), returning plain text.
3. **Graceful Degradation**:
   - When neither API is available or microphone permission is denied (`NotAllowedError` / `not-allowed`), a clear actionable alert is shown and engineers can type directly into the requirement specification editor.

## Privacy & Safety Controls

- **Explicit Start/Stop Only**: Recording never starts automatically and never listens continuously in the background.
- **Live Recording Indicator**: Displays a pulsing red `REC mm:ss` timer while the microphone is active.
- **Immediate Resource Release**: All `MediaStream` tracks are explicitly stopped on stop or component unmount, and audio blobs are discarded immediately after transcription (zero audio storage).
- **Mandatory Transcript Review**: Transcribed text is placed into an **Editable Voice Transcript** textarea before the user chooses **Use Transcript** (replace) or **Append to Requirement**, ensuring engineers verify device numbers, timing values, and safety conditions before running AI analysis.
