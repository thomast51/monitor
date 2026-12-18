// Builds the app icon SVG: a blue Earth with binoculars in front of it.
// Usage: node scripts/make-icon.mjs . src-tauri/icons/source.svg
//        npx tauri icon src-tauri/icons/source.svg
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { readFileSync, writeFileSync } from "node:fs";

const [root, out] = process.argv.slice(2);
const require = createRequire(root + "/package.json");
const d3 = await import(pathToFileURL(require.resolve("d3-geo")).href);
const topojson = require("topojson-client");
const land110 = JSON.parse(readFileSync(require.resolve("world-atlas/land-110m.json"), "utf8"));
const land = topojson.feature(land110, land110.objects.land);

const C = { x: 512, y: 432, r: 392 };
const proj = d3.geoOrthographic().rotate([-8, -22]).translate([C.x, C.y]).scale(C.r).clipAngle(90).precision(0.3);
const path = d3.geoPath(proj);
const landPath = path(land);
const grat = path(d3.geoGraticule().step([30, 30])());

// Binoculars, seen from the front: two barrels with big objective lenses.
const lens = (cx, cy) => `
  <circle cx="${cx}" cy="${cy}" r="150" fill="url(#rim)"/>
  <circle cx="${cx}" cy="${cy}" r="124" fill="#0E1116"/>
  <circle cx="${cx}" cy="${cy}" r="106" fill="url(#glass)"/>
  <circle cx="${cx}" cy="${cy}" r="62" fill="#0A1A2C" opacity="0.55"/>
  <ellipse cx="${cx - 40}" cy="${cy - 44}" rx="34" ry="20" transform="rotate(-35 ${cx - 40} ${cy - 44})" fill="#FFFFFF" opacity="0.85"/>
  <circle cx="${cx + 46}" cy="${cy + 40}" r="9" fill="#FFFFFF" opacity="0.5"/>`;
const barrel = (cx) => `
  <path d="M${cx - 112} 606 L${cx - 150} 790 L${cx + 150} 790 L${cx + 112} 606 Z" fill="url(#body)"/>
  <rect x="${cx - 104}" y="548" width="208" height="76" rx="22" fill="#2A2F37"/>
  <rect x="${cx - 104}" y="548" width="208" height="20" rx="10" fill="#3B424C"/>`;

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024">
  <defs>
    <radialGradient id="ocean" cx="38%" cy="32%" r="75%">
      <stop offset="0" stop-color="#6CC0F0"/>
      <stop offset="0.55" stop-color="#2F7FC8"/>
      <stop offset="1" stop-color="#123F7A"/>
    </radialGradient>
    <radialGradient id="shade" cx="38%" cy="32%" r="78%">
      <stop offset="0.55" stop-color="#000" stop-opacity="0"/>
      <stop offset="1" stop-color="#001433" stop-opacity="0.45"/>
    </radialGradient>
    <linearGradient id="body" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#1A1E24"/>
      <stop offset="0.45" stop-color="#363D47"/>
      <stop offset="1" stop-color="#15181D"/>
    </linearGradient>
    <linearGradient id="rim" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#4A525E"/>
      <stop offset="1" stop-color="#1B1F25"/>
    </linearGradient>
    <radialGradient id="glass" cx="40%" cy="35%" r="70%">
      <stop offset="0" stop-color="#7FD3FF"/>
      <stop offset="0.5" stop-color="#2A7BC4"/>
      <stop offset="1" stop-color="#0B2A52"/>
    </radialGradient>
    <clipPath id="globe"><circle cx="${C.x}" cy="${C.y}" r="${C.r}"/></clipPath>
    <filter id="drop" x="-20%" y="-20%" width="140%" height="140%">
      <feGaussianBlur stdDeviation="14"/>
    </filter>
  </defs>

  <!-- Earth -->
  <circle cx="${C.x}" cy="${C.y}" r="${C.r}" fill="url(#ocean)"/>
  <g clip-path="url(#globe)">
    <path d="${grat}" fill="none" stroke="#FFFFFF" stroke-opacity="0.16" stroke-width="3"/>
    <path d="${landPath}" fill="#8DD08A" stroke="#4E9A57" stroke-width="3" stroke-linejoin="round"/>
    <circle cx="${C.x}" cy="${C.y}" r="${C.r}" fill="url(#shade)"/>
  </g>
  <circle cx="${C.x}" cy="${C.y}" r="${C.r - 4}" fill="none" stroke="#BFE6FF" stroke-opacity="0.55" stroke-width="8"/>

  <!-- Binoculars' shadow on the globe -->
  <g clip-path="url(#globe)">
    <ellipse cx="530" cy="720" rx="360" ry="150" fill="#001428" opacity="0.45" filter="url(#drop)"/>
  </g>

  <!-- Binoculars -->
  ${barrel(338)}
  ${barrel(686)}
  <rect x="452" y="602" width="120" height="96" rx="20" fill="#252A31"/>
  <rect x="478" y="560" width="68" height="196" rx="30" fill="url(#body)"/>
  <rect x="482" y="586" width="60" height="18" rx="6" fill="#4A525E"/>
  <rect x="482" y="614" width="60" height="18" rx="6" fill="#4A525E"/>
  ${lens(338, 812)}
  ${lens(686, 812)}
</svg>
`;
writeFileSync(out, svg);
console.log("wrote", out, svg.length, "bytes");
