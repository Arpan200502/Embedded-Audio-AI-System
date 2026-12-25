
class PCMProcessor extends AudioWorkletProcessor {
    constructor() {
        super();

        this.buffer = new Int16Array(1600);
        this.index = 0;
        this.stopped = false;

        this.port.onmessage = (event) => {
            if (event.data === "flush") {
                if (this.index > 0) {
                    this.buffer.fill(0, this.index);
                    this.port.postMessage(this.buffer.buffer);
                    this.index = 0;
                }

                this.port.postMessage("flushed");
                this.stopped = true;
            }
        };
    }

    process(inputs) {
        if (this.stopped) {
            return false;
        }

        const channel = inputs[0]?.[0];

        if (!channel) {
            return true;
        }

        for (const sample of channel) {
            const value = Math.max(-1, Math.min(1, sample));

            this.buffer[this.index++] =
                value < 0 ? value * 32768 : value * 32767;

            if (this.index === 1600) {
                this.port.postMessage(this.buffer.buffer);
                this.index = 0;
            }
        }

        return true;
    }
}

registerProcessor("pcm-processor", PCMProcessor);