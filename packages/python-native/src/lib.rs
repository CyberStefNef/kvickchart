use kvickchart::native::NativeChart;
use pyo3::exceptions::PyValueError;
use pyo3::prelude::*;
use pyo3::types::PyBytes;

/// SVG without any stylesheet. Release the GIL while layout and encoding run.
#[pyfunction]
fn render_plain_svg<'py>(
    py: Python<'py>,
    metadata: &str,
    data: &[u8],
    width: u32,
    height: u32,
) -> PyResult<Bound<'py, PyBytes>> {
    let frame = py
        .detach(|| NativeChart::from_snapshot(metadata, data, width, height)?.frame())
        .map_err(PyValueError::new_err)?;
    Ok(PyBytes::new(py, frame.svg.as_bytes()))
}
/// Direct native geometry + HTML/CSS composition, with no SVG or browser in the PNG path.
#[pyfunction]
#[pyo3(signature=(metadata, data, css="", width=1000, height=440, scale=1.0, format="png"))]
#[expect(clippy::too_many_arguments, reason = "Python passes them by name")]
fn render_css<'py>(
    py: Python<'py>,
    metadata: String,
    data: &[u8],
    css: &str,
    width: u32,
    height: u32,
    scale: f64,
    format: &str,
) -> PyResult<Bound<'py, PyBytes>> {
    if format == "svg" && scale != 1.0 {
        return Err(PyValueError::new_err(
            "SVG uses logical dimensions; scale only applies to PNG",
        ));
    }
    let css = css.to_owned();
    let format = format.to_owned();
    let bytes = py
        .detach(move || {
            let mut chart =
                kvickchart_native_css::CssChart::new(&metadata, data, &css, width, height)?;
            match format.as_str() {
                "png" => chart.png_scaled(scale),
                "svg" => chart.svg(),
                _ => Err("Native export supports png and svg".into()),
            }
        })
        .map_err(PyValueError::new_err)?;
    Ok(PyBytes::new(py, &bytes))
}
#[pyfunction]
#[pyo3(signature=(metadata, data, css="", width=1000, height=440, smoke=false))]
fn show_css(
    py: Python<'_>,
    metadata: String,
    data: Vec<u8>,
    css: &str,
    width: u32,
    height: u32,
    smoke: bool,
) -> PyResult<()> {
    let css = css.to_owned();
    py.detach(move || {
        kvickchart_native_css::run_window(
            kvickchart_native_css::CssChart::new(&metadata, &data, &css, width, height)?,
            smoke,
        )
    })
    .map_err(PyValueError::new_err)
}
/// CSS frame layout only; source columns are neither copied nor decoded.
#[pyfunction]
fn measure_layout(
    py: Python<'_>,
    metadata: String,
    css: String,
    width: u32,
    height: u32,
) -> PyResult<String> {
    py.detach(move || {
        kvickchart_native_css::CssChart::new(&metadata, &[], &css, width, height)?
            .measure_layout()
            .map(|v| v.to_string())
    })
    .map_err(PyValueError::new_err)
}

#[pymodule]
fn _kvickchart_native(m: &Bound<'_, PyModule>) -> PyResult<()> {
    m.add("API_VERSION", 4)?;
    m.add_function(wrap_pyfunction!(measure_layout, m)?)?;
    m.add_class::<NativeRenderer>()?;
    m.add_function(wrap_pyfunction!(render_css, m)?)?;
    m.add_function(wrap_pyfunction!(render_plain_svg, m)?)?;
    m.add_function(wrap_pyfunction!(show_css, m)?)?;
    Ok(())
}

/// The images, their errors, and measurements as JSON. Each job has an image or an error.
type RenderedJobs<'py> = (
    Vec<Option<Bound<'py, PyBytes>>>,
    Vec<Option<String>>,
    String,
);

/// A persistent native worker pool. It never owns Python objects on worker threads.
#[pyclass(frozen)]
struct NativeRenderer {
    renderer: std::sync::Mutex<Option<kvickchart_native_css::BatchRenderer>>,
}
#[pymethods]
impl NativeRenderer {
    #[new]
    #[pyo3(signature=(workers=1, memory_limit_mb=512))]
    fn new(workers: usize, memory_limit_mb: usize) -> PyResult<Self> {
        Ok(Self {
            renderer: std::sync::Mutex::new(Some(
                kvickchart_native_css::BatchRenderer::new(workers, memory_limit_mb)
                    .map_err(PyValueError::new_err)?,
            )),
        })
    }
    #[pyo3(signature=(jobs, format="png"))]
    fn render_many<'py>(
        &self,
        py: Python<'py>,
        jobs: Vec<(String, Py<PyBytes>, String, u32, u32, f64)>,
        format: &str,
    ) -> PyResult<RenderedJobs<'py>> {
        // The owning PyBytes handles in `jobs` stay alive for this synchronous call.
        // Rayon borrows immutable byte slices; no source-buffer copy or Python API is used on workers.
        let native_jobs: Vec<_> = jobs
            .iter()
            .map(
                |(metadata, data, css, width, height, scale)| kvickchart_native_css::RenderJob {
                    metadata,
                    data: data.bind(py).as_bytes(),
                    css,
                    width: *width,
                    height: *height,
                    scale: *scale,
                },
            )
            .collect();
        if !matches!(format, "png" | "svg") {
            return Err(PyValueError::new_err("Native export supports png and svg"));
        }
        let svg = format == "svg";
        let result = py
            .detach(|| {
                let mut guard = self
                    .renderer
                    .lock()
                    .map_err(|_| "Native renderer lock poisoned".to_owned())?;
                let renderer = guard.as_mut().ok_or("Native renderer is closed")?;
                Ok::<_, String>(if svg {
                    renderer.render_svg(&native_jobs)
                } else {
                    renderer.render(&native_jobs)
                })
            })
            .map_err(PyValueError::new_err)?;
        let (images, errors) = result
            .images
            .into_iter()
            .map(|image| match image {
                Ok(bytes) => (Some(PyBytes::new(py, &bytes)), None),
                Err(error) => (None, Some(error)),
            })
            .unzip();
        Ok((images, errors, result.metrics.to_string()))
    }
    fn close(&self, py: Python<'_>) -> PyResult<()> {
        py.detach(|| {
            self.renderer
                .lock()
                .map_err(|_| "Native renderer lock poisoned".to_owned())?
                .take();
            Ok::<_, String>(())
        })
        .map_err(PyValueError::new_err)
    }
}
