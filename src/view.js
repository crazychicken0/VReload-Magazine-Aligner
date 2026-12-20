// The 3D view: the hand, the magazine in it with its drag handles, and the vanilla magazine to compare with. Everything is
// in the wrist's space, the LArm_Hand bone's.
import {
    AmbientLight,
    BufferAttribute,
    BufferGeometry,
    CapsuleGeometry,
    Color,
    DirectionalLight,
    DoubleSide,
    Euler,
    Group,
    MathUtils,
    Matrix4,
    Mesh,
    MeshStandardMaterial,
    PerspectiveCamera,
    Quaternion,
    Scene,
    SphereGeometry,
    Vector3,
    WebGLRenderer,
} from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { TransformControls } from "three/addons/controls/TransformControls.js";

import { poseHand, simpleHand } from "./hand.js";
import { bounds, isRound } from "./magazine.js";
import { invert, multiply, withoutScale } from "./math.js";

const toMatrix = (m) => new Matrix4().set(...m);
const fromMatrix = (m) => m.clone().transpose().elements.slice();
const at = (bones, name) => new Vector3(bones[name][3], bones[name][7], bones[name][11]);

/** The hand's own directions: what a person thinks in, not the wrist bone's axes. */
export function handWays(open, grip) {
    const fingers = at(open, "LArm_Finger31").normalize();
    const thumb = at(open, "LArm_Finger21").sub(at(open, "LArm_Finger51"));
    thumb.addScaledVector(fingers, -thumb.dot(fingers)).normalize();
    const palmWay = new Vector3().crossVectors(fingers, thumb);
    // a closed finger's tip is on the palm's side of its knuckle ("open" may be half closed, so not from open to closed)
    if (at(grip, "LArm_Finger33").sub(at(grip, "LArm_Finger31")).dot(palmWay) < 0) {
        palmWay.negate();
    }
    return { fingers, thumb, palm: palmWay };
}

export class View {
    /** onChange({ matrix } or { end }) as the magazine or its end is moved; onGrab() before a drag. */
    constructor(canvas, ways, palmAt, onChange, onGrab) {
        this.ways = ways;
        this.palmAt = new Vector3(...palmAt);
        this.onChange = onChange;
        this.mode = "translate";
        this.main = null;

        this.renderer = new WebGLRenderer({ canvas, antialias: true });
        this.scene = new Scene();
        this.scene.background = new Color(0x14181a);
        this.camera = new PerspectiveCamera(35, 1, 0.5, 500);
        this.camera.up.copy(ways.fingers);
        const light = new DirectionalLight(0xffffff, 2.4);
        light.position.set(6, 8, 10);
        this.camera.add(light);
        this.scene.add(this.camera, new AmbientLight(0xffffff, 1.1));

        this.hand = new Group();
        this.pivot = new Group(); // at the magazine's middle, which it turns about
        this.body = new Group(); // the magazine in it, in its main shape's space
        this.body.matrixAutoUpdate = false;
        this.ghost = new Group();
        this.ghost.matrixAutoUpdate = false;
        this.endMark = new Mesh(new SphereGeometry(0.35, 20, 14), new MeshStandardMaterial({ color: 0xffd23f, emissive: 0x6b4f00, depthTest: false, transparent: true }));
        this.endMark.renderOrder = 2;
        this.body.add(this.endMark);
        this.pivot.add(this.body);
        this.pivot.visible = false;
        this.scene.add(this.hand, this.pivot, this.ghost);

        this.handMaterial = new MeshStandardMaterial({ color: 0xc99778, roughness: 0.75, side: DoubleSide });
        this.bodyMaterial = new MeshStandardMaterial({ color: 0x8fa3ad, roughness: 0.5, metalness: 0.35, side: DoubleSide });
        this.roundMaterial = new MeshStandardMaterial({ color: 0xc9a24a, roughness: 0.4, metalness: 0.5, side: DoubleSide });
        this.ghostMaterial = new MeshStandardMaterial({ color: 0x3be08a, transparent: true, opacity: 0.28, depthWrite: false, side: DoubleSide });

        this.orbit = new OrbitControls(this.camera, canvas);
        this.gizmo = new TransformControls(this.camera, canvas);
        this.gizmo.setSpace("local");
        this.gizmo.setSize(0.8);
        this.scene.add(this.gizmo.getHelper());
        this.gizmo.addEventListener("dragging-changed", (event) => (this.orbit.enabled = !event.value));
        this.gizmo.addEventListener("mouseDown", onGrab);
        this.gizmo.addEventListener("objectChange", () => this.#report(this.mode === "end"));

        new ResizeObserver(() => this.#resize()).observe(canvas.parentElement);
        this.#resize();
        this.look({ palm: 1, thumb: 0.7 });
        this.renderer.setAnimationLoop(() => this.renderer.render(this.scene, this.camera));
    }

    #resize() {
        const { clientWidth, clientHeight } = this.renderer.domElement.parentElement;
        this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
        this.renderer.setSize(clientWidth, clientHeight, false);
        this.camera.aspect = clientWidth / Math.max(1, clientHeight);
        this.camera.updateProjectionMatrix();
    }

    /** Looks at the hand from a side: { palm: 1 } from its palm's, { palm: -1 } from its back's. */
    look(from) {
        const way = new Vector3();
        for (const [name, amount] of Object.entries(from)) {
            way.addScaledVector(this.ways[name], amount);
        }
        this.orbit.target.copy(this.palmAt);
        this.camera.position.copy(this.palmAt).addScaledVector(way.normalize(), 42);
        this.orbit.update();
    }

    #geometry(positions, indices) {
        const geometry = new BufferGeometry();
        geometry.setAttribute("position", new BufferAttribute(positions, 3));
        geometry.setIndex(new BufferAttribute(indices, 1));
        geometry.computeVertexNormals();
        return geometry;
    }

