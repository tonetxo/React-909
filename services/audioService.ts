import { Velocity, InstrumentParams, BasslineStep, BasslineParams, VocoderParams, Instrument, BasslinePattern, MasterEffectsParams } from '../types';
import { INITIAL_MASTER_PARAMS } from '../constants';
import { playInstrument, BasslineSynth } from './synthesis';
import { MidiService } from './MidiService';
import { NoteMessage } from './noteInput';
import { logger } from './logger';

type StepCallback = (step: number) => void;

export const computeStepDuration = (tempo: number, swing: number, stepIndex: number): number => {
    const stepDuration = 60.0 / tempo / 4.0;
    if (swing <= 0) return stepDuration;
    const swingAmount = Math.pow(swing / 100, 2) * 0.5;
    return stepIndex % 2 === 0
        ? stepDuration * (1 + swingAmount)
        : Math.max(0.001, stepDuration * (1 - swingAmount));
};

interface ChannelStrip {
    input: GainNode;
    dry: GainNode;
    reverbSend: GainNode;
    delaySend: GainNode;
    flangerSend: GainNode;
}

const createSoftClipCurve = (): Float32Array<ArrayBuffer> => {
    const samples = 2048;
    const curve = new Float32Array(samples);
    const norm = Math.tanh(1.5);
    for (let i = 0; i < samples; i++) {
        const x = (i * 2) / (samples - 1) - 1;
        curve[i] = Math.tanh(x * 1.5) / norm;
    }
    return curve;
};

export class AudioEngine {
    private audioContext: AudioContext | null = null;
    private masterGain: GainNode | null = null;
    private masterInput: GainNode | null = null;
    private masterHighpass: BiquadFilterNode | null = null;
    private masterCompressor: DynamicsCompressorNode | null = null;
    private masterCompMakeup: GainNode | null = null;
    private masterDriveInput: GainNode | null = null;
    private masterSoftClipper: WaveShaperNode | null = null;
    private masterDriveOutput: GainNode | null = null;
    private masterLimiter: DynamicsCompressorNode | null = null;
    private masterAnalyser: AnalyserNode | null = null;
    private masterMeterData: Float32Array<ArrayBuffer> | null = null;
    private bassSidechainGain: GainNode | null = null;
    private vocoderSidechainGain: GainNode | null = null;
    private softClipCurve: Float32Array<ArrayBuffer> | null = null;
    private masterParams: MasterEffectsParams = { ...INITIAL_MASTER_PARAMS };
    private isInitialized = false;
    private initializationPromise: Promise<void> | null = null;

    // Buses
    private drumBus: GainNode | null = null;
    private bassBus: GainNode | null = null;

    // Effect nodes
    private reverbNode: ConvolverNode | null = null;
    private delayNode: DelayNode | null = null;
    private delayFeedback: GainNode | null = null;
    private flangerNode: DelayNode | null = null;
    private flangerFeedback: GainNode | null = null;
    private flangerLFO: OscillatorNode | null = null;
    private flangerDepth: GainNode | null = null;

    // --- Vocoder ---
    private vocoderWorkletNode: AudioWorkletNode | null = null;
    private vocoderEnabled = false;
    private vocoderParams: VocoderParams | null = null;
    // Route the drum / bass buses into the vocoder's carrier input (gain 0 or 1, set by the Carrier choice)
    private drumCarrierGain: GainNode | null = null;
    private bassCarrierGain: GainNode | null = null;
    // Whether a note key (MIDI or PC keyboard) is held, for the vocoder key gate
    private noteKeyHeld = false;
    // MIDI notes the vocoder's internal synth carrier plays (one per voice)
    private synthNotes: number[] = [];
    private synthGlide = 0;
    private synthGains: number[] = [];
    private basslineSynth: BasslineSynth;

    private micStream: MediaStream | null = null;
    private micSource: MediaStreamAudioSourceNode | null = null;
    private micAnalyser: AnalyserNode | null = null;
    private visualizerFrameId: number | null = null;
    private visualizerCanvas: HTMLCanvasElement | null = null;
    private visualizerData: Uint8Array<ArrayBuffer> | null = null;
    private vocoderRequestId = 0;

    private channelStrips = new Map<string, ChannelStrip>();

    // --- Sequencing & Scheduling ---
    private stepCallback: StepCallback | null = null;
    private onStopCallback: (() => void) | null = null;
    private midiService: MidiService;

    private isRunning: boolean = false;
    private isStarting: boolean = false;
    private startRequestId: number = 0;
    private pendingStepTimers = new Set<number>();
    private currentStep: number = 0;
    private tempo: number = 120;
    private swing: number = 0;
    private stepsPerSequence: number = 16;
    private instruments: Instrument[] = [];
    private basslinePattern: BasslinePattern | null = null;

    // Pattern Queuing for Song Mode
    private nextPattern: {
        instruments: Instrument[],
        bassline: BasslinePattern | null,
        stepsPerSequence: number
    } | null = null;

    private stopAtEndOfPattern: boolean = false;

