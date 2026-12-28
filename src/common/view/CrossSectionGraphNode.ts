import { roundSymmetric, toFixed } from "scenerystack/dot";
import { CROSS_SECTION_GRAPH_NODE_SETTINGS } from "../../HeatTransferConstants.js";
/**
 * CrossSectionGraphNode.ts
 *
 * T(s) — and optionally q_s(s) — along the cross-section line.
 *
 * Two curves on one set of axes, with two different vertical scales, is usually a
 * bad idea. Here it earns its place: the whole point is that the flux curve is
 * the *negative slope* of the temperature curve times k, so seeing q peak exactly
 * where T is steepest, and cross zero exactly where T turns over, is the
 * demonstration. The temperature axis is fixed to the legend's range so the curve
 * can be read against the colours on the field; the flux axis autoscales, since
 * its magnitude changes by decades with the material.
 */

import { DerivedProperty, PatternStringProperty, type TReadOnlyProperty } from "scenerystack/axon";
import { Shape } from "scenerystack/kite";
import { Node, type NodeOptions, Path, Rectangle, Text } from "scenerystack/scenery";
import { PhetFont } from "scenerystack/scenery-phet";
import HeatTransferColors from "../../HeatTransferColors.js";
import {
  KELVIN_TO_CELSIUS_OFFSET,
  MAX_TEMPERATURE_K,
  MIN_TEMPERATURE_K,
  SMALL_FONT_SIZE,
} from "../../HeatTransferConstants.js";
import HeatTransferNamespace from "../../HeatTransferNamespace.js";
import { StringManager } from "../../i18n/StringManager.js";
import type { CrossSectionSample } from "../field/FieldTypes.js";
import type { FieldSimulationModel } from "../model/FieldSimulationModel.js";
import { panelReadout } from "./ControlFactory.js";
import { formatCelsiusRounded, formatFlux } from "./formatters.js";

/** Padding inside the plot frame, in view coordinates. */
const PLOT_MARGIN = {
  left: CROSS_SECTION_GRAPH_NODE_SETTINGS.PLOT_MARGIN_LEFT,
  right: CROSS_SECTION_GRAPH_NODE_SETTINGS.PLOT_MARGIN_RIGHT,
  top: CROSS_SECTION_GRAPH_NODE_SETTINGS.PLOT_MARGIN_TOP,
  bottom: CROSS_SECTION_GRAPH_NODE_SETTINGS.PLOT_MARGIN_BOTTOM,
};

/** Number of horizontal gridlines. */
const GRIDLINE_COUNT: number = CROSS_SECTION_GRAPH_NODE_SETTINGS.GRIDLINE_COUNT;

const MILLIMETRES_PER_METRE = 1000;

/** The largest heat flux along the line, W/m^2, ignoring direction. */
function peakFlux(samples: readonly CrossSectionSample[]): number {
  return samples.reduce((peak, sample) => Math.max(peak, Math.abs(sample.flux)), 0);
}

export type CrossSectionGraphNodeOptions = NodeOptions & {
  width: number;
  height: number;
  /** Whether to draw the flux curve alongside the temperature curve. */
  showFluxProperty?: TReadOnlyProperty<boolean>;
};

export class CrossSectionGraphNode extends Node {
  private readonly temperatureCurve: Path;
  private readonly fluxCurve: Path;
  private readonly plotWidth: number;
  private readonly plotHeight: number;

