import * as THREE from 'three';

// Cross-sections in metres from the pilot's eye: fore/aft, half-width, sill, crown.
const sections = [
  [-2.10,.24,-.45,-.30], [-1.65,.57,-.43,.01], [-1.22,.75,-.40,.35],
  [-.86,.84,-.35,.58], [-.57,.76,-.24,.68], [-.31,.69,-.18,.74],
  [.16,.68,-.16,.75], [.61,.64,-.15,.66], [.95,.55,-.13,.52], [1.35,.36,-.11,.29], [1.62,.12,-.11,.02],
];

function arch(section,angle) {
  const [z,w,sill,top] = section;
  return new THREE.Vector3(w*Math.cos(angle),sill+(top-sill)*Math.sin(angle),z);
}

function shellGeometry() {
  const positions=[], uvs=[], indices=[];
  const steps=72;
  for (let row=0;row<sections.length;row++) {
    for (let col=0;col<=steps;col++) {
      positions.push(...arch(sections[row], col/steps*Math.PI).toArray());
      uvs.push(col/steps,(sections[row][0]+2.1)/3.72);
      if (row && col) {
        const i=row*(steps+1)+col, prev=i-steps-1;
        indices.push(prev-1,i-1,prev,prev,i-1,i);
      }
    }
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uvs,2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

// A sparse, mipmapped map of cleaning arcs and fine hairlines. Gating it by
// incident light keeps the sky clear when the sun is behind the aircraft.
function surfaceMarks() {
  const canvas=document.createElement('canvas');
  canvas.width=2048; canvas.height=1024;
  const g=canvas.getContext('2d');
  g.fillStyle='black'; g.fillRect(0,0,canvas.width,canvas.height);
  let seed=39131;
  const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  for (let i=0;i<220;i++) {
    const x=random()*2048,y=random()*1024,r=30+random()*420,angle=random()*6.28;
    g.strokeStyle='rgba(255,255,255,'+(.1+random()*.4)+')';
    g.lineWidth=.6+random()*.8;
    g.beginPath(); g.arc(x,y,r,angle,angle+.02+random()*.15); g.stroke();
  }
  const texture=new THREE.CanvasTexture(canvas);
  return texture;
}

export function buildCanopy(panelMap,sunDir) {
  const group=new THREE.Group();
  group.name='Interior canopy';
  const mat=new THREE.ShaderMaterial({
    side:THREE.DoubleSide, transparent:true, depthWrite:false, fog:false,
    uniforms:{
      eye:{value:new THREE.Vector3()}, sun:{value:new THREE.Vector3()}, up:{value:new THREE.Vector3()},
      panel:{value:panelMap}, wear:{value:surfaceMarks()},
    },
    vertexShader:`
      varying vec3 glassPoint, glassNormal;
      varying vec2 sheetUV;
      #include <common>
      #include <logdepthbuf_pars_vertex>
      void main(){
        glassPoint=position; glassNormal=normal; sheetUV=uv;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader:`
      uniform vec3 eye,sun,up;
      uniform sampler2D panel,wear;
      varying vec3 glassPoint,glassNormal;
      varying vec2 sheetUV;
      #include <common>
      #include <logdepthbuf_pars_fragment>
      void main(){
        #include <logdepthbuf_fragment>
        vec3 ray=normalize(glassPoint-eye), n=normalize(glassNormal);
        vec3 mirror=reflect(ray,n);
        float grazing=pow(1.-clamp(abs(dot(n,ray)),0.,1.),2.6);
        float sky=smoothstep(-.16,.72,dot(mirror,up));
        float sunward=max(dot(ray,sun),0.);
        float highlight=pow(max(dot(mirror,sun),0.),140.);
        float marks=texture2D(wear,sheetUV).r*(.04+.8*pow(sunward,5.)+.7*highlight);

        // Project the reflected ray onto the coaming. Its switches and bezels
        // shift across the curved glass independently of the outside horizon.
        float t=(-.42-glassPoint.y)/min(mirror.y,-.001);
        vec2 deck=glassPoint.xz+t*mirror.xz;
        vec2 uv=vec2(.5-deck.x*.46, .23+(deck.y+1.2)*.16);
        float mask=smoothstep(-.02,.16,-mirror.y)*smoothstep(0.,.09,t)*
          (1.-smoothstep(.78,1.03,abs(deck.x)))*(1.-smoothstep(.9,1.45,abs(deck.y+.85)));
        vec4 detail=texture2D(panel,clamp(uv,0.,1.),3.5);
        float cabin=mask*detail.a*(.42+.58*smoothstep(.12,.72,abs(ray.x)));
        float windshield=1.-smoothstep(-.90,-.82,glassPoint.z);
        vec3 tint=mix(vec3(.24,.19,.13),vec3(.075,.18,.21),windshield);
        tint=mix(tint,vec3(.32,.53,.61),sky*.75);
        vec3 reflection=tint+.40*sky+vec3(1.,.86,.67)*(3.*highlight+marks);
        reflection=mix(reflection,vec3(.075,.11,.12)+detail.rgb*1.8,.76*cabin);
        float alpha=.085+.24*grazing+.13*cabin+.25*highlight+marks*.18;
        gl_FragColor=vec4(reflection,clamp(alpha,0.,.72));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  mat.forceSinglePass=true;
  const shell=new THREE.Mesh(shellGeometry(),mat);
  shell.name='Curved canopy glazing';
  shell.renderOrder=12;
  const rotation=new THREE.Quaternion();
  shell.onBeforeRender=(_renderer,_scene,camera)=>{
    shell.worldToLocal(mat.uniforms.eye.value.setFromMatrixPosition(camera.matrixWorld));
    shell.getWorldQuaternion(rotation).invert();
    mat.uniforms.sun.value.copy(sunDir).applyQuaternion(rotation);
    mat.uniforms.up.value.set(0,1,0).applyQuaternion(rotation);
  };
  group.add(shell);

  // A structural bow anchors the windscreen to the two cockpit sills.
  const bow=sections[3];
  // Continue both ends below the upper surface of the photographic coaming.
  const bowPath = Array.from({length:41},(_,i)=>arch(bow,i*Math.PI/40));
  bowPath.unshift(new THREE.Vector3(.835,-.49,-.80),new THREE.Vector3(.842,-.411,-.83));
  bowPath.push(new THREE.Vector3(-.842,-.411,-.83),new THREE.Vector3(-.835,-.49,-.80));
  const curve=new THREE.CatmullRomCurve3(bowPath);
  const positions=[],indices=[];
  // A bevelled metal channel with a flat inside face and a narrow rubber seal.
  // Widen the feet where the bow meets the canopy latch rails.
  const profile=[[-1,-.018],[-.70,-.03],[.68,-.03],[1,-.016],
    [1,.016],[.67,.029],[-.72,.029],[-1,.016]];
  for(let i=0;i<=80;i++) {
    const t=i/80, p=curve.getPointAt(t), tangent=curve.getTangentAt(t);
    const radial=new THREE.Vector3(tangent.y,-tangent.x,0).normalize();
    const w=.021+.009*Math.pow(2*t-1,4);
    profile.forEach(([across,fore],j)=>{
      positions.push(p.x+radial.x*across*w,p.y+radial.y*across*w,p.z+fore);
      if (!i) return;
      const a=(i-1)*8+j,b=(i-1)*8+(j+1)%8;
      indices.push(a,b,a+8,b,b+8,a+8);
    });
  }
  const band=new THREE.BufferGeometry();
  band.setAttribute('position',new THREE.Float32BufferAttribute(positions,3)); band.setIndex(indices);
  band.computeVertexNormals();
  group.add(new THREE.Mesh(band,new THREE.MeshStandardMaterial({
    color:0x3d4748,metalness:.36,roughness:.55,side:THREE.DoubleSide,
  })));
  const sealPath=bowPath.map(p=>new THREE.Vector3(p.x*.979,p.y-.009,p.z+.012));
  group.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(sealPath),80,.012,8,false),
    new THREE.MeshStandardMaterial({color:0x192020,roughness:.82})));
  const fasteners=new THREE.InstancedMesh(new THREE.CylinderGeometry(.006,.006,.005,8),
    new THREE.MeshStandardMaterial({color:0x485153,metalness:.28,roughness:.76}),13);
  const basis=new THREE.Matrix4().makeRotationX(Math.PI/2);
  for(let i=0;i<13;i++){
    const p=arch(bow,(i+.5)*Math.PI/13); p.z+=.033;
    fasteners.setMatrixAt(i,basis.clone().setPosition(p));
  }
  group.add(fasteners);
  return group;
}

export function buildSightGlass(width,height,panelY) {
  // The outline follows the aperture in the existing sight housing. Keep
  // the optical plate behind it and the live projected symbols in front.
  const outline=[[.345,.67],[.35,.40],[.384,.22],[.408,.19],[.592,.19],
    [.616,.22],[.65,.40],[.655,.67],[.628,.72],[.372,.72]];
  const shape=new THREE.Shape(outline.map(([x,y])=>new THREE.Vector2((x-.5)*width,(.5-y)*height)));
  const plate=new THREE.Mesh(new THREE.ShapeGeometry(shape),new THREE.MeshBasicMaterial({
    color:0x84c5ba,opacity:.085,transparent:true,depthWrite:false,fog:false,side:THREE.DoubleSide,
  }));
  plate.name='HUD optical combiner';
  plate.position.set(0,panelY,-.009);
  plate.renderOrder=13;
  return plate;
}
