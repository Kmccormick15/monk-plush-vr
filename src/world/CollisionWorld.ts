import * as THREE from 'three';
import type { ColliderBox, ColliderTag, PalmContactResult } from '../types';

export interface SphereCollisionResult {
  collided: boolean;
  grounded: boolean;
  normal: THREE.Vector3;
  hitBox?: ColliderBox;
  bouncePower?: number;
  isClimbable?: boolean;
}

export interface WorldRaycastHit {
  hit: boolean;
  distance: number;
  point: THREE.Vector3;
  normal: THREE.Vector3;
  box?: ColliderBox;
}

export function createBoxFromCenterSize(
  cx: number,
  cy: number,
  cz: number,
  sx: number,
  sy: number,
  sz: number,
  tag: ColliderTag = 'ground',
  bouncePower?: number,
  id?: string
): ColliderBox {
  const hx = sx * 0.5;
  const hy = sy * 0.5;
  const hz = sz * 0.5;
  return {
    min: new THREE.Vector3(cx - hx, cy - hy, cz - hz),
    max: new THREE.Vector3(cx + hx, cy + hy, cz + hz),
    tag,
    bouncePower,
    id
  };
}

export function createBoxFromMinMax(
  minX: number,
  minY: number,
  minZ: number,
  maxX: number,
  maxY: number,
  maxZ: number,
  tag: ColliderTag = 'ground',
  bouncePower?: number,
  id?: string
): ColliderBox {
  return {
    min: new THREE.Vector3(
      Math.min(minX, maxX),
      Math.min(minY, maxY),
      Math.min(minZ, maxZ)
    ),
    max: new THREE.Vector3(
      Math.max(minX, maxX),
      Math.max(minY, maxY),
      Math.max(minZ, maxZ)
    ),
    tag,
    bouncePower,
    id
  };
}

/**
 * Fast XZ spatial-hashed collision & query helper over ColliderBox[].
 * Designed to keep per-frame palm contact, player sphere push-out, and projectile raycasts
 * ultra-fast at 90fps on Meta Quest 3.
 */
export class CollisionWorld {
  private boxes: ColliderBox[] = [];
  private readonly cellSize = 14;
  private grid = new Map<string, ColliderBox[]>();

  // Scratch vectors to avoid per-frame GC allocations
  private readonly _closest = new THREE.Vector3();
  private readonly _delta = new THREE.Vector3();
  private readonly _norm = new THREE.Vector3();
  private readonly _dir = new THREE.Vector3();
  private readonly _seen = new Set<ColliderBox>();

  public setColliders(boxes: ColliderBox[]): void {
    this.boxes = boxes.slice();
    this.rebuildGrid();
  }

  public addCollider(box: ColliderBox): void {
    this.boxes.push(box);
    this.insertBoxIntoGrid(box);
  }

  public getColliders(): ColliderBox[] {
    return this.boxes;
  }

  private rebuildGrid(): void {
    this.grid.clear();
    for (let i = 0; i < this.boxes.length; i++) {
      this.insertBoxIntoGrid(this.boxes[i]);
    }
  }

  private cellKey(cx: number, cz: number): string {
    return `${cx},${cz}`;
  }

