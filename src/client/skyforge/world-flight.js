import * as THREE from 'three';
import { flightScale } from './world-coordinates.js';
import { AirportRunway } from './airport-runway.js';
// The national scenery grid is georeferenced. Each flight uses its departure
// as the local origin to keep the aircraft and camera near zero at spawn.
const WEST = -1, EAST = 16, SOUTH = 3, NORTH = 15;
const NX = 1025, NZ = 769, RAD = Math.PI / 180;
const assets = new URL('../assets/world-flight/', import.meta.url);
const rootURL = 'https://tile.googleapis.com/v1/3dtiles/root.json';

async function grid(file, count) {
  const response = await fetch(new URL(file, assets));
  if (!response.ok) throw new Error('Could not load the World Flight elevation grid.');
  const data = new Int16Array(await response.arrayBuffer());
  if (data.length !== count) throw new Error('World Flight elevation grid is incomplete.');
  return data;
}

export class WorldTerrain {
  constructor(renderer, scene, {from, to, key, start = 'runway'}) {
    this.renderer = renderer;
    this.scene = scene;
    this.key = key;
    this.from = from;
    this.to = to;
    this.start = start;
    const { mx, mz } = flightScale(from.lat);
    this.mx = mx;
    this.mz = mz;
    this.width = (EAST - WEST) * this.mx;
    this.depth = (NORTH - SOUTH) * this.mz;
    this.left = (WEST - from.lon) * this.mx;
    this.top = (from.lat - NORTH) * this.mz;
    this.nextReadout = 0;
    this.frame = new THREE.Matrix4();
    this.yUp = new THREE.Matrix4().makeRotationX(Math.PI/2);
    this.hud = document.getElementById('world-location');
    this.credits = document.getElementById('world-credits');
  }

  async generate() {
    const [heights, data] = await Promise.all([grid('nigeria-dem.bin', NX*NZ),
      fetch(new URL('runways.json',assets)).then(r => {
        if (!r.ok) throw new Error('Could not load the airport runways.');
        return r.json();
      })]);
    this.heights = heights;
    const east = (this.to.lon-this.from.lon)*this.mx, north = (this.to.lat-this.from.lat)*this.mz;
    this.departure = new AirportRunway(this,this.from,data[this.from.id],east,north);
    this.destination = new AirportRunway(this,this.to,data[this.to.id],east,north);
    this.hud.hidden = this.credits.hidden = false;
    if (!this.key) return this.loadSatellite();

    const [{ TilesRenderer, GoogleCloudAuthPlugin, DRACOLoader }, { GLTFLoader }, geoid] = await Promise.all([
      import('../assets/vendor/world-tiles/renderer.js'),
      import('three/addons/loaders/GLTFLoader.js'),
      grid('egm96-1deg.bin', 181*360),
    ]);
    this.geoid = geoid;
    const tiles = new TilesRenderer(rootURL);
    this.tiles = tiles;
    const auth = new GoogleCloudAuthPlugin({ apiToken: this.key, autoRefreshToken: true });
    tiles.registerPlugin(auth);
    // Version 0.4.11 needs the root set explicitly to renew an expired session.
    auth.auth.authURL = rootURL;
    const draco = new DRACOLoader().setDecoderPath(new URL('../assets/vendor/world-tiles/',import.meta.url).href);
    draco.setDecoderConfig({ type:'wasm' });
    tiles.manager.addHandler(/\.gltf$|\.glb$/, new GLTFLoader(tiles.manager).setDRACOLoader(draco));
    tiles.downloadQueue.maxJobs = 6;
    tiles.parseQueue.maxJobs = 2;
    tiles.errorTarget = 12;
    tiles.group.matrixAutoUpdate = false;
    this.scene.add(tiles.group);
    this.credits.textContent = 'Google Maps · Connecting to terrain…';
    tiles.addEventListener('tile-visibility-change', () => { this.creditDirty = true; });
    tiles.addEventListener('load-error', ({tile}) => {
      if (!tile) this.rootFailed = true;
      if (!tile || !tiles.visibleTiles.size) this.showStreamError();
    });
    this.creditDirty = true;
  }

  async waitForScenery(camera,position) {
    if (!this.tiles) return;
    const deadline=performance.now()+45000;
    while (!this.tiles.visibleTiles.size) {
      if (this.rootFailed || performance.now()>deadline) {
        this.showStreamError();
        throw new Error('Google terrain did not load. Check your Map Tiles API key and billing, or choose the satellite route.');
      }
      this.update(camera.position,camera,position);
      await new Promise(resolve=>setTimeout(resolve,40));
    }
  }

  showStreamError() {
    const notice = document.getElementById('world-stream-error');
    notice.hidden = false;
    notice.querySelector('a').href = '?play&map=world&mode=free';
  }

