/** Passes on what all MIDI devices say. A worker can't ask the browser for them. */
export async function openMidi(take: (message: Uint8Array) => void) {
  if (!navigator.requestMIDIAccess) throw new Error('This browser has no MIDI.');
  const access = await navigator.requestMIDIAccess().catch(() => {
    throw new Error('The browser didn’t allow MIDI.');
  });
  const listen = () =>
    access.inputs.forEach((input) => {
      input.onmidimessage = ({ data }) => data && take(data);
    });
  access.onstatechange = listen;
  listen();
}
