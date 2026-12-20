import { useState } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useSpeechCapture } from '../lib/useSpeechCapture';

class MockSpeechRecognition {
  static instances: MockSpeechRecognition[] = [];
  lang = '';
  interimResults = false;
  continuous = false;
  onresult: ((ev: { resultIndex?: number; results: ArrayLike<{ isFinal?: boolean; [i: number]: { transcript: string }; length: number }> }) => void) | null = null;
  onerror: ((ev: { error: string }) => void) | null = null;
  onend: (() => void) | null = null;
  start = vi.fn();
  stop = vi.fn(() => {
    this.onend?.();
  });

  constructor() {
    MockSpeechRecognition.instances.push(this);
  }
}

function VoiceHarness({ initial = '' }: { initial?: string }) {
  const [text, setText] = useState(initial);
  const { speechSupported, recording, interimTranscript, voiceError, toggleRecording } =
    useSpeechCapture({
      text,
      onTextChange: setText,
    });

  return (
    <div>
      <button type="button" onClick={toggleRecording}>
        {recording ? 'Stop Recording' : 'Speak'}
      </button>
      <span data-testid="supported">{String(speechSupported)}</span>
      <span data-testid="recording">{String(recording)}</span>
      <span data-testid="interim">{interimTranscript}</span>
      <span data-testid="error">{voiceError ?? ''}</span>
      <textarea
        aria-label="Transcript"
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
    </div>
  );
}

describe('useSpeechCapture', () => {
  afterEach(() => {
    vi.useRealTimers();
    MockSpeechRecognition.instances = [];
    delete (window as unknown as { SpeechRecognition?: unknown }).SpeechRecognition;
  });

  it('supports continuous mode, separates interim/final, restarts across premature end within 5s, preserves & appends across sessions, and respects manual stop', () => {
    vi.useFakeTimers();
    (window as unknown as { SpeechRecognition: typeof MockSpeechRecognition }).SpeechRecognition =
      MockSpeechRecognition;

    render(<VoiceHarness initial="Existing note:" />);
    const btn = screen.getByRole('button', { name: 'Speak' });
    const textarea = screen.getByLabelText('Transcript') as HTMLTextAreaElement;

    fireEvent.click(btn);
    expect(screen.getByTestId('recording').textContent).toBe('true');

    const rec1 = MockSpeechRecognition.instances[0];
    expect(rec1.continuous).toBe(true);
    expect(rec1.interimResults).toBe(true);

    // 1. Interim result does not overwrite or duplicate committed text
    act(() => {
      rec1.onresult?.({
        resultIndex: 0,
        results: [{ 0: { transcript: 'caller asked' }, isFinal: false, length: 1 }],
      });
    });
    expect(textarea.value).toBe('Existing note:');
    expect(screen.getByTestId('interim').textContent).toBe('caller asked');

    // 2. Finalized result appends cleanly without duplication even if onresult fires again
    act(() => {
      rec1.onresult?.({
        resultIndex: 0,
        results: [{ 0: { transcript: 'caller asked for QR' }, isFinal: true, length: 1 }],
      });
      rec1.onresult?.({
        resultIndex: 0,
        results: [{ 0: { transcript: 'caller asked for QR' }, isFinal: true, length: 1 }],
      });
    });
    expect(textarea.value).toBe('Existing note: caller asked for QR');
    expect(screen.getByTestId('interim').textContent).toBe('');

    // 3. Browser ends recognition after 2s natural pause -> restarts automatically because 5s silence hasn't expired
    act(() => {
      vi.advanceTimersByTime(2000);
      rec1.onend?.();
      vi.advanceTimersByTime(150);
    });
    expect(MockSpeechRecognition.instances).toHaveLength(2);
    expect(screen.getByTestId('recording').textContent).toBe('true');

    // 4. Remaining ~2.85s of continuous silence triggers automatic stop (~5s total across restart)
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(screen.getByTestId('recording').textContent).toBe('false');
    expect(textarea.value).toBe('Existing note: caller asked for QR');

    // 5. Manual edit + second recording session appends to existing transcript
    fireEvent.change(textarea, { target: { value: 'Existing note: caller asked for QR [verified]' } });
    fireEvent.click(screen.getByRole('button', { name: 'Speak' }));
    const rec3 = MockSpeechRecognition.instances[2];
    act(() => {
      rec3.onresult?.({
        resultIndex: 0,
        results: [{ 0: { transcript: 'right now' }, isFinal: true, length: 1 }],
      });
    });
    expect(textarea.value).toBe('Existing note: caller asked for QR [verified] right now');

    // 6. Manual stop prevents auto-restart even if silence timer hasn't expired
    fireEvent.click(screen.getByRole('button', { name: 'Stop Recording' }));
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(MockSpeechRecognition.instances).toHaveLength(3);
    expect(screen.getByTestId('recording').textContent).toBe('false');
    expect(textarea.value).toBe('Existing note: caller asked for QR [verified] right now');
  });

  it('handles unsupported browsers and permission errors without clearing existing text', () => {
    render(<VoiceHarness initial="Keep me safe" />);
    expect(screen.getByTestId('supported').textContent).toBe('false');
    fireEvent.click(screen.getByRole('button', { name: 'Speak' }));
    expect(screen.getByTestId('error').textContent).toMatch(/unavailable/i);
    expect((screen.getByLabelText('Transcript') as HTMLTextAreaElement).value).toBe('Keep me safe');

    (window as unknown as { SpeechRecognition: typeof MockSpeechRecognition }).SpeechRecognition =
      MockSpeechRecognition;
    render(<VoiceHarness initial="Manual draft" />);
    fireEvent.click(screen.getAllByRole('button', { name: 'Speak' })[1]);
    const rec = MockSpeechRecognition.instances[0];
    act(() => {
      rec.onerror?.({ error: 'not-allowed' });
    });
    expect(screen.getAllByTestId('error')[1].textContent).toMatch(/permission was declined/i);
    expect((screen.getAllByLabelText('Transcript')[1] as HTMLTextAreaElement).value).toBe(
      'Manual draft',
    );
  });
});
