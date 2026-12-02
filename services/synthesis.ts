import { Velocity, InstrumentParams, BasslineStep, BasslineParams } from '../types';

// This is a simplified version of the ChannelStrip for type safety here.
// The actual nodes are managed in audioService.ts
export interface SynthesisChannelStrip {
    input: GainNode;
}

const midiToFreq = (midi: number) => {
    return Math.pow(2, (midi - 69) / 12) * 440;
};

const noiseBufferCache = new WeakMap<AudioContext, AudioBuffer>();

const getSharedNoiseBuffer = (context: AudioContext): AudioBuffer => {
    const cached = noiseBufferCache.get(context);
    if (cached) return cached;
    const buffer = context.createBuffer(1, context.sampleRate * 2, context.sampleRate);
    const output = buffer.getChannelData(0);
    for (let i = 0; i < output.length; i++) {
        output[i] = Math.random() * 2 - 1;
    }
    noiseBufferCache.set(context, buffer);
    return buffer;
};

const randomNoiseOffset = (bufferDuration: number, playDuration: number): number =>
    Number.isFinite(bufferDuration)
        ? Math.random() * Math.max(0, bufferDuration - playDuration - 0.01)
        : 0;

const safeStopOsc = (osc: OscillatorNode | null, when: number) => {
    if (!osc) return;
    try {
        osc.stop(when);
    } catch {
        // Ignore InvalidStateError if already stopped
    }
};

export class BasslineSynth {
    private osc: OscillatorNode | null = null;
    private subOsc: OscillatorNode | null = null;
    private subGain: GainNode | null = null;
    private vcf: BiquadFilterNode | null = null;
    private vca: GainNode | null = null;
    private stopScheduled = false;
    private lastNoteTime = 0;

    private releaseCurrentVoice(time: number, fadeConstant = 0.005, stopDelay = 0.02) {
        const oldOsc = this.osc;
        const oldSubOsc = this.subOsc;
        const oldSubGain = this.subGain;
        const oldVcf = this.vcf;
        const oldVca = this.vca;
        const wasStopScheduled = this.stopScheduled;

        this.osc = null;
        this.subOsc = null;
        this.subGain = null;
        this.vcf = null;
        this.vca = null;
        this.stopScheduled = false;

        if (!oldOsc || !oldVca) return;

        const currentGain = oldVca.gain.value;
        oldVca.gain.cancelScheduledValues(time);
        oldVca.gain.setValueAtTime(currentGain, time);
        oldVca.gain.setTargetAtTime(0, time, fadeConstant);

        oldOsc.onended = () => {
            oldOsc.disconnect();
            if (oldSubOsc) oldSubOsc.disconnect();
            if (oldSubGain) oldSubGain.disconnect();
            if (oldVcf) oldVcf.disconnect();
            oldVca.disconnect();
        };

        if (!wasStopScheduled) {
            safeStopOsc(oldOsc, time + stopDelay);
            safeStopOsc(oldSubOsc, time + stopDelay);
        }
    }

