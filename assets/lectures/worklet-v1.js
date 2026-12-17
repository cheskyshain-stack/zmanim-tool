const MODEL_SAMPLES = 480;
// Match the Android speech filter's gate and two-frame RNNoise v0.2 delay.
const SPEECH_THRESHOLD = 0.60;
const HOLD_FRAMES = 10;
const PCM_SCALE = 32768;

function interpolate(samples, sample, sourceSize, targetSize) {
    const index = Math.max(0, Math.min(sourceSize - 1, (sample + 0.5) * sourceSize / targetSize - 0.5));
    const first = Math.floor(index);
    const value = samples[first];
    return value + (samples[Math.min(sourceSize - 1, first + 1)] - value) * (index - first);
}

class LectureFlowCleanup extends AudioWorkletProcessor {
    constructor({ processorOptions }) {
        super();
        this.model = new WebAssembly.Instance(processorOptions.module).exports;
        this.states = [this.model.create_model(), this.model.create_model()];
        if (!this.states[0] || !this.states[1]) throw new Error("Could not start RNNoise.");
        const heap = this.model.memory.buffer;
        this.modelInput = new Float32Array(heap, this.model.input_pointer(), MODEL_SAMPLES);
        this.modelOutput = new Float32Array(heap, this.model.output_pointer(), MODEL_SAMPLES);
        const maxFrame = Math.ceil(sampleRate / 100);
        this.input = [new Float32Array(maxFrame), new Float32Array(maxFrame)];
        this.enhanced = [new Float32Array(MODEL_SAMPLES), new Float32Array(MODEL_SAMPLES)];
        this.capacity = maxFrame * 2;
        this.output = [new Float32Array(this.capacity), new Float32Array(this.capacity)];
        this.channels = 0;
        this.openingStep = 500 / sampleRate;
        this.closingStep = 50 / sampleRate;
        this.reset();
        this.port.onmessage = event => {
            if (event.data === "reset") this.reset();
        };
        this.port.postMessage("ready");
    }

    reset() {
        this.model.reset_model(this.states[0]);
        this.model.reset_model(this.states[1]);
        this.inputSize = 0;
        this.remainder = 0;
        this.read = 0;
        this.write = 0;
        this.available = 0;
        this.firstDelayedSize = 0;
        this.secondDelayedSize = 0;
        this.hold = 0;
        this.gate = 0;
        this.advanceSize();
    }

    advanceSize() {
        const samples = sampleRate + this.remainder;
        this.frameSize = Math.floor(samples / 100);
        this.remainder = samples % 100;
    }

    filterFrame() {
        const frameSize = this.frameSize;
        let speech = 0;
        for (let channel = 0; channel < this.channels; channel++) {
            for (let sample = 0; sample < MODEL_SAMPLES; sample++) {
                this.modelInput[sample] = interpolate(this.input[channel], sample, frameSize, MODEL_SAMPLES) * PCM_SCALE;
            }
            speech = Math.max(speech, this.model.process_frame(this.states[channel]));
            this.enhanced[channel].set(this.modelOutput);
        }
        this.hold = speech >= SPEECH_THRESHOLD ? HOLD_FRAMES : Math.max(0, this.hold - 1);

        const ready = this.firstDelayedSize;
        this.firstDelayedSize = this.secondDelayedSize;
        this.secondDelayedSize = frameSize;
        this.advanceSize();
        this.inputSize = 0;
        for (let sample = 0; sample < ready; sample++) {
            this.gate = this.hold > 0 ? Math.min(1, this.gate + this.openingStep)
                : Math.max(0, this.gate - this.closingStep);
            const scale = this.gate / PCM_SCALE;
            for (let channel = 0; channel < this.channels; channel++) {
                const value = interpolate(this.enhanced[channel], sample, MODEL_SAMPLES, ready) * scale;
                this.output[channel][this.write] = Math.max(-1, Math.min(1, value));
            }
            this.write = (this.write + 1) % this.capacity;
        }
        this.available += ready;
    }

    process(inputs, outputs) {
        const input = inputs[0];
        const output = outputs[0];
        const channels = Math.min(2, input.length);
        if (channels !== this.channels) {
            this.channels = channels;
            this.reset();
        }
        if (!channels) return true;
        for (let sample = 0; sample < output[0].length; sample++) {
            if (this.available) {
                for (let channel = 0; channel < output.length; channel++) {
                    output[channel][sample] = this.output[channel < channels ? channel : 0][this.read];
                }
                this.read = (this.read + 1) % this.capacity;
                this.available--;
            }
            for (let channel = 0; channel < channels; channel++) {
                this.input[channel][this.inputSize] = input[channel][sample];
            }
            if (++this.inputSize === this.frameSize) this.filterFrame();
        }
        return true;
    }
}

registerProcessor("lecture-flow-cleanup", LectureFlowCleanup);
