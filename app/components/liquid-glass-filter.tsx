"use client";

import { useEffect, useState } from "react";

/**
 * Generates a smooth rounded-capsule optical lens displacement map (PNG data URL).
 * Neutral gray (128, 128) in the flat center; smooth convex rim normals around the edges
 * so Chromium's `backdrop-filter: url(#liquid-glass-refract)` bends live page content
 * behind the glass without milky frosted blur or painted colors.
 */
function buildLensDisplacementMap(width = 256, height = 128): string {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";

  const img = ctx.createImageData(width, height);
  const data = img.data;
  const aspect = width / height;
  const radius = 0.92;
  const bx = aspect - radius;
  const by = 1.0 - radius;
  const bevel = 0.22;
  const eps = 0.004;

  const sdf = (px: number, py: number) => {
    const qx = Math.abs(px) - bx;
    const qy = Math.abs(py) - by;
    return (
      Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) +
      Math.min(Math.max(qx, qy), 0) -
      radius
    );
  };

  for (let y = 0; y < height; y++) {
    const v = (y + 0.5) / height;
    const py = (v - 0.5) * 2;
    for (let x = 0; x < width; x++) {
      const u = (x + 0.5) / width;
      const px = (u - 0.5) * 2 * aspect;

      const d = sdf(px, py);
      // Only the curved outer rim bends light; the flat center stays 100% undistorted (0)
      const t = Math.max(0, Math.min(1, 1 + d / bevel));
      const rimCurve = t > 0 ? Math.pow(t, 2.2) : 0;

      let r = 128;
      let g = 128;
      if (rimCurve > 0) {
        let nx = sdf(px + eps, py) - sdf(px - eps, py);
        let ny = sdf(px, py + eps) - sdf(px, py - eps);
        const len = Math.hypot(nx, ny) || 1;
        nx /= len;
        ny /= len;

        r = Math.max(0, Math.min(255, Math.round(128 - nx * rimCurve * 127)));
        g = Math.max(0, Math.min(255, Math.round(128 - ny * rimCurve * 127)));
      }

      const idx = (y * width + x) * 4;
      data[idx] = r;
      data[idx + 1] = g;
      data[idx + 2] = 128;
      data[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  return canvas.toDataURL("image/png");
}

export function LiquidGlassFilter() {
  const [mapUrl, setMapUrl] = useState<string>("");

  useEffect(() => {
    setMapUrl(buildLensDisplacementMap(256, 128));
  }, []);

  if (!mapUrl) return null;

  return (
    <svg
      width="0"
      height="0"
      style={{ position: "fixed", pointerEvents: "none", zIndex: -1 }}
      aria-hidden="true"
    >
      <defs>
        <filter
          id="liquid-glass-refract"
          x="0%"
          y="0%"
          width="100%"
          height="100%"
          colorInterpolationFilters="sRGB"
        >
          <feImage
            href={mapUrl}
            x="0%"
            y="0%"
            width="100%"
            height="100%"
            preserveAspectRatio="none"
            result="lensMap"
          />

          {/* Separate R / G / B displacement scales for crisp physical prism dispersion */}
          <feDisplacementMap
            in="SourceGraphic"
            in2="lensMap"
            scale="30"
            xChannelSelector="R"
            yChannelSelector="G"
            result="dispR"
          />
          <feColorMatrix
            in="dispR"
            type="matrix"
            values="1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0"
            result="onlyR"
          />

          <feDisplacementMap
            in="SourceGraphic"
            in2="lensMap"
            scale="24"
            xChannelSelector="R"
            yChannelSelector="G"
            result="dispG"
          />
          <feColorMatrix
            in="dispG"
            type="matrix"
            values="0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0"
            result="onlyG"
          />

          <feDisplacementMap
            in="SourceGraphic"
            in2="lensMap"
            scale="18"
            xChannelSelector="R"
            yChannelSelector="G"
            result="dispB"
          />
          <feColorMatrix
            in="dispB"
            type="matrix"
            values="0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0"
            result="onlyB"
          />

          <feBlend in="onlyR" in2="onlyG" mode="screen" result="rg" />
          <feBlend in="rg" in2="onlyB" mode="screen" />
        </filter>
      </defs>
    </svg>
  );
}
