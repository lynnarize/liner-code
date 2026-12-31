/*
  The microphone's sound on its way to the recognizer, in the browser's own audio thread: from the rate the microphone runs at to the
  16,000 samples a second it was made for, in pieces of 40 ms. A file of its own, in plain JavaScript, because the audio thread loads it
  by its address and a server's page runs no script made on the spot. After TinyASR's own web page (Apache-2.0).
*/
class Mic extends AudioWorkletProcessor {
  constructor() {
    super();
    this.step = sampleRate / 16000;
    this.at = 0;
    this.lastIn = 0;
    this.lastOut = 0;
    this.out = [];
  }
  process(inputs) {
    const c = inputs[0][0];
    if (!c) return true;
    const n = c.length;
    const x = new Float32Array(n);
    // Three samples made one before some are left out, so high sounds don't come back as low ones.
    for (let i = 0; i < n; i++) x[i] = this.step >= 2 ? ((i ? c[i - 1] : this.lastIn) + c[i] + (i + 1 < n ? c[i + 1] : c[i])) / 3 : c[i];
    let t = this.at;
    while (t < n - 1) {
      const k = Math.floor(t);
      const a = k < 0 ? this.lastOut : x[k];
      this.out.push(a + (x[k + 1] - a) * (t - k));
      t += this.step;
    }
    this.at = t - n;
    this.lastIn = c[n - 1];
    this.lastOut = x[n - 1];
    if (this.out.length >= 640) {
      const piece = Float32Array.from(this.out);
      this.out = [];
      this.port.postMessage(piece, [piece.buffer]);
    }
    return true;
  }
}
registerProcessor("liner-mic", Mic);