    private nextStepTime: number = 0.0;
    private scheduleAheadTime: number = 0.15;
    private lookaheadTimerId: number | null = null;
    private readonly lookaheadPeriod: number = 50.0;

    // Anchor points for absolute time calculation to prevent drift
    private anchorAudioTime: number = 0;
    private anchorPerfTime: number = 0;

    constructor(
        midiService: MidiService = new MidiService(),
        basslineSynth: BasslineSynth = new BasslineSynth()
    ) {
        this.midiService = midiService;
        this.basslineSynth = basslineSynth;
    }

    public setMasterVolume(value: number) {
        if (this.masterGain && this.audioContext) {
            this.masterGain.gain.setTargetAtTime(value, this.audioContext.currentTime, 0.02);
        }
    }

    public updateMasterParams(params: MasterEffectsParams) {
        this.masterParams = { ...params };
        this.applyMasterParams();
    }

    private applyMasterParams() {
        if (!this.audioContext) return;
        const now = this.audioContext.currentTime;
        const params = this.masterParams;

        if (this.masterCompressor && this.masterCompMakeup) {
            if (!params.enabled || params.compression <= 0.001) {
                this.masterCompressor.threshold.setTargetAtTime(0, now, 0.01);
                this.masterCompressor.knee.setTargetAtTime(0, now, 0.01);
                this.masterCompressor.ratio.setTargetAtTime(1, now, 0.01);
                this.masterCompMakeup.gain.setTargetAtTime(1, now, 0.01);
            } else {
                const c = params.compression;
                this.masterCompressor.threshold.setTargetAtTime(-4 - c * 22, now, 0.01);
                this.masterCompressor.knee.setTargetAtTime(12, now, 0.01);
                this.masterCompressor.ratio.setTargetAtTime(1 + c * 7, now, 0.01);
                this.masterCompressor.attack.setTargetAtTime(0.01, now, 0.01);
                this.masterCompressor.release.setTargetAtTime(0.12, now, 0.01);
                this.masterCompMakeup.gain.setTargetAtTime(1 + c * 0.45, now, 0.01);
            }
        }

        if (this.masterDriveInput && this.masterSoftClipper && this.masterDriveOutput) {
            if (!params.enabled || params.drive <= 0.001) {
                this.masterSoftClipper.curve = null;
                this.masterDriveInput.gain.setTargetAtTime(1, now, 0.01);
                this.masterDriveOutput.gain.setTargetAtTime(1, now, 0.01);
            } else {
                const d = params.drive;
                if (!this.softClipCurve) {
                    this.softClipCurve = createSoftClipCurve();
                }
                this.masterSoftClipper.curve = this.softClipCurve;
                this.masterDriveInput.gain.setTargetAtTime(1 + d * 3, now, 0.01);
                this.masterDriveOutput.gain.setTargetAtTime(1 / (1 + d * 0.65), now, 0.01);
            }
        }

        if (this.masterLimiter) {
            if (!params.enabled || !params.limiter) {
                this.masterLimiter.threshold.setTargetAtTime(0, now, 0.01);
                this.masterLimiter.knee.setTargetAtTime(0, now, 0.01);
                this.masterLimiter.ratio.setTargetAtTime(1, now, 0.01);
            } else {
                this.masterLimiter.threshold.setTargetAtTime(-1, now, 0.01);
                this.masterLimiter.knee.setTargetAtTime(0, now, 0.01);
                this.masterLimiter.ratio.setTargetAtTime(20, now, 0.01);
                this.masterLimiter.attack.setTargetAtTime(0.001, now, 0.01);
                this.masterLimiter.release.setTargetAtTime(0.05, now, 0.01);
            }
        }

        const sidechainOff = !params.enabled || params.sidechain <= 0.001;
        if (this.bassSidechainGain && (sidechainOff || params.sidechainTarget === 'vocoder')) {
            this.bassSidechainGain.gain.cancelScheduledValues(now);
            this.bassSidechainGain.gain.setTargetAtTime(1, now, 0.02);
        }
        if (this.vocoderSidechainGain && (sidechainOff || params.sidechainTarget === 'bass')) {
            this.vocoderSidechainGain.gain.cancelScheduledValues(now);
            this.vocoderSidechainGain.gain.setTargetAtTime(1, now, 0.02);
        }
    }

    private triggerSidechain(time: number, kickVelocity: Velocity) {
        if (!this.audioContext || !this.masterParams.enabled || this.masterParams.sidechain <= 0.001) {
            return;
        }
        const velNorm = Math.min(1, Math.max(0, kickVelocity / 5));
        const depth = this.masterParams.sidechain * (0.4 + 0.6 * velNorm);
        const minGain = Math.max(0.05, 1 - depth);
        const stepDuration = 60.0 / this.tempo / 4.0;
        const releaseConst = Math.min(0.22, Math.max(0.04, stepDuration * 0.6));

        const duck = (node: GainNode | null) => {
            if (!node) return;
            node.gain.cancelScheduledValues(time);
            node.gain.setTargetAtTime(minGain, time, 0.004);
            node.gain.setTargetAtTime(1, time + 0.025, releaseConst);
        };

        const target = this.masterParams.sidechainTarget;
        if (target === 'bass' || target === 'both') {
            duck(this.bassSidechainGain);
        }
        if (target === 'vocoder' || target === 'both') {
            duck(this.vocoderSidechainGain);
        }
    }

