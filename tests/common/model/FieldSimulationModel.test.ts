/**
 * FieldSimulationModel.test.ts
 *
 * The model layer: reactive state wired to an engine. Under Vitest there is no
 * WebGPU device, so `createFieldEngine` selects the CPU backend — which is the
 * fallback path a student without WebGPU gets, and therefore worth having
 * covered by the suite in its own right.
 */

import { TimeSpeed } from "scenerystack/scenery-phet";
import { describe, expect, it } from "vitest";
import { FieldBackend } from "../../../src/common/field/FieldEngine.js";
import {
  BoundaryCondition,
  FlowPreset,
  InitialCondition,
  TEMPERATURE_ONLY_LAYERS,
} from "../../../src/common/field/FieldTypes.js";
import { MATERIALS, type MaterialIdValue } from "../../../src/common/field/Materials.js";
import {
  BrushMode,
  type FieldSimulationConfig,
  FieldSimulationModel,
} from "../../../src/common/model/FieldSimulationModel.js";
import { AMBIENT_TEMPERATURE_K, FIELD_VIEW_SIZE, MAX_CPU_RESOLUTION } from "../../../src/HeatTransferConstants.js";

function makeConfig(overrides?: Partial<FieldSimulationConfig>): FieldSimulationConfig {
  return {
    advectionEnabled: false,
    boundaryCondition: BoundaryCondition.INSULATED,
    defaultLayers: TEMPERATURE_ONLY_LAYERS,
    initialCondition: InitialCondition.UNIFORM,
    initialFlowPreset: FlowPreset.NONE,
    resolution: "classroom",
    displaySize: FIELD_VIEW_SIZE,
    initiallyPlaying: true,
    ...overrides,
  };
}

