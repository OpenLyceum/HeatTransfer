import { FIELD_SIMULATION_SETTINGS } from "../../HeatTransferConstants.js";
/**
 * FieldSimulationModel.ts
 *
 * The model every screen composes. It owns one {@link FieldEngine} and the
 * reactive state that drives it, and it knows nothing about how the fields are
 * stored or drawn — a screen's controls bind to Properties here, and the
 * parameters those Properties describe are handed to the engine once per frame.
 *
 * Screens differ only in which Properties they expose to the student and what
 * their {@link FieldSimulationConfig} enables. Nothing about the physics or the
 * substrate is per-screen.
 *
 * On stepping
 * ───────────
 * The engine integrates at its stability-limited substep, so by default this model
 * does not pass it a wall-clock dt. What it passes is a *substep budget*, scaled
 * by the frame's length and the speed control. The consequence is worth stating
 * plainly, because it is a real modelling decision and not an accident: a screen
 * showing copper advances far more simulated seconds per real second than one
 * showing glass, since glass's tiny diffusivity permits a much larger stable
 * step. Both run at the same rate in *diffusion times*, which is the quantity
 * that governs what the field actually looks like. With `sameClockProperty` on (the
 * Conduction screen's default) the model asks for a fixed simulated time instead, so
 * materials can be compared by eye. See doc/model.md.
 */

import { BooleanProperty, DerivedProperty, NumberProperty, Property, type TReadOnlyProperty } from "scenerystack/axon";
import { roundSymmetric, Vector2, Vector2Property } from "scenerystack/dot";
import type { TModel } from "scenerystack/joist";
import { TimeSpeed } from "scenerystack/scenery-phet";
import type { ResolutionPresetId } from "../../HeatTransferConstants.js";
import {
  BRUSH_STRENGTH,
  COOL_BRUSH_TEMPERATURE_K,
  CROSS_SECTION_SAMPLES,
  DEFAULT_BRUSH_RADIUS_FRACTION,
  DEFAULT_FLOW_SPEED,
  HOT_BRUSH_TEMPERATURE_K,
  MAX_CELL_UPDATES_PER_FRAME,
  MAX_FRAME_DT,
  READBACK_FRAME_INTERVAL,
  RESOLUTION_PRESETS,
  SLOW_SPEED_FACTOR,
  SUBSTEPS_PER_FRAME,
} from "../../HeatTransferConstants.js";
import HeatTransferNamespace from "../../HeatTransferNamespace.js";
import { createFieldEngine } from "../field/createFieldEngine.js";
import type { FieldBackendId, FieldEngine } from "../field/FieldEngine.js";
import {
  type BoundaryConditionId,
  type CrossSectionSample,
  FlowPreset,
  type FlowPresetId,
  type InitialConditionId,
  type LayerVisibility,
  type MaterialProperties,
  thermalDiffusivity,
} from "../field/FieldTypes.js";
import {
  DEFAULT_MATERIAL_ID,
  MATERIALS,
  MAX_PRESET_DIFFUSIVITY,
  type MaterialIdValue,
  withAnisotropy,
} from "../field/Materials.js";

/** What a screen turns on. Everything not listed here is identical across screens. */
export type FieldSimulationConfig = {
  /** Whether the advection term is integrated. False on Temperature and Conduction. */
  advectionEnabled: boolean;
  /**
   * Behaviour at the plate edges.
   *
   * Screens with a flow use `periodic`: with insulated edges a uniform stream
   * carries every warm parcel off the downstream side within a few seconds of
   * simulated time and leaves a blank plate, which teaches nothing. Periodic
   * edges make the flow a steady recirculation, so a painted spot keeps
   * travelling and the student can watch it both move and spread.
   */
  boundaryCondition: BoundaryConditionId;
  /** Which layers are visible when the screen opens. */
  defaultLayers: LayerVisibility;
  /** How the temperature field is seeded on load and on Reset All. */
  initialCondition: InitialConditionId;
  /** The flow preset selected on load. */
  initialFlowPreset: FlowPresetId;
  /** Grid resolution to request. */
  resolution: ResolutionPresetId;
  /** Edge length of the field canvas in device pixels. */
  displaySize: number;
  /** Whether the screen starts running. */
  initiallyPlaying: boolean;
  /** What the plate is made of on load and on Reset All. Defaults to copper. */
  initialMaterialId?: MaterialIdValue;
  /** What the brush deposits on load and on Reset All. Defaults to heat. */
  initialBrushMode?: BrushModeId;
  /** Whether the cross-section and its graph are shown on load and on Reset All. */
  initiallyShowsCrossSection?: boolean;
  /** Whether every material runs on the same clock on load and on Reset All (see `sameClockProperty`). */
  initiallySameClock?: boolean;
};

