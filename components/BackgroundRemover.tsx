/* eslint-disable @next/next/no-img-element */
"use client";

import { useCallback, useEffect, useState } from "react";
import clsx from "clsx";

type ImageState = {
  file: File;
  url: string;
};

async function removeBackgroundLocally(
  file: File,
  onProgress: (percentage: number) => void
): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const width = bitmap.width;
  const height = bitmap.height;

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });

  if (!ctx) {
    bitmap.close?.();
    throw new Error("Canvas context not available.");
  }

  ctx.drawImage(bitmap, 0, 0);
  const imageData = ctx.getImageData(0, 0, width, height);
  const { data } = imageData;

  const sampleSize = Math.max(8, Math.floor(Math.min(width, height) * 0.08));
  const regions = [
    { x: 0, y: 0 },
    { x: width - sampleSize, y: 0 },
    { x: 0, y: height - sampleSize },
    { x: width - sampleSize, y: height - sampleSize },
    { x: Math.floor(width / 2 - sampleSize / 2), y: 0 }
  ];

  const samples: number[][] = [];

  for (const region of regions) {
    const { x, y } = region;
    for (let dy = 0; dy < sampleSize; dy++) {
      for (let dx = 0; dx < sampleSize; dx++) {
        const px = Math.min(width - 1, Math.max(0, x + dx));
        const py = Math.min(height - 1, Math.max(0, y + dy));
        const index = (py * width + px) * 4;
        samples.push([data[index], data[index + 1], data[index + 2]]);
      }
    }
  }

  const average = samples.reduce(
    (acc, sample) => {
      acc[0] += sample[0];
      acc[1] += sample[1];
      acc[2] += sample[2];
      return acc;
    },
    [0, 0, 0]
  );
  average[0] /= samples.length;
  average[1] /= samples.length;
  average[2] /= samples.length;

  const variance = samples.reduce((acc, sample) => {
    const dr = sample[0] - average[0];
    const dg = sample[1] - average[1];
    const db = sample[2] - average[2];
    return acc + Math.sqrt(dr * dr + dg * dg + db * db);
  }, 0);

  const meanVariance = variance / samples.length;
  const threshold = Math.max(32, meanVariance + 28);
  const feather = threshold * 1.4;

  const totalPixels = width * height;

  for (let i = 0; i < totalPixels; i += 1) {
    const index = i * 4;
    const r = data[index];
    const g = data[index + 1];
    const b = data[index + 2];

    const dr = r - average[0];
    const dg = g - average[1];
    const db = b - average[2];
    const distance = Math.sqrt(dr * dr + dg * dg + db * db);

    if (distance < threshold) {
      data[index + 3] = 0;
    } else if (distance < feather) {
      const strength = (distance - threshold) / (feather - threshold);
      data[index + 3] = Math.min(255, Math.max(0, strength * 255));
    }

    if (i % 10000 === 0) {
      onProgress((i / totalPixels) * 100);
    }
  }

  ctx.putImageData(imageData, 0, 0);
  bitmap.close?.();

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((result) => {
      if (result) resolve(result);
      else reject(new Error("Failed to export image."));
    }, "image/png");
  });

  onProgress(100);
  return blob;
}

