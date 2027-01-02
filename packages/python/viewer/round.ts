import {DEFAULT_SERIES_PALETTE, type AxisCategory, type ChartDefinitionInput, type Color, type RendererPlotRect} from '@kvickchart/core';

// Round charts have no axes. A legend names slices and rings, and the names of a radar stand at its
// corners, as `KvickChart` does it in React and packages/native-css in pictures.
type Series = ChartDefinitionInput['series'][number];
type Radar = Extract<Series,{type:'radar'}>;
type Colored = Extract<Series,{type:'pie'|'radial'}>;
export type Name = {text: string; left: number; top: number; shift: number; room: number};

/** Nobody reads more names than that. */
const mostNames = 40;
const nameOf = (category: AxisCategory) => typeof category === 'string' ? category : category.label ?? category.id;
const categoriesOf = (definition: ChartDefinitionInput, series: Series) =>
  definition.axes.find(({id})=>id===series.xAxis)?.categories ?? [];

/** The series that makes a pane round. Such marks share their pane only with their own kind. */
export const roundSeries = (definition: ChartDefinitionInput, pane: string) =>
  definition.series.find((series): series is Radar | Colored => series.pane===pane && ['pie','radar','radial'].includes(series.type));

/** Room on all sides of a round plot: the names of a radar take more than an edge. */
export const roundMargin = ({type}: Series) => type==='radar' ? 48 : 12;

/** The slices or rings of a chart, if they are all it has, and how many names are left out. */
export function categoryLegend(definition: ChartDefinitionInput) {
  const [series,...others] = definition.series;
  if (others.length || (series?.type!=='pie' && series?.type!=='radial')) return undefined;
  const categories = categoriesOf(definition,series);
  if (!categories.length) return undefined;
  return {
    names: categories.slice(0,mostNames).map(nameOf),
    more: Math.max(0,categories.length-mostNames),
    /** As the renderer picks it. */
    color: (index: number, palette: readonly Color[] | undefined): Color => series.colors?.length
      ? series.colors[index%series.colors.length]
      : palette?.[index] ?? DEFAULT_SERIES_PALETTE[index%DEFAULT_SERIES_PALETTE.length],
  };
}

/** The names around a radar. An axis with an empty list of ticks has none. */
export function radarNames(definition: ChartDefinitionInput, series: Radar, plot: RendererPlotRect, width: number): Name[] {
  // Snapshots can list the ticks of an axis, which a definition in TypeScript cannot.
  const axis = definition.axes.find(({id})=>id===series.xAxis) as {id: string; tickValues?: readonly number[]} | undefined;
  if (axis?.tickValues?.length===0) return [];
  const categories = categoriesOf(definition,series);
  const radius = Math.max(0,Math.min(plot.width,plot.height)/2-2)*(series.outerRadius ?? .8)+12;
  // Names that lie on top of each other help nobody.
  const space = Math.PI*2*radius/categories.length;
  const every = space<24 ? Math.ceil(48/space) : 1;
  return Array.from({length:Math.floor(categories.length/every)},(_,place)=>{
    const index = place*every, angle = (series.startAngle ?? -Math.PI/2)+Math.PI*2*index/categories.length;
    const cosine = Math.cos(angle), middle = Math.abs(cosine)<.01;
    const left = plot.x+plot.width/2+radius*cosine;
    return {text:nameOf(categories[index]),left,top:plot.y+plot.height/2+radius*Math.sin(angle),
      shift:middle ? -50 : cosine>0 ? 0 : -100,
      room:Math.max(0,middle ? 2*Math.min(left,width-left) : cosine>0 ? width-left : left)};
  });
}
