import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// A shared fine-grained finish breaks up flat paint at low altitude.
function finishTexture() {
  const size = 128, pixels = new Uint8Array(size * size * 4);
  const random = seedFor(8, 2);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = 4 * (y * size + x);
    const mottling = 5 * Math.sin((x + 3*y) * 2*Math.PI/size)
      + 4 * Math.cos((2*x - y) * 2*Math.PI/size);
    const tone = Math.round(238 + mottling + (random()-.5)*15);
    pixels.set([tone,tone,tone,255], i);
  }
  const map = new THREE.DataTexture(pixels,size,size);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.generateMipmaps = true;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return map;
}

// Metres in local coordinates. Each complete building becomes one reusable mesh.
function building(kind) {
  const parts = [];
  const tint = new THREE.Color();
  function piece(geometry, x, y, z, color) {
    geometry.translate(x, y, z);
    const positions = geometry.getAttribute('position');
    const normals = geometry.getAttribute('normal'), uv = geometry.getAttribute('uv');
    const colors = new Float32Array(positions.count * 3);
    tint.set(color);
    for (let i = 0; i < positions.count; i++) {
      tint.toArray(colors, i * 3);
      const nx = Math.abs(normals.getX(i)), ny = Math.abs(normals.getY(i));
      const nz = Math.abs(normals.getZ(i));
      const u = nx > nz ? positions.getZ(i) : positions.getX(i);
      const v = ny > nx && ny > nz ? positions.getZ(i) : positions.getY(i);
      uv.setXY(i,u/4,v/4);
    }
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    parts.push(geometry.index ? geometry.toNonIndexed() : geometry);
    if (geometry.index) geometry.dispose();
  }
  function box(x, y, z, w, h, d, color, tilt = 0) {
    piece(new THREE.BoxGeometry(w, h, d).rotateZ(tilt), x, y, z, color);
  }
  function drum(x, y, radius, h, color, top = radius) {
    piece(new THREE.CylinderGeometry(top, radius, h, 24), x, y, 0, color);
  }
  if (kind === 'observatory') {
    drum(0, -1, 10.3, 6, 0x817d71);
    drum(0, 5, 10, 9, 0xc4bdb0);
    drum(0, 9.5, 10.2, 1, 0x4c585b);
    piece(new THREE.SphereGeometry(10, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), 0, 10, 0, 0xd5d7ce);
    // Shutter rail follows the dome meridian.
    const rail = new THREE.TorusGeometry(10.05, .22, 5, 32, Math.PI);
    piece(rail, 0, 10, 0, 0x697878);
    const shutter = new THREE.SphereGeometry(10.12, 4, 16, Math.PI*.42, Math.PI*.16, 0, Math.PI/2);
    piece(shutter, 0, 10, 0, 0xa4afb0);
    for (const y of [1.3,8.8]) drum(0,y,10.08,.28,0x8a9290);
    box(0,5.6,10.25,3.8,.3,2.1,0x657271);
    box(0, 2.7, 10, 3, 5.4, .8, 0x3e494b);
  } else if (kind === 'silo') {
    drum(0, -1, 6.2, 6, 0x878579);
    drum(0, 9, 6, 18, 0xb0b3a6);
    for (const y of [3, 8, 13, 18]) drum(0, y, 6.1, .32, 0x777e75);
    drum(0, 19.5, 6.3, 3, 0x656e63, .35);
    box(0, 9, 6, .7, 18, .35, 0x424b45);
    for (let y=1;y<18;y+=.85) box(0,y,6.22,.9,.08,.18,0x9caaa8);
  } else {
    const barn = kind === 'barn';
    const w = barn ? 22 : 11, d = barn ? 42 : 18, h = barn ? 8 : 5;
    box(0, -1.5, 0, w+.4, 5, d+.4, 0x8b8175);
    box(0, h/2+.8, 0, w, h, d, barn ? 0x875046 : 0xcebea1);
    const angle = .49, half = w/2+.7, rise = half*Math.tan(angle);
    // Triangular gable ends close the space under the overhanging roof panels.
    const end = new THREE.Shape();
    end.moveTo(-w/2,0); end.lineTo(w/2,0); end.lineTo(0,w/2*Math.tan(angle)); end.closePath();
    const gable = new THREE.ExtrudeGeometry(end,{depth:d,bevelEnabled:false});
    piece(gable,0,h+.8,-d/2,barn ? 0x875046 : 0xcebea1);
    for (const side of [-1,1]) {
      box(side*half/2,h+.8+rise/2-.28,0,half/Math.cos(angle)+.1,.45,d+1.6,barn?0x596265:0x555b5c,-side*angle);
      for (const z of [-.3*d,0,.3*d]) {
        box(side*(w/2+.04),h*.6+.8,z,.18,h*.35+.28,d*.11+.32,0x786c5b);
        box(side*(w/2+.15),h*.6+.8,z,.09,h*.35,d*.11,0x424e52);
        box(side*(w/2+.21),h*.6+.8,z,.07,h*.35,.11,0x9b8e79);
      }
      for (let z=-d/2+1;z<d/2;z+=3.2)
        box(side*half/2,h+.8+rise/2+.01,z,half/Math.cos(angle),.14,.12,0x707778,-side*angle);
    }
    box(0,h*.42+.8,d/2+.09,w*(barn?.54:.19),h*.84,.2,0x4d4b43);
    if (!barn) box(w*.24,h+2.3,-d*.22,1.15,3.4,1.5,0x907165);
  }
  const merged = mergeGeometries(parts);
  parts.forEach(part => part.dispose());
  return merged;
}