export function BackgroundRemover() {
  const [inputImage, setInputImage] = useState<ImageState | null>(null);
  const [outputUrl, setOutputUrl] = useState<string | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    return () => {
      if (inputImage?.url) {
        URL.revokeObjectURL(inputImage.url);
      }
      if (outputUrl) {
        URL.revokeObjectURL(outputUrl);
      }
    };
  }, [inputImage, outputUrl]);

  const resetState = useCallback(() => {
    if (inputImage?.url) {
      URL.revokeObjectURL(inputImage.url);
    }
    if (outputUrl) {
      URL.revokeObjectURL(outputUrl);
    }
    setInputImage(null);
    setOutputUrl(null);
    setProgress(0);
    setError(null);
  }, [inputImage, outputUrl]);

  const processImage = useCallback(
    async (file: File) => {
      resetState();
      const objectUrl = URL.createObjectURL(file);
      setInputImage({ file, url: objectUrl });
      setIsProcessing(true);
      setError(null);

      try {
        const blob = await removeBackgroundLocally(file, (current) => {
          setProgress(Math.round(current));
        });
        const resultUrl = URL.createObjectURL(blob);
        setOutputUrl(resultUrl);
      } catch (err) {
        console.error("Background removal failed", err);
        setError("We couldn't remove the background. Try another image or refresh the page.");
      } finally {
        setIsProcessing(false);
      }
    },
    [resetState]
  );

  const handleFiles = useCallback(
    (files: FileList | null) => {
      if (!files || !files.length) return;
      const file = files[0];
      if (!file.type.startsWith("image/")) {
        setError("Please upload a valid image file (PNG, JPG, or WebP).");
        return;
      }
      processImage(file);
    },
    [processImage]
  );

  const onDrop = useCallback(
    (event: React.DragEvent<HTMLLabelElement>) => {
      event.preventDefault();
      event.stopPropagation();
      event.currentTarget.classList.remove("dropping");
      handleFiles(event.dataTransfer.files);
    },
    [handleFiles]
  );

  const onDragOver = useCallback((event: React.DragEvent<HTMLLabelElement>) => {
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.classList.add("dropping");
  }, []);

  const onDragLeave = useCallback((event: React.DragEvent<HTMLLabelElement>) => {
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.classList.remove("dropping");
  }, []);

  const downloadOutput = useCallback(() => {
    if (!outputUrl) return;
    const anchor = document.createElement("a");
    anchor.href = outputUrl;
    anchor.download = `pixelclean-${Date.now()}.png`;
    anchor.click();
  }, [outputUrl]);

  const hasResult = Boolean(inputImage && outputUrl);

  return (
    <div className="workspace">
      <section className="panel intro">
        <div className="badge">PixelClean Studio</div>
        <h1>Remove image backgrounds in seconds.</h1>
        <p>
          Drop a product shot, portrait, or logo to instantly isolate the subject. Built for graphic
          designers who need sharp cutouts without tedious masking.
        </p>
        <label
          htmlFor="file-upload"
          className={clsx("dropzone", { disabled: isProcessing })}
          onDragOver={onDragOver}
          onDragLeave={onDragLeave}
          onDrop={onDrop}
        >
          <input
            id="file-upload"
            type="file"
            accept="image/png,image/jpeg,image/webp"
            onChange={(event) => handleFiles(event.target.files)}
            disabled={isProcessing}
          />
          <div className="dropzone-content">
            <div className="icon">⬆️</div>
            <div>
              <strong>Drop your image</strong> or click to browse
            </div>
            <small>PNG, JPG, or WebP up to 20MB</small>
          </div>
        </label>
        {isProcessing && (
          <div className="progress">
            <div className="progress-bar" style={{ width: `${progress}%` }} />
            <span>{progress}%</span>
          </div>
        )}
        {error && (
          <div className="alert">
            <span>{error}</span>
            <button type="button" onClick={resetState}>
              Reset
            </button>
          </div>
        )}
      </section>

      <section className="panel results">
        {!inputImage && (
          <div className="placeholder">
            <h2>Preview Workspace</h2>
            <p>Your original and clean cutout will appear side by side.</p>
            <ul>
              <li>Drag to compare using the slider.</li>
              <li>Download transparent PNG instantly.</li>
            </ul>
          </div>
        )}

        {inputImage && (
          <div className={clsx("canvas", { loading: isProcessing })}>
            <div className="canvas-panel">
              <header>
                <span>Original</span>
                <small>{(inputImage.file.size / (1024 * 1024)).toFixed(2)} MB</small>
              </header>
              <div className="image-wrapper">
                <img src={inputImage.url} alt="Original upload" />
              </div>
            </div>

            {outputUrl && (
              <div className="canvas-panel">
                <header>
                  <span>Cutout</span>
                  <button type="button" onClick={downloadOutput}>
                    Download PNG
                  </button>
                </header>
                <div className="image-wrapper checkerboard">
                  <img src={outputUrl} alt="Background removed" />
                </div>
              </div>
            )}

            {isProcessing && (
              <div className="overlay">
                <div className="spinner" />
                <span>Extracting subject…</span>
              </div>
            )}
          </div>
        )}
      </section>

      <style jsx>{`
        .workspace {
          display: grid;
          gap: 1.5rem;
          margin: 4rem auto;
          max-width: 1100px;
          width: calc(100% - 3rem);
          grid-template-columns: minmax(0, 420px) minmax(0, 1fr);
        }

        .panel {
          background: rgba(255, 255, 255, 0.85);
          border-radius: 24px;
          padding: 2.5rem;
          box-shadow: 0 25px 45px rgba(15, 23, 42, 0.12);
          backdrop-filter: blur(16px);
        }

        .intro {
          position: relative;
        }

        .badge {
          display: inline-flex;
          align-items: center;
          gap: 0.5rem;
          background: #eef2ff;
          color: #4338ca;
          padding: 0.4rem 0.9rem;
          border-radius: 999px;
          font-weight: 600;
          font-size: 0.85rem;
          letter-spacing: 0.02em;
        }

        h1 {
          font-size: clamp(2rem, 2.4vw + 1rem, 2.75rem);
          line-height: 1.1;
          margin: 1.5rem 0 1rem;
        }

        p {
          margin: 0 0 1.6rem;
          color: #475569;
          font-size: 1rem;
          line-height: 1.6;
        }

        .dropzone {
          position: relative;
          display: flex;
          align-items: center;
          justify-content: center;
          text-align: center;
          border: 2px dashed #6366f1;
          border-radius: 20px;
          padding: 2.5rem 1.5rem;
          cursor: pointer;
          transition: all 0.3s ease;
          background: rgba(99, 102, 241, 0.06);
        }

        .dropzone:hover,
        .dropzone.dropping {
          border-color: #4338ca;
          background: rgba(99, 102, 241, 0.12);
          transform: translateY(-2px);
          box-shadow: 0 18px 35px rgba(79, 70, 229, 0.18);
        }

        .dropzone.disabled {
          opacity: 0.6;
          pointer-events: none;
        }

        .dropzone input {
          opacity: 0;
          position: absolute;
          inset: 0;
          width: 100%;
          cursor: pointer;
        }

        .dropzone small {
          display: block;
          margin-top: 0.5rem;
          color: #64748b;
        }

        .icon {
          font-size: 2rem;
        }

        .progress {
          display: flex;
          align-items: center;
          gap: 0.75rem;
          margin-top: 1.5rem;
        }

        .progress-bar {
          flex: 1;
          height: 6px;
          border-radius: 999px;
          background: linear-gradient(90deg, #6366f1, #a855f7);
          transition: width 0.3s ease;
        }

        .progress span {
          min-width: 3rem;
          text-align: right;
          font-variant-numeric: tabular-nums;
          color: #4338ca;
          font-weight: 600;
        }

        .alert {
          margin-top: 1.5rem;
          padding: 1rem 1.25rem;
          background: rgba(248, 113, 113, 0.08);
          color: #b91c1c;
          border-radius: 16px;
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 1rem;
        }

        .alert button {
          background: #ef4444;
          color: white;
          border: none;
          border-radius: 999px;
          padding: 0.45rem 1rem;
          font-weight: 600;
          cursor: pointer;
          transition: transform 0.2s ease;
        }

        .alert button:hover {
          transform: translateY(-1px);
        }

        .results {
          min-height: 600px;
          position: relative;
          overflow: hidden;
        }

        .placeholder {
          position: absolute;
          inset: 0;
          display: flex;
          flex-direction: column;
          justify-content: center;
          align-items: center;
          text-align: center;
          color: #475569;
          gap: 1rem;
        }

        .placeholder h2 {
          margin: 0;
          font-size: 1.75rem;
          color: #0f172a;
        }

        .placeholder ul {
          margin: 0;
          padding: 0;
          list-style: none;
          display: grid;
          gap: 0.5rem;
        }

        .placeholder li::before {
          content: "•";
          margin-right: 0.5rem;
          color: #6366f1;
        }

        .canvas {
          display: grid;
          grid-template-columns: 1fr;
          gap: 1.5rem;
        }

        .canvas-panel {
          position: relative;
          border-radius: 18px;
          padding: 1.25rem;
          background: #f8fafc;
          box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.5);
        }

        .canvas-panel header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          margin-bottom: 1rem;
          font-weight: 600;
          color: #1e293b;
        }

        .canvas-panel header button {
          border: none;
          border-radius: 999px;
          background: linear-gradient(135deg, #4f46e5, #a855f7);
          color: white;
          font-weight: 600;
          padding: 0.5rem 1.2rem;
          cursor: pointer;
          transition: transform 0.2s ease, box-shadow 0.2s ease;
        }

        .canvas-panel header button:hover {
          transform: translateY(-1px);
          box-shadow: 0 12px 25px rgba(99, 102, 241, 0.25);
        }

        .image-wrapper {
          border-radius: 14px;
          overflow: hidden;
          min-height: 360px;
          display: flex;
          align-items: center;
          justify-content: center;
          background: #fff;
        }

        .image-wrapper img {
          max-width: 100%;
          height: auto;
        }

        .checkerboard {
          background-image: linear-gradient(45deg, #e2e8f0 25%, transparent 25%),
            linear-gradient(-45deg, #e2e8f0 25%, transparent 25%),
            linear-gradient(45deg, transparent 75%, #e2e8f0 75%),
            linear-gradient(-45deg, transparent 75%, #e2e8f0 75%);
          background-size: 20px 20px;
          background-position: 0 0, 0 10px, 10px -10px, -10px 0;
        }

        .overlay {
          position: absolute;
          inset: 0;
          background: rgba(15, 23, 42, 0.55);
          color: white;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          gap: 1rem;
          border-radius: 18px;
          font-weight: 600;
          letter-spacing: 0.02em;
        }

        .spinner {
          width: 40px;
          height: 40px;
          border: 4px solid rgba(255, 255, 255, 0.3);
          border-top-color: white;
          border-radius: 50%;
          animation: spin 0.9s linear infinite;
        }

        @keyframes spin {
          to {
            transform: rotate(360deg);
          }
        }

        @media (max-width: 1080px) {
          .workspace {
            grid-template-columns: 1fr;
            gap: 2rem;
          }

          .panel {
            padding: 2rem;
          }
        }

        @media (max-width: 640px) {
          body {
            align-items: flex-start;
          }

          .workspace {
            margin: 2rem auto 3rem;
            width: calc(100% - 2rem);
          }

          .panel {
            padding: 1.75rem;
          }

          .image-wrapper {
            min-height: 260px;
          }
        }
      `}</style>
    </div>
  );
}
