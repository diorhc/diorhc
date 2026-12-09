import { applyCavityAO } from "./cavityAO";
import type { DecodedMesh } from "./meshCodec";
import { worldPalette } from "./theme";

type Three = typeof import("three");

interface PackedMeshCodec {
  canDecodePackedMesh: boolean;
  loadPackedMesh: (url: string) => Promise<DecodedMesh>;
}

/**
 * Memoji mesh (9,982 vertices): the packed file is 99 KB against the 240 KB
 * glb and needs no glTF loader. Browsers without DecompressionStream (or if
 * it fails) fall back to the glb.
 */
export async function loadMemojiMesh(
  THREE: Three,
  { canDecodePackedMesh, loadPackedMesh }: PackedMeshCodec,
  meshSrc: string,
  glbSrc: string
): Promise<import("three").Object3D> {
  if (canDecodePackedMesh) {
    try {
      const { positions, indices } = await loadPackedMesh(meshSrc);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
      geo.setIndex(new THREE.BufferAttribute(indices, 1));
      const group = new THREE.Group();
      group.add(new THREE.Mesh(geo));
      return group;
    } catch (err) {
      console.warn("Packed memoji failed, loading glb:", err);
    }
  }
  const { GLTFLoader } = await import("three/examples/jsm/loaders/GLTFLoader.js");
  const gltf = await new GLTFLoader().loadAsync(glbSrc);
  return gltf.scene;
}

/**
 * Bakes cavity AO into every mesh, then moves the geometry into pivot-local
 * space (centred, 2.38 units tall) so the sculpt dissolve and the particle
 * morph share exact 1:1 vertices. Geometries are added to `geometries` for
 * disposal. Returns the first mesh's geometry and its AO values.
 */
export function prepareMemojiGeometry(
  THREE: Three,
  meshGroup: import("three").Object3D,
  geometries: Array<import("three").BufferGeometry>
): {
  firstMeshGeo: import("three").BufferGeometry | null;
  aoValues: Float32Array | null;
} {
  let firstMeshGeo: import("three").BufferGeometry | null = null;
  let aoValues: Float32Array | null = null;

  meshGroup.traverse((child) => {
    if ((child as import("three").Mesh).isMesh) {
      const mesh = child as import("three").Mesh;
      const ao = applyCavityAO(THREE, mesh.geometry);
      geometries.push(mesh.geometry);
      if (!firstMeshGeo) {
        firstMeshGeo = mesh.geometry;
        aoValues = ao;
      }
    }
  });

  const rawBox = new THREE.Box3().setFromObject(meshGroup);
  const rawCenter = rawBox.getCenter(new THREE.Vector3());
  const rawSize = rawBox.getSize(new THREE.Vector3());
  const uniformScale = 2.38 / Math.max(rawSize.y, 0.001);

  // Normalize geometry coordinates directly into pivot-local space so
  // sculptMat dissolve & memojiPoints vertex morph share exact 1:1 vertices.
  meshGroup.traverse((child) => {
    if ((child as import("three").Mesh).isMesh) {
      const geo = (child as import("three").Mesh).geometry;
      geo.translate(-rawCenter.x, -rawCenter.y, -rawCenter.z);
      geo.scale(uniformScale, uniformScale, uniformScale);
      geo.computeBoundingBox();
    }
  });
  return { firstMeshGeo, aoValues };
}

/**
 * Titanium sculpt material with a lime Fresnel rim and the laser dissolve
 * patched into MeshPhysicalMaterial; `rimUniforms` drive both every frame.
 */
export function createSculptMaterial(THREE: Three, isLight: boolean) {
  const pal = worldPalette(isLight);
  const rimUniforms = {
    uRimColor: { value: new THREE.Color(pal.rimColor) },
    uRimStrength: { value: pal.rimStrength },
    uDissolve: { value: 0 },
    uTime: { value: 0 },
  };

  const sculptMat = new THREE.MeshPhysicalMaterial({
    ...pal.sculpt,
    vertexColors: true,
    envMapIntensity: pal.envIntensity,
    side: THREE.DoubleSide,
  });

  sculptMat.onBeforeCompile = (shader) => {
    shader.uniforms.uRimColor = rimUniforms.uRimColor;
    shader.uniforms.uRimStrength = rimUniforms.uRimStrength;
    shader.uniforms.uDissolve = rimUniforms.uDissolve;
    shader.uniforms.uTime = rimUniforms.uTime;

    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec3 vLocalPos;`
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        vLocalPos = transformed;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform vec3 uRimColor;
        uniform float uRimStrength;
        uniform float uDissolve;
        uniform float uTime;
        varying vec3 vLocalPos;

        float dissolveHash31(vec3 p3) {
          p3 = fract(p3 * 0.1031);
          p3 += dot(p3, p3.yzx + 33.33);
          return fract((p3.x + p3.y) * p3.z);
        }`
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        vec3 rimN = normalize(vNormal);
        vec3 rimV = normalize(vViewPosition);
        float fresnel = pow(1.0 - clamp(dot(rimN, rimV), 0.0, 1.0), 3.0);
        totalEmissiveRadiance += uRimColor * (fresnel * uRimStrength);

        if (uDissolve > 0.002) {
          float dWave = clamp((vLocalPos.y + 1.19) / 2.38, 0.0, 1.0) * 0.62
            + dissolveHash31(floor(vLocalPos * 22.0)) * 0.22
            + sin(vLocalPos.x * 4.5 + vLocalPos.z * 4.5) * 0.07
            + 0.06;
          float threshold = uDissolve * 1.06;
          if (dWave < threshold - 0.05) discard;
          float edge = smoothstep(threshold - 0.05, threshold + 0.09, dWave);
          float burn = (1.0 - edge) * smoothstep(0.0, 0.07, uDissolve);
          totalEmissiveRadiance += uRimColor * (burn * 3.4);
        }`
      );
  };
  return { sculptMat, rimUniforms };
}
