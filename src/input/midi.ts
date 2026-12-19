import { NoteRecorder } from "./recorder.ts";

export interface MidiInputInfo {
  id: string;
  name: string;
}

export const midiSupported = (): boolean => "requestMIDIAccess" in navigator;

/** Asks for permission and lists the connected MIDI keyboards. */
export async function listMidiInputs(): Promise<MidiInputInfo[]> {
  const access = await navigator.requestMIDIAccess();
  return [...access.inputs.values()].map((i) => ({ id: i.id, name: i.name ?? i.id }));
}

/**
 * Feeds a recorder from a MIDI input until `stop` is called. Event timestamps share the
 * clock of `performance.now()`, so they are exact and need no calibration.
 */
export async function recordMidi(
  inputId: string | undefined,
  recorder: NoteRecorder,
): Promise<() => void> {
  const access = await navigator.requestMIDIAccess();
  const inputs = [...access.inputs.values()];
  const chosen = inputs.filter((i) => !inputId || i.id === inputId);
  if (chosen.length === 0) throw new Error("No MIDI keyboard found. Connect one and try again.");
  const handler = (event: Event) => {
    const e = event as MIDIMessageEvent;
    const [status = 0, pitch = 0, velocity = 0] = e.data ?? [];
    const kind = status & 0xf0;
    if (kind === 0x90 && velocity > 0) recorder.noteOn(pitch, velocity, e.timeStamp);
    else if (kind === 0x80 || (kind === 0x90 && velocity === 0))
      recorder.noteOff(pitch, e.timeStamp);
  };
  for (const input of chosen) input.addEventListener("midimessage", handler);
  return () => {
    for (const input of chosen) input.removeEventListener("midimessage", handler);
  };
}
