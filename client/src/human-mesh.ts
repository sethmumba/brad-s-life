// Draws the low-poly humans from human-rig.ts as instanced geometry, animated
// from the baked VAT on the GPU (instruction.md step 11.3). One shared shader
// material and one shared texture for every batch, so the main character, the
// NPCs, the crowd and the pedestrians cost four draw calls and one material in
// all. Three.js lives only in /client.
import * as THREE from 'three';
import {
  createHumanMesh,
  HUMAN_CLIPS,
  VAT_FRAMES,
} from './human-rig.ts';
import type { HumanClip, HumanLook } from './human-rig.ts';

export type { HumanClip, HumanLook };

const meshData = createHumanMesh();

// The VAT: one float texel per position/normal component, two texels per vertex.
const vatTexture = new THREE.DataTexture(
  meshData.vat,
  meshData.vatWidth,
  meshData.vatHeight,
  THREE.RGBAFormat,
  THREE.FloatType,
);
vatTexture.minFilter = THREE.NearestFilter;
vatTexture.magFilter = THREE.NearestFilter;
vatTexture.generateMipmaps = false;
vatTexture.needsUpdate = true;

const TROUSERS = new THREE.Color(0x3a3f47);

const vertexShader = /* glsl */ `
  in vec4 aInstance;   // x, z, heading, scale
  in vec2 aAnim;       // clip row base, phase in frames
  in vec2 aPrevAnim;   // the clip being blended away from
  in float aBlend;     // 0 = aPrevAnim, 1 = aAnim
  in float aRegion;
  in vec3 aSkin;
  in vec3 aShirt;
  in vec3 aHair;
  in vec3 aDark;

  uniform sampler2D uVat;
  uniform vec2 uVatSize;
  uniform vec3 uTrousers;

  out vec3 vColor;
  out vec3 vNormal;
  out float vFogDepth;

  // Two texels per vertex: the position, then the normal, both mixed between
  // the two VAT frames either side and the two clips.
  void sampleClip(vec2 anim, out vec3 pos, out vec3 nrm) {
    float f0 = floor(anim.y);
    float f = anim.y - f0;
    float r0 = anim.x + f0;
    float r1 = anim.x + mod(f0 + 1.0, ${VAT_FRAMES.toFixed(1)});
    float tx = (float(gl_VertexID) * 2.0 + 0.5) / uVatSize.x;
    float nx = (float(gl_VertexID) * 2.0 + 1.5) / uVatSize.x;
    vec3 p0 = texture(uVat, vec2(tx, (r0 + 0.5) / uVatSize.y)).xyz;
    vec3 p1 = texture(uVat, vec2(tx, (r1 + 0.5) / uVatSize.y)).xyz;
    vec3 n0 = texture(uVat, vec2(nx, (r0 + 0.5) / uVatSize.y)).xyz;
    vec3 n1 = texture(uVat, vec2(nx, (r1 + 0.5) / uVatSize.y)).xyz;
    pos = mix(p0, p1, f);
    nrm = mix(n0, n1, f);
  }

  void main() {
    vec3 posA;
    vec3 nrmA;
    vec3 posB;
    vec3 nrmB;
    sampleClip(aAnim, posA, nrmA);
    sampleClip(aPrevAnim, posB, nrmB);
    vec3 localPos = mix(posB, posA, aBlend) * aInstance.w;
    vec3 localNrm = normalize(mix(nrmB, nrmA, aBlend));

    float c = cos(aInstance.z);
    float s = sin(aInstance.z);
    vec3 world = vec3(
      localPos.x * c + localPos.z * s,
      localPos.y,
      -localPos.x * s + localPos.z * c
    ) + vec3(aInstance.x, 0.0, aInstance.y);
    vec3 worldNrm = vec3(
      localNrm.x * c + localNrm.z * s,
      localNrm.y,
      -localNrm.x * s + localNrm.z * c
    );

    if (aRegion < 0.5) vColor = aSkin;
    else if (aRegion < 1.5) vColor = aShirt;
    else if (aRegion < 2.5) vColor = uTrousers;
    else if (aRegion < 3.5) vColor = aDark;
    else vColor = aHair;
    vNormal = worldNrm;

    vec4 mv = modelViewMatrix * vec4(world, 1.0);
    vFogDepth = -mv.z;
    gl_Position = projectionMatrix * mv;
  }
`;

