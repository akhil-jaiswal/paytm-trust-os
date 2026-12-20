import { useCallback, useEffect, useRef, useState } from 'react';

export interface SpeechAlternativeLike {
  transcript: string;
}

export interface SpeechResultLike {
  isFinal?: boolean;
  length: number;
  [index: number]: SpeechAlternativeLike;
}

export interface SpeechResultEventLike {
  resultIndex?: number;
  results: ArrayLike<SpeechResultLike>;
}

export interface SpeechRecognitionInstanceLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((ev: SpeechResultEventLike) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort?: () => void;
}

export type SpeechRecognitionCtor = new () => SpeechRecognitionInstanceLike;

export function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

function appendSegment(existing: string, addition: string): string {
  const cleanAdd = addition.trim();
  if (!cleanAdd) return existing;
  if (!existing.trim()) {
    return cleanAdd;
  }
  const needsSpace = !/[\s\n]$/.test(existing);
  return `${existing}${needsSpace ? ' ' : ''}${cleanAdd}`;
}

export const VOICE_SILENCE_TIMEOUT_MS = 5000;
const AUTO_RESTART_DELAY_MS = 120;

interface UseSpeechCaptureOptions {
  text: string;
  onTextChange: (next: string) => void;
  lang?: string;
  silenceTimeoutMs?: number;
  onRecordingStateChange?: (recording: boolean) => void;
}

/**
 * Continuous browser SpeechRecognition hook with:
 * - Separate interim vs finalized results (prevents duplicate words/replacement)
 * - Automatic restart across premature browser ends during active listening
 * - ~5s continuous silence auto-stop preserved across automatic restarts
 * - Append-on-next-session behavior preserving manual edits and existing text
 */