    public playNote(
        context: AudioContext,
        time: number,
        step: BasslineStep,
        prevStep: BasslineStep | null,
        nextStep: BasslineStep | null,
        params: BasslineParams,
        channel: SynthesisChannelStrip
    ) {
        // Prevent duplicate scheduling for the exact same time (debounce)
        if (Math.abs(time - this.lastNoteTime) < 0.001) {
            return;
        }
        this.lastNoteTime = time;

        const isSineOrTri = params.waveform === 'sine' || params.waveform === 'triangle';
        const shiftNote = isSineOrTri ? 12 : 0; // Octave up to compensate lack of harmonics

        const freq = step.note ? midiToFreq(step.note + shiftNote) : 0;

        // Base gain calculation, double it for sine/triangle since they have no harmonic energy
        const baseGain = isSineOrTri ? 1.0 : 0.5;
        const velocityGain = baseGain + (step.velocity / 5) * baseGain;
        const isAccent = step.velocity > 3;

        // Musical Q curve and controlled filter sweep so non-acid lines stay warm and natural
        const baseQ = 0.707 + Math.pow(Math.max(0, params.resonance) / 20, 1.35) * 11.5;
        const effectiveCutoff = Math.min(8000, params.cutoff + (isAccent ? params.accent * 600 : 0));
        const effectiveResonance = Math.min(14, baseQ + (isAccent ? params.accent * 2.2 : 0));
        const rawEnvPeak = effectiveCutoff + params.envelopeAmount * 0.55 + (isAccent ? params.accent * 700 : 0);
        const envPeak = Math.min(10000, effectiveCutoff * 4.5 + 800, rawEnvPeak);
        const effectiveVolume = velocityGain + (isAccent ? params.accent * 0.3 : 0);

        // --- Note Termination Logic ---
        if (!step || step.note === null || step.velocity === 0) {
            if (prevStep && !prevStep.tie && this.osc && this.vca) {
                this.releaseCurrentVoice(time, 0.005, 0.03);
            }
            return;
        }

        // --- Note Continuation / Slide Logic ---
        if (this.osc && this.vca && prevStep && prevStep.note !== null && (step.slide || prevStep.tie)) {
            const glideTime = step.slide ? 0.015 : 0.001;
            this.osc.frequency.setTargetAtTime(freq, time, glideTime);
            if (this.subOsc) {
                this.subOsc.frequency.setTargetAtTime(freq, time, glideTime);
            }

            if (this.vcf) {
                this.vcf.frequency.setTargetAtTime(effectiveCutoff, time, 0.01);
                this.vcf.Q.setTargetAtTime(effectiveResonance, time, 0.01);
            }

            this.vca.gain.cancelScheduledValues(time);
            this.vca.gain.setTargetAtTime(effectiveVolume, time, 0.001);

            if (!step.tie && !(nextStep && nextStep.slide)) {
                this.vca.gain.setTargetAtTime(0, time + params.decay, 0.02);
                const osc = this.osc;
                const subOsc = this.subOsc;
                const subGain = this.subGain;
                const vcf = this.vcf;
                const vca = this.vca;
                osc.onended = () => {
                    osc.disconnect();
                    if (subOsc) subOsc.disconnect();
                    if (subGain) subGain.disconnect();
                    if (vcf) vcf.disconnect();
                    vca.disconnect();
                    if (this.osc === osc) {
                        this.osc = null;
                        this.subOsc = null;
                        this.subGain = null;
                        this.vcf = null;
                        this.vca = null;
                        this.stopScheduled = false;
                    }
                };
                if (!this.stopScheduled) {
                    const stopAt = time + params.decay + 0.1;
                    safeStopOsc(osc, stopAt);
                    safeStopOsc(subOsc, stopAt);
                    this.stopScheduled = true;
                }
            }
            return;
        }

        // --- New Note Logic ---
        if (this.osc && this.vca) {
            this.releaseCurrentVoice(time, 0.005, 0.02);
        }

        const osc = context.createOscillator();
        const vcf = context.createBiquadFilter();
        const vca = context.createGain();
        let subOsc: OscillatorNode | null = null;
        let subGain: GainNode | null = null;

        this.osc = osc;
        this.vcf = vcf;
        this.vca = vca;
        this.stopScheduled = false;

        osc.connect(vcf);
        vcf.connect(vca);

        if (!isSineOrTri) {
            subOsc = context.createOscillator();
            subGain = context.createGain();
            subOsc.type = 'sine';
            subOsc.frequency.value = freq;
            subGain.gain.value = 0.28;
            subOsc.connect(subGain);
            subGain.connect(vca);
        }
        this.subOsc = subOsc;
        this.subGain = subGain;

        vca.connect(channel.input);

        osc.type = params.waveform;
        osc.frequency.value = freq;

        vcf.type = 'lowpass';
        vcf.frequency.setValueAtTime(effectiveCutoff, time);
        vcf.Q.value = effectiveResonance;

        vcf.frequency.setTargetAtTime(envPeak, time, 0.004);
        vcf.frequency.setTargetAtTime(effectiveCutoff, time + 0.015, Math.max(0.03, params.decay * 0.28));

        vca.gain.setValueAtTime(0, time);
        vca.gain.setTargetAtTime(effectiveVolume, time, 0.005);

        const isNextStepSlide = nextStep && nextStep.slide;

        if (!step.tie && !isNextStepSlide) {
            vca.gain.setTargetAtTime(0, time + params.decay, 0.02);
        }

        osc.onended = () => {
            osc.disconnect();
            if (subOsc) subOsc.disconnect();
            if (subGain) subGain.disconnect();
            vcf.disconnect();
            vca.disconnect();
            if (this.osc === osc) {
                this.osc = null;
                this.subOsc = null;
                this.subGain = null;
                this.vcf = null;
                this.vca = null;
                this.stopScheduled = false;
            }
        };

        osc.start(time);
        if (subOsc) {
            subOsc.start(time);
        }

        if (!step.tie && !isNextStepSlide) {
            const stopAt = time + params.decay + 0.1;
            safeStopOsc(osc, stopAt);
            safeStopOsc(subOsc, stopAt);
            this.stopScheduled = true;
        }
    }

    public stop(context: AudioContext) {
        this.releaseCurrentVoice(context.currentTime, 0.01, 0.02);
    }
}