  public constructor(model: FieldSimulationModel, providedOptions: CrossSectionGraphNodeOptions) {
    super();

    const strings = StringManager.getInstance();
    const graph = strings.getGraphStrings();

    const { width, height } = providedOptions;
    this.plotWidth = width - PLOT_MARGIN.left - PLOT_MARGIN.right;
    this.plotHeight = height - PLOT_MARGIN.top - PLOT_MARGIN.bottom;

    // ── Frame ─────────────────────────────────────────────────────────────────

    const background = new Rectangle(
      0,
      0,
      width,
      height,
      CROSS_SECTION_GRAPH_NODE_SETTINGS.BACKGROUND_CORNER_X,
      CROSS_SECTION_GRAPH_NODE_SETTINGS.BACKGROUND_CORNER_Y,
      {
        fill: HeatTransferColors.graphBackgroundColorProperty,
        stroke: HeatTransferColors.panelBorderColorProperty,
      },
    );
    this.addChild(background);

    const plot = new Node({ x: PLOT_MARGIN.left, y: PLOT_MARGIN.top });
    this.addChild(plot);

    const gridShape = new Shape();
    for (let n = 0; n <= GRIDLINE_COUNT; n++) {
      const y = (this.plotHeight * n) / GRIDLINE_COUNT;
      gridShape.moveTo(0, y).lineTo(this.plotWidth, y);
    }
    plot.addChild(
      new Path(gridShape, {
        stroke: HeatTransferColors.graphAxisColorProperty,
        lineWidth: CROSS_SECTION_GRAPH_NODE_SETTINGS.CONSTRUCTOR_LINE_WIDTH,
        opacity: CROSS_SECTION_GRAPH_NODE_SETTINGS.CONSTRUCTOR_OPACITY,
      }),
    );

    // Temperature axis ticks, in degrees Celsius, matching the legend's range.
    for (let n = 0; n <= GRIDLINE_COUNT; n++) {
      const fraction = n / GRIDLINE_COUNT;
      const kelvin = MIN_TEMPERATURE_K + (1 - fraction) * (MAX_TEMPERATURE_K - MIN_TEMPERATURE_K);
      plot.addChild(
        new Text(`${roundSymmetric(kelvin - KELVIN_TO_CELSIUS_OFFSET)}`, {
          font: new PhetFont(SMALL_FONT_SIZE - 1),
          fill: HeatTransferColors.graphAxisColorProperty,
          right: CROSS_SECTION_GRAPH_NODE_SETTINGS.CONSTRUCTOR_RIGHT,
          centerY: (this.plotHeight * n) / GRIDLINE_COUNT,
        }),
      );
    }

    // ── Curves ────────────────────────────────────────────────────────────────

    this.fluxCurve = new Path(null, {
      stroke: HeatTransferColors.fluxCurveColorProperty,
      lineWidth: CROSS_SECTION_GRAPH_NODE_SETTINGS.FLUX_CURVE_LINE_WIDTH,
      lineDash: [CROSS_SECTION_GRAPH_NODE_SETTINGS.CONSTRUCTOR_LINE_DASH_DASH, 3],
    });
    this.temperatureCurve = new Path(null, {
      stroke: HeatTransferColors.temperatureCurveColorProperty,
      lineWidth: CROSS_SECTION_GRAPH_NODE_SETTINGS.TEMPERATURE_CURVE_LINE_WIDTH,
    });
    plot.addChild(this.fluxCurve);
    plot.addChild(this.temperatureCurve);

    // ── Labels ────────────────────────────────────────────────────────────────

    const title = panelReadout(graph.titleStringProperty);
    title.left = PLOT_MARGIN.left;
    title.bottom = CROSS_SECTION_GRAPH_NODE_SETTINGS.TITLE_BOTTOM;
    this.addChild(title);

    const xAxisLabel = panelReadout(graph.distanceAxisStringProperty);
    xAxisLabel.centerX = PLOT_MARGIN.left + this.plotWidth / 2;
    xAxisLabel.top = height - PLOT_MARGIN.bottom + CROSS_SECTION_GRAPH_NODE_SETTINGS.CONSTRUCTOR_TOP_OFFSET;
    this.addChild(xAxisLabel);

    const yAxisLabel = new Text(graph.temperatureAxisStringProperty, {
      font: new PhetFont(SMALL_FONT_SIZE - 1),
      fill: HeatTransferColors.temperatureCurveColorProperty,
      rotation: -Math.PI / 2,
      right: CROSS_SECTION_GRAPH_NODE_SETTINGS.Y_AXIS_LABEL_RIGHT,
      centerY: PLOT_MARGIN.top + this.plotHeight / 2,
    });
    this.addChild(yAxisLabel);

    // ── Data ──────────────────────────────────────────────────────────────────

    // Distance ticks at both ends of the line, in millimetres; the axis label sits between them.
    const lengthProperty = new DerivedProperty(
      [model.crossSectionSamplesProperty],
      (samples) => (samples[samples.length - 1]?.distance ?? 0) * MILLIMETRES_PER_METRE,
    );
    for (const fraction of [0, 1]) {
      const tick = new Text(new DerivedProperty([lengthProperty], (length) => toFixed(length * fraction, 0)), {
        font: new PhetFont(SMALL_FONT_SIZE - 1),
        fill: HeatTransferColors.graphAxisColorProperty,
      });
      tick.boundsProperty.link(() => {
        tick.centerX = this.plotWidth * fraction;
        tick.top = this.plotHeight + CROSS_SECTION_GRAPH_NODE_SETTINGS.CONSTRUCTOR_TOP_OFFSET;
      });
      plot.addChild(tick);
    }

    // The flux curve rescales to its own peak, so say what that peak is.
    const showFluxProperty = providedOptions.showFluxProperty;
    const peakFluxStringProperty = new PatternStringProperty(graph.peakFluxStringProperty, {
      value: new DerivedProperty([model.crossSectionSamplesProperty], (samples) => formatFlux(peakFlux(samples))),
    });
    const peakFluxLabel = new Text(peakFluxStringProperty, {
      font: new PhetFont(SMALL_FONT_SIZE),
      fill: HeatTransferColors.fluxCurveColorProperty,
      maxWidth: width / 2,
      ...(showFluxProperty && { visibleProperty: showFluxProperty }),
    });
    peakFluxLabel.boundsProperty.link(() => {
      peakFluxLabel.right = width - PLOT_MARGIN.right;
      peakFluxLabel.bottom = CROSS_SECTION_GRAPH_NODE_SETTINGS.TITLE_BOTTOM;
    });
    this.addChild(peakFluxLabel);

    this.accessibleParagraph = new PatternStringProperty(
      strings.getConductionA11yStrings().crossSectionDescriptionStringProperty,
      {
        length: new DerivedProperty([lengthProperty], (length) => toFixed(length, 0)),
        min: new DerivedProperty([model.crossSectionSamplesProperty], (samples) =>
          formatCelsiusRounded(samples.reduce((low, sample) => Math.min(low, sample.temperature), MAX_TEMPERATURE_K)),
        ),
        max: new DerivedProperty([model.crossSectionSamplesProperty], (samples) =>
          formatCelsiusRounded(samples.reduce((high, sample) => Math.max(high, sample.temperature), MIN_TEMPERATURE_K)),
        ),
        flux: new DerivedProperty([model.crossSectionSamplesProperty], (samples) => formatFlux(peakFlux(samples))),
      },
    );

    model.crossSectionSamplesProperty.link((samples) => {
      this.updateCurves(samples, showFluxProperty?.value ?? false);
    });
    showFluxProperty?.link((show) => {
      this.updateCurves(model.crossSectionSamplesProperty.value, show);
    });

    this.mutate(providedOptions);
  }