const fragmentShader = /* glsl */ `
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform vec3 uHemiSky;
  uniform vec3 uHemiGround;
  uniform float uAmbient;
  uniform vec3 uFogColor;
  uniform float uFogNear;
  uniform float uFogFar;

  in vec3 vColor;
  in vec3 vNormal;
  in float vFogDepth;
  out vec4 fragColor;

  void main() {
    vec3 n = normalize(vNormal);
    // Cheap two-light model, tuned to match the flat Lambert look of the town:
    // a hemisphere ambient, one directional sun, and a floor so a person in
    // shadow still reads instead of turning into a silhouette.
    vec3 hemi = mix(uHemiGround, uHemiSky, n.y * 0.5 + 0.5);
    float sun = max(dot(n, uSunDir), 0.0);
    vec3 light = vec3(uAmbient) + hemi * 0.75 + uSunColor * (0.35 + sun * 0.9);
    vec3 colour = vColor * light;
    float fog = smoothstep(uFogNear, uFogFar, vFogDepth);
    fragColor = vec4(mix(colour, uFogColor, fog), 1.0);
    // The colours are linear working-space; let three encode them to sRGB the
    // same way every other material does.
    fragColor = linearToOutputTexel(fragColor);
  }
`;

const material = new THREE.ShaderMaterial({
  vertexShader,
  fragmentShader,
  glslVersion: THREE.GLSL3,
  uniforms: {
    uVat: { value: vatTexture },
    uVatSize: { value: new THREE.Vector2(meshData.vatWidth, meshData.vatHeight) },
    uTrousers: { value: TROUSERS.clone() },
    uSunDir: { value: new THREE.Vector3(0.4, 0.8, 0.3).normalize() },
    uSunColor: { value: new THREE.Color(0xfff2d0) },
    uHemiSky: { value: new THREE.Color(0xbfd9ee) },
    uHemiGround: { value: new THREE.Color(0x46603a) },
    uAmbient: { value: 0.35 },
    uFogColor: { value: new THREE.Color(0x87b8d8) },
    uFogNear: { value: 40 },
    uFogFar: { value: 140 },
  },
});

/**
 * Light and fog the humans with the same values the scene's sun, hemisphere
 * light and fog use, so they sit in the world rather than on top of it.
 * Called once per frame; writes a handful of uniforms, no allocation.
 */
export function syncHumansWithScene(
  scene: THREE.Scene,
  sun: THREE.DirectionalLight,
  hemi: THREE.HemisphereLight,
): void {
  const u = material.uniforms;
  (u.uSunDir!.value as THREE.Vector3).copy(sun.position).normalize();
  (u.uSunColor!.value as THREE.Color)
    .copy(sun.color)
    .multiplyScalar(Math.min(1, sun.intensity / 2.2));  (u.uHemiSky!.value as THREE.Color).copy(hemi.color).multiplyScalar(hemi.intensity);
  (u.uHemiGround!.value as THREE.Color)
    .copy(hemi.groundColor)
    .multiplyScalar(hemi.intensity);
  if (scene.fog instanceof THREE.Fog) {
    (u.uFogColor!.value as THREE.Color).copy(scene.fog.color);
    u.uFogNear!.value = scene.fog.near;
    u.uFogFar!.value = scene.fog.far;
  }
}

export interface HumanBatch {
  /** Add this to the scene; position/rotation/scale of the object also apply. */
  mesh: THREE.Mesh;
  /** Draw only the first `count` instances. */
  setCount(count: number): void;
  /** Place one instance this frame. */
  setInstance(
    index: number,
    x: number,
    z: number,
    heading: number,
    scale: number,
  ): void;
  /** Retarget one instance's animation, crossfading from the previous clip. */
  setAnim(index: number, clip: HumanClip, phase: number, prevClip?: HumanClip, prevPhase?: number, blend?: number): void;
  /** Skin, hair and clothing tint for one instance (set once per person). */
  setLook(index: number, look: HumanLook): void;
  /** Upload the attributes written this frame. */
  upload(): void;
}

