//! Every shader program the renderer can use, compiled when first requested.
use super::*;
use crate::geometry::resident_point_layout;
use crate::gl::{Layout, Program, ProgramSpec};

const PRELUDE: &str = include_str!("../shaders/prelude.glsl");
const COLOR: &str = include_str!("../shaders/color.glsl");
const PALETTE: &str = include_str!("../shaders/palette.glsl");
const CELL_SHAPE: &str = include_str!("../shaders/cell_shape.glsl");

static SOLID: ProgramSpec = ProgramSpec {
    label: "solid",
    vertex: &[
        PRELUDE,
        COLOR,
        PALETTE,
        include_str!("../shaders/solid.vert"),
    ],
    fragment: &[PRELUDE, include_str!("../shaders/solid.frag")],
    layouts: &[SolidVertex::LAYOUT],
    strip: false,
};

static FILL: ProgramSpec = ProgramSpec {
    label: "fill",
    vertex: &[
        PRELUDE,
        COLOR,
        PALETTE,
        include_str!("../shaders/fill.vert"),
    ],
    fragment: &[PRELUDE, CELL_SHAPE, include_str!("../shaders/fill.frag")],
    layouts: &[FillInstance::LAYOUT],
    strip: true,
};

const LINE_VERTEX: &str = include_str!("../shaders/line.vert");
const LINE_FRAGMENT: &[&str] = &[PRELUDE, include_str!("../shaders/line.frag")];

static LINE: ProgramSpec = ProgramSpec {
    label: "line",
    vertex: &[PRELUDE, COLOR, PALETTE, LINE_VERTEX],
    fragment: LINE_FRAGMENT,
    layouts: &[LineQuadVertex::LAYOUT, LineSegmentInstance::LAYOUT],
    strip: false,
};

/// Reads each segment's four points from one shared point buffer.
static RESIDENT_LINE: ProgramSpec = ProgramSpec {
    label: "resident line",
    vertex: &[PRELUDE, "#define RESIDENT\n", COLOR, PALETTE, LINE_VERTEX],
    fragment: LINE_FRAGMENT,
    layouts: &[
        resident_point_layout(&[(2, 2)]),
        resident_point_layout(&[(3, 2)]),
        resident_point_layout(&[(4, 2)]),
        resident_point_layout(&[(5, 2)]),
        crate::geometry::ResidentLineStyle::LAYOUT,
    ],
    strip: true,
};

static COMPACT_LINE: ProgramSpec = ProgramSpec {
    label: "compact line",
    vertex: &[
        PRELUDE,
        COLOR,
        PALETTE,
        include_str!("../shaders/compact_line.vert"),
    ],
    fragment: &[PRELUDE, include_str!("../shaders/compact_line.frag")],
    layouts: &[LineQuadVertex::LAYOUT, CompactLineSegmentInstance::LAYOUT],
    strip: false,
};

const MARKER_VERTEX: &[&str] = &[
    PRELUDE,
    COLOR,
    PALETTE,
    include_str!("../shaders/markers.vert"),
];
const MARKER_FRAGMENT: &[&str] = &[PRELUDE, include_str!("../shaders/markers.frag")];

static MARKER: ProgramSpec = ProgramSpec {
    label: "marker",
    vertex: MARKER_VERTEX,
    fragment: MARKER_FRAGMENT,
    layouts: &[QuadVertex::LAYOUT, MarkerInstance::LAYOUT],
    strip: false,
};

static POINT: ProgramSpec = ProgramSpec {
    label: "point",
    vertex: MARKER_VERTEX,
    fragment: MARKER_FRAGMENT,
    layouts: &[points::STYLE_LAYOUT, points::POINT_LAYOUT],
    strip: true,
};

static HEATMAP: ProgramSpec = ProgramSpec {
    label: "heatmap",
    vertex: &[PRELUDE, include_str!("../shaders/heatmap.vert")],
    fragment: &[
        PRELUDE,
        COLOR,
        CELL_SHAPE,
        include_str!("../shaders/heatmap.frag"),
    ],
    layouts: &[Layout {
        stride: std::mem::size_of::<heatmap::CellView>(),
        instanced: true,
        attributes: &[(0, 4), (1, 4), (2, 4)],
        integer: Some(2),
    }],
    strip: true,
};

static CELLS: ProgramSpec = ProgramSpec {
    label: "cells",
    vertex: &[PRELUDE, COLOR, include_str!("../shaders/cells.vert")],
    fragment: &[PRELUDE, CELL_SHAPE, include_str!("../shaders/cells.frag")],
    layouts: &[crate::geometry::CellInstance::LAYOUT],
    strip: true,
};

static CELL_GRID: ProgramSpec = ProgramSpec {
    label: "cell grid",
    vertex: &[PRELUDE, include_str!("../shaders/cell_grid.vert")],
    fragment: &[
        PRELUDE,
        COLOR,
        CELL_SHAPE,
        include_str!("../shaders/cell_grid.frag"),
    ],
    layouts: &[],
    strip: true,
};

static IMAGE: ProgramSpec = ProgramSpec {
    label: "image",
    vertex: &[PRELUDE, include_str!("../shaders/image.vert")],
    fragment: &[PRELUDE, include_str!("../shaders/image.frag")],
    layouts: &[],
    strip: true,
};

pub(super) struct Programs {
    gl: Rc<Gl>,
    cells: [OnceCell<Program>; 11],
}

macro_rules! programs {
    ($($name:ident: $index:literal $spec:ident),* $(,)?) => {
        impl Programs {
            $(pub fn $name(&self) -> &Program {
                self.cells[$index].get_or_init(|| self.gl.program(&$spec))
            })*
        }
    };
}

programs! {
    solid: 0 SOLID,
    line: 1 LINE,
    resident_line: 2 RESIDENT_LINE,
    compact_line: 3 COMPACT_LINE,
    marker: 4 MARKER,
    point: 5 POINT,
    heatmap: 6 HEATMAP,
    image: 7 IMAGE,
    fill: 8 FILL,
    cells: 9 CELLS,
    cell_grid: 10 CELL_GRID,
}

impl Programs {
    /// Most charts need axes and a line. Compile those while the page prepares
    /// its data.
    pub fn new(gl: Rc<Gl>) -> Self {
        let programs = Self {
            gl,
            cells: std::array::from_fn(|_| OnceCell::new()),
        };
        programs.solid();
        programs.resident_line();
        programs
    }
}
