import React, { useEffect, useRef, useState } from 'react';
import { SegmentedPillGroup, SpecularButton } from './ui/MicroButtons';
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  MessageSquare,
  Mic,
  Send,
  ShieldAlert,
  Square,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import {
  AIGenerationResponse,
  AIProposedIO,
  DeviceSymbolEntry,
  PLCProject,
} from '../core/types';
import { getActiveNetworkRungs } from '../core/ladder-ops';
import { getManufacturerAdapter } from '../manufacturers/registry';

interface AIAssistantDrawerProps {
  project: PLCProject;
  isSignedIn: boolean;
  getIdToken: () => Promise<string | null>;
  onClose: () => void;
  onApplyDiagram: (
    rungs: AIGenerationResponse['rungs'],
    symbols: DeviceSymbolEntry[],
    summary: string
  ) => void;
}

interface ChatMessageItem {
  id: string;
  role: 'user' | 'model';
  content: string;
}

const QUICK_PROMPTS: Array<{ label: string; mode: 'generate' | 'modify'; text: string }> = [
  {
    label: 'Paint Spraying System',
    mode: 'generate',
    text: 'Create an automatic paint spraying system. When the start button is pressed, the conveyor starts. When an object reaches the sensor, stop the conveyor and activate the spray for five seconds. After spraying, restart the conveyor. Stop the process when the emergency stop is activated.',
  },
  {
    label: 'Change Timer to 10s',
    mode: 'modify',
    text: 'Change the paint spray dwell timer duration from 5 seconds to 10 seconds and add a fault indicator lamp output on Y3 if the emergency stop is triggered.',
  },
  {
    label: 'Add Auto / Manual Mode',
    mode: 'modify',
    text: 'Add an Auto/Manual selector input (X5) so the automatic spray sequence runs in Auto mode and a manual jog pushbutton (X6) runs the conveyor in Manual mode.',
  },
];

const CHAT_STARTERS = [
  'Explain why Mitsubishi FX5U uses octal addressing for X and Y devices.',
  'Review my active ladder diagram for safety interlock gaps.',
  'How does a rising-edge contact prevent re-triggering on a conveyor sensor?',
];

async function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Could not read recorded audio.'));
    reader.readAsDataURL(blob);
  });
}

