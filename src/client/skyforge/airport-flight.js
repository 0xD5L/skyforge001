import * as THREE from 'three';
import { FlightModel } from './flight.js';

const wheelHeight = 2.25;
const attitude = new THREE.Euler(0,0,0,'YXZ');
const clamp = THREE.MathUtils.clamp, damp = THREE.MathUtils.damp;

// World Flight adds wheel contact to the shared airborne flight model.
export class AirportFlight extends FlightModel {
  startAt(terrain, start) {
    const ground = start === 'runway', final = start === 'approach';
    const strip = final ? terrain.destination : terrain.departure;
    const p = strip.point(-strip.length/2 + (final ? -3200 : 22));
    let yaw = -strip.heading, speed = ground ? 0 : 85;
    if (ground) p.y = strip.height(p.x,p.z) + wheelHeight;
    else if (final) {
      const threshold = strip.point(-strip.length/2);
      p.y = Math.max(terrain.getHeight(p.x,p.z)+25,strip.height(threshold.x,threshold.z)+176);
    } else {
      p.set(0,terrain.getHeight(0,0)+762,0);
      yaw = Math.atan2((terrain.from.lon-terrain.to.lon)*terrain.mx,(terrain.to.lat-terrain.from.lat)*terrain.mz);
      speed = 205;
    }
    this.reset(p,yaw,speed);
    this.gearDown = ground || final;
    this.gearExtension = Number(this.gearDown);
    this.flaps = ground ? 1 : final ? 2 : 0;
    this.lights = this.gearDown;
    this.onStrip = ground ? strip : null;
    this.finalAssist = false;
    this.rotationTime = 0;
    this.departureRoll = ground;
    this.touchdowns = 0;
    this.power = 0;
    this.core.throttleSmoothed = this.throttle = ground ? 0 : .65;
    if (final) this.vel.y = -4.4;
    this._derive(terrain);
  }

  command(dt,input) {
    super.command(dt,input);
    this.power = input.lever ?? Math.min(1,input.accelerate*2.2);
    if (this.onStrip) this.throttle = this.power;
  }

  step(dt,terrain) {
    if (this.crashed) return;
    this.gearExtension += clamp(Number(this.gearDown)-this.gearExtension,-dt*.8,dt*.8);
    if (this.finalAssist && !this.onStrip && this.power >= .8) this.rotationTime = dt;
    this.finalAssist = false;
    if (this.onStrip) return this.roll(dt,terrain);
    if (this.rotationTime > 0) {
      this.climbOut(dt,terrain);
      return;
    }
    const strip = terrain.destination;
    const along = strip.along(this.pos.x,this.pos.z), cross = strip.cross(this.pos.x,this.pos.z);
    const ahead = -strip.length/2-along;
    const aligned = (this.vel.x*strip.dx+this.vel.z*strip.dz) > .88*this.speed;
    if (this.mode === 'standard' && this.gearDown && this.flaps === 2 && this.power < .8 &&
        this.speed < 150 && ahead < 5500 && ahead > -strip.length/2 &&
        Math.abs(cross) < 25+Math.max(0,ahead)*.14 && this.agl < 650 && aligned) {
      this.finalAssist = true;
      this.guidedFinal(dt,terrain,strip,ahead,cross);
      return;
    }
    // Extension adds drag. Flaps also support the nose at approach speeds.
    const drag = .010*this.gearExtension + .008*this.flaps;
    this.vel.multiplyScalar(Math.exp(-drag*dt));
    this.vel.y += this.flaps*1.4*dt*clamp(this.speed/85,0,1);
    super.step(dt,terrain);
  }

  roll(dt,terrain) {
    const strip = this.onStrip;
    let speed = Math.hypot(this.vel.x,this.vel.z);
    const yaw = attitude.setFromQuaternion(this.quat,'YXZ').y -
      (this.input.yaw || this.input.roll)*dt*Math.min(speed/7,1)*(.5/(1+speed/20));
    this.core.throttleSmoothed = damp(this.core.throttleSmoothed,this.power,3,dt);
    const acceleration = 13*this.core.throttleSmoothed - 1.2 - .00014*speed*speed - 13*this.airbrake;
    speed = Math.max(0,speed+acceleration*dt);
    this.vel.set(-Math.sin(yaw)*speed,0,-Math.cos(yaw)*speed);
    this.pos.addScaledVector(this.vel,dt);
    if (!strip.contains(this.pos.x,this.pos.z)) {
      this.crashed = true;
      return;
    }
    this.pos.y = strip.height(this.pos.x,this.pos.z)+wheelHeight;
    const rotate = speed >= (this.flaps ? 78 : 97) && this.input.pitch > .18;
    this.quat.setFromEuler(attitude.set(rotate ? .11 : 0,yaw,0,'YXZ'));
    if (rotate) {
      this.onStrip = null;
      this.pos.y += .1;
      this.vel.y = 9;
      this.rotationTime = dt;
      this.assist.reset();
    } else if (speed < .6 && strip === terrain.destination && this.touchdowns) terrain.arrived = true;
    this.syncInstruments(terrain);
  }

