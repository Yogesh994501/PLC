import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Mic, MicOff, RotateCcw, Square, Volume2 } from 'lucide-react';
import { SpecularButton } from './ui/MicroButtons';
import {
  applyTranscriptToRequirement,
  createVoiceTranscriptDraft,
  editVoiceTranscriptDraft,
  type VoiceTranscriptDraft,
} from '../utils/voiceTranscript';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getBrowserSpeechRecognition(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export interface VoiceRequirementInputProps {
  currentRequirement: string;
  onApplyTranscript: (nextRequirement: string) => void;
  disabled?: boolean;
}

/**
 * Controlled Voice-to-Requirement component (Phase 6).
 * - Requires explicit Start Recording click (never listens continuously in background).
 * - Uses browser Web Speech API when available, with explicit MediaRecorder -> /api/audio/transcribe fallback.
 * - Releases microphone streams immediately on stop and retains no audio recordings.
 * - Always lets the engineer review and edit the transcript before applying it.
 */
export const VoiceRequirementInput: React.FC<VoiceRequirementInputProps> = ({
  currentRequirement,
  onApplyTranscript,
  disabled = false,
}) => {
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [draft, setDraft] = useState<VoiceTranscriptDraft | null>(null);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const accumulatedRef = useRef<string>('');

  const speechSupported = Boolean(getBrowserSpeechRecognition());
  const mediaRecorderSupported =
    typeof window !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia) &&
    typeof MediaRecorder !== 'undefined';

  const cleanupStreams = useCallback(() => {
    if (mediaStreamRef.current) {
      for (const track of mediaStreamRef.current.getTracks()) {
        track.stop();
      }
      mediaStreamRef.current = null;
    }
    mediaRecorderRef.current = null;
    chunksRef.current = [];
  }, []);

  useEffect(() => {
    if (!recording) return;
    const timer = window.setInterval(() => {
      setElapsedSec((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [recording]);

  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore
      }
      cleanupStreams();
    };
  }, [cleanupStreams]);

  const startRecording = async () => {
    setErrorMessage(null);
    setStatusMessage(null);
    setElapsedSec(0);
    accumulatedRef.current = '';

    const SpeechCtor = getBrowserSpeechRecognition();
    if (SpeechCtor) {
      try {
        const recognition = new SpeechCtor();
        recognition.lang = 'en-US';
        recognition.continuous = true;
        recognition.interimResults = true;

        recognition.onresult = (event) => {
          let finalText = '';
          let interimText = '';
          for (let i = 0; i < event.results.length; i++) {
            const res = event.results[i];
            const phrase = res[0]?.transcript ?? '';
            if (res.isFinal) {
              finalText += `${phrase} `;
            } else {
              interimText += phrase;
            }
          }
          const combined = `${finalText}${interimText}`.trim();
          accumulatedRef.current = combined;
          if (combined) {
            setDraft(createVoiceTranscriptDraft(combined, 'speech-recognition'));
          }
        };

        recognition.onerror = (ev) => {
          const code = ev.error || 'unknown';
          if (code === 'not-allowed' || code === 'service-not-allowed') {
            setErrorMessage(
              'Microphone permission was denied. Allow microphone access in your browser settings or type the requirement directly.'
            );
          } else if (code !== 'aborted') {
            setErrorMessage(`Voice recognition error (${code}). You can edit the text manually.`);
          }
          setRecording(false);
        };

        recognition.onend = () => {
          setRecording(false);
          setStatusMessage('Recording stopped. Review and edit the transcript before applying.');
        };

        recognitionRef.current = recognition;
        recognition.start();
        setRecording(true);
        setStatusMessage('Listening via browser Speech Recognition — click Stop when finished.');
        return;
      } catch {
        // Fall through to MediaRecorder fallback if Web Speech fails to initialize
      }
    }

    if (!mediaRecorderSupported) {
      setErrorMessage(
        'Voice recording is not supported in this browser. Please type your automation requirement directly.'
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      chunksRef.current = [];
      const mimeType = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : '';
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = async () => {
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        cleanupStreams();
        if (blob.size === 0) {
          setErrorMessage('No audio captured. Please try speaking again.');
          return;
        }
        setTranscribing(true);
        setStatusMessage('Transcribing audio securely (audio is discarded immediately)...');
        try {
          const base64 = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onloadend = () => {
              const result = typeof reader.result === 'string' ? reader.result : '';
              const payload = result.includes(',') ? result.split(',')[1] : result;
              resolve(payload);
            };
            reader.onerror = () => reject(new Error('Failed to read recorded audio.'));
            reader.readAsDataURL(blob);
          });

          const response = await fetch('/api/audio/transcribe', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              audioBase64: base64,
              mimeType: blob.type || 'audio/webm',
            }),
          });
          const data = (await response.json()) as { text?: string; error?: string };
          if (!response.ok || !data.text) {
            throw new Error(data.error || 'Server transcription failed.');
          }
          setDraft(createVoiceTranscriptDraft(data.text, 'server-transcription'));
          setStatusMessage('Transcript ready. Review and edit below before submitting.');
        } catch (err) {
          const e = err as Error;
          setErrorMessage(e.message || 'Audio transcription failed.');
        } finally {
          setTranscribing(false);
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecording(true);
      setStatusMessage('Recording audio — click Stop Recording to transcribe.');
    } catch (err) {
      cleanupStreams();
      const e = err as Error;
      setErrorMessage(
        e.name === 'NotAllowedError'
          ? 'Microphone permission was denied. Enable microphone access or type your requirement.'
          : e.message || 'Unable to access microphone.'
      );
    }
  };

  const stopRecording = () => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
    setRecording(false);
  };

  const formatDuration = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  return (
    <div
      data-testid="voice-requirement-input"
      className="rounded-lg border border-white/[0.08] bg-[#141B26] p-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Volume2 className="h-4 w-4 text-blue-400 shrink-0" />
          <span className="text-xs font-semibold text-[#E6ECF5]">
            Voice Requirement Dictation
          </span>
          <span className="text-[11px] text-[#8F9BAE]">
            {speechSupported
              ? '(Web Speech API)'
              : mediaRecorderSupported
                ? '(Server Transcription Fallback)'
                : '(Unavailable in this browser)'}
          </span>
        </div>

        <div className="flex items-center gap-2">
          {recording && (
            <span
              data-testid="voice-recording-indicator"
              className="inline-flex items-center gap-1.5 rounded border border-red-500/60 bg-red-950/60 px-2 py-0.5 font-mono text-[11px] font-semibold text-red-200 tabular-nums"
            >
              <span className="h-2 w-2 rounded-full bg-red-500 animate-pulse" />
              REC {formatDuration(elapsedSec)}
            </span>
          )}

          {!recording ? (
            <SpecularButton
              variant="surface"
              size="xs"
              disabled={disabled || transcribing || (!speechSupported && !mediaRecorderSupported)}
              onClick={() => void startRecording()}
              className="font-medium"
            >
              <Mic className="h-3.5 w-3.5 text-blue-400" />
              {transcribing ? 'Transcribing...' : 'Start Voice Input'}
            </SpecularButton>
          ) : (
            <SpecularButton
              variant="danger"
              size="xs"
              onClick={stopRecording}
              className="font-semibold"
            >
              <Square className="h-3 w-3 fill-current" />
              Stop Recording
            </SpecularButton>
          )}
        </div>
      </div>

      <p className="mt-1.5 text-[11px] text-[#8F9BAE]">
        Microphone activates only on click, stops immediately when you press Stop, and no raw audio is stored. Always review the transcript before analysis.
      </p>

      {statusMessage && (
        <div className="mt-2 rounded border border-blue-800/50 bg-blue-950/30 px-2.5 py-1.5 text-[11px] text-blue-200">
          {statusMessage}
        </div>
      )}

      {errorMessage && (
        <div
          role="alert"
          className="mt-2 flex items-center gap-2 rounded border border-red-800/60 bg-red-950/40 px-2.5 py-1.5 text-[11px] text-red-200"
        >
          <MicOff className="h-3.5 w-3.5 shrink-0" />
          <span>{errorMessage}</span>
        </div>
      )}

      {draft && (
        <div className="mt-2.5 space-y-2 border-t border-[#262E3A] pt-2.5">
          <div className="flex items-center justify-between">
            <label
              htmlFor="voice-transcript-editor"
              className="text-[11px] font-semibold text-[#C2CBD8]"
            >
              Editable Voice Transcript {draft.hasUserEdits ? '(Edited)' : ''}
            </label>
            <button
              type="button"
              onClick={() => setDraft(null)}
              className="inline-flex items-center gap-1 text-[11px] text-[#8F9BAE] hover:text-white"
            >
              <RotateCcw className="h-3 w-3" />
              Discard
            </button>
          </div>
          <textarea
            id="voice-transcript-editor"
            rows={3}
            value={draft.editedTranscript}
            onChange={(e) => setDraft(editVoiceTranscriptDraft(draft, e.target.value))}
            className="w-full rounded border border-[#323C4B] bg-[#11151C] px-2.5 py-1.5 text-xs text-[#E6EAF0] focus:border-blue-500 focus:outline-none"
            placeholder="Review or edit transcribed automation requirement..."
          />
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                onApplyTranscript(applyTranscriptToRequirement(currentRequirement, draft, 'append'));
                setDraft(null);
              }}
              className="rounded border border-[#323C4B] bg-[#1F2632] px-2.5 py-1 text-[11px] font-medium text-[#D7DEE8] hover:border-blue-500"
            >
              Append to Requirement
            </button>
            <button
              type="button"
              onClick={() => {
                onApplyTranscript(applyTranscriptToRequirement(currentRequirement, draft, 'replace'));
                setDraft(null);
              }}
              className="inline-flex items-center gap-1 rounded bg-blue-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-blue-700"
            >
              <Check className="h-3.5 w-3.5" />
              Use Transcript
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