export const AIAssistantDrawer: React.FC<AIAssistantDrawerProps> = ({
  project,
  isSignedIn,
  getIdToken,
  onClose,
  onApplyDiagram,
}) => {
  const [activeTab, setActiveTab] = useState<'generator' | 'chat'>('generator');

  // Ladder Generator state
  const [mode, setMode] = useState<'generate' | 'modify'>('modify');
  const [prompt, setPrompt] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AIGenerationResponse | null>(null);
  const [editableIO, setEditableIO] = useState<AIProposedIO[]>([]);

  // Multi-Turn Engineering Chat state
  const [chatMessages, setChatMessages] = useState<ChatMessageItem[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [chatLoading, setChatLoading] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);

  // Microphone Audio Transcription state (gemini-3.5-transcribe)
  const [recordingTarget, setRecordingTarget] = useState<'generator' | 'chat' | null>(null);
  const [transcribing, setTranscribing] = useState(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<BlobPart[]>([]);
  const mediaStreamRef = useRef<MediaStream | null>(null);

  const adapter = getManufacturerAdapter(project.manufacturer);

  // Load persisted chat history for signed-in user when switching projects
  useEffect(() => {
    let cancelled = false;
    async function loadHistory() {
      if (!isSignedIn) return;
      try {
        const token = await getIdToken();
        if (!token) return;
        const res = await fetch(`/api/chat/${encodeURIComponent(project.id)}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) return;
        const data = (await res.json()) as {
          messages?: Array<{ id: number; role: 'user' | 'model'; content: string }>;
        };
        if (!cancelled && Array.isArray(data.messages)) {
          setChatMessages(
            data.messages.map((m) => ({
              id: `db-${m.id}`,
              role: m.role,
              content: m.content,
            }))
          );
        }
      } catch {
        // Keep in-memory state if fetch fails
      }
    }
    loadHistory();
    return () => {
      cancelled = true;
    };
  }, [isSignedIn, project.id, getIdToken]);

  // Auto-scroll chat thread on new messages
  useEffect(() => {
    if (chatScrollRef.current) {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
    }
  }, [chatMessages, chatLoading]);

  // Clean up media stream on unmount
  useEffect(() => {
    return () => {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
      mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const stopRecordingAndTranscribe = () => {
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      recorder.stop();
    }
  };

  const handleToggleAudioRecording = async (target: 'generator' | 'chat') => {
    const setTargetError = target === 'generator' ? setError : setChatError;
    setTargetError(null);

    if (recordingTarget) {
      stopRecordingAndTranscribe();
      return;
    }

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setTargetError('Microphone recording is not supported in this browser.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      audioChunksRef.current = [];

      const mimeType = MediaRecorder.isTypeSupported('audio/webm')
        ? 'audio/webm'
        : MediaRecorder.isTypeSupported('audio/mp4')
          ? 'audio/mp4'
          : '';
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      mediaRecorderRef.current = recorder;
      recorder.ondataavailable = (evt) => {
        if (evt.data && evt.data.size > 0) {
          audioChunksRef.current.push(evt.data);
        }
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        mediaStreamRef.current = null;
        mediaRecorderRef.current = null;
        setRecordingTarget(null);

        const blob = new Blob(audioChunksRef.current, {
          type: recorder.mimeType || 'audio/webm',
        });
        audioChunksRef.current = [];

        if (blob.size === 0) {
          setTargetError('No audio was captured. Try speaking again.');
          return;
        }

        setTranscribing(true);
        try {
          const audioBase64 = await blobToBase64(blob);
          const res = await fetch('/api/audio/transcribe', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              audioBase64,
              mimeType: blob.type || 'audio/webm',
            }),
          });
          const data = (await res.json()) as { text?: string; error?: string };
          if (!res.ok) {
            throw new Error(data.error || `Transcription failed (HTTP ${res.status})`);
          }
          if (data.text) {
            if (target === 'generator') {
              setPrompt((prev) => (prev ? `${prev} ${data.text}` : data.text!));
            } else {
              setChatInput((prev) => (prev ? `${prev} ${data.text}` : data.text!));
            }
          }
        } catch (err) {
          setTargetError((err as Error).message || 'Audio transcription failed.');
        } finally {
          setTranscribing(false);
        }
      };

      recorder.start();
      setRecordingTarget(target);
    } catch {
      setTargetError('Microphone access was denied. Enable microphone permissions to transcribe voice.');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prompt.trim()) {
      setError('Describe the machine sequence or diagram modification first.');
      return;
    }
    setLoading(true);
    setError(null);

    try {
      const res = await fetch('/api/ai/ladder', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: prompt.trim(),
          mode,
          manufacturer: project.manufacturer,
          plcModel: project.plcModel,
          currentProject: mode === 'modify' ? project : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || `Server returned HTTP ${res.status}`);
      }
      const typed = data as AIGenerationResponse;
      setResult(typed);
      setEditableIO(typed.proposedIO ?? []);
    } catch (err) {
      setError((err as Error).message || 'Failed to generate ladder diagram.');
    } finally {
      setLoading(false);
    }
  };

  const handleSendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = chatInput.trim();
    if (!trimmed || chatLoading) return;

    setChatError(null);
    const userMsg: ChatMessageItem = {
      id: `local-u-${Date.now()}`,
      role: 'user',
      content: trimmed,
    };
    const historyPayload = chatMessages.map((m) => ({
      role: m.role,
      content: m.content,
    }));

    setChatMessages((prev) => [...prev, userMsg]);
    setChatInput('');
    setChatLoading(true);

    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (isSignedIn) {
        const token = await getIdToken();
        if (token) headers.Authorization = `Bearer ${token}`;
      }

      const res = await fetch('/api/ai/chat', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          message: trimmed,
          history: historyPayload,
          projectId: project.id,
          projectContext: {
            name: project.name,
            manufacturer: project.manufacturer,
            plcModel: project.plcModel,
            rungCount: getActiveNetworkRungs(project).length,
            symbols: project.symbols.map((s) => ({
              address: s.address,
              symbol: s.symbol,
              comment: s.comment,
            })),
          },
        }),
      });

      const data = (await res.json()) as { reply?: string; error?: string };
      if (!res.ok || !data.reply) {
        throw new Error(data.error || `Chat failed (HTTP ${res.status})`);
      }

      setChatMessages((prev) => [
        ...prev,
        {
          id: `local-m-${Date.now()}`,
          role: 'model',
          content: data.reply!,
        },
      ]);
    } catch (err) {
      setChatError((err as Error).message || 'Unable to get a response right now.');
    } finally {
      setChatLoading(false);
    }
  };

  const handleClearChat = async () => {
    setChatMessages([]);
    setChatError(null);
    if (isSignedIn) {
      try {
        const token = await getIdToken();
        if (token) {
          await fetch(`/api/chat/${encodeURIComponent(project.id)}`, {
            method: 'DELETE',
            headers: { Authorization: `Bearer ${token}` },
          });
        }
      } catch {
        // Ignore clear errors
      }
    }
  };

  const handleApply = () => {
    if (!result) return;
    const originalIO = result.proposedIO ?? [];
    const addrMap = new Map<string, { address: string; symbol: string }>();
    originalIO.forEach((orig, idx) => {
      const edited = editableIO[idx];
      if (edited) {
        addrMap.set(orig.address.toUpperCase(), {
          address: edited.address.trim().toUpperCase(),
          symbol: edited.symbol.trim().toUpperCase(),
        });
      }
    });

    const remapElement = (el: AIGenerationResponse['rungs'][0]['outputs'][0]) => {
      const mapped = addrMap.get(el.address.toUpperCase());
      if (!mapped) return el;
      if (el.kind === 'instruction') {
        return {
          ...el,
          address: mapped.address,
          symbol: mapped.symbol || el.symbol,
          params: { ...el.params, target: mapped.address },
        };
      }
      return { ...el, address: mapped.address, symbol: mapped.symbol || el.symbol };
    };

    const remapSeries = (
      nodes: AIGenerationResponse['rungs'][0]['inputNodes']
    ): AIGenerationResponse['rungs'][0]['inputNodes'] =>
      nodes.map((n) =>
        n.nodeType === 'element'
          ? { ...n, element: remapElement(n.element) }
          : { ...n, branches: n.branches.map((br) => remapSeries(br)) }
      );

    const updatedRungs = result.rungs.map((r, i) => ({
      ...r,
      number: i,
      inputNodes: remapSeries(r.inputNodes),
      outputs: r.outputs.map(remapElement),
    }));

    const symbols: DeviceSymbolEntry[] = editableIO.map((io) => ({
      address: io.address.trim().toUpperCase(),
      symbol: io.symbol.trim().toUpperCase(),
      category: io.category,
      dataType:
        io.category === 'TIMER'
          ? 'TIME'
          : io.category === 'COUNTER' || io.category === 'DATA'
            ? 'INT'
            : 'BOOL',
      comment: io.comment,
    }));

    onApplyDiagram(updatedRungs, symbols, result.summary);
  };

  return (
    <aside
      aria-label="AI Ladder Engineering Assistant"
      className="flex h-full min-h-0 min-w-0 w-96 max-w-[calc(100vw-24px)] shrink-0 flex-col border-l border-white/[0.08] bg-[#141B26] text-[#D7DEE8]"
    >
      {/* Header */}
      <div className="flex items-center justify-between border-b border-white/[0.08] bg-[#0B0F17] px-4 py-2.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
        <div>
          <h2 className="text-xs font-semibold text-white">AI Engineering Assistant</h2>
          <p className="text-[11px] text-[#8F9BAE]">
            Target: {adapter.name} · {adapter.plcModel}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close AI Assistant"
          className="rounded p-1 text-[#8F9BAE] hover:bg-[#1E2736] hover:text-white transition-colors"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Primary Drawer Tabs: Ladder Generator | Engineering Chat */}
      <div className="border-b border-white/[0.08] bg-[#10151F] px-3 py-1.5">
        <SegmentedPillGroup
          layoutId="ai-drawer-tabs"
          role="tablist"
          ariaLabel="Assistant Mode"
          size="sm"
          value={activeTab}
          onChange={setActiveTab}
          className="w-full [&>button]:flex-1"
          items={[
            {
              id: 'generator',
              label: (
                <>
                  <Wrench className="h-3.5 w-3.5" />
                  Ladder Generator
                </>
              ),
            },
            {
              id: 'chat',
              label: (
                <>
                  <MessageSquare className="h-3.5 w-3.5" />
                  Engineering Chat
                </>
              ),
            },
          ]}
        />
      </div>

      {activeTab === 'generator' ? (
        <>
          {/* Mode Switcher & Prompt Form */}
          <div className="border-b border-white/[0.08] p-3 space-y-2.5">
            <SegmentedPillGroup
              layoutId="ai-drawer-mode"
              role="group"
              ariaLabel="Generation Scope"
              size="xs"
              value={mode}
              onChange={setMode}
              className="w-full [&>button]:flex-1"
              items={[
                { id: 'modify', label: 'Modify Current Ladder' },
                { id: 'generate', label: 'Generate New Machine' },
              ]}
            />

            {/* Quick presets */}
            <div className="flex flex-wrap gap-1.5">
              {QUICK_PROMPTS.map((qp) => (
                <button
                  key={qp.label}
                  type="button"
                  onClick={() => {
                    setMode(qp.mode);
                    setPrompt(qp.text);
                  }}
                  className="rounded border border-[#2E3744] bg-[#1C212B] px-2 py-1 text-[11px] text-[#B8C4D4] hover:border-blue-500 hover:text-white transition-colors"
                >
                  {qp.label}
                </button>
              ))}
            </div>

            {/* Prompt Form */}
            <form onSubmit={handleSubmit} className="space-y-2">
              <label htmlFor="ai-machine-prompt" className="sr-only">
                Describe industrial machine sequence or ladder modification
              </label>
              <textarea
                id="ai-machine-prompt"
                rows={4}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder={
                  mode === 'modify'
                    ? 'e.g. Change spray timer to 10 seconds, add fault lamp on Y3, or add a second sensor interlock...'
                    : 'Describe the machine sequence, inputs, outputs, timers, interlocks, and emergency stop behavior...'
                }
                className="w-full rounded border border-[#2F3744] bg-[#12151B] p-2.5 text-xs text-white placeholder-[#647185] focus:border-blue-500 focus:outline-none"
              />

              <div className="flex items-center justify-between gap-2">
                <SpecularButton
                  type="button"
                  variant={recordingTarget === 'generator' ? 'danger' : 'surface'}
                  size="sm"
                  disabled={transcribing}
                  onClick={() => handleToggleAudioRecording('generator')}
                  className="font-medium"
                >
                  {transcribing ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Transcribing...
                    </>
                  ) : recordingTarget === 'generator' ? (
                    <>
                      <Square className="h-3 w-3 fill-current" />
                      Stop & Transcribe
                    </>
                  ) : (
                    <>
                      <Mic className="h-3.5 w-3.5" />
                      Record Audio
                    </>
                  )}
                </SpecularButton>

                <SpecularButton
                  type="submit"
                  variant="primary"
                  size="sm"
                  disabled={loading || transcribing}
                  className="font-semibold"
                >
                  {loading ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Synthesizing AST...
                    </>
                  ) : (
                    <>
                      <Send className="h-3.5 w-3.5" />
                      {mode === 'modify' ? 'Propose Edit' : 'Generate Ladder'}
                    </>
                  )}
                </SpecularButton>
              </div>
            </form>

            {error && (
              <div className="rounded border border-red-800/70 bg-red-950/40 p-2.5 text-xs text-red-200">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-400" />
                  <span>{error}</span>
                </div>
              </div>
            )}
          </div>

          {/* Results & Editable I/O Assignment Review */}
          <div className="flex-1 overflow-y-auto p-3.5 space-y-4">
            {!result && !loading && (
              <div className="space-y-2 text-xs text-[#8F9BAE]">
                <p className="font-medium text-[#D7DEE8]">Structured Diagram Workflow</p>
                <p>
                  Describe machine logic by typing or recording microphone audio. AI generates
                  structured ladder graph data validated against {adapter.plcModel} rules.
                </p>
                <p>
                  Review and edit the proposed I/O table and engineering clarifications before
                  applying to the active diagram.
                </p>
              </div>
            )}

            {result && (
              <>
                <div className="space-y-1.5">
                  <div className="text-xs font-semibold text-white">Engineering Summary</div>
                  <p className="text-xs text-[#C2CBD8] leading-relaxed">{result.summary}</p>
                </div>

                {result.safetyNotes.length > 0 && (
                  <div className="rounded border border-amber-700/50 bg-amber-950/30 p-2.5 space-y-1">
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold text-amber-300">
                      <ShieldAlert className="h-3.5 w-3.5" />
                      Safety Review Required
                    </div>
                    {result.safetyNotes.map((note, idx) => (
                      <p key={idx} className="text-[11px] text-amber-100/90 leading-snug">
                        {note}
                      </p>
                    ))}
                  </div>
                )}

                {result.clarifications.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-xs font-semibold text-white">
                      Engineering Clarifications Needed
                    </div>
                    <ul className="list-disc pl-4 space-y-1 text-[11.5px] text-[#B8C4D4]">
                      {result.clarifications.map((q, idx) => (
                        <li key={idx}>{q}</li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="space-y-2">
                  <div className="text-xs font-semibold text-white">
                    Editable I/O Assignment Table ({editableIO.length})
                  </div>
                  <div className="space-y-1.5">
                    {editableIO.map((io, idx) => (
                      <div
                        key={idx}
                        className="grid grid-cols-12 gap-1.5 items-center rounded border border-[#2A313C] bg-[#12151B] p-1.5"
                      >
                        <input
                          type="text"
                          aria-label={`Proposed address ${idx + 1}`}
                          value={io.address}
                          onChange={(e) => {
                            const copy = [...editableIO];
                            copy[idx] = { ...copy[idx], address: e.target.value.toUpperCase() };
                            setEditableIO(copy);
                          }}
                          className="col-span-3 rounded border border-[#2F3744] bg-[#1A2029] px-1.5 py-1 font-mono text-[11px] font-bold text-blue-300 focus:border-blue-500 focus:outline-none"
                        />
                        <input
                          type="text"
                          aria-label={`Proposed symbol ${idx + 1}`}
                          value={io.symbol}
                          onChange={(e) => {
                            const copy = [...editableIO];
                            copy[idx] = { ...copy[idx], symbol: e.target.value.toUpperCase() };
                            setEditableIO(copy);
                          }}
                          className="col-span-5 rounded border border-[#2F3744] bg-[#1A2029] px-1.5 py-1 font-mono text-[11px] text-white focus:border-blue-500 focus:outline-none"
                        />
                        <span className="col-span-4 truncate text-right font-mono text-[10px] text-[#8F9BAE]">
                          {io.category}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                {result.rungExplanations.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-xs font-semibold text-white">
                      Rung-by-Rung Logic ({result.rungs.length} rungs)
                    </div>
                    <div className="space-y-1.5">
                      {result.rungExplanations.map((re) => (
                        <div
                          key={re.rungNumber}
                          className="rounded border border-[#262D38] bg-[#12151B] p-2 text-[11.5px]"
                        >
                          <span className="font-mono font-semibold text-blue-300">
                            Rung {re.rungNumber}:
                          </span>{' '}
                          <span className="text-[#C2CBD8]">{re.explanation}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <SpecularButton
                  variant="emerald"
                  size="md"
                  onClick={handleApply}
                  className="w-full font-semibold"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  Apply to Ladder Diagram &amp; Run Validation
                </SpecularButton>
              </>
            )}
          </div>
        </>
      ) : (
        /* Multi-Turn Engineering Chat Tab */
        <div className="flex flex-1 flex-col overflow-hidden">
          <div className="flex items-center justify-between border-b border-[#262D38] px-3.5 py-2">
            <span className="text-[11px] text-[#8F9BAE]">
              Context: <strong className="text-[#D7DEE8]">{project.name}</strong>
            </span>
            {chatMessages.length > 0 && (
              <button
                type="button"
                onClick={handleClearChat}
                className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] text-[#8F9BAE] hover:bg-[#232A36] hover:text-white"
              >
                <Trash2 className="h-3 w-3" />
                Clear
              </button>
            )}
          </div>

          <div
            ref={chatScrollRef}
            className="flex-1 overflow-y-auto p-3.5 space-y-3"
            data-testid="engineering-chat-thread"
          >
            {chatMessages.length === 0 && (
              <div className="space-y-3">
                <p className="text-xs text-[#8F9BAE] leading-relaxed">
                  Ask multi-turn PLC engineering questions about addressing, scan cycles, timers,
                  interlocks, or safety standards for {adapter.plcModel}.
                </p>
                <div className="space-y-1.5">
                  {CHAT_STARTERS.map((starter) => (
                    <button
                      key={starter}
                      type="button"
                      onClick={() => setChatInput(starter)}
                      className="block w-full rounded border border-[#2A313C] bg-[#12151B] px-2.5 py-2 text-left text-[11.5px] text-[#C2CBD8] hover:border-blue-500 hover:text-white transition-colors"
                    >
                      {starter}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {chatMessages.map((msg) => (
              <div
                key={msg.id}
                className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[90%] rounded-lg px-3 py-2 text-xs leading-relaxed whitespace-pre-wrap ${
                    msg.role === 'user'
                      ? 'bg-blue-600 text-white'
                      : 'border border-[#2A313C] bg-[#12151B] text-[#D7DEE8]'
                  }`}
                >
                  {msg.content}
                </div>
              </div>
            ))}

            {chatLoading && (
              <div className="flex items-center gap-2 text-xs text-[#8F9BAE]">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-400" />
                Analyzing control logic...
              </div>
            )}

            {chatError && (
              <div className="rounded border border-red-800/70 bg-red-950/40 p-2.5 text-xs text-red-200">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-400" />
                  <span>{chatError}</span>
                </div>
              </div>
            )}
          </div>

          <form
            onSubmit={handleSendChat}
            className="border-t border-[#262D38] bg-[#12151B] p-3 space-y-2"
          >
            <label htmlFor="ai-chat-input" className="sr-only">
              Ask a PLC engineering question
            </label>
            <textarea
              id="ai-chat-input"
              rows={2}
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void handleSendChat(e);
                }
              }}
              placeholder="Ask about ladder logic, addressing, timers, or interlocks..."
              className="w-full rounded border border-[#2F3744] bg-[#181D26] p-2 text-xs text-white placeholder-[#647185] focus:border-blue-500 focus:outline-none"
            />
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                disabled={transcribing}
                onClick={() => handleToggleAudioRecording('chat')}
                className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1.5 text-xs font-medium transition-colors disabled:opacity-60 ${
                  recordingTarget === 'chat'
                    ? 'border-red-500 bg-red-950/60 text-red-200'
                    : 'border-[#2F3744] bg-[#1D232E] text-[#B8C4D4] hover:text-white'
                }`}
              >
                {transcribing ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Transcribing...
                  </>
                ) : recordingTarget === 'chat' ? (
                  <>
                    <Square className="h-3 w-3 fill-current" />
                    Stop & Transcribe
                  </>
                ) : (
                  <>
                    <Mic className="h-3.5 w-3.5" />
                    Record Audio
                  </>
                )}
              </button>

              <SpecularButton
                type="submit"
                variant="primary"
                size="sm"
                disabled={chatLoading || transcribing || !chatInput.trim()}
                className="font-semibold"
              >
                <Send className="h-3.5 w-3.5" />
                Send
              </SpecularButton>
            </div>
          </form>
        </div>
      )}
    </aside>
  );
};
