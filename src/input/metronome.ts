/** Count-in: a visual beat, plus an audible click if asked for (use headphones with the microphone). */
let audio: AudioContext | undefined;

function click(accent: boolean): void {
  audio ??= new AudioContext();
  const osc = audio.createOscillator();
  const gain = audio.createGain();
  osc.frequency.value = accent ? 1500 : 1000;
  gain.gain.setValueAtTime(0.25, audio.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.05);
  osc.connect(gain).connect(audio.destination);
  osc.start();
  osc.stop(audio.currentTime + 0.06);
}

/** Resolves after the last beat of the count-in, calling `onBeat` with each beat number. */
export function countIn(
  bpm: number,
  beats: number,
  audible: boolean,
  onBeat: (beat: number) => void,
  signal?: AbortSignal,
): Promise<boolean> {
  const interval = 60000 / bpm;
  return new Promise((resolve) => {
    let beat = 0;
    const tick = () => {
      if (signal?.aborted) return resolve(false);
      if (beat >= beats) return resolve(true);
      onBeat(++beat);
      if (audible) click(beat === 1);
      setTimeout(tick, interval);
    };
    tick();
  });
}
