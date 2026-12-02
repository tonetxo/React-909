import { NoteMessage, parseNoteMessage } from './noteInput';
import { logger } from './logger';

/** Input selection value meaning "listen to every input". */
export const ALL_MIDI_INPUTS = '*';

export class MidiService {
    private midiAccess: WebMidi.MIDIAccess | null = null;
    private midiOutput: WebMidi.MIDIOutput | null = null;
    private outputListeners = new Set<(outputNames: string[]) => void>();
    private inputListeners = new Set<(inputNames: string[]) => void>();
    private noteListeners = new Set<(message: NoteMessage) => void>();
    private selectedInput = ALL_MIDI_INPUTS;
    private selectedOutput = '';

    constructor() {
        this.init();
    }

    private async init(): Promise<void> {
        if (typeof navigator === 'undefined' || !navigator.requestMIDIAccess) {
            logger.debug("Web MIDI API is not supported in this browser.");
            return;
        }

        try {
            this.midiAccess = await navigator.requestMIDIAccess();
            logger.debug("MIDI Access granted.");
            this.listMidiOutputs();
            // Hot-plug: refresh the port lists and input handlers whenever a device appears or disappears
            this.midiAccess.onstatechange = () => {
                this.resolveSelectedOutput();
                this.notifyOutputs();
                this.notifyInputs();
                this.attachInputs();
            };
            this.resolveSelectedOutput();
            this.notifyOutputs();
            this.notifyInputs();
            this.attachInputs();

            // No auto-selection here. We rely on the UI (MidiOutputSelector) to set the port.
        } catch (error) {
            logger.error("Failed to get MIDI access:", error);
        }
    }

    private listMidiOutputs(): void {
        if (!this.midiAccess) return;

        const outputs = this.midiAccess.outputs.values();
        if (this.midiAccess.outputs.size === 0) {
            logger.debug("No MIDI output devices found.");
            return;
        }

        logger.debug("Available MIDI output devices:");
        for (let output = outputs.next(); output && !output.done; output = outputs.next()) {
            const midiOutput = output.value;
            logger.debug(`  Name: ${midiOutput.name}, Manufacturer: ${midiOutput.manufacturer}, State: ${midiOutput.state}`);
        }
    }

    private resolveSelectedOutput(): void {
        if (!this.midiAccess) return;
        if (!this.selectedOutput) {
            this.midiOutput = null;
            return;
        }
        for (const output of this.midiAccess.outputs.values()) {
            if ((output.name ?? output.id) === this.selectedOutput) {
                this.midiOutput = output;
                return;
            }
        }
        this.midiOutput = null;
    }

    public setMidiOutput(outputName: string): void {
        this.selectedOutput = outputName;
        if (!this.midiAccess) return;

        // If empty string or "None (Disabled)" is selected, disable MIDI output
        if (!outputName) {
            this.midiOutput = null;
            logger.debug("MIDI output disabled");
            return;
        }

        this.resolveSelectedOutput();
        if (this.midiOutput) {
            logger.debug(`MIDI output set to: ${this.midiOutput.name ?? this.midiOutput.id}`);
            return;
        }

        logger.warn(`MIDI output device "${outputName}" not found.`);
    }

    public sendStart(timestamp?: number): void {
        if (!this.midiOutput) {
            logger.debug("No MIDI output available, cannot send MIDI Start message");
            return;
        }
        // Send start message
        try {
            if (timestamp !== undefined) {
                this.midiOutput.send([0xFA], timestamp);
                logger.debug(`MIDI: Sent Start message (timestamp: ${timestamp.toFixed(2)}ms)`);
            } else {
                this.midiOutput.send([0xFA]);
                logger.debug(`MIDI: Sent Start message (immediate)`);
            }
        } catch (e) {
            logger.warn("Failed to send start message:", e);
        }
    }

    public sendStop(timestamp?: number): void {
        if (!this.midiOutput) {
            logger.debug("No MIDI output available, cannot send MIDI Stop message");
            return;
        }

        // Send stop message to reset slave state
        try {
            // Stop at the given time (performance.now() base), or immediately
            const stopTime = timestamp ?? performance.now();
            this.midiOutput.send([0xFC], stopTime);
        } catch (e) {
            logger.warn("Failed to send stop message:", e);
        }
    }

    public sendTimingClock(timestamp: number): void {
        if (!this.midiOutput) {
            return;
        }
        try {
            // The timestamp should be a DOMHighResTimeStamp in milliseconds (performance.now() time base).
            this.midiOutput.send([0xF8], timestamp);
        } catch (e) {
            logger.error('MIDI Clock send error:', e);
        }
    }


    public getAvailableOutputs(): string[] {
        if (!this.midiAccess) return [];
        // Filter out inputs that appear as outputs (common in Linux/ALSA for virtual ports)
        return Array.from(this.midiAccess.outputs.values())
            .filter(output => !(output.name ?? '').toLowerCase().includes('input'))
            .map(output => output.name ?? output.id);
    }

    /** Calls `listener` now and whenever the available outputs change. Returns an unsubscribe function. */
    public subscribeOutputs(listener: (outputNames: string[]) => void): () => void {
        this.outputListeners.add(listener);
        listener(this.getAvailableOutputs());
        return () => { this.outputListeners.delete(listener); };
    }

    private notifyOutputs(): void {
        const outputNames = this.getAvailableOutputs();
        this.outputListeners.forEach(listener => listener(outputNames));
    }

    // --- Input (note messages from a MIDI keyboard) ---

    public getAvailableInputs(): string[] {
        if (!this.midiAccess) return [];
        return Array.from(this.midiAccess.inputs.values()).map(input => input.name ?? input.id);
    }

    /** Selects the input to listen to: a port name, ALL_MIDI_INPUTS, or '' for none. */
    public setMidiInput(inputName: string): void {
        this.selectedInput = inputName;
        this.attachInputs();
    }

    /** Calls `listener` now and whenever the available inputs change. Returns an unsubscribe function. */
    public subscribeInputs(listener: (inputNames: string[]) => void): () => void {
        this.inputListeners.add(listener);
        listener(this.getAvailableInputs());
        return () => { this.inputListeners.delete(listener); };
    }

    /** Calls `listener` for every note on/off from the selected input(s). Returns an unsubscribe function. */
    public subscribeNotes(listener: (message: NoteMessage) => void): () => void {
        this.noteListeners.add(listener);
        return () => { this.noteListeners.delete(listener); };
    }

    private notifyInputs(): void {
        const inputNames = this.getAvailableInputs();
        this.inputListeners.forEach(listener => listener(inputNames));
    }

    private attachInputs(): void {
        if (!this.midiAccess) return;
        for (const input of this.midiAccess.inputs.values()) {
            const selected = this.selectedInput === ALL_MIDI_INPUTS || (input.name ?? input.id) === this.selectedInput;
            input.onmidimessage = selected ? this.handleMidiMessage : null;
        }
    }

    private handleMidiMessage = (event: WebMidi.MIDIMessageEvent): void => {
        const message = parseNoteMessage(event.data);
        if (message) this.noteListeners.forEach(listener => listener(message));
    };

    public destroy(): void {
        if (this.midiAccess) {
            this.midiAccess.onstatechange = null;
            for (const input of this.midiAccess.inputs.values()) {
                input.onmidimessage = null;
            }
        }
        this.midiOutput = null;
        this.outputListeners.clear();
        this.inputListeners.clear();
        this.noteListeners.clear();
    }
}