describe("FieldSimulationModel", () => {
  it("does not integrate zero or negative frame durations", () => {
    const model = new FieldSimulationModel(makeConfig());
    model.paintAt(0.5, 0.5);
    const temperature = model.engine.sampleTemperature(0.5, 0.5);
    model.step(0);
    model.step(-1);
    expect(model.elapsedTimeProperty.value).toBe(0);
    expect(model.engine.sampleTemperature(0.5, 0.5)).toBe(temperature);
    model.dispose();
  });

  it("falls back to the CPU backend when there is no GPU device", () => {
    const model = new FieldSimulationModel(makeConfig());
    expect(model.backend).toBe(FieldBackend.CPU);
    model.dispose();
  });

  it("clamps the CPU backend to a grid it can carry on the main thread", () => {
    const model = new FieldSimulationModel(makeConfig({ resolution: "extreme" }));
    expect(model.effectiveResolution).toBeLessThanOrEqual(MAX_CPU_RESOLUTION);
    expect(model.resolutionReduced).toBe(true);
    model.dispose();
  });

  it("does not report a reduction when the request already fits", () => {
    const model = new FieldSimulationModel(makeConfig({ resolution: "classroom" }));
    expect(model.resolutionReduced).toBe(false);
    model.dispose();
  });

  it("stays still while paused and advances while playing", () => {
    const model = new FieldSimulationModel(makeConfig({ initiallyPlaying: false }));
    model.paintAt(0.5, 0.5);
    model.step(1 / 60);
    expect(model.elapsedTimeProperty.value).toBe(0);

    model.isPlayingProperty.value = true;
    model.step(1 / 60);
    expect(model.elapsedTimeProperty.value).toBeGreaterThan(0);
    model.dispose();
  });

  it("advances on a single step even while paused", () => {
    const model = new FieldSimulationModel(makeConfig({ initiallyPlaying: false }));
    model.stepOnce();
    expect(model.elapsedTimeProperty.value).toBeGreaterThan(0);
    model.dispose();
  });

  it("advances less per frame on the slow speed setting", () => {
    const fast = new FieldSimulationModel(makeConfig());
    const slow = new FieldSimulationModel(makeConfig());
    slow.timeSpeedProperty.value = TimeSpeed.SLOW;

    for (let n = 0; n < 10; n++) {
      fast.step(1 / 60);
      slow.step(1 / 60);
    }
    expect(slow.elapsedTimeProperty.value).toBeLessThan(fast.elapsedTimeProperty.value);
    fast.dispose();
    slow.dispose();
  });

  it("pushes a material change through to the engine", () => {
    const model = new FieldSimulationModel(makeConfig());
    model.materialIdProperty.value = "glass";
    model.step(1 / 60);
    const glassStep = model.engine.substepSize;

    model.materialIdProperty.value = "copper";
    model.step(1 / 60);
    expect(model.engine.substepSize).toBeLessThan(glassStep);
    model.dispose();
  });

  it("splits conductivity about the geometric mean when made anisotropic", () => {
    const model = new FieldSimulationModel(makeConfig());
    model.materialIdProperty.value = "copper";
    model.anisotropyProperty.value = 4;

    const material = model.material;
    expect(material.anisotropy).toBe(4);
    // The identity of the material is preserved: sqrt(k_x k_y) is still k.
    expect(Math.sqrt(material.conductivity * 4 * (material.conductivity / 4))).toBeCloseTo(
      MATERIALS.copper.conductivity,
      6,
    );
    model.dispose();
  });

  it("pushes a flow change through to the engine", () => {
    const model = new FieldSimulationModel(makeConfig({ advectionEnabled: true }));
    expect(model.engine.getMaxSpeed()).toBe(0);
    model.flowPresetProperty.value = FlowPreset.UNIFORM;
    expect(model.engine.getMaxSpeed()).toBeCloseTo(model.flowSpeedProperty.value, 9);
    model.dispose();
  });

  it("paints heat, cool, and material through one entry point", () => {
    const model = new FieldSimulationModel(makeConfig());

    model.brushModeProperty.value = BrushMode.HEAT;
    model.paintAt(0.3, 0.3);
    expect(model.engine.sampleTemperature(0.3, 0.3)).toBeGreaterThan(AMBIENT_TEMPERATURE_K);

    model.brushModeProperty.value = BrushMode.COOL;
    model.paintAt(0.7, 0.7);
    expect(model.engine.sampleTemperature(0.7, 0.7)).toBeLessThan(AMBIENT_TEMPERATURE_K);

    // A material stroke must not disturb the temperature it is painted over.
    const before = model.engine.sampleTemperature(0.3, 0.3);
    model.brushModeProperty.value = BrushMode.MATERIAL;
    model.paintAt(0.3, 0.3);
    expect(model.engine.sampleTemperature(0.3, 0.3)).toBeCloseTo(before, 6);
    model.dispose();
  });

  it("tracks the probe temperature as the probe moves", () => {
    const model = new FieldSimulationModel(makeConfig());
    model.paintAt(0.2, 0.2);

    model.probePositionProperty.value = model.probePositionProperty.value.copy().setXY(0.2, 0.2);
    const hot = model.probeTemperatureProperty.value;
    model.probePositionProperty.value = model.probePositionProperty.value.copy().setXY(0.85, 0.85);
    expect(model.probeTemperatureProperty.value).toBeLessThan(hot);
    model.dispose();
  });

  it("reports a Peclet number that rises with flow and falls with diffusion", () => {
    const model = new FieldSimulationModel(makeConfig({ advectionEnabled: true }));
    expect(model.pecletNumberProperty.value).toBe(0); // still

    model.flowPresetProperty.value = FlowPreset.UNIFORM;
    const base = model.pecletNumberProperty.value;
    expect(base).toBeGreaterThan(0);

    model.flowScaleProperty.value = 2;
    expect(model.pecletNumberProperty.value).toBeCloseTo(2 * base, 6);

    model.diffusionScaleProperty.value = 0.5;
    expect(model.pecletNumberProperty.value).toBeCloseTo(4 * base, 6);
    model.dispose();
  });

  it("snapshots exactly the layers whose Properties are true", () => {
    const model = new FieldSimulationModel(makeConfig());
    model.isothermLayerProperty.value = true;
    model.heatFluxLayerProperty.value = true;
    expect(model.getLayerVisibility()).toEqual({
      temperature: true,
      isotherms: true,
      heatFlux: true,
      velocity: false,
      gradient: false,
      material: false,
    });
    model.dispose();
  });

  it("returns everything to its starting state on reset", () => {
    const model = new FieldSimulationModel(makeConfig({ advectionEnabled: true }));

    model.materialIdProperty.value = "wood";
    model.anisotropyProperty.value = 3;
    model.flowPresetProperty.value = FlowPreset.VORTEX;
    model.isothermLayerProperty.value = true;
    model.brushModeProperty.value = BrushMode.COOL;
    model.paintAt(0.5, 0.5);
    model.step(1 / 60);

    model.reset();

    expect(model.materialIdProperty.value).toBe("copper");
    expect(model.anisotropyProperty.value).toBe(1);
    expect(model.flowPresetProperty.value).toBe(FlowPreset.NONE);
    expect(model.isothermLayerProperty.value).toBe(false);
    expect(model.brushModeProperty.value).toBe(BrushMode.HEAT);
    expect(model.elapsedTimeProperty.value).toBe(0);
    expect(model.engine.sampleTemperature(0.5, 0.5)).toBeCloseTo(AMBIENT_TEMPERATURE_K, 3);
    model.dispose();
  });

  it("does not advect when the screen has advection turned off", () => {
    const model = new FieldSimulationModel(makeConfig({ advectionEnabled: false }));
    model.flowPresetProperty.value = FlowPreset.UNIFORM;
    model.paintAt(0.25, 0.5);
    const painted = model.engine.sampleTemperature(0.25, 0.5);

    for (let n = 0; n < 20; n++) {
      model.step(1 / 60);
    }
    // Heat diffuses outward but the peak stays put.
    expect(model.engine.sampleTemperature(0.25, 0.5)).toBeLessThan(painted);
    expect(model.engine.sampleTemperature(0.25, 0.5)).toBeGreaterThan(model.engine.sampleTemperature(0.6, 0.5));
    model.dispose();
  });
});