const radius = { house: 11.5, barn: 25, silo: 6.5, observatory: 10.5 };
const CELL = 2400;
function seedFor(x, z) {
  let state = (Math.imul(x+11, 73856093) ^ Math.imul(z+11, 19349663)) >>> 0;
  return () => ((state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296);
}

// Choose the gentlest candidate near each site. Check the perimeter for water
// and height variation, then sink the foundation into the lowest corner.
function footing(terrain, x, z, r) {
  if (terrain.riverEdge && terrain.riverEdge(x,z) <= r+3) return null;
  let high = terrain.getHeight(x,z), low = high;
  for (let i = 0; i < 8; i++) {
    const angle = i * Math.PI / 4;
    const h = terrain.getHeight(x+r*Math.cos(angle), z+r*Math.sin(angle));
    high = Math.max(high,h); low = Math.min(low,h);
  }
  return high-low <= 4 ? high : null;
}

export function buildLandscapeStructures(scene, terrain) {
  const placements = { house: [], barn: [], silo: [], observatory: [] };
  const cells = new Map();
  function place(kind,x,z,heading) {
    const r = radius[kind], y = footing(terrain,x,z,r);
    if (y === null) return;
    const item = {x,y,z,r,heading};
    placements[kind].push(item);
    const cell = Math.floor(x/CELL)+','+Math.floor(z/CELL);
    if (!cells.has(cell)) cells.set(cell,[]);
    cells.get(cell).push(item);
  }
  // Fixed world coordinates give every player the same settlements on a map.
  for (let gz = -6; gz <= 6; gz++) for (let gx = -6; gx <= 6; gx++) {
    const random = seedFor(gx,gz);
    let x, z, best = Infinity;
    for (let i=0; i<12; i++) {
      const px=(gx+(random()-.5)*.74)*CELL, pz=(gz+(random()-.5)*.74)*CELL;
      if (terrain.riverEdge && terrain.riverEdge(px,pz)<55) continue;
      const slope=terrain.getSlope(px,pz);
      if (slope<best) { x=px; z=pz; best=slope; }
    }
    if (!Number.isFinite(best)) continue;
    const heading=random()*Math.PI, type=random();
    function at(kind,dx,dz) {
      place(kind,x+dx*Math.cos(heading)+dz*Math.sin(heading),
        z+dz*Math.cos(heading)-dx*Math.sin(heading),heading);
    }
    if (type < .22) {
      at('observatory',0,0); at('house',30,0);
    } else if (type < .55) {
      at('barn',0,0); at('silo',24,10); at('silo',24,-8); at('house',-32,20);
    } else {
      for (let i=0; i<8; i++) at('house',(i%2 ? 22 : -22)+random()*4,(Math.floor(i/2)-1.5)*29);
    }
  }
  const material=new THREE.MeshStandardMaterial({vertexColors:true, roughness:.87, map:finishTexture()});
  const transform=new THREE.Object3D();
  const group=new THREE.Group(); group.name='Landscape structures';
  for (const [kind,items] of Object.entries(placements)) {
    if (!items.length) continue;
    const mesh=new THREE.InstancedMesh(building(kind),material,items.length);
    mesh.name=kind;
    items.forEach(({x,y,z,heading},i)=>{
      transform.position.set(x,y,z); transform.rotation.y=heading; transform.updateMatrix();
      mesh.setMatrixAt(i,transform.matrix);
    });
    mesh.computeBoundingSphere(); group.add(mesh);
  }
  scene.add(group);
  // Trees query only their own cell, with a margin at cell boundaries.
  return (x,z) => {
    for (let cz=Math.floor((z-29)/CELL); cz<=Math.floor((z+29)/CELL); cz++)
      for (let cx=Math.floor((x-29)/CELL); cx<=Math.floor((x+29)/CELL); cx++)
        if (cells.get(cx+','+cz)?.some(p=>(p.x-x)**2+(p.z-z)**2<(p.r+4)**2)) return true;
    return false;
  };
}
