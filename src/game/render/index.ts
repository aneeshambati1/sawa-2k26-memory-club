export { GameRenderer, detectSoftwareGl } from "./GameRenderer";
export { SceneManager } from "./SceneManager";
export { LightingManager } from "./LightingManager";
export { ShadowManager } from "./ShadowManager";
export { MaterialManager, heightCanvasToNormalTexture } from "./MaterialManager";
export { PostProcessingManager } from "./PostProcessingManager";
export { RenderPipeline } from "./RenderPipeline";
export { PerformanceManager } from "./PerformanceManager";
export { AnimationManager } from "./AnimationManager";
export {
  createSkyDomeMaterial,
  createWaterMaterial,
  createPortalEnergyMaterial,
  attachFoliageWind,
} from "./shaders";
