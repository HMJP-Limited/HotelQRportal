import { useCallback, useEffect, useRef, useState } from 'react';

/** A short two-note cue. Start the audio context from the viewer's own button press. */
export function useOrderChime(cue?: { url: string; volume: number }) {
  const decoded = useRef<{ url: string; buffer: AudioBuffer } | null>(null);
  const playing = useRef<AudioBufferSourceNode | null>(null);
  const current = useRef(cue);
  useEffect(() => {
    current.current = cue;
  }, [cue]);
  const audio = useRef<AudioContext | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [failed, setFailed] = useState(false);
  const play = useCallback(async () => {
    const context = audio.current;
    if (context?.state !== 'running') return;
    const tone = current.current;
    if (tone) {
      try {
        if (decoded.current?.url !== tone.url) {
          const file = await fetch(tone.url);
          if (!file.ok) throw Error('Missing tone');
          const buffer = await context.decodeAudioData(await file.arrayBuffer());
          if (context !== audio.current || current.current?.url !== tone.url) return;
          decoded.current = { url: tone.url, buffer };
        }
        playing.current?.stop();
        const source = context.createBufferSource();
        const level = context.createGain();
        source.buffer = decoded.current.buffer;
        level.gain.value = tone.volume;
        source.connect(level).connect(context.destination);
        source.onended = () => {
          source.disconnect();
          level.disconnect();
          if (playing.current === source) playing.current = null;
        };
        playing.current = source;
        source.start();
        setFailed(false);
        return;
      } catch {
        if (context !== audio.current || current.current?.url !== tone.url) return;
        // Keep a built-in cue available if a packaged sound cannot be decoded.
        setFailed(true);
      }
    }
    for (const [index, frequency] of [660, 880].entries()) {
      const start = context.currentTime + 0.02 + index * 0.16;
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.exponentialRampToValueAtTime(0.14, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.23);
      oscillator.connect(gain).connect(context.destination);
      oscillator.onended = () => {
        oscillator.disconnect();
        gain.disconnect();
      };
      oscillator.start(start);
      oscillator.stop(start + 0.24);
    }
  }, []);
  const close = useCallback(() => {
    const context = audio.current;
    playing.current = null;
    audio.current = null;
    if (context) {
      context.onstatechange = null;
      void context.close().catch(() => undefined);
    }
  }, []);
  useEffect(() => close, [close]);
  const stop = useCallback(() => {
    close();
    setEnabled(false);
    setFailed(false);
  }, [close]);
  const start = useCallback(
    async (preview = false) => {
      setFailed(false);
      let context: AudioContext | null = null;
      try {
        context = audio.current ?? new AudioContext();
        audio.current = context;
        context.onstatechange = () => setEnabled(audio.current?.state === 'running');
        if (context.state !== 'running') await context.resume();
        if (audio.current === context) {
          setEnabled(context.state === 'running');
          if (preview) play();
        }
      } catch {
        if (audio.current !== context) return;
        close();
        setEnabled(false);
        setFailed(true);
      }
    },
    [close, play],
  );
  async function toggle() {
    if (audio.current?.state === 'running') stop();
    else await start(true);
  }
  return { enabled, failed, toggle, play, start, stop };
}