    private setupMasterChain(context: AudioContext) {
        this.masterInput = context.createGain();
        this.bassSidechainGain = context.createGain();
        this.vocoderSidechainGain = context.createGain();
        this.bassSidechainGain.connect(this.masterInput);
        this.vocoderSidechainGain.connect(this.masterInput);

        this.masterHighpass = context.createBiquadFilter();
        this.masterHighpass.type = 'highpass';
        this.masterHighpass.frequency.value = 28;
        this.masterHighpass.Q.value = 0.707;

        this.masterCompressor = context.createDynamicsCompressor();
        this.masterCompMakeup = context.createGain();

        this.masterDriveInput = context.createGain();
        this.masterSoftClipper = context.createWaveShaper();
        this.masterSoftClipper.oversample = '2x';
        this.masterDriveOutput = context.createGain();

        this.masterLimiter = context.createDynamicsCompressor();

        this.masterGain = context.createGain();
        this.masterGain.gain.value = 0.7;

        this.masterAnalyser = context.createAnalyser();
        this.masterAnalyser.fftSize = 256;
        this.masterAnalyser.smoothingTimeConstant = 0.4;
        this.masterMeterData = new Float32Array(this.masterAnalyser.fftSize);

        this.masterInput.connect(this.masterHighpass);
        this.masterHighpass.connect(this.masterCompressor);
        this.masterCompressor.connect(this.masterCompMakeup);
        this.masterCompMakeup.connect(this.masterDriveInput);
        this.masterDriveInput.connect(this.masterSoftClipper);
        this.masterSoftClipper.connect(this.masterDriveOutput);
        this.masterDriveOutput.connect(this.masterLimiter);
        this.masterLimiter.connect(this.masterGain);
        this.masterGain.connect(this.masterAnalyser);
        this.masterGain.connect(context.destination);

        this.softClipCurve = createSoftClipCurve();
        this.applyMasterParams();
    }

    /** Returns normalized master output level in [0, 1] (-36 dBFS .. +3 dBFS) for the VU meter. */
    public getMasterLevel(): number {
        if (
            !this.masterAnalyser ||
            !this.masterMeterData ||
            !this.audioContext ||
            this.audioContext.state !== 'running'
        ) {
            return 0;
        }
        this.masterAnalyser.getFloatTimeDomainData(this.masterMeterData);
        let sum = 0;
        const data = this.masterMeterData;
        for (let i = 0; i < data.length; i++) {
            const sample = data[i];
            sum += sample * sample;
        }
        const rms = Math.sqrt(sum / data.length);
        if (rms <= 1e-5) return 0;
        const db = 20 * Math.log10(rms);
        return Math.min(1, Math.max(0, (db + 36) / 39));
    }

    public async ensureAudioInitialized(): Promise<AudioContext> {
        if (!this.isInitialized) {
            await this.initAudio();
        }
        if (!this.audioContext) throw new Error("AudioContext failed to initialize");
        return this.audioContext;
    }

    private createChannelStrip(context: AudioContext): ChannelStrip {
        const input = context.createGain();
        const dry = context.createGain();
        const reverbSend = context.createGain();
        const delaySend = context.createGain();
        const flangerSend = context.createGain();

        input.connect(dry);
        dry.connect(reverbSend);
        dry.connect(delaySend);
        dry.connect(flangerSend);

        if (this.reverbNode) reverbSend.connect(this.reverbNode);
        if (this.delayNode) delaySend.connect(this.delayNode);
        if (this.flangerNode) flangerSend.connect(this.flangerNode);

        return { input, dry, reverbSend, delaySend, flangerSend };
    }

    public initAudio = async (): Promise<void> => {
        if (this.isInitialized) return;
        if (this.initializationPromise) return this.initializationPromise;

        this.initializationPromise = (async () => {
            try {
                this.audioContext = new (window.AudioContext || (window as any).webkitAudioContext)({
                    latencyHint: 'interactive',
                });

                this.setupMasterChain(this.audioContext);

                await this.setupEffects();

                this.drumBus = this.audioContext.createGain();
                this.drumBus.gain.value = 1.5;
                this.bassBus = this.audioContext.createGain();
                this.bassBus.gain.value = 1.0;

                if (this.masterInput) {
                    this.drumBus.connect(this.masterInput);
                }
                if (this.bassSidechainGain) {
                    this.bassBus.connect(this.bassSidechainGain);
                }

                const instrumentIds = ['kick', 'snare', 'clap', 'low_tom', 'mid_tom', 'hi_tom', 'hihat', 'openhat'];
                instrumentIds.forEach(id => {
                    if (this.audioContext) {
                        const channel = this.createChannelStrip(this.audioContext);
                        this.channelStrips.set(id, channel);
                        if (this.drumBus) channel.dry.connect(this.drumBus);
                    }
                });

                if (this.audioContext) {
                    const bassChannel = this.createChannelStrip(this.audioContext);
                    this.channelStrips.set('bassline', bassChannel);
                    if (this.bassBus) bassChannel.dry.connect(this.bassBus);
                }

                await this.initVocoderWorklets();
                await this.resumeAudioContext();

                this.isInitialized = true;
            } catch (err) {
                this.initializationPromise = null;
                throw err;
            }
        })();

        return this.initializationPromise;
    };

