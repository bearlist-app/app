// Compatibility path for WebViews with Web Audio but no supported MediaRecorder codec.
// The processor only captures mono PCM. Its output is silent, so there is no feedback.
export class WavRecorder {
  readonly mimeType = "audio/wav";
  state: RecordingState = "inactive";
  ondataavailable: ((event: { data: Blob }) => void) | null = null;
  onerror: (() => void) | null = null;
  onstop: (() => void) | null = null;
  private readonly context = new AudioContext();
  private readonly processor = this.context.createScriptProcessor(4096, 1, 1);
  private parts: ArrayBuffer[] = [];
  private bytes = 0;
  constructor(
    readonly stream: MediaStream,
    private readonly max: number,
  ) {}
  start(_interval: number) {
    this.state = "recording";
    const ctx = this.context;
    try {
      const source = ctx.createMediaStreamSource(this.stream);
      this.processor.onaudioprocess = ({ inputBuffer }) => {
        if (this.state !== "recording") return;
        const input = inputBuffer.getChannelData(0);
        const block = new DataView(new ArrayBuffer(input.length * 2));
        if (this.bytes + block.byteLength + 44 > this.max) {
          this.fail();
          return;
        }
        for (let i = 0; i < input.length; i++)
          block.setInt16(
            i * 2,
            Math.round(Math.min(1, Math.max(-1, input[i])) * 32767),
            true,
          );
        this.parts.push(block.buffer);
        this.bytes += block.byteLength;
      };
      this.stream.getAudioTracks()[0].onended = () => this.fail();
      source.connect(this.processor);
      this.processor.connect(ctx.destination);
      void ctx.resume().catch(() => this.fail());
    } catch (e) {
      this.cleanup();
      throw e;
    }
  }
  private cleanup() {
    this.state = "inactive";
    this.processor.onaudioprocess = null;
    this.processor.disconnect();
    void this.context.close().catch(() => {});
  }
  private fail() {
    if (this.state === "inactive") return;
    this.cleanup();
    this.parts = [];
    this.onerror?.();
    this.onstop?.();
  }
  pause() {
    this.state = "paused";
  }
  resume() {
    this.state = "recording";
  }
  stop() {
    if (this.state === "inactive") return;
    this.cleanup();
    if (this.bytes && this.onstop) {
      const h = new DataView(new ArrayBuffer(44));
      const tag = (offset: number, s: string) => {
        for (let i = 0; i < s.length; i++)
          h.setUint8(offset + i, s.charCodeAt(i));
      };
      tag(0, "RIFF");
      h.setUint32(4, this.bytes + 36, true);
      tag(8, "WAVEfmt ");
      h.setUint32(16, 16, true);
      h.setUint16(20, 1, true);
      h.setUint16(22, 1, true);
      h.setUint32(24, this.context.sampleRate, true);
      h.setUint32(28, this.context.sampleRate * 2, true);
      h.setUint16(32, 2, true);
      h.setUint16(34, 16, true);
      tag(36, "data");
      h.setUint32(40, this.bytes, true);
      this.ondataavailable?.({
        data: new Blob([h.buffer, ...this.parts], { type: this.mimeType }),
      });
    }
    this.parts = [];
    this.onstop?.();
  }
}
