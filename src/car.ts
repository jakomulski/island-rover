/** Arcade buggy: a rigid box on four spring rays, with grip and drive applied where the wheels touch. */
import * as B from './babylon';
import type { Controls } from './input';
import { heightAt, normalAt, type World } from './world';

// inertia below is per kilogram: Havok multiplies it by the mass
const MASS = 400, REST = .42, RADIUS = .42, SPRING = 13500, DAMPER = 1500;
const WHEELS = [[.84, -.98], [-.84, -.98], [.84, .98], [-.84, .98]]; // x, z; the last two steer

export class Car {
  node: B.TransformNode;
  body: B.PhysicsBody;
  wheels: { mesh: B.InstancedMesh; x: number; z: number; len: number; spin: number }[];
  speed = 0; grounded = 0; boost = 1; private steer = 0; private flipped = 0;
  private hit = new B.PhysicsRaycastResult();
  private safe = { p: new B.Vector3(0, 0, 0), yaw: 0, t: 0 };

  constructor(private world: World) {
    const s = world.scene, n = this.node = new B.TransformNode('car', s);
    n.rotationQuaternion = B.Quaternion.Identity();
    const shell = world.kit.buggy.createInstance('buggy'); shell.parent = n; world.casters.push(shell);
    this.wheels = WHEELS.map(([x, z]) => {
      const mesh = world.kit.wheel.createInstance('wheel'); mesh.parent = n; mesh.rotationQuaternion = B.Quaternion.Identity(); world.casters.push(mesh);
      return { mesh, x, z, len: REST, spin: 0 };
    });
    n.position.set(0, heightAt(0, 0) + 1.2, 0);
    this.body = new B.PhysicsBody(n, B.PhysicsMotionType.DYNAMIC, false, s);
    const shape = new B.PhysicsShapeBox(new B.Vector3(0, .3, 0), B.Quaternion.Identity(), new B.Vector3(1.5, .7, 3.1), s);
    shape.material = { friction: .25, restitution: .15 };
    this.body.shape = shape;
    this.body.setMassProperties({ mass: MASS, centerOfMass: new B.Vector3(0, -.12, 0), inertia: new B.Vector3(.85, 1, .45) });
    this.body.setLinearDamping(.05); this.body.setAngularDamping(1.6);
  }

  place(x: number, z: number, yaw: number) {
    const b = this.body; b.disablePreStep = false;
    this.node.position.set(x, heightAt(x, z) + 1.1, z);
    const up = normalAt(x, z), q = new B.Quaternion(); B.Quaternion.FromUnitVectorsToRef(B.Vector3.Up(), up, q);
    q.multiplyToRef(B.Quaternion.RotationAxis(B.Vector3.Up(), yaw), this.node.rotationQuaternion!);
    b.setLinearVelocity(B.Vector3.Zero()); b.setAngularVelocity(B.Vector3.Zero());
    this.world.scene.onAfterPhysicsObservable.addOnce(() => { b.disablePreStep = true; });
    this.flipped = 0;
  }
  rescue() { this.place(this.safe.p.x, this.safe.p.z, this.safe.yaw); }
  get yaw() { const f = this.node.getDirection(B.Axis.Z); return Math.atan2(f.x, f.z); }

  step(c: Controls, dt: number) {
    const n = this.node, b = this.body, pe = this.world.scene.getPhysicsEngine()! as B.PhysicsEngineV2;
    n.computeWorldMatrix(true);
    const up = n.getDirection(B.Axis.Y), fwd = n.getDirection(B.Axis.Z), left = n.getDirection(B.Axis.X);
    const v = b.getLinearVelocity(), w = b.getAngularVelocity();
    const com = B.Vector3.TransformCoordinates(new B.Vector3(0, -.12, 0), n.getWorldMatrix());
    this.speed = B.Vector3.Dot(v, fwd);
    // -c.steer: turning about +Y is to the left
    this.steer += (-c.steer * (.55 / (1 + Math.abs(this.speed) * .055)) - this.steer) * Math.min(1, dt * 9);
    const boosting = c.boost && this.boost > 0 && c.gas > 0;
    this.boost = Math.max(0, Math.min(1, this.boost + dt * (boosting ? -.4 : .16)));
    const top = boosting ? 34 : 23;
    let drive = 0;
    if (c.gas > 0) drive = c.gas * (boosting ? 20 : 12) * Math.max(0, 1 - Math.max(0, this.speed) / top);
    if (c.brake > 0) drive -= c.brake * (this.speed > 1 ? 20 : 9 * Math.max(0, 1 + this.speed / 9));
    if (!c.gas && !c.brake) drive = -Math.sign(this.speed) * Math.min(2.2, Math.abs(this.speed) / dt * .2);
    this.grounded = 0;
    this.wheels.forEach((wh, i) => {
      const front = i > 1, reach = REST + RADIUS + .25;
      const from = B.Vector3.TransformCoordinates(new B.Vector3(wh.x, .25, wh.z), n.getWorldMatrix()), to = from.subtract(up.scale(reach));
      pe.raycastToRef(from, to, this.hit, { ignoreBody: b });
      let len = REST;
      if (this.hit.hasHit && this.hit.hitNormalWorld.y > .2) {
        this.grounded++;
        const squeeze = reach - this.hit.hitDistance; len = REST - squeeze + .25;
        const at = this.hit.hitPointWorld, arm = at.subtract(com), pv = v.add(B.Vector3.Cross(w, arm));
        const load = Math.max(0, Math.min(16000, SPRING * squeeze * .62 - DAMPER * B.Vector3.Dot(pv, up)));
        const N = this.hit.hitNormalWorld;
        const a = front ? this.steer : 0, dir = fwd.scale(Math.cos(a)).add(left.scale(Math.sin(a)));
        const roll = dir.subtract(N.scale(B.Vector3.Dot(dir, N))).normalize(), side = B.Vector3.Cross(N, roll);
        const grip = c.handbrake && !front ? .28 : 1.35;
        const slip = B.Vector3.Dot(pv, side);
        const sideForce = Math.max(-load * grip, Math.min(load * grip, -slip * MASS / 4 / dt * .35));
        const f = up.scale(load).add(side.scale(sideForce)).add(roll.scale(drive * MASS / 4 - (c.handbrake && !front ? Math.sign(this.speed) * 900 : 0)));
        // act nearer to the centre of mass than the real contact point, so hard turns do not roll the buggy over
        const point = at.add(up.scale(.42));
        b.applyImpulse(f.scale(dt), point);
      }
      wh.len += (Math.max(.02, Math.min(REST, len)) - wh.len) * Math.min(1, dt * 25);
      wh.spin += this.speed / RADIUS * dt;
      wh.mesh.position.set(wh.x, .2 - wh.len, wh.z);
      B.Quaternion.RotationYawPitchRollToRef(front ? this.steer : 0, wh.spin, 0, wh.mesh.rotationQuaternion!);
    });
    if (!this.grounded) { // in the air: turn back towards level, with a little steering
      const fix = B.Vector3.Cross(up, B.Vector3.Up()).scale(1500 * dt).add(B.Vector3.Up().scale(-c.steer * 320 * dt));
      b.applyAngularImpulse(fix);
    }
    const p = n.position;
    this.flipped = up.y < .35 && Math.abs(this.speed) < 4 ? this.flipped + dt : 0;
    if (p.y < -1.6 || this.flipped > 1.3) this.rescue();
    else if (this.grounded === 4 && up.y > .9 && p.y > 1.2 && (this.safe.t += dt) > 1) { this.safe = { p: p.clone(), yaw: this.yaw, t: 0 }; }
  }
}
