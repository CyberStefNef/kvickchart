use serde::{Deserialize, Serialize};

use crate::coordinates::Color;

const PALETTE: [Color; 8] = [
    [0.102, 0.278, 0.725, 1.0],
    [0.859, 0.196, 0.271, 1.0],
    [0.063, 0.557, 0.349, 1.0],
    [0.925, 0.573, 0.125, 1.0],
    [0.478, 0.247, 0.729, 1.0],
    [0.0, 0.541, 0.69, 1.0],
    [0.765, 0.251, 0.043, 1.0],
    [0.29, 0.29, 0.29, 1.0],
];
const DEFAULT_GRID_COLOR: Color = [0.88, 0.89, 0.91, 1.0];
const DEFAULT_AXIS_LINE_COLOR: Color = [0.33, 0.35, 0.39, 1.0];

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum MarkKind {
    #[default]
    Line,
    #[serde(alias = "point", alias = "points")]
    Scatter,
    Bar,
    Area,
    Heatmap,
    Interval,
    Pie,
    Radar,
    Radial,
    #[serde(rename = "polar-bar")]
    PolarBar,
    Candlestick,
    Ohlc,
    Boxplot,
    Errorbar,
}

impl MarkKind {
    pub(crate) fn is_polar(self) -> bool {
        matches!(
            self,
            Self::Pie | Self::Radar | Self::Radial | Self::PolarBar
        )
    }
}

/// Convert a linear RGBA background for the premultiplied sRGB render target.
pub(crate) fn surface_clear_color(color: Color) -> wgpu::Color {
    let channel = |value: f32| {
        let value = f64::from(value);
        let encoded = if value <= 0.0031308 {
            value * 12.92
        } else {
            1.055 * value.powf(1.0 / 2.4) - 0.055
        };
        encoded * f64::from(color[3])
    };
    wgpu::Color {
        r: channel(color[0]),
        g: channel(color[1]),
        b: channel(color[2]),
        a: f64::from(color[3]),
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ThemeSpec {
    #[serde(default)]
    pub background: Option<Color>,
    #[serde(default)]
    pub palette: Vec<Color>,
    #[serde(default)]
    pub grid: GridStyle,
    #[serde(default)]
    pub axis_line: AxisLineStyle,
    #[serde(default)]
    pub marks: MarkThemeSpec,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MarkThemeSpec {
    #[serde(default)]
    pub line: LineMarkStyle,
    #[serde(default)]
    pub scatter: ScatterMarkStyle,
    #[serde(default)]
    pub bar: BarMarkStyle,
    #[serde(default)]
    pub area: AreaMarkStyle,
}

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct StrokeStyle {
    #[serde(default)]
    pub color: Option<Color>,
    #[serde(default)]
    pub width: Option<f32>,
    #[serde(default)]
    pub opacity: Option<f32>,
    #[serde(default)]
    pub dash: Option<StrokeDash>,
    #[serde(default)]
    pub join: Option<LineJoin>,
}

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum StrokeDash {
    #[default]
    Solid,
    Dot,
    Dash,
    LongDash,
    DashDot,
    LongDashDot,
}

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum LineJoin {
    #[default]
    Miter,
    Round,
    Bevel,
}

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum LineCurve {
    #[default]
    Linear,
    StepAfter,
    StepBefore,
}

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct FillStyle {
    #[serde(default)]
    pub gradient: Option<[f32; 2]>,
    #[serde(default)]
    pub color: Option<Color>,
    #[serde(default)]
    pub opacity: Option<f32>,
}

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MarkerStyle {
    #[serde(default)]
    pub shape: Option<MarkerShape>,
    #[serde(default)]
    pub radius: Option<f32>,
    #[serde(default)]
    pub fill: FillStyle,
    #[serde(default)]
    pub stroke: StrokeStyle,
}

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum MarkerShape {
    #[default]
    Circle,
    Square,
    Diamond,
}

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct LineMarkStyle {
    #[serde(default)]
    pub stroke: StrokeStyle,
    #[serde(default)]
    pub markers: Option<MarkerStyle>,
}

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ScatterMarkStyle {
    #[serde(default)]
    pub marker: MarkerStyle,
}

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct BarMarkStyle {
    #[serde(default)]
    pub corner_radius: Option<f32>,
    #[serde(default)]
    pub fill: FillStyle,
    #[serde(default)]
    pub stroke: StrokeStyle,
    #[serde(default)]
    pub width: Option<f32>,
    #[serde(default)]
    pub baseline: Option<f64>,
}

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AreaMarkStyle {
    #[serde(default)]
    pub fill: FillStyle,
    #[serde(default)]
    pub stroke: StrokeStyle,
    #[serde(default)]
    pub baseline: Option<f64>,
}

impl ThemeSpec {
    pub(crate) fn background_color(&self) -> Color {
        self.background.unwrap_or([1.0, 1.0, 1.0, 1.0])
    }

    pub(crate) fn palette_color(&self, index: usize) -> Color {
        self.palette
            .get(index)
            .copied()
            .unwrap_or(PALETTE[index % PALETTE.len()])
    }

    pub(crate) fn grid_color(&self) -> Color {
        self.grid.color.unwrap_or(DEFAULT_GRID_COLOR)
    }

    pub(crate) fn grid_width(&self) -> f32 {
        self.grid.width.unwrap_or(1.0).max(0.0)
    }

    pub(crate) fn axis_line_color(&self) -> Color {
        self.axis_line.color.unwrap_or(DEFAULT_AXIS_LINE_COLOR)
    }

    pub(crate) fn axis_active_color(&self) -> Color {
        self.axis_line.active_color.unwrap_or_else(|| {
            let background = self.background_color();
            [
                1.0 - background[0],
                1.0 - background[1],
                1.0 - background[2],
                1.0,
            ]
        })
    }

    pub(crate) fn axis_hover_color(&self) -> Color {
        self.axis_line.hover_color.unwrap_or_else(|| {
            let normal = self.axis_line_color();
            let active = self.axis_active_color();
            std::array::from_fn(|index| (normal[index] + active[index]) * 0.5)
        })
    }

    pub(crate) fn axis_line_width(&self) -> f32 {
        self.axis_line.width.unwrap_or(1.0).max(0.0)
    }

    pub(crate) fn axis_tick_length(&self) -> f32 {
        self.axis_line.tick_length.unwrap_or(4.0).max(0.0)
    }

    pub(crate) fn axis_inset(&self) -> f32 {
        self.axis_line.inset.unwrap_or(0.0).max(0.0)
    }
}

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct GridStyle {
    #[serde(default)]
    pub horizontal: Option<bool>,
    #[serde(default)]
    pub vertical: Option<bool>,
    #[serde(default)]
    pub color: Option<Color>,
    #[serde(default)]
    pub width: Option<f32>,
}

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AxisLineStyle {
    #[serde(default)]
    pub hover_color: Option<Color>,
    #[serde(default)]
    pub active_color: Option<Color>,
    #[serde(default)]
    pub color: Option<Color>,
    #[serde(default)]
    pub width: Option<f32>,
    #[serde(default)]
    pub tick_length: Option<f32>,
    #[serde(default)]
    /// Trim each end of an axis line. Zero by default so adjacent axes join.
    pub inset: Option<f32>,
}
