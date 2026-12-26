// Shared audio-level maths for the setup meter and live waveform.
export function computeRms(buffer: Float32Array<ArrayBuffer>): number {
  let sum = 0;
  for (let index = 0; index < buffer.length; index += 1) {
    const sample = buffer[index];
    sum += sample * sample;
  }
  return Math.sqrt(sum / Math.max(1, buffer.length));
}

// Speech sits well below full scale, so a modest gain keeps bars readable.
export function normalizeRms(rms: number, gain = 5.5): number {
  return Math.min(1, Math.max(0, rms * gain));
}
