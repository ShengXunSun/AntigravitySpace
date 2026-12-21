import { useCallback, useEffect, useRef, useState } from 'react';
import type { UiLanguage } from '@antigravity-space/shared';
import {
  MAX_RECORD_SECONDS,
  MIN_SPEECH_PEAK,
  blobToWav16k,
  requestVoiceDictation,
  type EncodedRecording,
} from '../audio/voiceDictation.js';

export type VoiceDictationStatus = 'idle' | 'recording' | 'transcribing';

export interface UseVoiceDictationOptions {
  readonly channel: 'gemini' | 'companion';
  readonly shortcutEnabled: boolean;
  readonly lang: UiLanguage;
  readonly getExistingDraft: () => string;
  readonly getRecentContext?: () => string;
  readonly onTranscript: (text: string) => void;
  readonly decodeBlob?: (blob: Blob) => Promise<EncodedRecording>;
}

export interface UseVoiceDictationResult {
  readonly status: VoiceDictationStatus;
  readonly elapsedSec: number;
  readonly level: number;
  readonly error: string | null;
  readonly start: () => Promise<void>;
  readonly stop: () => void;
  readonly cancel: () => void;
  readonly toggle: () => void;
  readonly clearError: () => void;
}

function formatMicError(err: unknown, lang: UiLanguage): string {
  const name = err instanceof DOMException || err instanceof Error ? err.name : '';
  const msg = err instanceof Error ? err.message : String(err);
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return lang === 'zh'
      ? '麦克风权限被拒绝。请在 Windows 设置 -> 隐私和安全性 -> 麦克风中允许桌面应用访问。'
      : 'Microphone access was blocked. Allow microphone permission in Windows Privacy settings.';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return lang === 'zh'
      ? '未检测到可用的麦克风设备。'
      : 'No microphone device detected.';
  }
  if (name === 'AbortError') {
    return '';
  }
  return msg || (lang === 'zh' ? '语音转录失败。' : 'Voice dictation failed.');
}

