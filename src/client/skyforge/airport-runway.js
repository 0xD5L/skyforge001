import * as THREE from 'three';

function runwayPaint(width, length, number, reciprocal) {
  // Paint in metres so the threshold bars and centreline keep their proportions.
  const canvas = document.createElement('canvas');
  canvas.width = 256; canvas.height = 4096;
  const g = canvas.getContext('2d');
  g.scale(canvas.width / width, canvas.height / length);
  g.fillStyle = '#42474a';
  g.fillRect(0, 0, width, length);
  g.fillStyle = '#e8e7d9';
  g.fillRect(1, 0, .55, length);
  g.fillRect(width-1.55, 0, .55, length);
  for (let z = 110; z < length-110; z += 55) g.fillRect(width/2-.55, z, 1.1, 28);
  for (const [end, label] of [[0, reciprocal], [1, number]]) {
    g.save();
    g.translate(width/2, end ? length : 0);
    if (!end) g.rotate(Math.PI);
    for (let j = 0; j < 8; j++) g.fillRect(width*(-.44 + j*.117), -36, width*.065, 27);
    g.font = 'bold 14px sans-serif'; g.textAlign = 'center';
    g.fillText(label, 0, -52, width*.8);
    for (const side of [-1,1]) g.fillRect(width*side*.28-1.5, -180, 3, 26);
    g.restore();
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

export class AirportRunway {
  constructor(terrain, airport, data, routeEast, routeNorth) {
    this.airport = airport;
    this.layout = data.layout;
    this.terrain = terrain;
    let lon = airport.lon, lat = airport.lat, angle = data.heading*Math.PI/180;
    this.length = data.length;
    if (data.ends) {
      const [a,b,c,d] = data.ends;
      lat = (a+c)/2; lon = (b+d)/2;
      angle = Math.atan2((d-b)*terrain.mx,(c-a)*terrain.mz);
      this.length = Math.hypot((d-b)*terrain.mx,(c-a)*terrain.mz);
    }
    const reverse = Math.sin(angle)*routeEast + Math.cos(angle)*routeNorth < 0;
    if (terrain.key && data.elevations) this.endHeights = reverse ? [...data.elevations].reverse() : data.elevations;
    this.heading = angle + (reverse ? Math.PI : 0);
    this.number = reverse ? data.high : data.low;
    this.width = data.width;
    this.x = (lon-terrain.from.lon)*terrain.mx;
    this.z = (terrain.from.lat-lat)*terrain.mz;
    this.dx = Math.sin(this.heading);
    this.dz = -Math.cos(this.heading);
    this.build(reverse ? data.low : data.high);
  }

  point(along, cross = 0) {
    return new THREE.Vector3(this.x + this.dx*along - this.dz*cross, 0,
      this.z + this.dz*along + this.dx*cross);
  }
  along(x,z) { return (x-this.x)*this.dx + (z-this.z)*this.dz; }
  cross(x,z) { return -(x-this.x)*this.dz + (z-this.z)*this.dx; }
  contains(x,z) {
    return Math.abs(this.along(x,z)) <= this.length/2 && Math.abs(this.cross(x,z)) <= this.width/2;
  }
  height(x,z) {
    const u = THREE.MathUtils.clamp(this.cross(x,z)/this.width+.5, 0, 1);
    const row = THREE.MathUtils.clamp((.5-this.along(x,z)/this.length)*this.segments, 0, this.segments);
    const i = Math.min(Math.floor(row), this.segments-1), v = row-i, h = this.elevations, k = i*2;
    return u+v <= 1 ? h[k]*(1-u-v)+h[k+1]*u+h[k+2]*v :
      h[k+3]*(u+v-1)+h[k+2]*(1-u)+h[k+1]*(1-v);
  }

  build(reciprocal) {
    const { length, width, terrain } = this;
    const group = new THREE.Group();
    group.name = this.airport.code + ' runway ' + this.number;
    group.position.set(this.x,0,this.z);
    group.rotation.y = -this.heading;
    this.segments = Math.ceil(length/16);
    const geo = new THREE.PlaneGeometry(width,length,1,this.segments).rotateX(-Math.PI/2);
    const vertices = geo.attributes.position;
    this.elevations = new Float64Array(vertices.count);
    for (let i=0;i<vertices.count;i++) {
      const p = this.point(-vertices.getZ(i),vertices.getX(i));
      const alongFraction = .5-vertices.getZ(i)/length;
      this.elevations[i] = .45 + (this.endHeights ?
        THREE.MathUtils.lerp(this.endHeights[0],this.endHeights[1],alongFraction) : terrain.bareHeight(p.x,p.z));
      vertices.setY(i,this.elevations[i]);
    }
    const map = runwayPaint(width,length,this.number,reciprocal);
    map.anisotropy = Math.min(8,terrain.renderer.capabilities.getMaxAnisotropy());
    geo.computeVertexNormals();
    group.add(new THREE.Mesh(geo,new THREE.MeshStandardMaterial({map,roughness:.96})));
    const lights = [];
    for (let z=-length/2+15;z<length/2;z+=55) {
      for (const side of [-1,1]) lights.push([side*(width/2-.4),z,0xfff0ce]);
    }
    for (let j=0;j<8;j++) {
      const x = width*((j+.5)/8-.5);
      lights.push([x,-length/2+2,0x44ff93],[x,length/2-2,0xff4939]);
    }
    const bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(.45,6,4),
      new THREE.MeshBasicMaterial({toneMapped:false}), lights.length);
    const matrix = new THREE.Matrix4(), color = new THREE.Color();
    lights.forEach(([cross,along,tint],i) => {
      const p = this.point(along,cross);
      bulbs.setMatrixAt(i,matrix.makeTranslation(cross,this.height(p.x,p.z)+.25,-along));
      bulbs.setColorAt(i,color.setHex(tint).multiplyScalar(2));
    });
    group.add(bulbs);
    this.pathLamps = [];
    for (let i=0;i<4;i++) {
      const cross = -width/2-8-i*3;
      const along = -length/2+Math.min(135,length*.12);
      const p = this.point(along,cross);
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(1.2,.55,.75),
        new THREE.MeshBasicMaterial({color:0xffffff,toneMapped:false}));
      lamp.position.set(cross,this.height(p.x,p.z)+.8,-along);
      group.add(lamp); this.pathLamps.push(lamp);
    }
    if (!terrain.key) this.addAirfield(group);
    terrain.scene.add(group);
  }

  addAirfield(group) {
    // Generic airport scenery beside the strip. Keep the Google scenery's own buildings.
    const pieces = [];
    const side = this.width/2+82, station = -this.length*.16;
    const box = (x,along,base,w,h,d,color) => {
      const p = this.point(along,x);
      pieces.push([x,this.terrain.bareHeight(p.x,p.z)+base+h/2,-along,w,h,d,color]);
    };
    box(side,station,-.2,95,.6,126,0x777c7a);
    box(side+16,station,0,40,9,52,0xa7a8a1);
    box(side+16,station,9,42,1,54,0x606f79);
    box(side-4.2,station,0,1,7,37,0x414c50);
    for (const s of [-1,1]) box(side-5,station+s*28,0,2,12,2,0x747c80);
    if (this.length >= 2200) {
      box(side-12,station+46,0,6,17,6,0xc4beb0);
      box(side-12,station+46,17,11,4.2,10,0x51707a);
      box(side-12,station+46,21.2,12,.8,11,0x444b50);
      box(side-12,station+46,22,.25,4,.25,0xbfc4bc);
    }
    // Parked service tug and two baggage carts on the apron.
    box(side-19,station-8,.4,2,1.5,3,0xdeab32);
    box(side-19,station-7,1.9,1.75,.85,1.3,0x536774);
    for (let i=0;i<2;i++) box(side-19,station-12-i*3,.45,1.8,1,2.7,0xb6bbb3);
    const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(),new THREE.MeshStandardMaterial({roughness:.85}),pieces.length);
    const m = new THREE.Matrix4(), col = new THREE.Color();
    pieces.forEach(([x,y,z,w,h,d,c],i) => {
      m.makeScale(w,h,d).setPosition(x,y,z);
      mesh.setMatrixAt(i,m); mesh.setColorAt(i,col.setHex(c));
    });
    group.add(mesh);
  }
  updatePathLights(position) {
    const lamp = this.pathLamps[0].position;
    const distance = Math.max(1,-this.along(position.x,position.z)-lamp.z);
    const angle = Math.atan2(position.y-lamp.y,distance)*180/Math.PI;
    this.pathLamps.forEach((light,i) => light.material.color.setHex(angle > 2.5+i/3 ? 0xfff5dc : 0xff281e));
  }
}