export const playInstrument = (
    context: AudioContext,
    time: number,
    instrumentId: string,
    velocity: Velocity,
    params: InstrumentParams,
    channel: SynthesisChannelStrip
) => {
    const effectiveVolume = (velocity / 5);

    switch (instrumentId) {
        case 'kick': {
            const osc = context.createOscillator();
            const gain = context.createGain();
            osc.connect(gain);
            gain.connect(channel.input);

            const pitch = params.pitch ?? 50;
            const decay = params.decay ?? 0.5;
            const punch = params.punch ?? 0;

            const pitchStartFactor = 2 + (punch * 10);
            const pitchStart = pitch * pitchStartFactor;
            const minSweepTime = 0.005;
            const maxSweepTime = 0.05;
            const pitchSweepTime = maxSweepTime - (punch * (maxSweepTime - minSweepTime));

            osc.frequency.setValueAtTime(pitchStart, time);
            osc.frequency.exponentialRampToValueAtTime(pitch, time + Math.max(minSweepTime, pitchSweepTime));

            gain.gain.setValueAtTime(effectiveVolume * 1.5, time);
            gain.gain.exponentialRampToValueAtTime(0.001, time + decay);

            osc.onended = () => {
                osc.disconnect();
                gain.disconnect();
            };

            osc.start(time);
            osc.stop(time + decay + 0.02);
            break;
        }

        case 'snare': {
            const noise = context.createBufferSource();
            const noiseBuffer = getSharedNoiseBuffer(context);
            noise.buffer = noiseBuffer;

            const noiseFilter = context.createBiquadFilter();
            noiseFilter.type = 'highpass';
            noiseFilter.frequency.value = 1000;

            const noiseGain = context.createGain();

            noise.connect(noiseFilter);
            noiseFilter.connect(noiseGain);
            noiseGain.connect(channel.input);

            const decay = params.decay ?? 0.2;
            noiseGain.gain.setValueAtTime(effectiveVolume * (params.snappy ?? 0.5), time);
            noiseGain.gain.exponentialRampToValueAtTime(0.001, time + decay);

            noise.onended = () => {
                noise.disconnect();
                noiseFilter.disconnect();
                noiseGain.disconnect();
            };

            noise.start(time, randomNoiseOffset(noiseBuffer.duration, decay + 0.02), decay + 0.02);

            const osc = context.createOscillator();
            const oscGain = context.createGain();
            osc.connect(oscGain);
            oscGain.connect(channel.input);

            osc.type = 'triangle';
            osc.frequency.value = params.pitch ?? 180;

            oscGain.gain.setValueAtTime(effectiveVolume * 0.8, time);
            oscGain.gain.exponentialRampToValueAtTime(0.001, time + decay * 0.8);

            osc.onended = () => {
                osc.disconnect();
                oscGain.disconnect();
            };

            osc.start(time);
            osc.stop(time + decay + 0.02);
            break;
        }

        case 'clap': {
            const decay = params.decay ?? 0.15;
            const noiseBuffer = getSharedNoiseBuffer(context);
            for (let i = 0; i < 3; i++) {
                const noise = context.createBufferSource();
                noise.buffer = noiseBuffer;

                const gain = context.createGain();
                noise.connect(gain);
                gain.connect(channel.input);

                const startTime = time + i * 0.01 * (params.spread ?? 0.8);
                gain.gain.setValueAtTime(effectiveVolume / 3, startTime);
                gain.gain.exponentialRampToValueAtTime(0.001, startTime + decay);

                noise.onended = () => {
                    noise.disconnect();
                    gain.disconnect();
                };

                noise.start(startTime, randomNoiseOffset(noiseBuffer.duration, decay + 0.02), decay + 0.02);
            }
            break;
        }

        case 'low_tom':
        case 'mid_tom':
        case 'hi_tom': {
            const osc = context.createOscillator();
            const gain = context.createGain();
            osc.connect(gain);
            gain.connect(channel.input);

            const pitch = params.pitch ?? 150;
            const decay = params.decay ?? 0.3;

            osc.frequency.setValueAtTime(pitch * 1.5, time);
            osc.frequency.exponentialRampToValueAtTime(pitch, time + 0.02);

            gain.gain.setValueAtTime(effectiveVolume, time);
            gain.gain.exponentialRampToValueAtTime(0.001, time + decay);

            osc.onended = () => {
                osc.disconnect();
                gain.disconnect();
            };

            osc.start(time);
            osc.stop(time + decay + 0.02);
            break;
        }

        case 'hihat':
        case 'openhat': {
            const ratios = [2, 3, 4.16, 5.43, 6.79, 8.21];

            const bandpass = context.createBiquadFilter();
            bandpass.type = 'bandpass';
            bandpass.frequency.value = 10000;

            const highpass = context.createBiquadFilter();
            highpass.type = 'highpass';
            highpass.frequency.value = 7000;

            const gain = context.createGain();

            bandpass.connect(highpass);
            highpass.connect(gain);
            gain.connect(channel.input);

            const baseDecay = instrumentId === 'hihat' ? 0.05 : 0.25;
            const decay = (params.decay ?? 0.5) * baseDecay * 4;

            ratios.forEach((ratio, idx) => {
                const osc = context.createOscillator();
                osc.type = 'square';
                osc.frequency.value = (params.pitch ?? 300) * ratio * (params.metal ?? 0.5);
                osc.connect(bandpass);
                osc.onended = () => {
                    osc.disconnect();
                    if (idx === 0) {
                        bandpass.disconnect();
                        highpass.disconnect();
                        gain.disconnect();
                    }
                };
                osc.start(time);
                osc.stop(time + decay + 0.02);
            });

            const peakVolume = instrumentId === 'hihat' ? effectiveVolume * 3.5 : effectiveVolume * 2.0;
            gain.gain.setValueAtTime(0.001, time);
            gain.gain.linearRampToValueAtTime(peakVolume, time + 0.005);
            gain.gain.exponentialRampToValueAtTime(0.001, time + 0.005 + decay);
            break;
        }
    }
};