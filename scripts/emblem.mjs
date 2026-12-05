export const EMBLEM_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  <defs>
    <linearGradient id="edge" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#9ff4ff"/>
      <stop offset="0.5" stop-color="#4fd8ff"/>
      <stop offset="1" stop-color="#9b7bff"/>
    </linearGradient>
    <radialGradient id="plate" cx="50%" cy="32%" r="78%">
      <stop offset="0" stop-color="#0e1e34"/>
      <stop offset="0.65" stop-color="#070d18"/>
      <stop offset="1" stop-color="#03060b"/>
    </radialGradient>
    <radialGradient id="core" cx="50%" cy="50%" r="50%">
      <stop offset="0" stop-color="#2f7dff" stop-opacity="0.55"/>
      <stop offset="0.6" stop-color="#2f7dff" stop-opacity="0.12"/>
      <stop offset="1" stop-color="#2f7dff" stop-opacity="0"/>
    </radialGradient>
  </defs>

  <rect x="8" y="8" width="496" height="496" rx="108" fill="url(#plate)"/>
  <rect x="9" y="9" width="494" height="494" rx="107" fill="none" stroke="#2b5c86" stroke-opacity="0.55" stroke-width="2"/>
  <circle cx="256" cy="256" r="186" fill="none" stroke="#2f7dff" stroke-opacity="0.18" stroke-width="2"/>
  <circle cx="256" cy="256" r="164" fill="none" stroke="#4fd8ff" stroke-opacity="0.3" stroke-width="3" stroke-dasharray="4 18"/>
  <circle cx="256" cy="256" r="132" fill="url(#core)"/>

  <g stroke="url(#edge)" stroke-width="14" stroke-linecap="round" fill="none">
    <path d="M176 150h160"/>
    <path d="M176 362h160"/>
    <path d="M190 150c0 54 66 72 66 106s-66 52-66 106"/>
    <path d="M322 150c0 54-66 72-66 106s66 52 66 106"/>
  </g>

  <g stroke="#9ff4ff" stroke-opacity="0.6" stroke-width="6" stroke-linecap="round">
    <path d="M256 40v18"/>
    <path d="M256 454v18"/>
    <path d="M40 256h18"/>
    <path d="M454 256h18"/>
  </g>
</svg>`;
