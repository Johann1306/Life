import * as THREE from 'three';

// Minimal spherical orbit controls, no external deps beyond three core.
export class OrbitControlsMinimal {
  constructor(camera, domElement, {
    target = new THREE.Vector3(),
    minDistance = 2,
    maxDistance = 20,
    minPolar = 0.1,
    maxPolar = Math.PI / 2 - 0.05,
    rotateSpeed = 0.005,
    zoomSpeed = 1.1,
  } = {}) {
    this.camera = camera;
    this.domElement = domElement;
    this.target = target.clone();
    Object.assign(this, { minDistance, maxDistance, minPolar, maxPolar, rotateSpeed, zoomSpeed });

    // Spherical state: radius, phi (from +Y), theta (around +Y).
    const offset = new THREE.Vector3().subVectors(camera.position, this.target);
    this.radius = THREE.MathUtils.clamp(offset.length() || minDistance, minDistance, maxDistance);
    this.phi = THREE.MathUtils.clamp(Math.acos(THREE.MathUtils.clamp(offset.y / (offset.length() || 1), -1, 1)), minPolar, maxPolar);
    this.theta = Math.atan2(offset.x, offset.z);

    this._dragging = false;
    this._pointerId = null;
    this._last = { x: 0, y: 0 };

    this._onDown = this._onDown.bind(this);
    this._onMove = this._onMove.bind(this);
    this._onUp = this._onUp.bind(this);
    this._onWheel = this._onWheel.bind(this);

    domElement.addEventListener('pointerdown', this._onDown);
    domElement.addEventListener('pointermove', this._onMove);
    domElement.addEventListener('pointerup', this._onUp);
    domElement.addEventListener('pointercancel', this._onUp);
    domElement.addEventListener('lostpointercapture', this._onUp);
    domElement.addEventListener('wheel', this._onWheel, { passive: false });
    domElement.style.touchAction = 'none';

    this.update();
  }

  _onDown(e) {
    if (e.button !== 0 || this._dragging) return;
    this._dragging = true;
    this._pointerId = e.pointerId;
    this._last = { x: e.clientX, y: e.clientY };
    this.domElement.setPointerCapture?.(e.pointerId);
  }

  _onMove(e) {
    if (!this._dragging || e.pointerId !== this._pointerId) return;
    const dx = e.clientX - this._last.x;
    const dy = e.clientY - this._last.y;
    this._last = { x: e.clientX, y: e.clientY };
    this.theta -= dx * this.rotateSpeed;
    this.phi = THREE.MathUtils.clamp(this.phi - dy * this.rotateSpeed, this.minPolar, this.maxPolar);
    this.update();
  }

  _onUp(e) {
    if (e && this._pointerId !== null && e.pointerId !== this._pointerId) return;
    const id = this._pointerId;
    this._dragging = false;
    this._pointerId = null;
    if (id !== null) this.domElement.releasePointerCapture?.(id);
  }

  _onWheel(e) {
    e.preventDefault();
    const factor = e.deltaY > 0 ? this.zoomSpeed : 1 / this.zoomSpeed;
    this.radius = THREE.MathUtils.clamp(this.radius * factor, this.minDistance, this.maxDistance);
    this.update();
  }

  // Spherical -> cartesian offset -> camera position + lookAt.
  update() {
    const sinPhi = Math.sin(this.phi);
    this.camera.position.set(
      this.target.x + this.radius * sinPhi * Math.sin(this.theta),
      this.target.y + this.radius * Math.cos(this.phi),
      this.target.z + this.radius * sinPhi * Math.cos(this.theta),
    );
    this.camera.lookAt(this.target);
  }

  dispose() {
    const d = this.domElement;
    d.removeEventListener('pointerdown', this._onDown);
    d.removeEventListener('pointermove', this._onMove);
    d.removeEventListener('pointerup', this._onUp);
    d.removeEventListener('pointercancel', this._onUp);
    d.removeEventListener('lostpointercapture', this._onUp);
    d.removeEventListener('wheel', this._onWheel);
    this._dragging = false;
    this._pointerId = null;
  }
}