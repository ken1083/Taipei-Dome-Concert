import * as THREE from "three";

const VIEW_HALF_ANGLE = Math.PI / 4;
const CAMERA_HORIZONTAL_FOV = THREE.MathUtils.degToRad(92);
const VERTICAL_FOV = THREE.MathUtils.degToRad(82);
const STITCH_HALF_ANGLE = CAMERA_HORIZONTAL_FOV / 2 - VIEW_HALF_ANGLE;

export class PanoramaView {
  constructor(renderer, scene) {
    this.renderer = renderer;
    this.scene = scene;
    this.leftCamera = new THREE.PerspectiveCamera(92, 1, .1, 600);
    this.rightCamera = new THREE.PerspectiveCamera(92, 1, .1, 600);
    this.cameraUpAxis = new THREE.Vector3(0, 1, 0);
    this.viewOffset = new THREE.Quaternion();
    this.leftTarget = this.makeTarget();
    this.rightTarget = this.makeTarget();
    this.screenScene = new THREE.Scene();
    this.screenCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, .1, 10);
    this.screenCamera.position.z = 1;
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uLeft: { value: this.leftTarget.texture },
        uRight: { value: this.rightTarget.texture },
        uHorizontalHalfFovTan: { value: Math.tan(CAMERA_HORIZONTAL_FOV / 2) },
        uLeftVerticalHalfFovTan: { value: 1 },
        uRightVerticalHalfFovTan: { value: 1 },
        uVerticalFov: { value: VERTICAL_FOV },
        uStitchHalfAngle: { value: STITCH_HALF_ANGLE }
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, 0.0, 1.0);
        }
      `,
      fragmentShader: `
        uniform sampler2D uLeft;
        uniform sampler2D uRight;
        uniform float uHorizontalHalfFovTan;
        uniform float uLeftVerticalHalfFovTan;
        uniform float uRightVerticalHalfFovTan;
        uniform float uVerticalFov;
        uniform float uStitchHalfAngle;
        varying vec2 vUv;

        vec2 projectView(float azimuth, float elevation, float verticalHalfFovTan) {
          float ndcX = tan(azimuth) / uHorizontalHalfFovTan;
          float ndcY = tan(elevation) / (cos(azimuth) * verticalHalfFovTan);
          return vec2(ndcX, ndcY) * 0.5 + 0.5;
        }

        void main() {
          float azimuth = (vUv.x - 0.5) * 3.141592653589793;
          float elevation = (vUv.y - 0.5) * uVerticalFov;
          vec2 leftUv = projectView(azimuth + 0.7853981633974483, elevation, uLeftVerticalHalfFovTan);
          vec2 rightUv = projectView(azimuth - 0.7853981633974483, elevation, uRightVerticalHalfFovTan);
          vec4 leftColor = texture2D(uLeft, leftUv);
          vec4 rightColor = texture2D(uRight, rightUv);
          float blend = smoothstep(-uStitchHalfAngle, uStitchHalfAngle, azimuth);
          gl_FragColor = mix(leftColor, rightColor, blend);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `
    });
    this.screenQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material);
    this.screenScene.add(this.screenQuad);
    this.setSize();
  }

  makeTarget() {
    return new THREE.WebGLRenderTarget(1, 1, {
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
      stencilBuffer: false
    });
  }

  setSize() {
    const width = Math.max(2, this.renderer.domElement.width);
    const height = Math.max(1, this.renderer.domElement.height);
    const leftWidth = Math.floor(width / 2);
    const rightWidth = width - leftWidth;
    this.leftTarget.setSize(leftWidth, height);
    this.rightTarget.setSize(rightWidth, height);
    for (const [camera, viewWidth] of [[this.leftCamera, leftWidth], [this.rightCamera, rightWidth]]) {
      camera.aspect = viewWidth / height;
      camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(CAMERA_HORIZONTAL_FOV / 2) / camera.aspect));
      camera.updateProjectionMatrix();
    }
    this.material.uniforms.uLeftVerticalHalfFovTan.value = Math.tan(THREE.MathUtils.degToRad(this.leftCamera.fov / 2));
    this.material.uniforms.uRightVerticalHalfFovTan.value = Math.tan(THREE.MathUtils.degToRad(this.rightCamera.fov / 2));
  }

  render(sourceCamera) {
    for (const [camera, offset] of [[this.leftCamera, VIEW_HALF_ANGLE], [this.rightCamera, -VIEW_HALF_ANGLE]]) {
      camera.position.copy(sourceCamera.position);
      camera.quaternion.copy(sourceCamera.quaternion).multiply(this.viewOffset.setFromAxisAngle(this.cameraUpAxis, offset));
      camera.updateMatrixWorld();
    }

    const shadowAutoUpdate = this.renderer.shadowMap.autoUpdate;
    this.renderer.shadowMap.autoUpdate = false;
    try {
      this.renderer.setRenderTarget(this.leftTarget);
      this.renderer.render(this.scene, this.leftCamera);
      this.renderer.setRenderTarget(this.rightTarget);
      this.renderer.render(this.scene, this.rightCamera);
    } finally {
      this.renderer.setRenderTarget(null);
      this.renderer.shadowMap.autoUpdate = shadowAutoUpdate;
    }
    this.renderer.render(this.screenScene, this.screenCamera);
  }

  dispose() {
    this.leftTarget.dispose();
    this.rightTarget.dispose();
    this.screenQuad.geometry.dispose();
    this.material.dispose();
  }
}