export function useVoiceDictation({
  channel,
  shortcutEnabled,
  lang,
  getExistingDraft,
  getRecentContext,
  onTranscript,
  decodeBlob = blobToWav16k,
}: UseVoiceDictationOptions): UseVoiceDictationResult {
  const [status, setStatus] = useState<VoiceDictationStatus>('idle');
  const [elapsedSec, setElapsedSec] = useState(0);
  const [level, setLevel] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const statusRef = useRef<VoiceDictationStatus>('idle');
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const timerRef = useRef<number | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const cancelledRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);

  const callbacksRef = useRef({
    getExistingDraft,
    getRecentContext,
    onTranscript,
    decodeBlob,
    lang,
  });
  callbacksRef.current = {
    getExistingDraft,
    getRecentContext,
    onTranscript,
    decodeBlob,
    lang,
  };

  const setStatusSync = useCallback((next: VoiceDictationStatus) => {
    statusRef.current = next;
    if (mountedRef.current) {
      setStatus(next);
    }
  }, []);

  const releaseCaptureResources = useCallback(() => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    const stream = streamRef.current;
    streamRef.current = null;
    if (stream) {
      for (const track of stream.getTracks()) {
        try {
          track.stop();
        } catch {
          // Ignore track stop errors.
        }
      }
    }
    const ctx = audioCtxRef.current;
    audioCtxRef.current = null;
    if (ctx) {
      void ctx.close().catch(() => undefined);
    }
    recorderRef.current = null;
    if (mountedRef.current) {
      setLevel(0);
    }
  }, []);

  const stop = useCallback(() => {
    const rec = recorderRef.current;
    if (!rec || statusRef.current !== 'recording') return;
    cancelledRef.current = false;
    try {
      if (rec.state !== 'inactive') {
        rec.stop();
      }
    } catch {
      releaseCaptureResources();
      setStatusSync('idle');
    }
  }, [releaseCaptureResources, setStatusSync]);

  const cancel = useCallback(() => {
    cancelledRef.current = true;
    abortRef.current?.abort();
    abortRef.current = null;
    const rec = recorderRef.current;
    if (rec && rec.state !== 'inactive') {
      try {
        rec.stop();
      } catch {
        // Ignore stop failure during cancel.
      }
    }
    chunksRef.current = [];
    releaseCaptureResources();
    setStatusSync('idle');
    if (mountedRef.current) {
      setElapsedSec(0);
    }
  }, [releaseCaptureResources, setStatusSync]);

  const start = useCallback(async () => {
    if (statusRef.current !== 'idle') return;
    setError(null);
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function' ||
      typeof MediaRecorder === 'undefined'
    ) {
      setError(
        callbacksRef.current.lang === 'zh'
          ? '当前环境不支持麦克风录音。'
          : 'Microphone recording is not supported in this environment.',
      );
      return;
    }

    cancelledRef.current = false;
    chunksRef.current = [];

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
    } catch (err) {
      const msg = formatMicError(err, callbacksRef.current.lang);
      if (msg && mountedRef.current) setError(msg);
      return;
    }

    if (!mountedRef.current || cancelledRef.current) {
      for (const track of stream.getTracks()) track.stop();
      return;
    }

    streamRef.current = stream;

    // Live audio level meter for the recording pill.
    try {
      const AudioCtx =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        const ctx = new AudioCtx();
        audioCtxRef.current = ctx;
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        source.connect(analyser);
        const samples = new Uint8Array(analyser.fftSize);
        const tickMeter = () => {
          if (statusRef.current !== 'recording') return;
          analyser.getByteTimeDomainData(samples);
          let sumSq = 0;
          for (let i = 0; i < samples.length; i += 1) {
            const norm = ((samples[i] ?? 128) - 128) / 128;
            sumSq += norm * norm;
          }
          const rms = Math.sqrt(sumSq / samples.length);
          const scaled = Math.min(1, rms * 5.2);
          if (mountedRef.current) {
            setLevel(scaled);
          }
          rafRef.current = window.requestAnimationFrame(tickMeter);
        };
        rafRef.current = window.requestAnimationFrame(tickMeter);
      }
    } catch {
      // Meter is purely decorative; continue recording even if AnalyserNode fails.
    }

    const preferredTypes = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus'];
    const supportedType =
      typeof MediaRecorder.isTypeSupported === 'function'
        ? preferredTypes.find((mime) => MediaRecorder.isTypeSupported(mime))
        : undefined;

    let recorder: MediaRecorder;
    try {
      recorder = supportedType
        ? new MediaRecorder(stream, { mimeType: supportedType })
        : new MediaRecorder(stream);
    } catch (err) {
      releaseCaptureResources();
      const msg = formatMicError(err, callbacksRef.current.lang);
      if (msg && mountedRef.current) setError(msg);
      return;
    }

    recorderRef.current = recorder;
    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        chunksRef.current.push(ev.data);
      }
    };

    recorder.onstop = () => {
      const recordedChunks = chunksRef.current;
      chunksRef.current = [];
      const wasCancelled = cancelledRef.current;
      releaseCaptureResources();

      if (wasCancelled || !mountedRef.current) {
        setStatusSync('idle');
        if (mountedRef.current) setElapsedSec(0);
        return;
      }

      const blob = new Blob(recordedChunks, {
        type: recorder.mimeType || supportedType || 'audio/webm',
      });
      if (blob.size === 0) {
        setStatusSync('idle');
        setElapsedSec(0);
        setError(
          callbacksRef.current.lang === 'zh'
            ? '未录到声音，请重试。'
            : 'No audio captured. Please try again.',
        );
        return;
      }

      setStatusSync('transcribing');
      const controller = new AbortController();
      abortRef.current = controller;

      void (async () => {
        try {
          const encoded = await callbacksRef.current.decodeBlob(blob);
          if (cancelledRef.current || controller.signal.aborted) return;
          if (encoded.durationSec < 0.2 || encoded.peak < MIN_SPEECH_PEAK) {
            if (mountedRef.current) {
              setError(
                callbacksRef.current.lang === 'zh'
                  ? '未检测到人声，请检查麦克风输入。'
                  : 'No microphone speech detected. Check your input device.',
              );
            }
            return;
          }
          const resp = await requestVoiceDictation({
            wavBytes: encoded.wavBytes,
            channel,
            existingDraft: callbacksRef.current.getExistingDraft(),
            recentContext: callbacksRef.current.getRecentContext?.(),
            uiLanguage: callbacksRef.current.lang,
            signal: controller.signal,
          });
          if (cancelledRef.current || controller.signal.aborted || !mountedRef.current) return;
          const cleaned = resp.text?.trim() ?? '';
          if (!cleaned) {
            setError(
              callbacksRef.current.lang === 'zh'
                ? '未识别到清晰语音，请重试。'
                : 'No clear speech recognized. Please try again.',
            );
            return;
          }
          callbacksRef.current.onTranscript(cleaned);
        } catch (err) {
          if (cancelledRef.current || controller.signal.aborted || !mountedRef.current) return;
          const msg = formatMicError(err, callbacksRef.current.lang);
          if (msg) setError(msg);
        } finally {
          if (abortRef.current === controller) {
            abortRef.current = null;
          }
          setStatusSync('idle');
          if (mountedRef.current) {
            setElapsedSec(0);
          }
        }
      })();
    };

    const startedAt = Date.now();
    setElapsedSec(0);
    setStatusSync('recording');
    recorder.start(250);
    timerRef.current = window.setInterval(() => {
      const secs = Math.floor((Date.now() - startedAt) / 1000);
      if (mountedRef.current) setElapsedSec(secs);
      if (secs >= MAX_RECORD_SECONDS) {
        stop();
      }
    }, 250);
  }, [channel, releaseCaptureResources, setStatusSync, stop]);

  const toggle = useCallback(() => {
    if (statusRef.current === 'recording') {
      stop();
    } else if (statusRef.current === 'idle') {
      void start();
    }
  }, [start, stop]);

  const clearError = useCallback(() => setError(null), []);

  // Auto-dismiss transient errors after 6 seconds.
  useEffect(() => {
    if (!error) return;
    const id = window.setTimeout(() => setError(null), 6_000);
    return () => window.clearTimeout(id);
  }, [error]);

  // Ctrl+M shortcut (matching Antigravity App) and Esc to cancel active dictation.
  useEffect(() => {
    if (!shortcutEnabled && status === 'idle') return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        shortcutEnabled &&
        (event.ctrlKey || event.metaKey) &&
        !event.altKey &&
        !event.shiftKey &&
        event.key.toLowerCase() === 'm'
      ) {
        event.preventDefault();
        event.stopPropagation();
        toggle();
        return;
      }
      if (event.key === 'Escape' && statusRef.current !== 'idle') {
        event.preventDefault();
        event.stopImmediatePropagation();
        cancel();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [shortcutEnabled, status, toggle, cancel]);

  // Release mic immediately when unmounted.
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      cancelledRef.current = true;
      abortRef.current?.abort();
      abortRef.current = null;
      const rec = recorderRef.current;
      if (rec && rec.state !== 'inactive') {
        try {
          rec.stop();
        } catch {
          // Ignore unmount stop errors.
        }
      }
      releaseCaptureResources();
    };
  }, [releaseCaptureResources]);

  return {
    status,
    elapsedSec,
    level,
    error,
    start,
    stop,
    cancel,
    toggle,
    clearError,
  };
}