    private async resumeAudioContext() {
        if (this.audioContext) {
            if (this.audioContext.state === 'suspended') {
                await this.audioContext.resume();
            }
        }
    }

    private async initVocoderWorklets() {
        if (!this.audioContext) return;
        try {
            await this.audioContext.audioWorklet.addModule(new URL('./vocoder-processor.js', import.meta.url));

            // Input 0: mic (modulator), input 1: external carrier; both downmixed to mono
            this.vocoderWorkletNode = new AudioWorkletNode(this.audioContext, 'vocoder-processor-new', {
                numberOfInputs: 2,
                numberOfOutputs: 1,
                outputChannelCount: [1],
                channelCount: 1,
                channelCountMode: 'explicit',
                processorOptions: { sampleRate: this.audioContext.sampleRate }
            });

            this.drumCarrierGain = this.audioContext.createGain();
            this.bassCarrierGain = this.audioContext.createGain();
            this.drumCarrierGain.gain.value = 0;
            this.bassCarrierGain.gain.value = 0;
            this.drumBus?.connect(this.drumCarrierGain);
            this.bassBus?.connect(this.bassCarrierGain);
            this.drumCarrierGain.connect(this.vocoderWorkletNode, 0, 1);
            this.bassCarrierGain.connect(this.vocoderWorkletNode, 0, 1);
            this.applyVocoderParams();

            logger.debug("Vocoder AudioWorklet initialized.");
        } catch (e) {
            logger.error("Error loading vocoder AudioWorklet:", e);
        }
    }

    private setupEffects = async () => {
        if (!this.audioContext || !this.masterInput) return;

        this.reverbNode = this.audioContext.createConvolver();
        const reverbGain = this.audioContext.createGain();
        reverbGain.gain.value = 1.5;
        this.reverbNode.connect(reverbGain);
        reverbGain.connect(this.masterInput);
        const impulse = await this.generateImpulseResponse();
        this.reverbNode.buffer = impulse;

        this.delayNode = this.audioContext.createDelay(1.0);
        this.delayFeedback = this.audioContext.createGain();
        this.delayFeedback.gain.value = 0.4;
        this.delayNode.connect(this.delayFeedback);
        this.delayFeedback.connect(this.delayNode);
        this.delayNode.connect(this.masterInput);
        this.delayNode.delayTime.value = 0.375;

        this.flangerNode = this.audioContext.createDelay(0.01);
        this.flangerFeedback = this.audioContext.createGain();
        this.flangerLFO = this.audioContext.createOscillator();
        this.flangerDepth = this.audioContext.createGain();

        this.flangerFeedback.gain.value = 0.6;
        this.flangerLFO.type = 'sine';
        this.flangerLFO.frequency.value = 0.25;
        this.flangerDepth.gain.value = 0.003;

        this.flangerNode.connect(this.flangerFeedback);
        this.flangerFeedback.connect(this.flangerNode);
        this.flangerLFO.connect(this.flangerDepth);
        this.flangerDepth.connect(this.flangerNode.delayTime);
        this.flangerNode.connect(this.masterInput);
        this.flangerLFO.start();
    }

    private generateImpulseResponse = async (): Promise<AudioBuffer> => {
        if (!this.audioContext) throw new Error("AudioContext not initialized");
        const sampleRate = this.audioContext.sampleRate;
        const impulseLength = sampleRate * 2;
        const impulse = this.audioContext.createBuffer(2, impulseLength, sampleRate);
        for (let channel = 0; channel < 2; channel++) {
            const channelData = impulse.getChannelData(channel);
            for (let i = 0; i < impulseLength; i++) {
                channelData[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / impulseLength, 2.5);
            }
        }
        return impulse;
    }

    public playSound(
        instrumentId: string,
        velocity: Velocity,
        params: InstrumentParams,
        volume: number,
        time?: number
    ) {
        if (!this.isInitialized || !this.audioContext) return;
        const now = time ?? this.audioContext.currentTime;
        const channel = this.channelStrips.get(instrumentId);
        if (!channel) return;

        // Use smooth ramps to prevent clicks from parameter changes
        channel.dry.gain.setTargetAtTime(volume, now, 0.01);
        channel.reverbSend.gain.setTargetAtTime(params.reverbSend ?? 0, now, 0.01);
        channel.delaySend.gain.setTargetAtTime(params.delaySend ?? 0, now, 0.01);
        channel.flangerSend.gain.setTargetAtTime(params.flangerSend ?? 0, now, 0.01);

        if (instrumentId === 'kick' && velocity > 0) {
            this.triggerSidechain(now, velocity);
        }

        playInstrument(this.audioContext, now, instrumentId, velocity, params, channel);
    }

