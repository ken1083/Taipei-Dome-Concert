import * as THREE from "three";

function canvasTexture(draw, width = 512, height = 512, repeatX = 1, repeatY = 1) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  draw(context, width, height);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(repeatX, repeatY);
  texture.anisotropy = 8;
  return texture;
}

function concreteTexture() {
  return canvasTexture((ctx, w, h) => {
    ctx.fillStyle = "#8b8983";
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 16000; i += 1) {
      const shade = 90 + Math.random() * 90;
      ctx.fillStyle = "rgba(" + shade + "," + shade + "," + shade + ",0.12)";
      ctx.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 2, 1 + Math.random() * 2);
    }
    for (let y = 0; y < h; y += 96) {
      ctx.fillStyle = "rgba(35,36,34,.25)";
      ctx.fillRect(0, y, w, 2);
    }
    for (let x = 0; x < w; x += 128) {
      ctx.fillStyle = "rgba(40,41,39,.14)";
      ctx.fillRect(x, 0, 1, h);
    }
  }, 512, 512, 8, 3);
}

function acousticTexture() {
  return canvasTexture((ctx, w, h) => {
    ctx.fillStyle = "#766f62";
    ctx.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 12) {
      const light = 105 + Math.random() * 28;
      ctx.fillStyle = "rgb(" + light + "," + (light - 5) + "," + (light - 15) + ")";
      ctx.fillRect(x, 0, 8, h);
      ctx.fillStyle = "rgba(25,23,20,.35)";
      ctx.fillRect(x + 8, 0, 4, h);
    }
    for (let y = 0; y < h; y += 96) {
      ctx.fillStyle = "rgba(20,20,18,.27)";
      ctx.fillRect(0, y, w, 3);
    }
  }, 512, 512, 5, 3);
}

export const materials = {
  concrete: new THREE.MeshStandardMaterial({ map: concreteTexture(), color: "#b4b0a6", roughness: 0.94 }),
  acoustic: new THREE.MeshStandardMaterial({ map: acousticTexture(), color: "#e2d7c4", roughness: 0.86, metalness: 0.02 }),
  steel: new THREE.MeshStandardMaterial({ color: "#b4bbbd", roughness: 0.48, metalness: 0.34, emissive: "#111719", emissiveIntensity: 0.22 }),
  darkSteel: new THREE.MeshStandardMaterial({ color: "#292e33", roughness: 0.58, metalness: 0.64 }),
  seat: new THREE.MeshStandardMaterial({ color: "#e4e1d9", roughness: 0.64, metalness: 0.03 }),
  seatFrame: new THREE.MeshStandardMaterial({ color: "#4e5355", roughness: 0.56, metalness: 0.62 }),
  deck: new THREE.MeshStandardMaterial({ color: "#282a29", roughness: 0.86 }),
  field: new THREE.MeshStandardMaterial({ color: "#161a1d", roughness: 0.92 }),
  black: new THREE.MeshStandardMaterial({ color: "#111416", roughness: 0.76, metalness: 0.16 }),
  gold: new THREE.MeshStandardMaterial({ color: "#d2ad68", roughness: 0.4, metalness: 0.55, emissive: "#301b08", emissiveIntensity: 0.22 }),
  glass: new THREE.MeshPhysicalMaterial({ color: "#a7b7ba", roughness: 0.18, metalness: 0.25, transparent: true, opacity: 0.34, side: THREE.DoubleSide }),
  screen: new THREE.MeshBasicMaterial({ color: "#ffffff", toneMapped: false })
};

export function makeCanvasTexture(draw, width, height) {
  return canvasTexture(draw, width, height, 1, 1);
}

export function makeScreenTexture(title, subtitle, accent = "#e9b968") {
  return makeCanvasTexture((ctx, w, h) => {
    const gradient = ctx.createLinearGradient(0, 0, w, h);
    gradient.addColorStop(0, "#07131d");
    gradient.addColorStop(.48, "#152a3b");
    gradient.addColorStop(1, "#101116");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = "rgba(236,190,107,.24)";
    ctx.lineWidth = 2;
    for (let x = 0; x < w; x += 36) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x + 100, h);
      ctx.stroke();
    }
    const glow = ctx.createRadialGradient(w * .5, h * .52, 10, w * .5, h * .52, w * .58);
    glow.addColorStop(0, "rgba(67,157,185,.28)");
    glow.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = accent;
    ctx.font = "700 " + Math.floor(h * .21) + "px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.shadowColor = accent;
    ctx.shadowBlur = 24;
    ctx.fillText(title, w / 2, h * .47);
    ctx.shadowBlur = 0;
    ctx.fillStyle = "rgba(246,244,235,.86)";
    ctx.font = "500 " + Math.floor(h * .065) + "px sans-serif";
    ctx.letterSpacing = "8px";
    ctx.fillText(subtitle, w / 2, h * .78);
  }, 1024, 512);
}
