import { toUploadWav } from '../voice/audio-segmenter';

/**
 * What is said between a press and its release, as one clip. The segmenter closes a clip at each
 * pause; someone holding the button may stop to think without the request leaving in two halves.
 */
export class TurnRecording {
  private frames: Float32Array[] = [];
  private rate = 0;
  /** Someone spoke in it. A press in a quiet room is not sent: each clip is charged. */
  spoke = false;

  readonly add = (frame: Float32Array | null, sampleRate: number, speaking: boolean): void => {
    if (!frame) return;
    this.frames.push(frame);
    this.rate = sampleRate;
    if (speaking) this.spoke = true;
  };

  /** The clip as the server takes it, or null when nobody spoke. */
  clip(): Blob | null {
    if (!this.spoke || !this.rate) return null;
    const samples = new Float32Array(this.frames.reduce((n, f) => n + f.length, 0));
    let at = 0;
    for (const frame of this.frames) {
      samples.set(frame, at);
      at += frame.length;
    }
    return new Blob([toUploadWav(samples, this.rate)], { type: 'audio/wav' });
  }
}