    public playBasslineNote(
        step: BasslineStep,
        prevStep: BasslineStep,
        nextStep: BasslineStep,
        params: BasslineParams,
        time?: number
    ) {
        if (!this.isInitialized || !this.audioContext) return;
        const now = time ?? this.audioContext.currentTime;
        const channel = this.channelStrips.get('bassline');
        if (!channel) return;

        // Use smooth ramps to prevent clicks from parameter changes
        channel.dry.gain.setTargetAtTime(params.volume, now, 0.01);
        channel.reverbSend.gain.setTargetAtTime(params.reverbSend, now, 0.01);
        channel.delaySend.gain.setTargetAtTime(params.delaySend, now, 0.01);
        channel.flangerSend.gain.setTargetAtTime(params.flangerSend, now, 0.01);

        if (params.enabled === false) {
            this.basslineSynth.stop(this.audioContext);
            return;
        }

        this.basslineSynth.playNote(this.audioContext, now, step, prevStep, nextStep, params, channel);
    }

    public stopAllSounds() {
        if (!this.isInitialized || !this.audioContext) return;
        this.basslineSynth.stop(this.audioContext);
        const now = this.audioContext.currentTime;
        if (this.bassSidechainGain) {
            this.bassSidechainGain.gain.cancelScheduledValues(now);
            this.bassSidechainGain.gain.setTargetAtTime(1, now, 0.02);
        }
        if (this.vocoderSidechainGain) {
            this.vocoderSidechainGain.gain.cancelScheduledValues(now);
            this.vocoderSidechainGain.gain.setTargetAtTime(1, now, 0.02);
        }
    }

    public toggleVocoder = async (enabled: boolean) => {
        const requestId = ++this.vocoderRequestId;
        const context = await this.ensureAudioInitialized();
        if (requestId !== this.vocoderRequestId) return;

        if (!this.vocoderWorkletNode) {
            logger.error("Vocoder not available.");
            if (enabled) {
                throw new Error('Vocoder AudioWorklet not available');
            }
            return;
        }

        if (enabled) {
            if (this.micStream) return;
            try {
                const stream = await navigator.mediaDevices.getUserMedia({
                    // Noise suppression adds latency and smears the voice; the vocoder has its own noise gate
                    audio: { echoCancellation: true, noiseSuppression: false, autoGainControl: false }
                });
                if (requestId !== this.vocoderRequestId) {
                    stream.getTracks().forEach(t => t.stop());
                    return;
                }
                this.micStream = stream;
                this.micSource = context.createMediaStreamSource(this.micStream);
                this.micAnalyser = context.createAnalyser();
                this.micAnalyser.fftSize = 256;

                this.micSource.connect(this.vocoderWorkletNode);
                this.vocoderWorkletNode.connect(this.vocoderSidechainGain!);
                this.micSource.connect(this.micAnalyser);

                this.vocoderEnabled = true;
                if (this.visualizerCanvas) {
                    this.startMicVisualizer(this.visualizerCanvas);
                }
            } catch (err) {
                logger.error('Mic access denied:', err);
                throw err;
            }
        } else {
            if (this.micSource) this.micSource.disconnect();
            if (this.vocoderWorkletNode && this.vocoderSidechainGain) {
                try {
                    this.vocoderWorkletNode.disconnect(this.vocoderSidechainGain);
                } catch {
                    // Ignore if already disconnected
                }
            }
            if (this.micStream) this.micStream.getTracks().forEach(t => t.stop());

            this.micStream = null;
            this.micSource = null;
            this.micAnalyser = null;
            this.vocoderEnabled = false;
            this.cancelVisualizerFrame();
            if (this.visualizerCanvas) {
                const ctx = this.visualizerCanvas.getContext('2d');
                ctx?.clearRect(0, 0, this.visualizerCanvas.width, this.visualizerCanvas.height);
            }
        }
    };

    public updateVocoderParams(params: VocoderParams) {
        // Keep the latest params so they can be applied once the worklet exists
        this.vocoderParams = params;
        this.applyVocoderParams();
    }

    private applyVocoderParams() {
        const params = this.vocoderParams;
        if (!params || !this.vocoderWorkletNode || !this.audioContext) return;

        const now = this.audioContext.currentTime;
        const p = this.vocoderWorkletNode.parameters;

        p.get('voiceGain')?.setTargetAtTime(params.voiceGain, now, 0.01);
        p.get('noiseGate')?.setTargetAtTime(params.noiseGate, now, 0.01);
        p.get('attack')?.setTargetAtTime(params.attack, now, 0.01);
        p.get('release')?.setTargetAtTime(params.release, now, 0.01);
        p.get('sibilance')?.setTargetAtTime(params.sibilance, now, 0.01);
        p.get('dryWet')?.setTargetAtTime(params.mix, now, 0.01);
        p.get('qFactor')?.setTargetAtTime(params.qFactor, now, 0.01);
        p.get('formantShift')?.setTargetAtTime(params.formantShift, now, 0.01);

        const { carrier } = params;
        this.drumCarrierGain?.gain.setTargetAtTime(carrier === 'drums' || carrier === 'both' ? 1 : 0, now, 0.01);
        this.bassCarrierGain?.gain.setTargetAtTime(carrier === 'bass' || carrier === 'both' ? 1 : 0, now, 0.01);
        this.vocoderWorkletNode.port.postMessage({ type: 'SET_CARRIER_SOURCE', value: carrier === 'synth' ? 'internal' : 'external' });
        this.vocoderWorkletNode.port.postMessage({ type: 'SET_SYNTH_NOTES', value: this.synthNotes, glide: this.synthGlide, gains: this.synthGains });
        this.applyKeyGate();

        this.vocoderWorkletNode.port.postMessage({ type: 'SET_CARRIER_WAVEFORM', value: params.carrierWaveform });
    }