/** Clip index, so one instance stores its row base rather than a string. */
export function clipRow(clip: HumanClip): number {
  return HUMAN_CLIPS.indexOf(clip) * VAT_FRAMES;
}

export function createHumanBatch(capacity: number): HumanBatch {
  const geometry = new THREE.InstancedBufferGeometry();
  // The rest positions are only used for bounds and the vertex count; the
  // shader reads the VAT instead.
  const positions = new THREE.BufferAttribute(meshData.positions, 3);
  geometry.setAttribute('position', positions);
  const regions = new THREE.BufferAttribute(meshData.regions, 1);
  geometry.setAttribute('aRegion', regions);

  const instance = new THREE.InstancedBufferAttribute(
    new Float32Array(capacity * 4),
    4,
  );
  const anim = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 2), 2);
  const prevAnim = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 2), 2);
  const blend = new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1);
  const skin = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
  const shirt = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
  const hair = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
  const dark = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
  for (const attr of [instance, anim, prevAnim, blend, skin, shirt, hair, dark]) {
    attr.setUsage(THREE.DynamicDrawUsage);
  }
  geometry.setAttribute('aInstance', instance);
  geometry.setAttribute('aAnim', anim);
  geometry.setAttribute('aPrevAnim', prevAnim);
  geometry.setAttribute('aBlend', blend);
  geometry.setAttribute('aSkin', skin);
  geometry.setAttribute('aShirt', shirt);
  geometry.setAttribute('aHair', hair);
  geometry.setAttribute('aDark', dark);
  geometry.instanceCount = 0;
  // Bounds cover the whole town; the mesh is never culled, which is cheaper
  // than rebuilding bounds as instances move.
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);

  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.name = 'humans';

  // Scratch colour to convert a look's hex into attribute channels.
  const colour = new THREE.Color();

  const batch: HumanBatch = {
    mesh,
    setCount(count: number) {
      geometry.instanceCount = Math.min(count, capacity);
    },
    setInstance(index, x, z, heading, scale) {
      instance.array[index * 4] = x;
      instance.array[index * 4 + 1] = z;
      instance.array[index * 4 + 2] = heading;
      instance.array[index * 4 + 3] = scale;
    },
    setAnim(index, clip, phase, prevClip, prevPhase, t = 1) {
      const row = clipRow(clip);
      anim.array[index * 2] = row;
      // The shader counts frames from 0..VAT_FRAMES within the clip's rows.
      anim.array[index * 2 + 1] =
        (((phase % 1) + 1) % 1) * VAT_FRAMES;
      const prev = prevClip ?? clip;
      prevAnim.array[index * 2] = clipRow(prev);
      prevAnim.array[index * 2 + 1] =
        ((((prevPhase ?? phase) % 1) + 1) % 1) * VAT_FRAMES;
      blend.array[index] = t;
    },
    setLook(index, look) {
      colour.setHex(look.skin, THREE.SRGBColorSpace);
      skin.array[index * 3] = colour.r;
      skin.array[index * 3 + 1] = colour.g;
      skin.array[index * 3 + 2] = colour.b;
      colour.setHex(look.shirt, THREE.SRGBColorSpace);
      shirt.array[index * 3] = colour.r;
      shirt.array[index * 3 + 1] = colour.g;
      shirt.array[index * 3 + 2] = colour.b;
      colour.setHex(look.hair, THREE.SRGBColorSpace);
      hair.array[index * 3] = colour.r;
      hair.array[index * 3 + 1] = colour.g;
      hair.array[index * 3 + 2] = colour.b;
      colour.setHex(look.dark, THREE.SRGBColorSpace);
      dark.array[index * 3] = colour.r;
      dark.array[index * 3 + 1] = colour.g;
      dark.array[index * 3 + 2] = colour.b;
    },
    upload() {
      instance.needsUpdate = true;
      anim.needsUpdate = true;
      prevAnim.needsUpdate = true;
      blend.needsUpdate = true;
      skin.needsUpdate = true;
      shirt.needsUpdate = true;
      hair.needsUpdate = true;
      dark.needsUpdate = true;
    },
  };
  // Trousers are the same for everyone this step; one uniform keeps it cheap.
  return batch;
}

/** Shared so a step check can count the human material among the town's. */
export const HUMAN_MATERIAL = material;
