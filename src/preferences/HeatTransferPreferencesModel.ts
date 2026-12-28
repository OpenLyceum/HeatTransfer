/**
 * HeatTransferPreferencesModel.ts
 *
 * Model for the simulation-specific preferences shown in Preferences →
 * Simulation. Each preference Property takes its initial value from the
 * corresponding query parameter in heatTransferQueryParameters.
 *
 * Resolution is a preference rather than an in-screen control on purpose: it
 * changes how much GPU memory the fields occupy and how much work a frame is, so
 * it belongs with the other machine-shaped settings and not next to the physics
 * controls. A screen reads it when its model is built, so changing it takes
 * effect on the next screen load rather than reallocating textures underneath a
 * running simulation.
 */

import { BooleanProperty, StringUnionProperty } from "scenerystack/axon";
import { QueryStringMachine } from "scenerystack/query-string-machine";
import type { Tandem } from "scenerystack/tandem";
import { RESOLUTION_PRESET_ORDER, type ResolutionPresetId } from "../HeatTransferConstants.js";
import HeatTransferNamespace from "../HeatTransferNamespace.js";
import heatTransferQueryParameters from "./heatTransferQueryParameters.js";

const RESOLUTION_STORAGE_KEY = "heat-transfer.resolution";

/** The resolution from the URL if it names one, else the one chosen on an earlier visit, else the default. */
function initialResolution(): ResolutionPresetId {
  const fromUrl = heatTransferQueryParameters.resolution as ResolutionPresetId;
  if (QueryStringMachine.containsKey("resolution")) {
    return fromUrl;
  }
  try {
    const stored = localStorage.getItem(RESOLUTION_STORAGE_KEY);
    return RESOLUTION_PRESET_ORDER.find((preset) => preset === stored) ?? fromUrl;
  } catch {
    return fromUrl;
  }
}

export class HeatTransferPreferencesModel {
  /**
   * Grid resolution the field engines request when a screen's model is built.
   *
   * A `StringUnionProperty` rather than a plain `Property<ResolutionPresetId>`:
   * it carries the valid-values list and the PhET-iO value type that a
   * tandem-registered Property requires, and it asserts on a bad value instead of
   * letting a typo reach `RESOLUTION_PRESETS` and produce `undefined` cells.
   */
  public readonly resolutionProperty: StringUnionProperty<ResolutionPresetId>;

  /** Whether the backend and grid-size readout is shown under the field. */
  public readonly showFieldStatusProperty: BooleanProperty;

  public constructor(tandem?: Tandem) {
    this.resolutionProperty = new StringUnionProperty<ResolutionPresetId>(initialResolution(), {
      validValues: RESOLUTION_PRESET_ORDER,
      ...(tandem && { tandem: tandem.createTandem("resolutionProperty") }),
    });

    // Engines are built once per page load, so the choice has to outlive the reload that applies it.
    this.resolutionProperty.lazyLink((resolution) => {
      try {
        localStorage.setItem(RESOLUTION_STORAGE_KEY, resolution);
      } catch {
        // Storage is unavailable (private browsing, blocked site data): the choice lasts for this page only.
      }
    });

    this.showFieldStatusProperty = new BooleanProperty(
      heatTransferQueryParameters.showFieldStatus,
      tandem ? { tandem: tandem.createTandem("showFieldStatusProperty") } : undefined,
    );
  }

  public reset(): void {
    this.resolutionProperty.reset();
    this.showFieldStatusProperty.reset();
  }
}

HeatTransferNamespace.register("HeatTransferPreferencesModel", HeatTransferPreferencesModel);
