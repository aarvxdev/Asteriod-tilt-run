import * as THREE from 'three';
import type { ProceduralTextureSet } from './textures';

export interface ShipRig {
  root: THREE.Group;
  body: THREE.Group;
  leftFlame: THREE.Mesh;
  rightFlame: THREE.Mesh;
  leftCore: THREE.Mesh;
  rightCore: THREE.Mesh;
  leftNozzlePos: THREE.Vector3;
  rightNozzlePos: THREE.Vector3;
  thrusterLight: THREE.PointLight;
  shieldShell: THREE.Mesh;
  shieldMaterial: THREE.MeshBasicMaterial;
  flameOuterMat: THREE.MeshBasicMaterial;
  flameInnerMat: THREE.MeshBasicMaterial;
  accentMat: THREE.MeshStandardMaterial;
  accentStripMat: THREE.MeshBasicMaterial;
  portNavMat: THREE.MeshBasicMaterial;
  dispose: () => void;
}

/**
 * Builds an 11-part procedural deep-space interceptor oriented forward along -Z.
 * Ceramic warm-ivory primary hull, swept slate-titanium delta wings, burnt-amber trim,
 * glossy clearcoat canopy, machined nacelles, twin thruster bells, and shield dome.
 */
export function createInterceptorShip(textures: ProceduralTextureSet): ShipRig {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  // Materials calibrated with >= 0.25 roughness spread across adjacent silhouettes.
  const hullMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.hullAlbedo,
      bumpMap: textures.hullBump,
      bumpScale: 0.035,
      roughness: 0.48,
      metalness: 0.28,
    }),
  );

  const accentMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xea712e,
      roughness: 0.34,
      metalness: 0.22,
      emissive: 0x3b1200,
      emissiveIntensity: 0.18,
    }),
  );

  const wingMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x2c3444,
      bumpMap: textures.hullBump,
      bumpScale: 0.02,
      roughness: 0.62,
      metalness: 0.64,
    }),
  );

  const metalMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x626c7e,
      roughness: 0.24,
      metalness: 0.86,
    }),
  );

  const gunmetalMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x222834,
      roughness: 0.26,
      metalness: 0.9,
    }),
  );

  const canopyMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0x101c2d,
      roughness: 0.08,
      metalness: 0.22,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      emissive: 0x10283d,
      emissiveIntensity: 0.35,
    }),
  );

  // 1. Primary beveled central fuselage (extruded along Z, tapered with forward nose cone).
  const fuseShape = new THREE.Shape();
  fuseShape.moveTo(-0.56, -0.22);
  fuseShape.lineTo(0.56, -0.22);
  fuseShape.lineTo(0.42, 0.24);
  fuseShape.lineTo(0.16, 0.34);
  fuseShape.lineTo(-0.16, 0.34);
  fuseShape.lineTo(-0.42, 0.24);
  fuseShape.closePath();

  const fuseGeo = trackGeo(
    new THREE.ExtrudeGeometry(fuseShape, {
      depth: 2.35,
      bevelEnabled: true,
      bevelThickness: 0.14,
      bevelSize: 0.07,
      bevelSegments: 2,
      steps: 1,
    }),
  );
  fuseGeo.translate(0, 0, -0.82);
  const fuselage = new THREE.Mesh(fuseGeo, hullMat);
  fuselage.castShadow = true;
  fuselage.receiveShadow = true;
  body.add(fuselage);

  // 2. Tapered armored nose cone pointing along -Z.
  const noseGeo = trackGeo(new THREE.ConeGeometry(0.55, 2.05, 6));
  noseGeo.rotateX(-Math.PI / 2);
  noseGeo.scale(1.06, 0.54, 1);
  const nose = new THREE.Mesh(noseGeo, hullMat);
  nose.position.set(0, -0.02, -1.86);
  nose.castShadow = true;
  body.add(nose);

  // Warm burnt-amber nose prow collar & dorsal livery spine.
  const prowGeo = trackGeo(new THREE.ConeGeometry(0.28, 0.85, 6));
  prowGeo.rotateX(-Math.PI / 2);
  prowGeo.scale(1.05, 0.56, 1);
  const prow = new THREE.Mesh(prowGeo, accentMat);
  prow.position.set(0, -0.02, -2.55);
  body.add(prow);

  const spineGeo = trackGeo(new THREE.BoxGeometry(0.32, 0.14, 1.52));
  const spine = new THREE.Mesh(spineGeo, accentMat);
  spine.position.set(0, 0.37, 0.72);
  body.add(spine);

  // 3. Swept beveled delta main wings (port & starboard).
  const wingShape = new THREE.Shape();
  wingShape.moveTo(0.42, -0.68);
  wingShape.lineTo(2.42, 0.78);
  wingShape.lineTo(2.38, 1.24);
  wingShape.lineTo(0.45, 1.18);
  wingShape.closePath();

  const wingGeo = trackGeo(
    new THREE.ExtrudeGeometry(wingShape, {
      depth: 0.09,
      bevelEnabled: true,
      bevelThickness: 0.03,
      bevelSize: 0.03,
      bevelSegments: 1,
    }),
  );
  wingGeo.rotateX(Math.PI / 2);

  const rightWing = new THREE.Mesh(wingGeo, wingMat);
  rightWing.position.set(0, 0.0, 0.12);
  rightWing.rotation.z = -0.07;
  rightWing.castShadow = true;
  rightWing.receiveShadow = true;
  body.add(rightWing);

  const leftWing = rightWing.clone();
  leftWing.scale.x = -1;
  leftWing.rotation.z = 0.07;
  body.add(leftWing);

  // 4. Outward-canted amber wingtip stabilizer winglets.
  const tipShape = new THREE.Shape();
  tipShape.moveTo(0, 0);
  tipShape.lineTo(0.56, 0.52);
  tipShape.lineTo(0.2, 0.58);
  tipShape.lineTo(-0.34, 0);
  tipShape.closePath();
  const tipGeo = trackGeo(
    new THREE.ExtrudeGeometry(tipShape, {
      depth: 0.055,
      bevelEnabled: true,
      bevelThickness: 0.015,
      bevelSize: 0.015,
      bevelSegments: 1,
    }),
  );
  tipGeo.rotateY(Math.PI / 2);

  const rightTip = new THREE.Mesh(tipGeo, accentMat);
  rightTip.position.set(2.36, -0.14, 1.04);
  rightTip.rotation.z = -0.38;
  body.add(rightTip);

  const leftTip = new THREE.Mesh(tipGeo, accentMat);
  leftTip.position.set(-2.42, -0.14, 1.04);
  leftTip.rotation.z = 0.38;
  body.add(leftTip);

  // 5. Twin canted dorsal tail stabilizers flanking the reactor deck.
  const finShape = new THREE.Shape();
  finShape.moveTo(0, 0);
  finShape.lineTo(0.76, 0.82);
  finShape.lineTo(1.06, 0.78);
  finShape.lineTo(0.86, 0);
  finShape.closePath();
  const finGeo = trackGeo(
    new THREE.ExtrudeGeometry(finShape, {
      depth: 0.06,
      bevelEnabled: true,
      bevelThickness: 0.015,
      bevelSize: 0.015,
      bevelSegments: 1,
    }),
  );
  finGeo.rotateY(-Math.PI / 2);

  const rightFin = new THREE.Mesh(finGeo, hullMat);
  rightFin.position.set(0.46, 0.24, 0.54);
  rightFin.rotation.z = -0.26;
  body.add(rightFin);

  const leftFin = new THREE.Mesh(finGeo, hullMat);
  leftFin.position.set(-0.4, 0.24, 0.54);
  leftFin.rotation.z = 0.26;
  body.add(leftFin);

  // Tail-fin amber tip stripes and recessed rear reactor bulkhead louvers for chase-camera fidelity.
  const finCapGeo = trackGeo(new THREE.BoxGeometry(0.085, 0.08, 0.34));
  const rightFinCap = new THREE.Mesh(finCapGeo, accentMat);
  rightFinCap.position.set(0.67, 1.02, 1.44);
  rightFinCap.rotation.z = -0.26;
  body.add(rightFinCap);

  const leftFinCap = new THREE.Mesh(finCapGeo, accentMat);
  leftFinCap.position.set(-0.67, 1.02, 1.44);
  leftFinCap.rotation.z = 0.26;
  body.add(leftFinCap);

  const transomGeo = trackGeo(new THREE.BoxGeometry(0.84, 0.34, 0.1));
  const transom = new THREE.Mesh(transomGeo, gunmetalMat);
  transom.position.set(0, 0.02, 1.66);
  body.add(transom);

  const ventMat = trackMat(new THREE.MeshBasicMaterial({ color: 0x3ef0ff }));
  const ventBarGeo = trackGeo(new THREE.BoxGeometry(0.46, 0.045, 0.04));
  const ventBar = new THREE.Mesh(ventBarGeo, ventMat);
  ventBar.position.set(0, 0.11, 1.71);
  body.add(ventBar);

  const ventAmberMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xf48c3e }));
  const ventSubGeo = trackGeo(new THREE.BoxGeometry(0.32, 0.035, 0.04));
  const ventSub = new THREE.Mesh(ventSubGeo, ventAmberMat);
  ventSub.position.set(0, -0.05, 1.71);
  body.add(ventSub);

  // 6. Sculpted smoked-obsidian cockpit canopy.
  const canopyGeo = trackGeo(new THREE.SphereGeometry(0.42, 18, 12));
  canopyGeo.scale(0.86, 0.56, 2.05);
  const canopy = new THREE.Mesh(canopyGeo, canopyMat);
  canopy.position.set(0, 0.34, -0.58);
  body.add(canopy);

  // 7. Twin machined titanium side intake nacelles (LatheGeometry).
  const nacellePts = [
    new THREE.Vector2(0.18, -0.95),
    new THREE.Vector2(0.28, -0.68),
    new THREE.Vector2(0.31, 0.15),
    new THREE.Vector2(0.29, 0.85),
    new THREE.Vector2(0.22, 0.98),
  ];
  const nacelleGeo = trackGeo(new THREE.LatheGeometry(nacellePts, 14));
  nacelleGeo.rotateX(Math.PI / 2);

  const leftNacelle = new THREE.Mesh(nacelleGeo, metalMat);
  leftNacelle.position.set(-0.62, -0.02, 0.78);
  body.add(leftNacelle);

  const rightNacelle = new THREE.Mesh(nacelleGeo, metalMat);
  rightNacelle.position.set(0.62, -0.02, 0.78);
  body.add(rightNacelle);

  // 8. Twin heat-blued rear thruster nozzle bells.
  const bellPts = [
    new THREE.Vector2(0.19, 0.0),
    new THREE.Vector2(0.28, 0.18),
    new THREE.Vector2(0.24, 0.42),
    new THREE.Vector2(0.17, 0.44),
  ];
  const bellGeo = trackGeo(new THREE.LatheGeometry(bellPts, 14));
  bellGeo.rotateX(Math.PI / 2);

  const leftBell = new THREE.Mesh(bellGeo, gunmetalMat);
  leftBell.position.set(-0.62, -0.02, 1.62);
  body.add(leftBell);

  const rightBell = new THREE.Mesh(bellGeo, gunmetalMat);
  rightBell.position.set(0.62, -0.02, 1.62);
  body.add(rightBell);

  // 9. Animated twin plasma thruster plumes (origin shifted to bell lip so Z scale shoots backward).
  const flameOuterGeo = trackGeo(new THREE.ConeGeometry(0.21, 1.55, 10, 1, true));
  flameOuterGeo.rotateX(Math.PI / 2);
  flameOuterGeo.translate(0, 0, 0.78);

  const flameInnerGeo = trackGeo(new THREE.ConeGeometry(0.115, 0.96, 8, 1, true));
  flameInnerGeo.rotateX(Math.PI / 2);
  flameInnerGeo.translate(0, 0, 0.48);

  const flameOuterMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xff8b2e,
      transparent: true,
      opacity: 0.88,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );

  const flameInnerMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xfff3cf,
      transparent: true,
      opacity: 0.96,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );

  const leftFlame = new THREE.Mesh(flameOuterGeo, flameOuterMat);
  leftFlame.position.set(-0.62, -0.02, 1.98);
  body.add(leftFlame);

  const rightFlame = new THREE.Mesh(flameOuterGeo, flameOuterMat);
  rightFlame.position.set(0.62, -0.02, 1.98);
  body.add(rightFlame);

  const leftCore = new THREE.Mesh(flameInnerGeo, flameInnerMat);
  leftCore.position.set(-0.62, -0.02, 1.96);
  body.add(leftCore);

  const rightCore = new THREE.Mesh(flameInnerGeo, flameInnerMat);
  rightCore.position.set(0.62, -0.02, 1.96);
  body.add(rightCore);

  // 10. Ventral keel spine + subtle wingtip navigation micro-beacons for clean roll attitude reading.
  const keelGeo = trackGeo(new THREE.BoxGeometry(0.2, 0.16, 1.9));
  const keel = new THREE.Mesh(keelGeo, gunmetalMat);
  keel.position.set(0, -0.34, 0.25);
  body.add(keel);

  const navGeo = trackGeo(new THREE.SphereGeometry(0.065, 8, 8));
  const portNavMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xff9a44 }));
  const stbdNavMat = trackMat(new THREE.MeshBasicMaterial({ color: 0x45f0ff }));

  const portNav = new THREE.Mesh(navGeo, portNavMat);
  portNav.position.set(-2.57, 0.34, 1.12);
  body.add(portNav);

  const stbdNav = new THREE.Mesh(navGeo, stbdNavMat);
  stbdNav.position.set(2.57, 0.34, 1.12);
  body.add(stbdNav);

  // Rear local amber engine spill illuminating metallic wings and grazed boulders.
  const thrusterLight = new THREE.PointLight(0xff9440, 14, 24, 1.7);
  thrusterLight.position.set(0, 0.18, 2.75);
  body.add(thrusterLight);

  // 11. Translucent faceted deflector shield flash shell (hidden at zero opacity until triggered).
  const shieldGeo = trackGeo(new THREE.IcosahedronGeometry(2.65, 1));
  shieldGeo.scale(1.06, 0.62, 1.18);
  const shieldMaterial = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0x3ef0ff,
      wireframe: true,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  const shieldShell = new THREE.Mesh(shieldGeo, shieldMaterial);
  shieldShell.renderOrder = 4;
  shieldShell.visible = false;
  body.add(shieldShell);

  return {
    root,
    body,
    leftFlame,
    rightFlame,
    leftCore,
    rightCore,
    leftNozzlePos: new THREE.Vector3(-0.62, -0.02, 2.02),
    rightNozzlePos: new THREE.Vector3(0.62, -0.02, 2.02),
    thrusterLight,
    shieldShell,
    shieldMaterial,
    flameOuterMat,
    flameInnerMat,
    accentMat,
    accentStripMat: ventAmberMat,
    portNavMat,
    dispose: () => {
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
    },
  };
}