/** What the heat brush is currently depositing. */
export const BrushMode = {
  HEAT: "heat",
  COOL: "cool",
  MATERIAL: "material",
} as const;

export type BrushModeId = (typeof BrushMode)[keyof typeof BrushMode];

export class FieldSimulationModel implements TModel {
  public readonly config: FieldSimulationConfig;

  /** The substrate. Screens read `engine.canvas` and call `engine.render`; nothing else touches it. */
  public readonly engine: FieldEngine;

  /** Which backend was selected, for the status readout. */
  public readonly backend: FieldBackendId;

  /** Cells per side actually allocated, which may be coarser than requested. */
  public readonly effectiveResolution: number;

  /** True when the requested resolution had to be reduced to fit the backend. */
  public readonly resolutionReduced: boolean;

  // ── Clock ───────────────────────────────────────────────────────────────────

  public readonly isPlayingProperty: BooleanProperty;
  public readonly timeSpeedProperty: Property<TimeSpeed>;

  /** Simulated seconds since the last reset. */
  public readonly elapsedTimeProperty: NumberProperty;

  /**
   * When true, each second on screen covers the same simulated time whatever the plate is made of, so
   * heat visibly spreads faster in copper than in glass. When false, each material runs at its own
   * largest stable step, which gives slow materials a much faster clock.
   */
  public readonly sameClockProperty: BooleanProperty;

  /** Most substeps per frame at normal speed; larger on fine grids, whose stable step is shorter. */
  private readonly substepsPerFrame: number;

  // ── Material ────────────────────────────────────────────────────────────────

  public readonly materialIdProperty: Property<MaterialIdValue>;

  /** Ratio of k_x to k_y. 1 is isotropic; only the Materials screen exposes it. */
  public readonly anisotropyProperty: NumberProperty;

  /** Multiplier on conductivity — the "diffusion" control. */
  public readonly diffusionScaleProperty: NumberProperty;

  public readonly boundaryConditionProperty: Property<BoundaryConditionId>;

  // ── Flow ────────────────────────────────────────────────────────────────────

  public readonly flowPresetProperty: Property<FlowPresetId>;

  /** Peak flow speed, in metres per second. */
  public readonly flowSpeedProperty: NumberProperty;

  /** Multiplier on the velocity field — the "flow speed" control on the combined screen. */
  public readonly flowScaleProperty: NumberProperty;

  // ── Visualization layers ────────────────────────────────────────────────────

  public readonly temperatureLayerProperty: BooleanProperty;
  public readonly isothermLayerProperty: BooleanProperty;
  public readonly heatFluxLayerProperty: BooleanProperty;
  public readonly velocityLayerProperty: BooleanProperty;
  public readonly gradientLayerProperty: BooleanProperty;
  public readonly materialLayerProperty: BooleanProperty;

  // ── Tools ───────────────────────────────────────────────────────────────────

  public readonly brushModeProperty: Property<BrushModeId>;

  /** Brush radius as a fraction of the domain's shorter side. */
  public readonly brushRadiusProperty: NumberProperty;

  /** Which material the material brush paints. */
  public readonly paintMaterialIdProperty: Property<MaterialIdValue>;

  /** Probe position in the unit square. */
  public readonly probePositionProperty: Vector2Property;

  /** Temperature under the probe, in kelvin. */
  public readonly probeTemperatureProperty: TReadOnlyProperty<number>;
  private readonly _probeTemperatureProperty: NumberProperty;

  public readonly probeVisibleProperty: BooleanProperty;

  /** Endpoints of the cross-section line, in the unit square. */
  public readonly crossSectionStartProperty: Vector2Property;
  public readonly crossSectionEndProperty: Vector2Property;
  public readonly crossSectionVisibleProperty: BooleanProperty;
  /** Whether the graph draws the heat-flux curve beside the temperature. */
  public readonly fluxCurveVisibleProperty: BooleanProperty;
  public readonly crossSectionSamplesProperty: TReadOnlyProperty<CrossSectionSample[]>;
  private readonly _crossSectionSamplesProperty: Property<CrossSectionSample[]>;

  // ── Readouts ────────────────────────────────────────────────────────────────

