import * as THREE from 'three';

function makeCanvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function seededRand(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

export interface ProceduralTextureSet {
  terrainAlbedo: THREE.CanvasTexture;
  terrainBump: THREE.CanvasTexture;
  kaptonAlbedo: THREE.CanvasTexture;
  kaptonBump: THREE.CanvasTexture;
  roverHullAlbedo: THREE.CanvasTexture;
  roverHullBump: THREE.CanvasTexture;
  roverCarbonAlbedo: THREE.CanvasTexture;
  roverCarbonBump: THREE.CanvasTexture;
  wheelTreadBump: THREE.CanvasTexture;
  solarPanelAlbedo: THREE.CanvasTexture;
  landingPadAlbedo: THREE.CanvasTexture;
  contactShadowAlpha: THREE.CanvasTexture;
  dispose: () => void;
}

export function createProceduralTextures(
  maxAnisotropy: number,
  terrainTintHex: string,
): ProceduralTextureSet {
  const aniso = Math.min(8, Math.max(1, maxAnisotropy));

  // 1. Martian Regolith Wind-Rippled Sand & Basalt Pebble Albedo + Bump
  const [tCanvas, tCtx] = makeCanvas(512, 512);
  const [tbCanvas, tbCtx] = makeCanvas(512, 512);
  const rand = seededRand(4219);

  tCtx.fillStyle = terrainTintHex;
  tCtx.fillRect(0, 0, 512, 512);
  tbCtx.fillStyle = '#808080';
  tbCtx.fillRect(0, 0, 512, 512);

  // Wind-carved aeolian sand ripples
  for (let y = 0; y < 512; y += 6) {
    const wave = Math.sin((y / 512) * Math.PI * 16) * 0.5 + 0.5;
    tCtx.fillStyle =
      wave > 0.5
        ? `rgba(235, 168, 120, ${0.03 + wave * 0.05})`
        : `rgba(42, 18, 10, ${0.04 + (1 - wave) * 0.06})`;
    tCtx.fillRect(0, y, 512, 4);

    const bv = Math.round(112 + wave * 34);
    tbCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
    tbCtx.fillRect(0, y, 512, 4);
  }

  // Fine mineral dust & dark basalt pebbles
  for (let i = 0; i < 9000; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const r = 0.7 + rand() * 2.2;
    const bright = rand() > 0.52;
    tCtx.fillStyle = bright
      ? `rgba(225, 152, 102, ${0.05 + rand() * 0.09})`
      : `rgba(48, 24, 16, ${0.08 + rand() * 0.14})`;
    tCtx.fillRect(x, y, r, r);

    const bv = bright ? 168 : 88;
    tbCtx.fillStyle = `rgba(${bv},${bv},${bv},0.42)`;
    tbCtx.fillRect(x, y, r * 1.2, r * 1.2);
  }

  const terrainAlbedo = new THREE.CanvasTexture(tCanvas);
  terrainAlbedo.colorSpace = THREE.SRGBColorSpace;
  terrainAlbedo.wrapS = THREE.RepeatWrapping;
  terrainAlbedo.wrapT = THREE.RepeatWrapping;
  terrainAlbedo.repeat.set(22, 22);
  terrainAlbedo.anisotropy = aniso;

  const terrainBump = new THREE.CanvasTexture(tbCanvas);
  terrainBump.wrapS = THREE.RepeatWrapping;
  terrainBump.wrapT = THREE.RepeatWrapping;
  terrainBump.repeat.set(22, 22);
  terrainBump.anisotropy = aniso;

  // 2. Crinkled Gold Kapton MLI Thermal Foil (Rover Warm-Box)
  const [kCanvas, kCtx] = makeCanvas(256, 256);
  const [kbCanvas, kbCtx] = makeCanvas(256, 256);
  kCtx.fillStyle = '#cf9c32';
  kCtx.fillRect(0, 0, 256, 256);
  kbCtx.fillStyle = '#808080';
  kbCtx.fillRect(0, 0, 256, 256);

  const kRand = seededRand(9012);
  for (let i = 0; i < 480; i++) {
    const x = kRand() * 256;
    const y = kRand() * 256;
    const s = 7 + kRand() * 21;
    const shade = kRand();
    kCtx.fillStyle =
      shade > 0.5
        ? `rgba(255, 232, 148, ${0.14 + shade * 0.16})`
        : `rgba(112, 68, 12, ${0.14 + (1 - shade) * 0.18})`;
    kCtx.beginPath();
    kCtx.moveTo(x, y);
    kCtx.lineTo(x + s, y + (kRand() - 0.5) * s);
    kCtx.lineTo(x + (kRand() - 0.5) * s, y + s);
    kCtx.closePath();
    kCtx.fill();

    const bv = Math.round(62 + shade * 135);
    kbCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
    kbCtx.beginPath();
    kbCtx.moveTo(x, y);
    kbCtx.lineTo(x + s, y + (kRand() - 0.5) * s);
    kbCtx.lineTo(x + (kRand() - 0.5) * s, y + s);
    kbCtx.closePath();
    kbCtx.fill();
  }

  // Subtle stitched seam tape lines across MLI blanket
  kCtx.strokeStyle = 'rgba(255, 235, 175, 0.35)';
  kCtx.lineWidth = 2;
  kbCtx.strokeStyle = '#d0d0d0';
  kbCtx.lineWidth = 2;
  for (let i = 64; i < 256; i += 64) {
    kCtx.beginPath();
    kCtx.moveTo(0, i);
    kCtx.lineTo(256, i);
    kCtx.stroke();
    kbCtx.beginPath();
    kbCtx.moveTo(0, i);
    kbCtx.lineTo(256, i);
    kbCtx.stroke();
  }

  const kaptonAlbedo = new THREE.CanvasTexture(kCanvas);
  kaptonAlbedo.colorSpace = THREE.SRGBColorSpace;
  kaptonAlbedo.wrapS = THREE.RepeatWrapping;
  kaptonAlbedo.wrapT = THREE.RepeatWrapping;
  kaptonAlbedo.anisotropy = aniso;

  const kaptonBump = new THREE.CanvasTexture(kbCanvas);
  kaptonBump.wrapS = THREE.RepeatWrapping;
  kaptonBump.wrapT = THREE.RepeatWrapping;
  kaptonBump.anisotropy = aniso;

  // 2B. Brushed Aerospace Ceramic-White Hull Paneling (Seams, Rivets, Dust Weathering & Stencils)
  const [hCanvas, hCtx] = makeCanvas(512, 512);
  const [hbCanvas, hbCtx] = makeCanvas(512, 512);
  hCtx.fillStyle = '#dde3ea';
  hCtx.fillRect(0, 0, 512, 512);
  hbCtx.fillStyle = '#8a8a8a';
  hbCtx.fillRect(0, 0, 512, 512);

  // Fine brushed directional sheen variation
  const hRand = seededRand(71203);
  for (let y = 0; y < 512; y += 2) {
    const a = 0.015 + hRand() * 0.03;
    hCtx.fillStyle = hRand() > 0.5 ? `rgba(255,255,255,${a})` : `rgba(80,95,115,${a})`;
    hCtx.fillRect(0, y, 512, 1.5);
  }

  // Subtle Martian dust accumulation near panel edges
  const dustGrad = hCtx.createLinearGradient(0, 0, 0, 512);
  dustGrad.addColorStop(0, 'rgba(154, 88, 56, 0.14)');
  dustGrad.addColorStop(0.18, 'rgba(154, 88, 56, 0.02)');
  dustGrad.addColorStop(0.82, 'rgba(154, 88, 56, 0.02)');
  dustGrad.addColorStop(1, 'rgba(154, 88, 56, 0.18)');
  hCtx.fillStyle = dustGrad;
  hCtx.fillRect(0, 0, 512, 512);

  // Panel seam lines & aerospace grid
  const drawSeam = (x1: number, y1: number, x2: number, y2: number) => {
    hCtx.strokeStyle = 'rgba(38, 48, 62, 0.55)';
    hCtx.lineWidth = 2.5;
    hCtx.beginPath();
    hCtx.moveTo(x1, y1);
    hCtx.lineTo(x2, y2);
    hCtx.stroke();
    hCtx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
    hCtx.lineWidth = 1;
    hCtx.beginPath();
    hCtx.moveTo(x1 + 2, y1 + 2);
    hCtx.lineTo(x2 + 2, y2 + 2);
    hCtx.stroke();

    hbCtx.strokeStyle = '#383838';
    hbCtx.lineWidth = 3;
    hbCtx.beginPath();
    hbCtx.moveTo(x1, y1);
    hbCtx.lineTo(x2, y2);
    hbCtx.stroke();
  };
  drawSeam(0, 128, 512, 128);
  drawSeam(0, 384, 512, 384);
  drawSeam(160, 0, 160, 512);
  drawSeam(352, 0, 352, 512);

  // Rivets along seams
  for (let i = 20; i < 512; i += 32) {
    for (const ry of [120, 136, 376, 392]) {
      hCtx.fillStyle = '#64748b';
      hCtx.beginPath();
      hCtx.arc(i, ry, 2.2, 0, Math.PI * 2);
      hCtx.fill();
      hbCtx.fillStyle = '#d4d4d4';
      hbCtx.beginPath();
      hbCtx.arc(i, ry, 2.4, 0, Math.PI * 2);
      hbCtx.fill();
    }
  }

  // Diagonal aerospace orange/slate hazard stripe bands at front & rear corners
  hCtx.save();
  hCtx.beginPath();
  hCtx.rect(18, 22, 124, 24);
  hCtx.clip();
  hCtx.fillStyle = '#1e293b';
  hCtx.fillRect(18, 22, 124, 24);
  hCtx.fillStyle = '#ea6a1f';
  for (let x = 0; x < 160; x += 22) {
    hCtx.beginPath();
    hCtx.moveTo(x, 46);
    hCtx.lineTo(x + 11, 46);
    hCtx.lineTo(x + 25, 22);
    hCtx.lineTo(x + 14, 22);
    hCtx.closePath();
    hCtx.fill();
  }
  hCtx.restore();

  // Crisp Aerospace Stencil Markings
  hCtx.fillStyle = '#0f172a';
  hCtx.font = 'bold 28px sans-serif';
  hCtx.textAlign = 'center';
  hCtx.fillText('SYNAPSE', 256, 232);
  hCtx.fillStyle = '#ea6a1f';
  hCtx.fillRect(188, 242, 136, 4);
  hCtx.fillStyle = '#334155';
  hCtx.font = 'bold 13px monospace';
  hCtx.fillText('SYNAPSE // FAFB-783', 256, 266);
  hCtx.fillStyle = '#475569';
  hCtx.font = 'bold 11px monospace';
  hCtx.fillText('AUTONOMOUS LAB  01', 256, 286);

  // Subtle thermal louver markings on outer side bays
  for (let i = 0; i < 6; i++) {
    hCtx.fillStyle = '#334155';
    hCtx.fillRect(380, 170 + i * 24, 100, 9);
    hbCtx.fillStyle = '#444444';
    hbCtx.fillRect(380, 170 + i * 24, 100, 9);
  }

  // Fine mineral speckling
  for (let i = 0; i < 600; i++) {
    const x = hRand() * 512;
    const y = hRand() * 512;
    hCtx.fillStyle = `rgba(128, 66, 40, ${0.04 + hRand() * 0.08})`;
    hCtx.fillRect(x, y, 1.5 + hRand() * 2, 1.5 + hRand() * 2);
  }

  const roverHullAlbedo = new THREE.CanvasTexture(hCanvas);
  roverHullAlbedo.colorSpace = THREE.SRGBColorSpace;
  roverHullAlbedo.anisotropy = aniso;

  const roverHullBump = new THREE.CanvasTexture(hbCanvas);
  roverHullBump.anisotropy = aniso;

  // 2C. Tight Diagonal Carbon-Fiber Weave Albedo + Bump
  const [cfCanvas, cfCtx] = makeCanvas(128, 128);
  const [cfbCanvas, cfbCtx] = makeCanvas(128, 128);
  cfCtx.fillStyle = '#171c26';
  cfCtx.fillRect(0, 0, 128, 128);
  cfbCtx.fillStyle = '#606060';
  cfbCtx.fillRect(0, 0, 128, 128);

  const step = 8;
  for (let y = 0; y < 128; y += step) {
    for (let x = 0; x < 128; x += step) {
      const diag = ((x / step) + (y / step)) % 2 === 0;
      cfCtx.fillStyle = diag ? '#252d3c' : '#131822';
      cfCtx.fillRect(x, y, step - 1, step - 1);
      cfCtx.fillStyle = diag ? 'rgba(148,163,184,0.12)' : 'rgba(0,0,0,0.16)';
      cfCtx.fillRect(x, y, step - 1, 2);

      cfbCtx.fillStyle = diag ? '#a8a8a8' : '#484848';
      cfbCtx.fillRect(x, y, step - 1, step - 1);
    }
  }
  const roverCarbonAlbedo = new THREE.CanvasTexture(cfCanvas);
  roverCarbonAlbedo.colorSpace = THREE.SRGBColorSpace;
  roverCarbonAlbedo.wrapS = THREE.RepeatWrapping;
  roverCarbonAlbedo.wrapT = THREE.RepeatWrapping;
  roverCarbonAlbedo.repeat.set(3, 3);
  roverCarbonAlbedo.anisotropy = aniso;

  const roverCarbonBump = new THREE.CanvasTexture(cfbCanvas);
  roverCarbonBump.wrapS = THREE.RepeatWrapping;
  roverCarbonBump.wrapT = THREE.RepeatWrapping;
  roverCarbonBump.repeat.set(3, 3);
  roverCarbonBump.anisotropy = aniso;

  // 2D. Machined Titanium Wheel Chevron Tread Bump Map
  const [wtCanvas, wtCtx] = makeCanvas(256, 128);
  wtCtx.fillStyle = '#6a6a6a';
  wtCtx.fillRect(0, 0, 256, 128);
  wtCtx.strokeStyle = '#ececec';
  wtCtx.lineWidth = 7;
  for (let x = -32; x < 288; x += 24) {
    wtCtx.beginPath();
    wtCtx.moveTo(x, 4);
    wtCtx.lineTo(x + 14, 64);
    wtCtx.lineTo(x, 124);
    wtCtx.stroke();
  }
  const wheelTreadBump = new THREE.CanvasTexture(wtCanvas);
  wheelTreadBump.wrapS = THREE.RepeatWrapping;
  wheelTreadBump.wrapT = THREE.RepeatWrapping;
  wheelTreadBump.anisotropy = aniso;

  // 3. Solar Photovoltaic Array Cell Grid
  const [sCanvas, sCtx] = makeCanvas(256, 256);
  sCtx.fillStyle = '#0f1c38';
  sCtx.fillRect(0, 0, 256, 256);
  const sGrad = sCtx.createLinearGradient(0, 0, 256, 256);
  sGrad.addColorStop(0, 'rgba(38, 88, 165, 0.25)');
  sGrad.addColorStop(0.5, 'rgba(14, 30, 62, 0.05)');
  sGrad.addColorStop(1, 'rgba(56, 128, 210, 0.28)');
  sCtx.fillStyle = sGrad;
  sCtx.fillRect(0, 0, 256, 256);

  sCtx.strokeStyle = 'rgba(176, 206, 238, 0.55)';
  sCtx.lineWidth = 2;
  for (let i = 0; i <= 256; i += 32) {
    sCtx.beginPath();
    sCtx.moveTo(i, 0);
    sCtx.lineTo(i, 256);
    sCtx.stroke();
    sCtx.beginPath();
    sCtx.moveTo(0, i);
    sCtx.lineTo(256, i);
    sCtx.stroke();
  }

  const solarPanelAlbedo = new THREE.CanvasTexture(sCanvas);
  solarPanelAlbedo.colorSpace = THREE.SRGBColorSpace;
  solarPanelAlbedo.anisotropy = aniso;

  // 4. Planetary Rover Landing Pad (PAD 01)
  const [pCanvas, pCtx] = makeCanvas(512, 512);
  pCtx.fillStyle = '#252a33';
  pCtx.fillRect(0, 0, 512, 512);

  pCtx.strokeStyle = '#f59e0b';
  pCtx.lineWidth = 14;
  pCtx.setLineDash([28, 18]);
  pCtx.beginPath();
  pCtx.arc(256, 256, 212, 0, Math.PI * 2);
  pCtx.stroke();

  pCtx.setLineDash([]);
  pCtx.strokeStyle = 'rgba(226, 232, 240, 0.55)';
  pCtx.lineWidth = 4;
  pCtx.beginPath();
  pCtx.arc(256, 256, 152, 0, Math.PI * 2);
  pCtx.stroke();

  pCtx.fillStyle = '#e2e8f0';
  pCtx.font = 'bold 46px sans-serif';
  pCtx.textAlign = 'center';
  pCtx.textBaseline = 'middle';
  pCtx.fillText('PAD 01', 256, 256);

  const landingPadAlbedo = new THREE.CanvasTexture(pCanvas);
  landingPadAlbedo.colorSpace = THREE.SRGBColorSpace;
  landingPadAlbedo.anisotropy = aniso;

  // 5. Soft Radial Contact Shadow Alpha Map
  const [cCanvas, cCtx] = makeCanvas(128, 128);
  const cGrad = cCtx.createRadialGradient(64, 64, 10, 64, 64, 62);
  cGrad.addColorStop(0, 'rgba(0, 0, 0, 0.85)');
  cGrad.addColorStop(0.55, 'rgba(0, 0, 0, 0.45)');
  cGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  cCtx.fillStyle = cGrad;
  cCtx.fillRect(0, 0, 128, 128);

  const contactShadowAlpha = new THREE.CanvasTexture(cCanvas);

  return {
    terrainAlbedo,
    terrainBump,
    kaptonAlbedo,
    kaptonBump,
    roverHullAlbedo,
    roverHullBump,
    roverCarbonAlbedo,
    roverCarbonBump,
    wheelTreadBump,
    solarPanelAlbedo,
    landingPadAlbedo,
    contactShadowAlpha,
    dispose: () => {
      terrainAlbedo.dispose();
      terrainBump.dispose();
      kaptonAlbedo.dispose();
      kaptonBump.dispose();
      roverHullAlbedo.dispose();
      roverHullBump.dispose();
      roverCarbonAlbedo.dispose();
      roverCarbonBump.dispose();
      wheelTreadBump.dispose();
      solarPanelAlbedo.dispose();
      landingPadAlbedo.dispose();
      contactShadowAlpha.dispose();
    },
  };
}