  climbOut(dt,terrain) {
    // Ease out of wheel contact while the airborne model gains control authority.
    this.rotationTime += dt;
    attitude.setFromQuaternion(this.quat,'YXZ');
    const pitch = damp(attitude.x, .085+.085*this.input.pitch, 2,dt);
    const bank = damp(attitude.z,-.45*this.input.roll,1.7,dt);
    const yaw = attitude.y + (bank*.25-this.input.yaw*.15)*dt;
    const speed = Math.max(65,this.speed + (3+5*this.throttle-9*this.airbrake)*dt);
    this.quat.setFromEuler(attitude.set(pitch,yaw,bank,'YXZ'));
    this.vel.set(0,0,-speed).applyQuaternion(this.quat);
    this.pos.addScaledVector(this.vel,dt);
    this._collide(dt,terrain);
    this.syncInstruments(terrain);
    if (this.speed >= 140 || this.rotationTime > 12 || this.onStrip) this.rotationTime = 0;
  }

  guidedFinal(dt,terrain,strip,ahead,cross) {
    const touchdown = Math.min(135,strip.length*.12);
    const sample = strip.point(clamp(-strip.length/2-ahead,-strip.length/2,strip.length/2));
    const target = strip.height(sample.x,sample.z)+wheelHeight+Math.max(0,ahead+touchdown)*.052;
    const sink = clamp((target-this.pos.y)*.75 - (ahead > -touchdown ? 4 : 1) + this.input.pitch*7,-8,9);
    const forward = damp(this.vel.x*strip.dx+this.vel.z*strip.dz, this.airbrake ? 67 : 79, .35,dt);
    const lateral = damp(-this.vel.x*strip.dz+this.vel.z*strip.dx,
      clamp(-cross*.32 + (this.input.roll+this.input.yaw)*13,-17,17),1.3,dt);
    this.vel.set(strip.dx*forward-strip.dz*lateral,damp(this.vel.y,sink,2,dt),strip.dz*forward+strip.dx*lateral);
    this.pos.addScaledVector(this.vel,dt);
    this.quat.setFromEuler(attitude.set(.04+this.input.pitch*.08,-strip.heading,-lateral*.012,'YXZ'));
    this.core.throttleSmoothed = damp(this.core.throttleSmoothed,.38,2,dt);
    this._collide(dt,terrain);
    this.syncInstruments(terrain);
  }

  syncInstruments(terrain) {
    this.core._refreshAxes();
    this.core._updateDerived();
    this.core._prevVelocity.copy(this.vel);
    this.core.stalling = false;
    this.core.gLoad = this.pilotG = 1;
    this.core.reheat = this.core.throttleSmoothed > .95;
    this._derive(terrain);
  }

  _collide(dt,terrain) {
    const {x,y,z} = this.pos, v = this.vel;
    const strip = terrain.runwayAt(x,z);
    if (!strip) return super._collide(dt,terrain);
    const contact = strip.height(x,z)+wheelHeight;
    if (y > contact) return;
    attitude.setFromQuaternion(this.quat,'YXZ');
    const speed = Math.hypot(v.x,v.z);
    const parallel = Math.abs(v.x*strip.dx+v.z*strip.dz);
    if (this.gearExtension < .98 || v.y < -7.5 || speed > 125 || parallel < .92*speed ||
        Math.abs(attitude.z) > .27 || attitude.x < -.13 || attitude.x > .32) {
      this.crashed = true;
      return;
    }
    this.pos.y = contact;
    v.y = 0;
    this.onStrip = strip;
    this.departureRoll = false;
    this.touchdowns++;
    this.omega.set(0,0,0);
  }
}