  public readonly minTemperatureProperty: NumberProperty;
  public readonly maxTemperatureProperty: NumberProperty;
  public readonly meanTemperatureProperty: NumberProperty;

  /**
   * Peclet number Pe = U L / alpha: the ratio of advective to diffusive
   * transport. Below 1 the field is shaped by conduction, above ~100 by the flow.
   */
  public readonly pecletNumberProperty: TReadOnlyProperty<number>;

  private frameCounter = 0;

  public constructor(config: FieldSimulationConfig) {
    this.config = config;

    const creation = createFieldEngine({
      resolution: config.resolution,
      displaySize: config.displaySize,
    });
    this.engine = creation.engine;
    this.backend = creation.backend;
    this.effectiveResolution = creation.effectiveResolution;
    this.resolutionReduced = creation.resolutionReduced;

    const refinement = (this.effectiveResolution / RESOLUTION_PRESETS.classroom) ** 2;
    const affordable = MAX_CELL_UPDATES_PER_FRAME / (SUBSTEPS_PER_FRAME * this.effectiveResolution ** 2);
    this.substepsPerFrame = SUBSTEPS_PER_FRAME * Math.max(1, Math.min(refinement, affordable));

    this.isPlayingProperty = new BooleanProperty(config.initiallyPlaying);
    this.timeSpeedProperty = new Property<TimeSpeed>(TimeSpeed.NORMAL);
    this.elapsedTimeProperty = new NumberProperty(0, { units: "s" });
    this.sameClockProperty = new BooleanProperty(config.initiallySameClock ?? false);

    this.materialIdProperty = new Property<MaterialIdValue>(config.initialMaterialId ?? DEFAULT_MATERIAL_ID);
    this.anisotropyProperty = new NumberProperty(1);
    this.diffusionScaleProperty = new NumberProperty(1);
    this.boundaryConditionProperty = new Property<BoundaryConditionId>(config.boundaryCondition);

    this.flowPresetProperty = new Property<FlowPresetId>(config.initialFlowPreset);
    this.flowSpeedProperty = new NumberProperty(DEFAULT_FLOW_SPEED, { units: "m/s" });
    this.flowScaleProperty = new NumberProperty(1);

    const layers = config.defaultLayers;
    this.temperatureLayerProperty = new BooleanProperty(layers.temperature);
    this.isothermLayerProperty = new BooleanProperty(layers.isotherms);
    this.heatFluxLayerProperty = new BooleanProperty(layers.heatFlux);
    this.velocityLayerProperty = new BooleanProperty(layers.velocity);
    this.gradientLayerProperty = new BooleanProperty(layers.gradient);
    this.materialLayerProperty = new BooleanProperty(layers.material);

    this.brushModeProperty = new Property<BrushModeId>(config.initialBrushMode ?? BrushMode.HEAT);
    this.brushRadiusProperty = new NumberProperty(DEFAULT_BRUSH_RADIUS_FRACTION);
    this.paintMaterialIdProperty = new Property<MaterialIdValue>("insulator");

    this.probePositionProperty = new Vector2Property(new Vector2(0.5, 0.5));
    this._probeTemperatureProperty = new NumberProperty(this.engine.sampleTemperature(0.5, 0.5), { units: "K" });
    this.probeTemperatureProperty = this._probeTemperatureProperty;
    this.probeVisibleProperty = new BooleanProperty(false);

    this.crossSectionStartProperty = new Vector2Property(
      new Vector2(FIELD_SIMULATION_SETTINGS.CROSS_SECTION_START_U, 0.5),
    );
    this.crossSectionEndProperty = new Vector2Property(new Vector2(FIELD_SIMULATION_SETTINGS.CROSS_SECTION_END_U, 0.5));
    this.crossSectionVisibleProperty = new BooleanProperty(config.initiallyShowsCrossSection ?? false);
    this.fluxCurveVisibleProperty = new BooleanProperty(true);
    this._crossSectionSamplesProperty = new Property<CrossSectionSample[]>([]);
    this.crossSectionSamplesProperty = this._crossSectionSamplesProperty;

    const statistics = this.engine.getStatistics();
    this.minTemperatureProperty = new NumberProperty(statistics.minTemperature, { units: "K" });
    this.maxTemperatureProperty = new NumberProperty(statistics.maxTemperature, { units: "K" });
    this.meanTemperatureProperty = new NumberProperty(statistics.meanTemperature, { units: "K" });

    // Screens with a flow have a plate of one material, so its own diffusivity is the plate's.
    this.pecletNumberProperty = new DerivedProperty(
      [
        this.flowSpeedProperty,
        this.flowScaleProperty,
        this.diffusionScaleProperty,
        this.flowPresetProperty,
        this.materialIdProperty,
      ],
      (speed, flowScale, diffusionScale, preset, materialId) =>
        preset === FlowPreset.NONE
          ? 0
          : (speed * flowScale * this.engine.domain.characteristicLength) /
            (thermalDiffusivity(MATERIALS[materialId]) * diffusionScale),
    );

    // ── Wire the Properties to the engine ─────────────────────────────────────

    this.materialIdProperty.link(() => {
      this.pushMaterial();
    });
    // Unlike a new plate material, a new ratio keeps whatever has been painted.
    this.anisotropyProperty.lazyLink((ratio) => {
      this.engine.setAnisotropy(ratio);
    });
    this.engine.onFieldRead = () => {
      this.refreshReadouts();
    };

    const pushFlow = (): void => {
      this.engine.setFlow(this.flowPresetProperty.value, this.flowSpeedProperty.value);
    };
    this.flowPresetProperty.link(pushFlow);
    this.flowSpeedProperty.link(pushFlow);

    this.probePositionProperty.link((position) => {
      this._probeTemperatureProperty.value = this.engine.sampleTemperature(position.x, position.y);
    });

    const updateCrossSection = (): void => {
      this.refreshCrossSection();
    };
    this.crossSectionStartProperty.link(updateCrossSection);
    this.crossSectionEndProperty.link(updateCrossSection);

    this.engine.resetField(config.initialCondition);
    this.refreshReadouts();
  }