    /** `glide`: seconds to slide to a new single note (Mono); 0 jumps. `gains`: velocity gain per note. */
    public setSynthNotes(notes: number[], glide = 0, gains: number[] = []) {
        this.synthNotes = notes;
        this.synthGlide = glide;
        this.synthGains = gains;
        this.vocoderWorkletNode?.port.postMessage({ type: 'SET_SYNTH_NOTES', value: notes, glide, gains });
    }

    public setNoteKeyHeld(held: boolean) {
        if (held === this.noteKeyHeld) return;
        this.noteKeyHeld = held;
        this.applyKeyGate();
    }

    // The key gate only applies to the synth carrier: open fast so notes speak at once, close a bit slower to avoid clicks
    private applyKeyGate() {
        const params = this.vocoderParams;
        const gate = this.vocoderWorkletNode?.parameters.get('keyGate');
        if (!params || !gate || !this.audioContext) return;
        const open = !params.keyGate || params.carrier !== 'synth' || this.noteKeyHeld;
        const now = this.audioContext.currentTime;
        gate.cancelScheduledValues(now);
        gate.setTargetAtTime(open ? 1 : 0, now, open ? 0.003 : 0.03);
    }

    private cancelVisualizerFrame() {
        if (this.visualizerFrameId !== null) {
            cancelAnimationFrame(this.visualizerFrameId);
            this.visualizerFrameId = null;
        }
    }

    public startMicVisualizer(canvas: HTMLCanvasElement) {
        this.visualizerCanvas = canvas;
        this.cancelVisualizerFrame();

        const canvasCtx = canvas.getContext('2d');
        if (!canvasCtx) return;

        if (!this.vocoderEnabled || !this.micAnalyser) {
            canvasCtx.clearRect(0, 0, canvas.width, canvas.height);
            return;
        }

        const bufferLength = this.micAnalyser.frequencyBinCount;
        if (!this.visualizerData || this.visualizerData.length !== bufferLength) {
            this.visualizerData = new Uint8Array(bufferLength);
        }

        let cachedSkin: string | undefined;
        let bgColor = 'rgb(17 24 39)';
        let barColor = 'rgb(250 204 21)';

        const readThemeColors = () => {
            const currentSkin = document.documentElement.dataset.skin ?? 'classic';
            if (currentSkin === cachedSkin) return;
            cachedSkin = currentSkin;
            const styles = getComputedStyle(document.documentElement);
            bgColor = styles.getPropertyValue('--color-gray-900').trim() || 'rgb(17 24 39)';
            barColor = styles.getPropertyValue('--color-yellow-400').trim() || 'rgb(250 204 21)';
        };

        const draw = () => {
            if (!this.vocoderEnabled || !this.micAnalyser || !this.visualizerData) {
                canvasCtx.clearRect(0, 0, canvas.width, canvas.height);
                this.visualizerFrameId = null;
                return;
            }

            readThemeColors();
            this.micAnalyser.getByteTimeDomainData(this.visualizerData);

            canvasCtx.fillStyle = bgColor;
            canvasCtx.fillRect(0, 0, canvas.width, canvas.height);

            let sum = 0;
            for (let i = 0; i < bufferLength; i++) {
                const v = (this.visualizerData[i] - 128) / 128.0;
                sum += v * v;
            }
            const rms = Math.sqrt(sum / bufferLength);
            const height = rms * canvas.height;

            canvasCtx.fillStyle = barColor;
            canvasCtx.fillRect(0, canvas.height - height, canvas.width, height);

            this.visualizerFrameId = requestAnimationFrame(draw);
        };
        draw();
    }

    public stopMicVisualizer() {
        this.visualizerCanvas = null;
        this.cancelVisualizerFrame();
    }

    public setStepCallback(callback: StepCallback) {
        this.stepCallback = callback;
    }

    public setOnStopCallback(callback: () => void) {
        this.onStopCallback = callback;
    }

    public setMidiOutput(outputName: string) {
        this.midiService.setMidiOutput(outputName);
    }

    public subscribeMidiOutputs = (listener: (outputNames: string[]) => void): (() => void) =>
        this.midiService.subscribeOutputs(listener);

    public setMidiInput(inputName: string) {
        this.midiService.setMidiInput(inputName);
    }

