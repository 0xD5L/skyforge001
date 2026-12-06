import * as THREE from 'three';
import { HUD } from './hud.js';

// The display's three anchors sit inside the transparent combiner. Projecting
// them keeps the markings attached to the glass during zoom and free-look.
const left = new THREE.Vector3(), right = new THREE.Vector3(), bottom = new THREE.Vector3();
const velocity = new THREE.Vector3(), inverse = new THREE.Quaternion();

function tape(g, x, value, step, direction) {
  const nearest = Math.round(value / step);
  g.beginPath();
  g.moveTo(x, -49); g.lineTo(x, 49);
  for (let i = nearest - 7; i <= nearest + 7; i++) {
    const y = (value / step - i) * 9;
    if (Math.abs(y) > 49 || i < 0) continue;
    const major = i % 5 === 0;
    g.moveTo(x, y); g.lineTo(x + direction * (major ? 8 : 4), y);
    if (major && Math.abs(y) > 8) {
      g.textAlign = direction > 0 ? 'left' : 'right';
      g.fillText(String(i * step), x + direction * 12, y);
    }
  }
  g.stroke();
  g.fillStyle = 'rgba(8,29,29,.7)';
  g.fillRect(x + (direction > 0 ? -4 : -36), -8, 40, 16);
  g.strokeRect(x + (direction > 0 ? -4 : -36), -8, 40, 16);
  g.fillStyle = '#e9fff0';
  g.textAlign = 'center';
  g.fillText(String(Math.round(value)), x + direction * 16, 0);
}

function pitchLadder(g, flight) {
  const degrees = flight.pitchRad * 180 / Math.PI;
  g.save();
  g.rotate(-flight.bankRad);
  g.textAlign = 'center';
  for (let pitch = -60; pitch <= 60; pitch += 10) {
    const y = (degrees - pitch) * 2.1;
    if (Math.abs(y) > 47) continue;
    const span = pitch === 0 ? 30 : 19;
    g.setLineDash(pitch < 0 ? [3, 3] : []);
    g.beginPath();
    g.moveTo(-span, y); g.lineTo(-7, y);
    g.moveTo(7, y); g.lineTo(span, y);
    if (pitch !== 0) {
      const edge = pitch < 0 ? -4 : 4;
      g.moveTo(-span, y); g.lineTo(-span, y + edge);
      g.moveTo(span, y); g.lineTo(span, y + edge);
    }
    g.stroke();
    g.setLineDash([]);
    if (pitch !== 0) {
      g.fillText(String(Math.abs(pitch)), -span - 7, y);
      g.fillText(String(Math.abs(pitch)), span + 7, y);
    }
  }
  g.restore();
}

export class CockpitHUD extends HUD {
  drawCockpitHUD(g, camera, flight, cockpit) {
    const sight = cockpit.combiner;
    sight.updateWorldMatrix(true, false);
    left.set(-0.1, .085, 0).applyMatrix4(sight.matrixWorld);
    right.set(.1, .085, 0).applyMatrix4(sight.matrixWorld);
    bottom.set(-.1, -.085, 0).applyMatrix4(sight.matrixWorld);
    const a = this.project(camera, left), b = this.project(camera, right), c = this.project(camera, bottom);
    if (!a.ok || !b.ok || !c.ok) return;
    g.save();
    const size = 1.45;
    g.transform((b.x-a.x)/160*size, (b.y-a.y)/160*size,
      (c.x-a.x)/160*size, (c.y-a.y)/160*size,
      (a.x+b.x)/2, (a.y+c.y)/2);
    g.beginPath(); g.rect(-83, -79, 166, 158); g.clip();
    g.strokeStyle = 'rgba(218,249,232,.88)';
    g.fillStyle = '#e9fff0';
    g.shadowColor = 'rgba(107,241,174,.4)';
    g.shadowBlur = 2;
    g.lineWidth = .8;
    g.font = '600 6px Consolas, monospace';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    pitchLadder(g, flight);
    tape(g, -64, flight.speed * 1.944, 10, 1);
    tape(g, 64, flight.altitude * 3.281, 50, -1);

    g.beginPath();
    g.arc(0, 0, 5, 0, 2*Math.PI);
    g.moveTo(-13, 0); g.lineTo(-6, 0); g.moveTo(6, 0); g.lineTo(13, 0);
    g.moveTo(0, -12); g.lineTo(0, -6);
    g.stroke();
    // Velocity projected onto the physical sight, in the aircraft's local axes.
    inverse.copy(flight.quat).invert();
    velocity.copy(flight.vel).applyQuaternion(inverse);
    if (velocity.z < -1) {
      const distance = -cockpit.frame.position.z + cockpit.jet.eye.z;
      const x = velocity.x / -velocity.z * distance * 160 / (.2 * sight.scale.x * size);
      const y = -velocity.y / -velocity.z * distance * 160 / (.17 * sight.scale.y * size);
      g.beginPath(); g.arc(x, y, 3, 0, Math.PI*2);
      g.moveTo(x-8,y); g.lineTo(x-3,y); g.moveTo(x+3,y); g.lineTo(x+8,y);
      g.moveTo(x,y-3); g.lineTo(x,y-7); g.stroke();
    }

    const hdg = String(Math.round(flight.headingDeg) % 360).padStart(3, '0');
    g.fillStyle = 'rgba(8,29,29,.7)';
    g.fillRect(-12, -73, 24, 12);
    g.strokeRect(-12, -73, 24, 12);
    g.fillStyle = '#e9fff0';
    g.fillText(hdg, 0, -67);
    g.beginPath(); g.moveTo(0,-60); g.lineTo(-3,-55); g.lineTo(3,-55); g.closePath(); g.stroke();
    g.textAlign = 'left';
    g.fillText('M ' + flight.mach.toFixed(2), -64, 57);
    g.fillText('G ' + flight.gLoad.toFixed(1), -64, 68);
    g.textAlign = 'right';
    g.fillText('R ' + Math.round(flight.agl * 3.281), 64, 57);
    g.fillText(flight.abActual > .1 ? 'AB' : Math.round(flight.throttleActual * 100) + '%', 64, 68);
    const stores = this.weapons;
    if (stores) {
      g.font = 'bold 6px Consolas, monospace';
      g.fillStyle = '#e6f7e5';
      g.fillText(stores.fireTime ? 'GUN FIRE' : stores.rounds ? 'GUN RDY' : 'GUN 0', 32, 57);
      g.textAlign = 'left';
      g.fillText(stores.releaseTime ? 'BOMB AWAY' : stores.bombCount ? 'BOMB RDY' : 'BOMB 0', -32, 57);
      if (stores.hitTime > 0) {
        g.strokeStyle = '#ffe683';
        g.beginPath();
        for (const x of [-1,1]) for (const y of [-1,1]) {
          g.moveTo(11*x,11*y); g.lineTo(15*x,15*y);
        }
        g.stroke();
      }
    }
    g.restore();
  }
}