  async loadSatellite() {
    const loader = new THREE.TextureLoader();
    const files = ['nigeria-region.webp', ...[this.from, this.to].map(a => 'airport-imagery/' + a.id + '.webp')];
    const textures = await Promise.all(files.map(file => loader.loadAsync(new URL(file, assets).href)));
    for (const texture of textures) {
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    }
    this.material = new THREE.MeshBasicMaterial({map: textures[0], color: new THREE.Color(1.65,1.65,1.65)});
    this.material.onBeforeCompile = shader => {
      const declarations = [], blends = [];
      for (const [index, airport] of [this.from, this.to].entries()) {
        const uv = new THREE.Vector4((airport.lon - .105 - WEST) / (EAST - WEST),
          (airport.lat - .105 - SOUTH) / (NORTH - SOUTH), (EAST - WEST) / .21, (NORTH - SOUTH) / .21);
        shader.uniforms['area' + index] = {value: uv};
        shader.uniforms['photo' + index] = {value: textures[index+1]};
        declarations.push(`uniform vec4 area${index}; uniform sampler2D photo${index};`);
        blends.push(`{
          vec2 uv = (vMapUv - area${index}.xy) * area${index}.zw;
          float edge = max(abs(uv.x - .5), abs(uv.y - .5));
          vec4 detail = texture2D(photo${index}, uv);
          sampled = mix(sampled, detail, 1.0 - smoothstep(.45, .5, edge));
        }`);
      }
      shader.fragmentShader = declarations.join('\n') + '\n' + shader.fragmentShader.replace(
        '#include <map_fragment>', 'vec4 sampled = texture2D(map, vMapUv);\n' + blends.join('\n') + '\ndiffuseColor *= sampled;');
    };
    this.ground = new THREE.Group();
    this.ground.name = 'World Flight satellite terrain';
    this.scene.add(this.ground);
    this.updatePatches(0, 0);
    this.credits.textContent = 'Imagery: NASA GIBS / Landsat WELD · Terrain: Mapzen / SRTM';
  }

  updatePatches(xPos, zPos) {
    // Keep a two-patch margin around the aircraft, beyond the visible haze.
    // Adjacent meshes sample the same elevation and UVs at their shared edge.
    const {left, top, width, depth} = this;
    const cells = 64;
    const cols = (NX - 1) / cells, rows = (NZ - 1) / cells;
    const cx = Math.floor((xPos-left)/width*cols), cz = Math.floor((zPos-top)/depth*rows);
    if (cx === this.patchX && cz === this.patchZ) return;
    this.patchX = cx;
    this.patchZ = cz;
    for (const mesh of [...this.ground.children]) {
      if (Math.abs(mesh.userData.col-cx) <= 2 && Math.abs(mesh.userData.row-cz) <= 2) continue;
      this.ground.remove(mesh);
      mesh.geometry.dispose();
    }
    for (let row = Math.max(0, cz-2); row <= Math.min(rows-1, cz+2); row++) {
      for (let col = Math.max(0, cx-2); col <= Math.min(cols-1, cx+2); col++) {
        const name = col + ',' + row;
        if (this.ground.getObjectByName(name)) continue;
        const geometry = new THREE.PlaneGeometry(1, 1, cells, cells);
        const { position, uv } = geometry.attributes;
        for (let i = 0; i < position.count; i++) {
          const x = col*cells + i % (cells + 1);
          const z = row*cells + Math.floor(i / (cells + 1));
          const u = x / (NX - 1), v = z / (NZ - 1);
          position.setXYZ(i, left + u * width, this.heights[z * NX + x], top + v * depth);
          uv.setXY(i, u, 1 - v);
        }
        geometry.deleteAttribute('normal'); // The satellite image contains its own lighting.
        geometry.computeBoundingSphere();
        const mesh = new THREE.Mesh(geometry, this.material);
        mesh.userData = {row, col};
        mesh.name = name;
        this.ground.add(mesh);
      }
    }
  }

  contains(x,z) {
    const {left, top, width, depth} = this;
    return x >= left && x <= left+width && z >= top && z <= top+depth;
  }

  getHeight(x,z) {
    const strip = this.departure && this.destination && this.runwayAt(x,z);
    return strip ? strip.height(x,z) : this.bareHeight(x,z);
  }

  bareHeight(x,z) {
    // Match PlaneGeometry's NW/SW/NE and NE/SW/SE triangles.
    const {left, top, width, depth} = this;
    const gx = THREE.MathUtils.clamp((x-left)/width*(NX-1),0,NX-1);
    const gz = THREE.MathUtils.clamp((z-top)/depth*(NZ-1),0,NZ-1);
    const ix=Math.min(NX-2,Math.floor(gx)), iz=Math.min(NZ-2,Math.floor(gz));
    const u=gx-ix, v=gz-iz, i=iz*NX+ix, h=this.heights;
    return u+v<=1 ? h[i]*(1-u-v)+h[i+1]*u+h[i+NX]*v
      : h[i+NX+1]*(u+v-1)+h[i+NX]*(1-u)+h[i+1]*(1-v);
  }