    public subscribeMidiInputs = (listener: (inputNames: string[]) => void): (() => void) =>
        this.midiService.subscribeInputs(listener);

    public subscribeMidiNotes = (listener: (message: NoteMessage) => void): (() => void) =>
        this.midiService.subscribeNotes(listener);

    /** Seconds to delay MIDI so it lines up with audible output (device latency + manual window.MIDI_LATENCY_OFFSET). */
    private getMidiLatency(): number {
        const manualOffset = (window as any).MIDI_LATENCY_OFFSET || 0.0;
        return (this.audioContext?.outputLatency || 0.0) + manualOffset;
    }

    public setPattern(instruments: Instrument[], bassline: BasslinePattern | null, stepsPerSequence: number) {
        this.instruments = instruments;
        this.basslinePattern = bassline;
        this.stepsPerSequence = stepsPerSequence;
        // Do NOT clear nextPattern or stopAtEndOfPattern here.
        // This method is called by the UI to update the *current* pattern (e.g. mutes, parameter changes).
        // Clearing the queue would break Song Mode transitions if the UI updates just before a transition.
    }

    public queuePattern(
        instruments: Instrument[],
        basslinePattern: BasslinePattern | null,
        stepsPerSequence: number
    ) {
        this.nextPattern = {
            instruments,
            bassline: basslinePattern,
            stepsPerSequence
        };
        this.stopAtEndOfPattern = false;
    }

    public setStopAtEndOfPattern(shouldStop: boolean) {
        this.stopAtEndOfPattern = shouldStop;
    }

    public async start(
        tempo: number,
        swing: number,
        instruments: Instrument[],
        basslinePattern: BasslinePattern | null,
        stepsPerSequence: number,
    ) {
        if (this.isRunning || this.isStarting) return;
        this.isStarting = true;
        const requestId = ++this.startRequestId;

        try {
            await this.ensureAudioInitialized();
            if (!this.audioContext || requestId !== this.startRequestId) return;

            // Reset queue state on start to ensure fresh playback
            this.nextPattern = null;
            this.stopAtEndOfPattern = false;

            this.isRunning = true;
            this.tempo = tempo;
            this.swing = swing;
            this.setPattern(instruments, basslinePattern, stepsPerSequence);

            // Use a safe offset for stability
            const startOffset = 0.25;
            const startTime = this.audioContext.currentTime + startOffset;

            // Establish timing anchors for Absolute Drift Correction
            // SIMPLIFIED: Use current performance.now() and audio.currentTime relationship directly
            // This avoids jitter from getOutputTimestamp() implementations in some environments
            const nowPerf = performance.now();
            const nowAudio = this.audioContext.currentTime;

            // Anchor: When audio reaches startTime, performance time will be:
            this.anchorPerfTime = nowPerf + ((startTime - nowAudio) * 1000);
            this.anchorAudioTime = startTime;

            // Calculate MIDI Start time with latency compensation
            const outputLatency = this.getMidiLatency();

            // MIDI Start should happen when audio starts physically exiting the device
            const midiStartTime = this.anchorPerfTime + (outputLatency * 1000);

            // Send Start 1ms before
            this.midiService.sendStart(midiStartTime - 1.0);

            this.nextStepTime = startTime;
            this.scheduleNextSteps();
        } finally {
            this.isStarting = false;
        }
    }

    public stop(midiStopTime?: number) {
        this.startRequestId++;
        this.isStarting = false;
        this.isRunning = false;
        if (this.lookaheadTimerId !== null) {
            clearTimeout(this.lookaheadTimerId);
            this.lookaheadTimerId = null;
        }
        this.pendingStepTimers.forEach(timerId => clearTimeout(timerId));
        this.pendingStepTimers.clear();

        this.stopAllSounds();
        this.midiService.sendStop(midiStopTime);

        this.currentStep = 0;
        this.nextStepTime = 0.0;
        this.anchorAudioTime = 0;
        this.anchorPerfTime = 0;

        if (this.onStopCallback) {
            this.onStopCallback();
        }

        // Reset queue state
        this.nextPattern = null;
        this.stopAtEndOfPattern = false;
    }

    public updateTempo(newTempo: number) {
        this.tempo = newTempo;
        // No re-anchoring needed: MIDI tick times are derived from the audio-clock
        // step times, so they follow tempo changes without drift.
    }

    public updateSwing(newSwing: number) {
        this.swing = newSwing;
    }