describe("conservation in a flow", () => {
  it.each([FlowPreset.UNIFORM, FlowPreset.CHANNEL, FlowPreset.VORTEX, FlowPreset.PLUME])(
    "keeps the plate's heat in a %s flow, with no new extremes",
    (preset) => {
      const model = new FieldSimulationModel(
        makeConfig({
          advectionEnabled: true,
          boundaryCondition: BoundaryCondition.PERIODIC,
          initialCondition: InitialCondition.HOT_SPOT,
          initialFlowPreset: preset,
          initialMaterialId: "wood",
        }),
      );
      model.flowSpeedProperty.value = 0.01;
      const before = model.engine.getStatistics();
      for (let n = 0; n < 60; n++) {
        model.step(1 / 60);
      }
      const after = model.engine.getStatistics();
      const excess = (mean: number) => mean - AMBIENT_TEMPERATURE_K;
      expect(excess(after.meanTemperature) / excess(before.meanTemperature)).toBeCloseTo(1, 3);
      expect(after.maxTemperature).toBeLessThanOrEqual(before.maxTemperature + 0.1);
      expect(after.minTemperature).toBeGreaterThanOrEqual(AMBIENT_TEMPERATURE_K - 0.1);
      model.dispose();
    },
  );
});

describe("the same clock for every material", () => {
  function run(materialId: MaterialIdValue, sameClock: boolean) {
    const model = new FieldSimulationModel(
      makeConfig({ initialCondition: InitialCondition.HOT_SPOT, initialMaterialId: materialId }),
    );
    model.sameClockProperty.value = sameClock;
    for (let n = 0; n < 60; n++) {
      model.step(1 / 60);
    }
    const result = { peak: model.engine.getStatistics().maxTemperature, time: model.elapsedTimeProperty.value };
    model.dispose();
    return result;
  }

  it("advances copper and glass by the same time, so copper cools far more", () => {
    const copper = run("copper", true);
    const glass = run("glass", true);
    expect(glass.time).toBeCloseTo(copper.time, 6);
    expect(glass.peak - copper.peak).toBeGreaterThan(20);
  });

  it("leaves copper, the fastest material, at its usual rate", () => {
    expect(run("copper", true).time).toBeCloseTo(run("copper", false).time, 6);
  });

  it("gives slow materials a faster clock when off, so the pictures match", () => {
    const copper = run("copper", false);
    const glass = run("glass", false);
    expect(glass.time).toBeGreaterThan(100 * copper.time);
    expect(glass.peak).toBeCloseTo(copper.peak, 1);
  });
});