    #empty(group) {
        for (const child of [...group.children]) {
            if (child !== this.endMark) {
                child.geometry.dispose();
                group.remove(child);
            }
        }
    }

    #fill(group, shapes, main, material) {
        const back = invert(main.inRoot);
        for (const shape of shapes) {
            const mesh = new Mesh(this.#geometry(shape.positions, shape.indices), material ?? (shape !== main && isRound(shape) ? this.roundMaterial : this.bodyMaterial));
            mesh.matrixAutoUpdate = false;
            mesh.matrix.copy(toMatrix(multiply(back, shape.inRoot)));
            group.add(mesh);
        }
    }

    /** The hand with its fingers as `bones` has them: the game's mesh, or a simple one without it. */
    showHand(bones, shapes) {
        this.#empty(this.hand);
        if (shapes) {
            const { positions, indices } = poseHand(shapes, bones);
            this.hand.add(new Mesh(this.#geometry(positions, indices), this.handMaterial));
            return;
        }
        for (const [from, to, radius] of simpleHand(bones)) {
            const start = new Vector3(...from);
            const way = new Vector3(...to).sub(start);
            const piece = new Mesh(new CapsuleGeometry(radius, way.length(), 6, 14), this.handMaterial);
            piece.position.copy(start).addScaledVector(way, 0.5);
            piece.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), way.normalize());
            this.hand.add(piece);
        }
    }

    setSeeThrough(on) {
        this.handMaterial.transparent = on;
        this.handMaterial.opacity = on ? 0.4 : 1;
        this.handMaterial.depthWrite = !on;
        this.handMaterial.needsUpdate = true;
    }

    showGhost(shapes, main, rootInWrist) {
        this.#empty(this.ghost);
        if (shapes) {
            this.#fill(this.ghost, shapes, main, this.ghostMaterial);
            this.ghost.matrix.copy(toMatrix(multiply(rootInWrist, main.inRoot)));
            this.ghost.matrixWorldNeedsUpdate = true;
        }
    }

    /** Shows a magazine; none with null. */
    showMagazine(shapes, main) {
        this.#empty(this.body);
        this.main = main;
        this.pivot.visible = !!main;
        if (!main) {
            this.gizmo.detach();
            return;
        }
        this.#fill(this.body, shapes, main);
        this.setMode(this.mode);
    }

    /** Puts the magazine's main shape at a place in the wrist's space (no scale), and its open end at a point of it. */
    place(matrix, end) {
        const { inRoot, positions } = this.main;
        const scale = Math.hypot(inRoot[0], inRoot[4], inRoot[8]);
        const middle = bounds(positions).center.map((v) => v * scale);
        const inWrist = toMatrix(matrix);
        this.pivot.position.set(...middle).applyMatrix4(inWrist);
        this.pivot.quaternion.setFromRotationMatrix(inWrist);
        this.body.matrix.makeScale(scale, scale, scale).setPosition(...middle.map((v) => -v));
        this.endMark.position.set(...end);
        this.endMark.scale.setScalar(1 / scale);
        this.pivot.updateMatrixWorld(true);
    }

    #report(isEnd) {
        this.pivot.updateMatrixWorld(true);
        this.onChange(isEnd ? { end: this.endMark.position.toArray() } : { matrix: withoutScale(fromMatrix(this.body.matrixWorld)) });
    }

    /** What the handles drag: "translate" or "rotate" the magazine, or "end", its open end. */
    setMode(mode) {
        this.mode = mode;
        if (this.main) {
            this.gizmo.setMode(mode === "rotate" ? "rotate" : "translate");
            this.gizmo.attach(mode === "end" ? this.endMark : this.pivot);
        }
    }

    snap(on) {
        this.gizmo.setTranslationSnap(on ? 0.5 : null);
        this.gizmo.setRotationSnap(on ? MathUtils.degToRad(5) : null);
    }

    /** How far the magazine's middle is along a way of the hand, and its turn about an axis in degrees. */
    along(way) {
        return this.pivot.position.dot(this.ways[way]);
    }

    turn(axis) {
        return MathUtils.radToDeg(new Euler().setFromQuaternion(this.pivot.quaternion)[axis]);
    }

    moveTo(way, distance) {
        this.pivot.position.addScaledVector(this.ways[way], distance - this.along(way));
        this.#report(false);
    }

    turnTo(axis, degrees) {
        const euler = new Euler().setFromQuaternion(this.pivot.quaternion);
        euler[axis] = MathUtils.degToRad(degrees);
        this.pivot.quaternion.setFromEuler(euler);
        this.#report(false);
    }

    /** Turns the magazine about its own axis, so a step always goes the same way. */
    turnBy(axis, degrees) {
        const about = new Vector3();
        about[axis] = 1;
        this.pivot.quaternion.multiply(new Quaternion().setFromAxisAngle(about, MathUtils.degToRad(degrees)));
        this.#report(false);
    }

    center() {
        this.pivot.position.copy(this.palmAt).addScaledVector(this.ways.palm, 1.5);
        this.#report(false);
    }
}