  private insertBoxIntoGrid(box: ColliderBox): void {
    const minCx = Math.floor(box.min.x / this.cellSize);
    const maxCx = Math.floor(box.max.x / this.cellSize);
    const minCz = Math.floor(box.min.z / this.cellSize);
    const maxCz = Math.floor(box.max.z / this.cellSize);

    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cz = minCz; cz <= maxCz; cz++) {
        const key = this.cellKey(cx, cz);
        let bucket = this.grid.get(key);
        if (!bucket) {
          bucket = [];
          this.grid.set(key, bucket);
        }
        bucket.push(box);
      }
    }
  }

  private queryCandidatesXZ(
    minX: number,
    minZ: number,
    maxX: number,
    maxZ: number,
    out: ColliderBox[]
  ): void {
    out.length = 0;
    this._seen.clear();
    const minCx = Math.floor(minX / this.cellSize);
    const maxCx = Math.floor(maxX / this.cellSize);
    const minCz = Math.floor(minZ / this.cellSize);
    const maxCz = Math.floor(maxZ / this.cellSize);

    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cz = minCz; cz <= maxCz; cz++) {
        const bucket = this.grid.get(this.cellKey(cx, cz));
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i++) {
          const b = bucket[i];
          if (!this._seen.has(b)) {
            this._seen.add(b);
            out.push(b);
          }
        }
      }
    }
  }

  private isSolidForPhysics(box: ColliderBox): boolean {
    return box.tag !== 'safezone' && box.tag !== 'portal';
  }

  /**
   * Resolves a player sphere against all solid ColliderBoxes with automatic smooth step-up
   * (STEP_UP_MAX = 0.68m) and 3 iterative passes so Gorilla-Tag arm running never snags on
   * stairs, terrace edges, bridge seams, or corners! Mutates `center` in place.
   */
  public resolvePlayerSphere(
    center: THREE.Vector3,
    radius: number,
    outPush?: THREE.Vector3
  ): SphereCollisionResult {
    const STEP_UP_MAX = 0.68;
    const startX = center.x;
    const startY = center.y;
    const startZ = center.z;

    const candidates: ColliderBox[] = [];
    this.queryCandidatesXZ(
      center.x - radius - 1.5,
      center.z - radius - 1.5,
      center.x + radius + 1.5,
      center.z + radius + 1.5,
      candidates
    );

    let collided = false;
    let grounded = false;
    let hitBox: ColliderBox | undefined;
    let bouncePower: number | undefined;
    let isClimbable = false;
    const resultNormal = new THREE.Vector3(0, 1, 0);

    for (let pass = 0; pass < 3; pass++) {
      for (let i = 0; i < candidates.length; i++) {
        const box = candidates[i];
        if (!this.isSolidForPhysics(box)) continue;

        // Broad Y check
        if (center.y + radius < box.min.y || center.y - radius > box.max.y) {
          continue;
        }

        this._closest.set(
          Math.max(box.min.x, Math.min(center.x, box.max.x)),
          Math.max(box.min.y, Math.min(center.y, box.max.y)),
          Math.max(box.min.z, Math.min(center.z, box.max.z))
        );

        this._delta.subVectors(center, this._closest);
        const distSq = this._delta.lengthSq();

        if (distSq >= radius * radius) continue;

        let pushDist = 0;
        if (distSq > 1e-8) {
          const dist = Math.sqrt(distSq);
          this._norm.copy(this._delta).divideScalar(dist);
          pushDist = radius - dist;
        } else {
          // Center is inside the box; push out along minimum penetration axis
          const penLeft = Math.abs(center.x - box.min.x);
          const penRight = Math.abs(box.max.x - center.x);
          const penBottom = Math.abs(center.y - box.min.y);
          const penTop = Math.abs(box.max.y - center.y);
          const penBack = Math.abs(center.z - box.min.z);
          const penFront = Math.abs(box.max.z - center.z);

          let minPen = penTop;
          this._norm.set(0, 1, 0);
          if (penBottom < minPen) {
            minPen = penBottom;
            this._norm.set(0, -1, 0);
          }
          if (penLeft < minPen) {
            minPen = penLeft;
            this._norm.set(-1, 0, 0);
          }
          if (penRight < minPen) {
            minPen = penRight;
            this._norm.set(1, 0, 0);
          }
          if (penBack < minPen) {
            minPen = penBack;
            this._norm.set(0, 0, -1);
          }
          if (penFront < minPen) {
            minPen = penFront;
            this._norm.set(0, 0, 1);
          }
          pushDist = minPen + radius;
        }

        // Anti-stuck automatic smooth step-up: if hitting the vertical side of a low ledge/step
        // whose top is within STEP_UP_MAX (0.68m) above the sphere bottom, glide smoothly UP onto it!
        const feetY = center.y - radius;
        const stepDelta = box.max.y - feetY;
        const isSideHit = this._norm.y < 0.55 && this._norm.y > -0.35;
        if (
          isSideHit &&
          stepDelta > 0 &&
          stepDelta <= STEP_UP_MAX &&
          center.y >= box.min.y &&
          box.tag !== 'bounce'
        ) {
          const steppedCenterY = box.max.y + radius + 0.004;
          // Ensure headroom is clear before stepping up
          let headroomClear = true;
          for (let j = 0; j < candidates.length; j++) {
            const other = candidates[j];
            if (other === box || !this.isSolidForPhysics(other)) continue;
            if (
              center.x + radius * 0.7 > other.min.x &&
              center.x - radius * 0.7 < other.max.x &&
              center.z + radius * 0.7 > other.min.z &&
              center.z - radius * 0.7 < other.max.z &&
              steppedCenterY + radius > other.min.y &&
              steppedCenterY - radius < other.max.y
            ) {
              headroomClear = false;
              break;
            }
          }
          if (headroomClear) {
            center.y = Math.max(center.y, steppedCenterY);
            collided = true;
            grounded = true;
            hitBox = box;
            resultNormal.set(0, 1, 0);
            if (box.tag === 'climb') isClimbable = true;
            continue;
          }
        }

        center.addScaledVector(this._norm, pushDist);
        collided = true;
        hitBox = box;
        resultNormal.copy(this._norm);

        if (this._norm.y > 0.55) {
          grounded = true;
        }
        if (box.tag === 'climb') {
          isClimbable = true;
        }
        if (box.tag === 'bounce') {
          const power = box.bouncePower ?? 17;
          if (bouncePower === undefined || power > bouncePower) {
            bouncePower = power;
          }
        }
      }
    }

    if (outPush) {
      outPush.set(center.x - startX, center.y - startY, center.z - startZ);
    }

    return {
      collided,
      grounded,
      normal: resultNormal,
      hitBox,
      bouncePower,
      isClimbable
    };
  }

  /**
   * Detects Gorilla-Tag palm sphere contact against climbable/ground/wall/bounce colliders,
   * returning the exact surface point, outward normal, and ColliderBox.
   */
  public checkPalmContact(
    palmPos: THREE.Vector3,
    palmRadius: number
  ): PalmContactResult {
    const candidates: ColliderBox[] = [];
    this.queryCandidatesXZ(
      palmPos.x - palmRadius - 0.5,
      palmPos.z - palmRadius - 0.5,
      palmPos.x + palmRadius + 0.5,
      palmPos.z + palmRadius + 0.5,
      candidates
    );

    let bestHit = false;
    let bestPenetration = -Infinity;
    const bestPoint = new THREE.Vector3();
    const bestNormal = new THREE.Vector3(0, 1, 0);
    let bestBox: ColliderBox | undefined;

    for (let i = 0; i < candidates.length; i++) {
      const box = candidates[i];
      if (!this.isSolidForPhysics(box)) continue;
      if (palmPos.y + palmRadius < box.min.y || palmPos.y - palmRadius > box.max.y) {
        continue;
      }

      this._closest.set(
        Math.max(box.min.x, Math.min(palmPos.x, box.max.x)),
        Math.max(box.min.y, Math.min(palmPos.y, box.max.y)),
        Math.max(box.min.z, Math.min(palmPos.z, box.max.z))
      );

      this._delta.subVectors(palmPos, this._closest);
      const distSq = this._delta.lengthSq();
      if (distSq > palmRadius * palmRadius) continue;

      let penetration = 0;
      if (distSq > 1e-8) {
        const dist = Math.sqrt(distSq);
        this._norm.copy(this._delta).divideScalar(dist);
        penetration = palmRadius - dist;
      } else {
        const penTop = Math.abs(box.max.y - palmPos.y);
        const penBottom = Math.abs(palmPos.y - box.min.y);
        const penLeft = Math.abs(palmPos.x - box.min.x);
        const penRight = Math.abs(box.max.x - palmPos.x);
        const penBack = Math.abs(palmPos.z - box.min.z);
        const penFront = Math.abs(box.max.z - palmPos.z);

        let minPen = penTop;
        this._norm.set(0, 1, 0);
        if (penBottom < minPen) {
          minPen = penBottom;
          this._norm.set(0, -1, 0);
        }
        if (penLeft < minPen) {
          minPen = penLeft;
          this._norm.set(-1, 0, 0);
        }
        if (penRight < minPen) {
          minPen = penRight;
          this._norm.set(1, 0, 0);
        }
        if (penBack < minPen) {
          minPen = penBack;
          this._norm.set(0, 0, -1);
        }
        if (penFront < minPen) {
          minPen = penFront;
          this._norm.set(0, 0, 1);
        }
        penetration = palmRadius + minPen;
      }

      // Slight priority bonus for bounce pads and climb grips
      const priorityBonus =
        box.tag === 'bounce' ? 0.08 : box.tag === 'climb' ? 0.04 : 0;

      if (penetration + priorityBonus > bestPenetration) {
        bestPenetration = penetration + priorityBonus;
        bestHit = true;
        bestPoint.copy(this._closest);
        bestNormal.copy(this._norm);
        bestBox = box;
      }
    }

    return {
      hit: bestHit,
      point: bestPoint,
      normal: bestNormal,
      box: bestBox
    };
  }

  /**
   * Slab raycast against all solid ColliderBoxes for bullets, aiming, and line-of-sight.
   */
  public raycast(
    origin: THREE.Vector3,
    direction: THREE.Vector3,
    maxDist = 160,
    ignoreTags?: ColliderTag[]
  ): WorldRaycastHit {
    this._dir.copy(direction).normalize();
    const dx = this._dir.x;
    const dy = this._dir.y;
    const dz = this._dir.z;

    const invX = Math.abs(dx) > 1e-8 ? 1 / dx : Infinity;
    const invY = Math.abs(dy) > 1e-8 ? 1 / dy : Infinity;
    const invZ = Math.abs(dz) > 1e-8 ? 1 / dz : Infinity;

    let closestT = maxDist;
    let hitBox: ColliderBox | undefined;
    const hitNormal = new THREE.Vector3(0, 1, 0);

    for (let i = 0; i < this.boxes.length; i++) {
      const box = this.boxes[i];
      if (!this.isSolidForPhysics(box)) continue;
      if (ignoreTags && box.tag && ignoreTags.includes(box.tag)) continue;

      let tmin = -Infinity;
      let tmax = Infinity;
      let hitAxis = 0;
      let hitSign = 1;

      // X slab
      if (Number.isFinite(invX)) {
        let tx1 = (box.min.x - origin.x) * invX;
        let tx2 = (box.max.x - origin.x) * invX;
        let sign = -1;
        if (tx1 > tx2) {
          const tmp = tx1;
          tx1 = tx2;
          tx2 = tmp;
          sign = 1;
        }
        if (tx1 > tmin) {
          tmin = tx1;
          hitAxis = 0;
          hitSign = sign;
        }
        if (tx2 < tmax) tmax = tx2;
      } else if (origin.x < box.min.x || origin.x > box.max.x) {
        continue;
      }

      // Y slab
      if (Number.isFinite(invY)) {
        let ty1 = (box.min.y - origin.y) * invY;
        let ty2 = (box.max.y - origin.y) * invY;
        let sign = -1;
        if (ty1 > ty2) {
          const tmp = ty1;
          ty1 = ty2;
          ty2 = tmp;
          sign = 1;
        }
        if (ty1 > tmin) {
          tmin = ty1;
          hitAxis = 1;
          hitSign = sign;
        }
        if (ty2 < tmax) tmax = ty2;
      } else if (origin.y < box.min.y || origin.y > box.max.y) {
        continue;
      }

      // Z slab
      if (Number.isFinite(invZ)) {
        let tz1 = (box.min.z - origin.z) * invZ;
        let tz2 = (box.max.z - origin.z) * invZ;
        let sign = -1;
        if (tz1 > tz2) {
          const tmp = tz1;
          tz1 = tz2;
          tz2 = tmp;
          sign = 1;
        }
        if (tz1 > tmin) {
          tmin = tz1;
          hitAxis = 2;
          hitSign = sign;
        }
        if (tz2 < tmax) tmax = tz2;
      } else if (origin.z < box.min.z || origin.z > box.max.z) {
        continue;
      }

      if (tmax < 0 || tmin > tmax) continue;
      const t = tmin >= 0 ? tmin : tmax;
      if (t >= 0 && t < closestT) {
        closestT = t;
        hitBox = box;
        hitNormal.set(
          hitAxis === 0 ? hitSign : 0,
          hitAxis === 1 ? hitSign : 0,
          hitAxis === 2 ? hitSign : 0
        );
      }
    }

    if (!hitBox) {
      return {
        hit: false,
        distance: maxDist,
        point: origin.clone().addScaledVector(this._dir, maxDist),
        normal: new THREE.Vector3(0, 1, 0)
      };
    }

    return {
      hit: true,
      distance: closestT,
      point: origin.clone().addScaledVector(this._dir, closestT),
      normal: hitNormal,
      box: hitBox
    };
  }

  /**
   * Returns the highest solid surface Y below `startY` at (x, z).
   */
  public getGroundHeight(
    x: number,
    z: number,
    startY = 200,
    fallback = 0
  ): number {
    const candidates: ColliderBox[] = [];
    this.queryCandidatesXZ(x - 0.1, z - 0.1, x + 0.1, z + 0.1, candidates);

    let bestY = -Infinity;
    for (let i = 0; i < candidates.length; i++) {
      const b = candidates[i];
      if (!this.isSolidForPhysics(b)) continue;
      if (x >= b.min.x && x <= b.max.x && z >= b.min.z && z <= b.max.z) {
        if (b.max.y <= startY + 0.25 && b.max.y > bestY) {
          bestY = b.max.y;
        }
      }
    }

    return bestY > -Infinity ? bestY : fallback;
  }
}
