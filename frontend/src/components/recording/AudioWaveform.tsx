import { useEffect, useRef } from "react";
import { computeRms, normalizeRms } from "../../utils/audioLevel";

type Props = {
  analyser: AnalyserNode | null;
  active: boolean;
};

const FRAME_INTERVAL_MS = 33;
const MIN_BAR_COUNT = 20;
const MAX_BAR_COUNT = 44;
const WAVEFORM_RGB = "74, 126, 163";

function roundedBar(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
) {
  const r = Math.min(radius, width / 2, height / 2);
  context.beginPath();
  context.moveTo(x + r, y);
  context.lineTo(x + width - r, y);
  context.quadraticCurveTo(x + width, y, x + width, y + r);
  context.lineTo(x + width, y + height - r);
  context.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  context.lineTo(x + r, y + height);
  context.quadraticCurveTo(x, y + height, x, y + height - r);
  context.lineTo(x, y + r);
  context.quadraticCurveTo(x, y, x + r, y);
  context.closePath();
  context.fill();
}

export default function AudioWaveform({ analyser, active }: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const widthRef = useRef(0);
  const heightRef = useRef(0);
  const dprRef = useRef(1);
  const historyRef = useRef<number[]>([]);
  const bufferRef = useRef<Float32Array<ArrayBuffer> | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const width = Math.max(1, Math.floor(rect.width));
      const height = Math.max(1, Math.floor(rect.height));

      widthRef.current = width;
      heightRef.current = height;
      dprRef.current = dpr;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);

      const context = canvas.getContext("2d");
      context?.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(resize);
      observer.observe(canvas);
    } else {
      window.addEventListener("resize", resize);
    }

    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", resize);
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }

    let frame = 0;
    let lastDraw = 0;

    const render = (timestamp: number) => {
      frame = window.requestAnimationFrame(render);

      if (timestamp - lastDraw < FRAME_INTERVAL_MS) {
        return;
      }
      lastDraw = timestamp;

      const context = canvas.getContext("2d");
      const width = widthRef.current;
      const height = heightRef.current;
      if (!context || width <= 0 || height <= 0) {
        return;
      }

      const barCount = Math.max(
        MIN_BAR_COUNT,
        Math.min(MAX_BAR_COUNT, Math.floor(width / 6)),
      );

      if (historyRef.current.length !== barCount) {
        historyRef.current = new Array<number>(barCount).fill(0);
      }

      let measured = 0;
      if (active && analyser) {
        if (!bufferRef.current || bufferRef.current.length !== analyser.fftSize) {
          bufferRef.current = new Float32Array(
            new ArrayBuffer(analyser.fftSize * Float32Array.BYTES_PER_ELEMENT),
          );
        }
        analyser.getFloatTimeDomainData(bufferRef.current);
        measured = Math.pow(normalizeRms(computeRms(bufferRef.current), 6.2), 0.68);
      }

      const previous = historyRef.current[historyRef.current.length - 1] ?? 0;
      const next =
        measured > previous
          ? previous + (measured - previous) * 0.58
          : previous * 0.86;

      historyRef.current.push(next);
      if (historyRef.current.length > barCount) {
        historyRef.current.shift();
      }

      context.clearRect(0, 0, width, height);

      const slot = width / barCount;
      const barWidth = Math.max(2, Math.min(3.6, slot * 0.46));
      const maxHeight = Math.max(4, height - 4);
      const minimumHeight = 2;
      const centreY = height / 2;

      for (let index = 0; index < barCount; index += 1) {
        const value = Math.min(1, historyRef.current[index] ?? 0);
        const barHeight = Math.max(
          minimumHeight,
          minimumHeight + value * (maxHeight - minimumHeight),
        );
        const x = index * slot + (slot - barWidth) / 2;
        const y = centreY - barHeight / 2;
        const alpha = 0.36 + Math.min(1, value * 1.4) * 0.42;

        context.fillStyle = `rgba(${WAVEFORM_RGB}, ${alpha.toFixed(3)})`;
        roundedBar(context, x, y, barWidth, barHeight, barWidth / 2);
      }
    };

    frame = window.requestAnimationFrame(render);

    return () => {
      window.cancelAnimationFrame(frame);
    };
  }, [active, analyser]);

  return (
    <canvas
      ref={canvasRef}
      className="vox-rec-waveform-canvas"
      aria-hidden="true"
    />
  );
}