describe("reset and painted materials", () => {
  it("restores the configured material, brush and cross-section", () => {
    const model = new FieldSimulationModel(
      makeConfig({
        initialMaterialId: "steel",
        initialBrushMode: BrushMode.MATERIAL,
        initiallyShowsCrossSection: true,
        initiallySameClock: true,
      }),
    );
    model.materialIdProperty.value = "wood";
    model.brushModeProperty.value = BrushMode.COOL;
    model.crossSectionVisibleProperty.value = false;
    model.sameClockProperty.value = false;
    model.reset();
    expect(model.materialIdProperty.value).toBe("steel");
    expect(model.brushModeProperty.value).toBe(BrushMode.MATERIAL);
    expect(model.crossSectionVisibleProperty.value).toBe(true);
    expect(model.sameClockProperty.value).toBe(true);
    model.dispose();
  });

  it("removes painted material on reset even when no material Property changed", () => {
    const model = new FieldSimulationModel(makeConfig({ initialBrushMode: BrushMode.MATERIAL }));
    const conductivityAt = () => fluxPerGradient(model);
    const plain = conductivityAt();
    model.paintAt(0.5, 0.5);
    expect(conductivityAt()).toBeLessThan(plain / 100);
    model.anisotropyProperty.value = 1.5;
    expect(conductivityAt()).toBeLessThan(plain / 100);
    model.reset();
    expect(conductivityAt()).toBeCloseTo(plain, 3);
    model.dispose();
  });

  it("takes long steps again once the fastest material is painted over", () => {
    const model = new FieldSimulationModel(
      makeConfig({ initialMaterialId: "glass", initialBrushMode: BrushMode.MATERIAL }),
    );
    model.stepOnce();
    const glassStep = model.engine.substepSize;
    model.paintMaterialIdProperty.value = "copper";
    model.paintAt(0.5, 0.5);
    model.stepOnce();
    expect(model.engine.substepSize).toBeLessThan(glassStep / 100);
    model.paintMaterialIdProperty.value = "glass";
    model.paintAt(0.5, 0.5);
    model.stepOnce();
    expect(model.engine.substepSize).toBeCloseTo(glassStep, 6);
    model.dispose();
  });

  /** Conductivity at the plate's centre: the flux a hot patch beside it drives, per unit gradient. */
  function fluxPerGradient(model: FieldSimulationModel): number {
    model.engine.resetField(InitialCondition.GRADIENT);
    const [sample] = model.engine.sampleCrossSection(0.5, 0.5, 0.6, 0.5, 2);
    return sample ? Math.abs(sample.flux / sample.gradient) : 0;
  }
});

describe("readouts while paused", () => {
  it("follow painting, clearing and every single step", () => {
    const model = new FieldSimulationModel(makeConfig({ initiallyPlaying: false, initiallyShowsCrossSection: true }));
    const middle = () => model.crossSectionSamplesProperty.value[64]?.temperature ?? 0;
    model.paintAt(0.5, 0.5);
    expect(middle()).toBeGreaterThan(AMBIENT_TEMPERATURE_K + 10);
    expect(model.maxTemperatureProperty.value).toBe(model.engine.getStatistics().maxTemperature);
    const readings = [0, 1, 2].map(() => {
      model.stepOnce();
      return model.probeTemperatureProperty.value;
    });
    expect(new Set(readings).size).toBe(3);
    model.clearField();
    expect(middle()).toBeCloseTo(AMBIENT_TEMPERATURE_K, 3);
    expect(model.elapsedTimeProperty.value).toBe(0);
    model.dispose();
  });
});

describe("Peclet number", () => {
  it("follows the plate's material", () => {
    const model = new FieldSimulationModel(
      makeConfig({ advectionEnabled: true, initialFlowPreset: FlowPreset.UNIFORM }),
    );
    const copper = model.pecletNumberProperty.value;
    model.materialIdProperty.value = "steel";
    expect(model.pecletNumberProperty.value).toBeGreaterThan(20 * copper);
    model.dispose();
  });
});
