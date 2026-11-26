/**
 * Pure voice transcript state helpers for Phase 6 Voice-to-Ladder Input.
 * Kept pure and DOM-free so they can be deterministically unit-tested in Node.
 */

export interface VoiceTranscriptDraft {
  rawTranscript: string;
  editedTranscript: string;
  hasUserEdits: boolean;
  source: 'speech-recognition' | 'server-transcription' | 'manual';
  updatedAt: string;
}

export function normalizeVoiceText(input: string): string {
  return input
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function createVoiceTranscriptDraft(
  transcript: string,
  source: VoiceTranscriptDraft['source'] = 'speech-recognition'
): VoiceTranscriptDraft {
  const cleaned = normalizeVoiceText(transcript);
  return {
    rawTranscript: cleaned,
    editedTranscript: cleaned,
    hasUserEdits: false,
    source,
    updatedAt: new Date().toISOString(),
  };
}

export function editVoiceTranscriptDraft(
  draft: VoiceTranscriptDraft,
  nextText: string
): VoiceTranscriptDraft {
  return {
    ...draft,
    editedTranscript: nextText,
    hasUserEdits: normalizeVoiceText(nextText) !== draft.rawTranscript,
    updatedAt: new Date().toISOString(),
  };
}

export function applyTranscriptToRequirement(
  existingRequirement: string,
  draft: VoiceTranscriptDraft,
  mode: 'replace' | 'append' = 'replace'
): string {
  const cleaned = normalizeVoiceText(draft.editedTranscript);
  if (!cleaned) return existingRequirement;
  if (mode === 'replace' || !existingRequirement.trim()) {
    return cleaned;
  }
  return `${existingRequirement.trim()}\n${cleaned}`;
}
