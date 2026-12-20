// Moved to core/program.js (docs/proposals/gl-core.md, phase 1). This file only re-exports it, so the
// layers and tools that import from here keep working; new code imports from core/program.js.
export {
  declareProgram, prewarmPrograms, prewarmDone, warmScenes, takeWarm, compileShader,
  layerProgram, layerProgramAsync, holdCompile, startProgram, programsSettled, buildProgram, warmThrowaway,
} from './core/program.js';