  private updateCurves(samples: readonly CrossSectionSample[], showFlux: boolean): void {
    if (samples.length < 2) {
      this.temperatureCurve.shape = null;
      this.fluxCurve.shape = null;
      return;
    }

    const lastSample = samples[samples.length - 1];
    const totalDistance = lastSample ? lastSample.distance : 1;
    const xOf = (distance: number): number => (totalDistance > 0 ? (distance / totalDistance) * this.plotWidth : 0);

    // Temperature: fixed scale, matching the legend.
    const temperatureSpan = MAX_TEMPERATURE_K - MIN_TEMPERATURE_K;
    const temperatureShape = new Shape();
    samples.forEach((sample, index) => {
      const fraction = (sample.temperature - MIN_TEMPERATURE_K) / temperatureSpan;
      const y = this.plotHeight * (1 - Math.min(1, Math.max(0, fraction)));
      if (index === 0) {
        temperatureShape.moveTo(xOf(sample.distance), y);
      } else {
        temperatureShape.lineTo(xOf(sample.distance), y);
      }
    });
    this.temperatureCurve.shape = temperatureShape;

    if (!showFlux) {
      this.fluxCurve.shape = null;
      return;
    }

    // Flux: autoscaled and centred, so zero flux sits on the middle gridline and
    // the sign of q is readable directly.
    const peak = peakFlux(samples);
    if (peak <= 0) {
      this.fluxCurve.shape = null;
      return;
    }

    const fluxShape = new Shape();
    samples.forEach((sample, index) => {
      const y = this.plotHeight * (0.5 - (sample.flux / peak) * 0.45);
      if (index === 0) {
        fluxShape.moveTo(xOf(sample.distance), y);
      } else {
        fluxShape.lineTo(xOf(sample.distance), y);
      }
    });
    this.fluxCurve.shape = fluxShape;
  }
}

HeatTransferNamespace.register("CrossSectionGraphNode", CrossSectionGraphNode);