export function useSpeechCapture({
  text,
  onTextChange,
  lang = 'en-IN',
  silenceTimeoutMs = VOICE_SILENCE_TIMEOUT_MS,
  onRecordingStateChange,
}: UseSpeechCaptureOptions) {
  const speechSupported = getSpeechRecognitionCtor() !== null;
  const [recording, setRecording] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState('');
  const [voiceError, setVoiceError] = useState<string | null>(null);

  const latestTextRef = useRef(text);
  const onTextChangeRef = useRef(onTextChange);
  const onRecordingStateChangeRef = useRef(onRecordingStateChange);

  useEffect(() => {
    latestTextRef.current = text;
  }, [text]);

  useEffect(() => {
    onTextChangeRef.current = onTextChange;
  }, [onTextChange]);

  useEffect(() => {
    onRecordingStateChangeRef.current = onRecordingStateChange;
  }, [onRecordingStateChange]);

  const recognitionRef = useRef<SpeechRecognitionInstanceLike | null>(null);
  const isListeningRef = useRef(false);
  const manualStopRef = useRef(false);
  const silenceTimerRef = useRef<number | null>(null);
  const restartTimerRef = useRef<number | null>(null);
  const silenceDeadlineRef = useRef(0);
  const nextUnfinalizedIndexRef = useRef(0);

  const clearTimers = useCallback(() => {
    if (silenceTimerRef.current !== null) {
      window.clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
    if (restartTimerRef.current !== null) {
      window.clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
  }, []);

  const stopRecognitionInternal = useCallback(
    (reason: 'manual' | 'silence' | 'error' | 'unmount', errorMessage?: string) => {
      manualStopRef.current = true;
      isListeningRef.current = false;
      clearTimers();
      setInterimTranscript('');
      setRecording(false);
      onRecordingStateChangeRef.current?.(false);

      if (reason === 'error' && errorMessage) {
        setVoiceError(errorMessage);
      }

      const activeRec = recognitionRef.current;
      recognitionRef.current = null;
      if (activeRec) {
        activeRec.onresult = null;
        activeRec.onerror = null;
        activeRec.onend = null;
        try {
          activeRec.stop();
        } catch {
          // Ignore already-stopped recognition instance errors
        }
      }
    },
    [clearTimers],
  );

  const resetSilenceTimer = useCallback(() => {
    if (silenceTimerRef.current !== null) {
      window.clearTimeout(silenceTimerRef.current);
    }
    silenceDeadlineRef.current = Date.now() + silenceTimeoutMs;
    silenceTimerRef.current = window.setTimeout(() => {
      if (isListeningRef.current && !manualStopRef.current) {
        stopRecognitionInternal('silence');
      }
    }, silenceTimeoutMs);
  }, [silenceTimeoutMs, stopRecognitionInternal]);

  const startInstanceRef = useRef<() => void>(() => {});

  const startInstance = useCallback(() => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor || !isListeningRef.current || manualStopRef.current) return;

    const remainingMs = silenceDeadlineRef.current - Date.now();
    if (remainingMs <= 0) {
      stopRecognitionInternal('silence');
      return;
    }

    try {
      const rec = new Ctor();
      rec.lang = lang;
      rec.continuous = true;
      rec.interimResults = true;
      nextUnfinalizedIndexRef.current = 0;

      rec.onresult = (ev) => {
        if (!isListeningRef.current || manualStopRef.current) return;

        let finalizedBatch = '';
        const interimParts: string[] = [];
        let sawSpeechContent = false;

        for (let i = nextUnfinalizedIndexRef.current; i < ev.results.length; i += 1) {
          const result = ev.results[i];
          const chunk = result?.[0]?.transcript ?? '';
          if (chunk.trim()) {
            sawSpeechContent = true;
          }

          // Treat explicit false as interim; explicit true (or mock omitting isFinal) as final.
          if (result.isFinal === false) {
            if (chunk.trim()) {
              interimParts.push(chunk.trim());
            }
          } else {
            nextUnfinalizedIndexRef.current = i + 1;
            if (chunk.trim()) {
              finalizedBatch = appendSegment(finalizedBatch, chunk);
            }
          }
        }

        if (sawSpeechContent) {
          resetSilenceTimer();
        }

        if (finalizedBatch) {
          const updated = appendSegment(latestTextRef.current, finalizedBatch);
          latestTextRef.current = updated;
          onTextChangeRef.current(updated);
        }

        setInterimTranscript(interimParts.join(' ').trim());
      };

      rec.onerror = (ev) => {
        if (!isListeningRef.current || manualStopRef.current) return;
        const code = ev.error || 'unknown';

        // Recoverable silence/abort pause during an active session: let silence timer govern stop/restart.
        if (code === 'no-speech' || code === 'aborted') {
          return;
        }

        if (code === 'not-allowed' || code === 'service-not-allowed') {
          stopRecognitionInternal(
            'error',
            'Microphone permission was declined. Allow mic access or edit the transcript below.',
          );
          return;
        }

        if (code === 'audio-capture') {
          stopRecognitionInternal(
            'error',
            'No microphone was detected. Connect a mic or type what was said below.',
          );
          return;
        }

        stopRecognitionInternal(
          'error',
          `Voice capture paused (${code}). Your existing text is preserved below.`,
        );
      };

      rec.onend = () => {
        if (recognitionRef.current === rec) {
          recognitionRef.current = null;
        }
        setInterimTranscript('');

        if (manualStopRef.current || !isListeningRef.current) {
          return;
        }

        const timeLeft = silenceDeadlineRef.current - Date.now();
        if (timeLeft <= 80) {
          stopRecognitionInternal('silence');
          return;
        }

        if (restartTimerRef.current !== null) {
          window.clearTimeout(restartTimerRef.current);
        }
        restartTimerRef.current = window.setTimeout(() => {
          restartTimerRef.current = null;
          if (
            isListeningRef.current &&
            !manualStopRef.current &&
            silenceDeadlineRef.current - Date.now() > 0
          ) {
            startInstanceRef.current();
          }
        }, AUTO_RESTART_DELAY_MS);
      };

      recognitionRef.current = rec;
      rec.start();
    } catch {
      stopRecognitionInternal(
        'error',
        'Microphone permission was declined or unavailable. Your existing text is preserved below.',
      );
    }
  }, [lang, resetSilenceTimer, stopRecognitionInternal]);

  useEffect(() => {
    startInstanceRef.current = startInstance;
  }, [startInstance]);

  const startRecording = useCallback(() => {
    setVoiceError(null);
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setVoiceError(
        'Speech input is unavailable in this browser. Type or paste what was said below.',
      );
      return;
    }
    if (isListeningRef.current) return;

    manualStopRef.current = false;
    isListeningRef.current = true;
    setRecording(true);
    setInterimTranscript('');
    onRecordingStateChangeRef.current?.(true);
    resetSilenceTimer();
    startInstance();
  }, [resetSilenceTimer, startInstance]);

  const stopRecording = useCallback(() => {
    stopRecognitionInternal('manual');
  }, [stopRecognitionInternal]);

  const toggleRecording = useCallback(() => {
    if (isListeningRef.current) {
      stopRecording();
    } else {
      startRecording();
    }
  }, [startRecording, stopRecording]);

  useEffect(() => {
    return () => {
      stopRecognitionInternal('unmount');
    };
  }, [stopRecognitionInternal]);

  return {
    speechSupported,
    recording,
    interimTranscript,
    voiceError,
    setVoiceError,
    startRecording,
    stopRecording,
    toggleRecording,
  };
}