  // ── Derived views of state ──────────────────────────────────────────────────

  /** The material the plate is made of, including its anisotropy ratio. */
  public get material(): MaterialProperties {
    return withAnisotropy(MATERIALS[this.materialIdProperty.value], this.anisotropyProperty.value);
  }

  /** A snapshot of which layers are on, for the engine's render call. */
  public getLayerVisibility(): LayerVisibility {
    return {
      temperature: this.temperatureLayerProperty.value,
      isotherms: this.isothermLayerProperty.value,
      heatFlux: this.heatFluxLayerProperty.value,
      velocity: this.velocityLayerProperty.value,
      gradient: this.gradientLayerProperty.value,
      material: this.materialLayerProperty.value,
    };
  }

  // ── Interaction ─────────────────────────────────────────────────────────────

  /**
   * Applies the active brush at a point in the unit square.
   *
   * One entry point for pointer drags, keyboard activation, and touch alike, so
   * every input route deposits exactly the same stroke.
   */
  public paintAt(u: number, v: number): void {
    const mode = this.brushModeProperty.value;
    const radius = this.brushRadiusProperty.value;

    if (mode === BrushMode.MATERIAL) {
      this.engine.paintMaterial({
        u,
        v,
        radius,
        material: withAnisotropy(MATERIALS[this.paintMaterialIdProperty.value], this.anisotropyProperty.value),
      });
      return;
    }

    this.engine.paintTemperature({
      u,
      v,
      radius,
      temperature: mode === BrushMode.HEAT ? HOT_BRUSH_TEMPERATURE_K : COOL_BRUSH_TEMPERATURE_K,
      strength: BRUSH_STRENGTH,
    });
    this.refreshReadouts();
  }

  /** Returns the temperature field to how the screen opened, leaving every control alone. */
  public clearField(): void {
    this.engine.resetField(this.config.initialCondition);
    this.elapsedTimeProperty.value = 0;
    this.refreshReadouts();
  }

  /** Temperature at a point of the unit square, in kelvin. */
  public temperatureAt(u: number, v: number): number {
    return this.engine.sampleTemperature(u, v);
  }

  /** Re-reads the cross-section line from the engine. */
  public refreshCrossSection(): void {
    const start = this.crossSectionStartProperty.value;
    const end = this.crossSectionEndProperty.value;
    this._crossSectionSamplesProperty.value = this.engine.sampleCrossSection(
      start.x,
      start.y,
      end.x,
      end.y,
      CROSS_SECTION_SAMPLES,
    );
  }

  private refreshProbe(): void {
    const position = this.probePositionProperty.value;
    this._probeTemperatureProperty.value = this.engine.sampleTemperature(position.x, position.y);
  }

  private pushMaterial(): void {
    this.engine.setMaterial(this.material);
  }

