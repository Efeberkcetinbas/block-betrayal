import * as THREE from 'three';

const objPos = new THREE.Vector3();
const camPos = new THREE.Vector3();
const camDir = new THREE.Vector3();
const delta = new THREE.Vector3();

/**
 * A player's name tag as plain DOM (no React root of its own).
 *
 * drei's <Html> renders every tag through a separate React root; with React 19 the root of a tag that unmounts
 * inside another render is unmounted later, and it could try to remove a node that was already gone
 * ("removeChild … not a child of this node" when the local player was eliminated). This keeps the same markup,
 * classes, centring and depth ordering, positioned once per frame by the avatar itself.
 */
export class NameTagDom {
  readonly wrap = document.createElement('div');
  readonly tag = document.createElement('div');
  private readonly bot = document.createElement('span');
  private readonly name = document.createElement('span');
  private shown = true;

  constructor() {
    this.wrap.style.cssText = 'position:absolute;top:0;left:0;pointer-events:none;transform-origin:0 0;';
    const centre = document.createElement('div');
    centre.style.cssText = 'position:absolute;transform:translate3d(-50%,-50%,0);pointer-events:none;';
    this.bot.className = 'tag-bot';
    this.tag.append(this.bot, this.name);
    centre.appendChild(this.tag);
    this.wrap.appendChild(centre);
  }

  set(p: { name: string; isBot: boolean; isMe: boolean; connected: boolean; color: string }) {
    this.tag.className = `nametag${p.isMe ? ' me' : ''}${p.connected ? '' : ' dc'}`;
    this.tag.style.borderColor = p.color;
    this.bot.textContent = p.isBot ? 'BOT' : '';
    this.bot.style.display = p.isBot ? '' : 'none';
    this.name.textContent = p.name.replace(/^BOT /, ''); // text only: names are user input
  }

  attach(target: Node | null | undefined) {
    if (target) target.appendChild(this.wrap);
  }

  detach() {
    this.wrap.remove();
  }

  /** Same projection / behind-camera test / z-index range ([30, 0]) as drei's <Html center zIndexRange={[30, 0]}>. */
  update(anchor: THREE.Object3D, camera: THREE.Camera & { near?: number; far?: number }, width: number, height: number) {
    anchor.updateWorldMatrix(true, false);
    camera.updateMatrixWorld();
    objPos.setFromMatrixPosition(anchor.matrixWorld);
    camPos.setFromMatrixPosition(camera.matrixWorld);
    const behind = delta.subVectors(objPos, camPos).angleTo(camera.getWorldDirection(camDir)) > Math.PI / 2;
    if (behind === this.shown) {
      this.shown = !behind;
      this.wrap.style.display = behind ? 'none' : 'block';
    }
    if (behind) return;
    const dist = objPos.distanceTo(camPos);
    const near = camera.near ?? 0.1;
    const far = camera.far ?? 1000;
    const a = (0 - 30) / (far - near);
    this.wrap.style.zIndex = String(Math.round(a * dist - a * far));
    objPos.project(camera);
    const x = (objPos.x * 0.5 + 0.5) * width;
    const y = (-objPos.y * 0.5 + 0.5) * height;
    this.wrap.style.transform = `translate3d(${x}px,${y}px,0)`;
  }
}
