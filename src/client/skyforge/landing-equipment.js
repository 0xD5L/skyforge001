import * as THREE from 'three';

// Dimensions are in the player jet's local metres. Tyre bottoms coincide
// with the ground-contact height used by AirportFlight.
export class LandingEquipment {
  constructor(jet) {
    this.jet = jet;
    this.legs = [];
    const metal = new THREE.MeshStandardMaterial({color:0x9babae,metalness:.7,roughness:.32});
    const tire = new THREE.MeshStandardMaterial({color:0x17191b,roughness:.93});
    for (const [x,z,r] of [[0,-4.7,.31],[-1.55,1.5,.42],[1.55,1.5,.42]]) {
      const leg = new THREE.Group();
      leg.position.set(x,-.55,z);
      const drop = 2.25 - r - .55;
      const strut = new THREE.Mesh(new THREE.CylinderGeometry(.085,.11,drop,10),metal);
      strut.position.y = -drop/2;
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(r,r,.23,20),tire);
      wheel.rotation.z = Math.PI/2; wheel.position.y = -drop;
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(r*.5,r*.5,.25,12),metal);
      hub.rotation.z = Math.PI/2; hub.position.y = -drop;
      leg.add(strut,wheel,hub);
      jet.model.add(leg); this.legs.push(leg);
    }
    this.lamp = new THREE.SpotLight(0xfff2d3,22000,160,.26,.55,2);
    this.lamp.position.set(0,-.85,-4.9);
    this.lamp.target.position.set(0,-4,-40);
    jet.group.add(this.lamp,this.lamp.target);
  }
  update(flight) {
    for (const leg of this.legs) {
      leg.visible = flight.gearExtension > .025;
      leg.rotation.x = (1-flight.gearExtension)*-1.5;
    }
    this.lamp.visible = flight.lights;
    // The jet animates its control surfaces first; add the selected flap angle.
    for (const side of ['R','L']) {
      const s = this.jet.surfaces['flap'+side];
      s.mesh.quaternion.setFromAxisAngle(s.axis,(s.angle+flight.flaps*.20)*s.sign);
    }
  }
}