  // ── Stepping ────────────────────────────────────────────────────────────────

  public step(dt: number): void {
    if (!this.isPlayingProperty.value) {
      return;
    }
    this.advance(dt);
  }

  /** Advances one frame's worth of simulation regardless of the play/pause state. */
  public stepOnce(): void {
    this.advance(FIELD_SIMULATION_SETTINGS.MANUAL_STEP_SECONDS);
    // While playing, every few frames is often enough; a single step has to show its result.
    this.engine.syncReadouts();
  }

  private advance(dt: number): void {
    if (dt <= 0 || !Number.isFinite(dt)) {
      return;
    }
    const clamped = Math.min(dt, MAX_FRAME_DT);
    const speedFactor = this.timeSpeedProperty.value === TimeSpeed.SLOW ? SLOW_SPEED_FACTOR : 1;

    // Scale the substep budget by how long the frame actually was, so the
    // simulation runs at the same rate on a 30 Hz display as on a 120 Hz one.
    const budget = this.substepsPerFrame * speedFactor * clamped * FIELD_SIMULATION_SETTINGS.REFERENCE_FRAME_RATE;
    const substeps = Math.min(
      Math.max(roundSymmetric(budget), 1),
      this.substepsPerFrame * FIELD_SIMULATION_SETTINGS.MAX_BUDGET_MULTIPLIER,
    );
    // The same clock for all is the fastest material's: no other needs more substeps to keep up with it.
    const duration = this.sameClockProperty.value ? budget * this.engine.diffusionStep(MAX_PRESET_DIFFUSIVITY) : null;

    this.engine.step({
      advectionEnabled: this.config.advectionEnabled && this.flowPresetProperty.value !== FlowPreset.NONE,
      diffusionEnabled: true,
      diffusionScale: this.diffusionScaleProperty.value,
      flowScale: this.flowScaleProperty.value,
      boundaryCondition: this.boundaryConditionProperty.value,
      substeps,
      duration,
    });

    this.elapsedTimeProperty.value = this.engine.simulatedTime;

    // Statistics and the cross-section scan the whole field, and the GPU mirror
    // only refreshes every few frames anyway, so there is nothing to gain from
    // recomputing them more often than the data changes.
    this.frameCounter++;
    if (this.frameCounter % READBACK_FRAME_INTERVAL === 0) {
      this.refreshReadouts();
    }
  }

  private refreshReadouts(): void {
    const statistics = this.engine.getStatistics();
    this.minTemperatureProperty.value = statistics.minTemperature;
    this.maxTemperatureProperty.value = statistics.maxTemperature;
    this.meanTemperatureProperty.value = statistics.meanTemperature;
    this.refreshProbe();
    if (this.crossSectionVisibleProperty.value) {
      this.refreshCrossSection();
    }
  }

  // ── Reset ───────────────────────────────────────────────────────────────────

  public reset(): void {
    this.isPlayingProperty.reset();
    this.timeSpeedProperty.reset();
    this.sameClockProperty.reset();
    this.materialIdProperty.reset();
    this.anisotropyProperty.reset();
    this.diffusionScaleProperty.reset();
    this.boundaryConditionProperty.reset();
    this.flowPresetProperty.reset();
    this.flowSpeedProperty.reset();
    this.flowScaleProperty.reset();

    this.temperatureLayerProperty.reset();
    this.isothermLayerProperty.reset();
    this.heatFluxLayerProperty.reset();
    this.velocityLayerProperty.reset();
    this.gradientLayerProperty.reset();
    this.materialLayerProperty.reset();

    this.brushModeProperty.reset();
    this.brushRadiusProperty.reset();
    this.paintMaterialIdProperty.reset();
    this.probePositionProperty.reset();
    this.probeVisibleProperty.reset();
    this.crossSectionStartProperty.reset();
    this.crossSectionEndProperty.reset();
    this.crossSectionVisibleProperty.reset();
    this.fluxCurveVisibleProperty.reset();

    // The link on the material fires only if the material changed, and painted regions change no Property.
    this.pushMaterial();
    this.engine.resetField(this.config.initialCondition);
    this.elapsedTimeProperty.reset();
    this.frameCounter = 0;
    this.refreshReadouts();
  }

  public dispose(): void {
    this.pecletNumberProperty.dispose();
    this.engine.onFieldRead = null;
    this.engine.dispose();
  }
}

HeatTransferNamespace.register("FieldSimulationModel", FieldSimulationModel);