    private scheduleNextSteps() {
        if (!this.isRunning || !this.audioContext) return;

        const currentPlayTime = this.audioContext.currentTime;

        const outputLatency = this.getMidiLatency();

        while (this.nextStepTime < currentPlayTime + this.scheduleAheadTime) {
            const currentStepDuration = computeStepDuration(this.tempo, this.swing, this.currentStep);

            // Schedule Audio - Safety check: Don't play if time is too close to now
            if (this.nextStepTime >= currentPlayTime - 0.02) {
                this.playStepAtTime(this.currentStep, this.nextStepTime);
            } else {
                logger.warn(
                    `Audio scheduler late by ${((currentPlayTime - this.nextStepTime) * 1000).toFixed(1)}ms; skipped step ${this.currentStep}`
                );
            }

            // Schedule MIDI Clock (6 ticks per 16th note step)
            // Use Absolute Calculation based on Anchors to prevent drift
            const tickDuration = currentStepDuration / 6;
            for (let i = 0; i < 6; i++) {
                const tickAudioTime = this.nextStepTime + (i * tickDuration);

                // Calculate precise time elapsed since start
                const timeFromStart = tickAudioTime - this.anchorAudioTime;

                // Calculate absolute performance time for this tick using the ROBUST ANCHOR
                const tickPerfTime = this.anchorPerfTime + (timeFromStart * 1000) + (outputLatency * 1000);

                this.midiService.sendTimingClock(tickPerfTime);
            }

            // Schedule UI callback
            const callbackTime = this.nextStepTime - this.audioContext.currentTime;
            const stepToNotify = this.currentStep; // Capture current value for closure
            if (callbackTime > 0) {
                const timerId = window.setTimeout(() => {
                    this.pendingStepTimers.delete(timerId);
                    if (this.stepCallback && this.isRunning) {
                        this.stepCallback(stepToNotify);
                    }
                }, callbackTime * 1000);
                this.pendingStepTimers.add(timerId);
            } else if (this.stepCallback && this.isRunning) {
                this.stepCallback(stepToNotify);
            }

            this.nextStepTime += currentStepDuration;

            // Check for pattern transition at the end of the sequence
            if (this.currentStep === this.stepsPerSequence - 1) {
                if (this.stopAtEndOfPattern) {
                    // The last step is only scheduled here, it hasn't sounded yet.
                    // Stop when it ends instead of now, so it isn't cut off and
                    // the MIDI Stop lands after the last clock tick.
                    const endTime = this.nextStepTime;
                    const midiStopTime = this.anchorPerfTime + ((endTime - this.anchorAudioTime) * 1000) + (outputLatency * 1000);
                    const delayMs = Math.max(0, (endTime - this.audioContext.currentTime) * 1000);
                    this.lookaheadTimerId = window.setTimeout(() => this.stop(midiStopTime), delayMs);
                    return;
                }

                if (this.nextPattern) {
                    // Apply queued pattern
                    this.instruments = this.nextPattern.instruments;
                    this.basslinePattern = this.nextPattern.bassline;
                    this.stepsPerSequence = this.nextPattern.stepsPerSequence;
                    this.nextPattern = null;
                    this.currentStep = 0;
                } else {
                    // Loop current pattern
                    this.currentStep = 0;
                }
            } else {
                this.currentStep++;
            }
        }

        this.lookaheadTimerId = window.setTimeout(() => this.scheduleNextSteps(), this.lookaheadPeriod);
    }

    private playStepAtTime(step: number, time: number) {
        if (!this.audioContext) return;

        const soloInstruments = this.instruments.filter(inst => inst.isSolo);
        this.instruments.forEach(instrument => {
            const velocity = instrument.sequence[step];
            if (velocity > 0) {
                const isSoloed = soloInstruments.length > 0;
                const canPlay = isSoloed
                    ? soloInstruments.some(soloInst => soloInst.id === instrument.id)
                    : !instrument.isMuted;

                if (canPlay) {
                    this.playSound(instrument.id, velocity as Velocity, instrument.params, instrument.volume, time);
                }
            }
        });

        if (this.basslinePattern) {
            const stepData = this.basslinePattern.sequence[step];
            const prevStep = this.basslinePattern.sequence[(step - 1 + this.stepsPerSequence) % this.stepsPerSequence];
            const nextStep = this.basslinePattern.sequence[(step + 1) % this.stepsPerSequence];
            this.playBasslineNote(stepData, prevStep, nextStep, this.basslinePattern.params, time);
        }
    }

    public destroy() {
        this.stop();
        this.stopMicVisualizer();
        this.vocoderRequestId++;
        if (this.micSource) this.micSource.disconnect();
        if (this.micStream) this.micStream.getTracks().forEach(t => t.stop());
        this.micStream = null;
        this.micSource = null;
        this.micAnalyser = null;
        this.vocoderEnabled = false;
        this.midiService.destroy();
        if (this.flangerLFO) {
            try {
                this.flangerLFO.stop();
            } catch {
                // Ignore if not started or already stopped
            }
            this.flangerLFO.disconnect();
        }
        if (this.audioContext && this.audioContext.state !== 'closed') {
            void this.audioContext.close();
        }
        this.audioContext = null;
        this.masterAnalyser = null;
        this.masterMeterData = null;
        this.isInitialized = false;
        this.initializationPromise = null;
    }
}

declare global {
    var __AUDIO_ENGINE__: AudioEngine | undefined;
}

if (import.meta.hot) {
    if (globalThis.__AUDIO_ENGINE__) {
        globalThis.__AUDIO_ENGINE__.destroy();
    }
}

export const audioEngine = new AudioEngine();

if (import.meta.hot) {
    globalThis.__AUDIO_ENGINE__ = audioEngine;
}
