class PCMProcessor extends AudioWorkletProcessor {
    constructor() {
        super();

        this.buffer = new Int16Array(1600);
        this.index = 0;

        this.stopped = false;
        this.paused = false;

        this.port.onmessage = (event) => {
            if (this.stopped) {
                return;
            }

            if (event.data === "pause") {
                this.paused = true;
                return;
            }

            if (event.data === "resume") {
                this.paused = false;
                return;
            }

            if (event.data === "flush") {
                this.stopped = true;

                // Complete the final partial audio chunk.
                if (this.index > 0) {
                    this.buffer.fill(0, this.index);

                    this.port.postMessage(
                        this.buffer.buffer
                    );

                    this.index = 0;
                }

                this.port.postMessage("flushed");
            }
        };
    }

    process(inputs) {
        if (this.stopped) {
            return false;
        }

        if (this.paused) {
            return true;
        }

        const channel = inputs[0]?.[0];

        if (!channel) {
            return true;
        }

        for (const sample of channel) {
            const value = Math.max(
                -1,
                Math.min(1, sample)
            );

            this.buffer[this.index++] =
                value < 0
                    ? value * 32768
                    : value * 32767;

            if (this.index === 1600) {
                this.port.postMessage(
                    this.buffer.buffer
                );

                this.index = 0;
            }
        }

        return true;
    }
}

registerProcessor("pcm-processor", PCMProcessor);