  spawn(flight) {
    this.arrived = false;
    this.nextReadout = 0;
    this.flight = flight;
    flight.startAt(this,this.start);
  }

  runwayAt(x,z) {
    if (this.departure.contains(x,z)) return this.departure;
    if (this.destination.contains(x,z)) return this.destination;
    return null;
  }

  update(cameraPosition,camera,position) {
    const {from, to, mx, mz, left, top, width, depth} = this;
    const lon = from.lon + position.x / mx, lat = from.lat - position.z / mz;
    if (this.ground) this.updatePatches(position.x, position.z);
    const tiles=this.tiles;
    if (tiles) {
      // Flight altitude is measured above mean sea level. Google's globe uses
      // ellipsoid height. Interpolate the independent EGM96 geoid offset.
      const x=lon+180, y=90-lat, i=Math.floor(y)*360+Math.floor(x);
      const u=x%1,v=y%1, g=this.geoid;
      const height=((g[i]*(1-u)+g[i+1]*u)*(1-v)+(g[i+360]*(1-u)+g[i+361]*u)*v)*.1;
      tiles.ellipsoid.getEastNorthUpFrame(lat*RAD,lon*RAD,height,this.frame);
      this.frame.multiply(this.yUp).invert();
      tiles.group.matrix.makeTranslation(position.x,0,position.z).multiply(this.frame);
      tiles.group.updateMatrixWorld(true);
      tiles.setCamera(camera);
      tiles.setResolutionFromRenderer(camera,this.renderer);
      tiles.update();
      if (this.creditDirty && tiles.visibleTiles.size) {
        const credits = tiles.getAttributions().map(entry=>entry.value).filter(Boolean);
        this.credits.textContent = ['Google Maps',...credits].join(' · ');
        document.getElementById('world-stream-error').hidden=true;
        this.creditDirty=false;
      }
    }
    const now=performance.now();
    if (now<this.nextReadout) return;
    this.nextReadout=now+250;
    const east = (to.lon - lon) * mx, north = (to.lat - lat) * mz;
    const km = Math.hypot(east, north) / 1000;
    this.destination.updatePathLights(position);
    const bearing = (Math.round(Math.atan2(east,north)/RAD)+360)%360;
    let nav = to.city + ' (' + to.code + ')';
    nav += this.arrived ? ' · Landing complete' : ' · ' + km.toFixed(1) + ' km · ' + String(bearing).padStart(3,'0') + '°';
    const edgeDistance = Math.min(position.x-left, left+width-position.x,
      position.z-top, top+depth-position.z);
    if (edgeDistance < 4000) nav += ' · Route edge in '+(Math.max(0,edgeDistance)/1000).toFixed(1)+' km';
    this.hud.textContent=nav+'  |  '+lat.toFixed(3)+'°N '+Math.abs(lon).toFixed(3)+'°'+(lon<0?'W':'E');
    const f = this.flight;
    const strip = f.onStrip || this.destination;
    const phase = f.crashed ? 'Aircraft lost' : this.arrived && f.onStrip === this.destination ? 'Parked' :
      f.onStrip ? (f.departureRoll ? (f.speed >= (f.flaps ? 78 : 97) ? 'Rotate · pull back' :
        'Takeoff · add power') : 'Rollout · hold wheel brakes') :
      f.finalAssist ? 'Assisted final' : km < 12 ? 'Approach' : 'En route';
    const gear = f.gearExtension <= .01 ? 'UP' : f.gearExtension >= .99 ? 'DOWN' : 'TRANSIT';
    this.hud.textContent += '\n' + phase + ' · RWY ' + strip.number + (strip.layout === 'published' ? '' : ' ('+strip.layout+')') +
      ' · ' + Math.round(f.speed*1.944) + ' kt · Gear ' + gear + ' · Flaps ' + ['UP','TO','LAND'][f.flaps] +
      ' · Lights ' + (f.lights ? 'ON' : 'OFF');
    if (f.onStrip && f.airbrake > .1) this.hud.textContent += ' · BRAKING';
    if (!f.onStrip && !f.crashed && km < 14) {
      const s = this.destination;
      const distance = -s.along(position.x,position.z)-s.length/2;
      if (distance > 0) {
        const aim = s.point(-s.length/2+Math.min(135,s.length*.12));
        const error = position.y-s.height(aim.x,aim.z)-2.25-(distance+Math.min(135,s.length*.12))*.052;
        const cross = s.cross(position.x,position.z);
        const lateral = Math.abs(cross)<12 ? 'Centred' : 'Fly '+(cross>0?'left':'right')+' '+Math.round(Math.abs(cross))+' m';
        const vertical = Math.abs(error)<8 ? 'On slope' : Math.round(Math.abs(error))+' m '+(error>0?'high':'low');
        this.hud.textContent += '\nFinal '+(distance/1000).toFixed(1)+' km · '+lateral+' · '+vertical;
      }
    }
  }
}
