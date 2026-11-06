//! Persistent, bounded export workers. Source buffers are borrowed only for the call.
use super::*;
use rayon::prelude::*;
use std::sync::{Condvar, Mutex};

thread_local! { static RESOURCES: RefCell<Option<RenderResources>> = const { RefCell::new(None) }; }

pub struct RenderJob<'a> {
    pub metadata: &'a str,
    pub data: &'a [u8],
    pub css: &'a str,
    pub width: u32,
    pub height: u32,
    pub scale: f64,
}
pub struct BatchOutput {
    /// Results preserve input order even though rendering is scheduled by estimated cost.
    pub images: Vec<std::result::Result<Vec<u8>, String>>,
    pub metrics: Value,
}
pub struct BatchRenderer {
    pool: rayon::ThreadPool,
    workers: usize,
    memory_limit: usize,
    cache_per_worker: usize,
}
#[derive(Default)]
struct Usage {
    bytes: usize,
    active: usize,
    peak_bytes: usize,
    peak_active: usize,
}
struct Budget {
    usage: Mutex<Usage>,
    ready: Condvar,
    limit: usize,
}
struct Permit<'a> {
    budget: &'a Budget,
    bytes: usize,
}
impl Budget {
    fn acquire(&self, bytes: usize) -> Permit<'_> {
        let mut usage = self.usage.lock().unwrap();
        while usage.bytes + bytes > self.limit {
            usage = self.ready.wait(usage).unwrap();
        }
        usage.bytes += bytes;
        usage.active += 1;
        usage.peak_bytes = usage.peak_bytes.max(usage.bytes);
        usage.peak_active = usage.peak_active.max(usage.active);
        Permit {
            budget: self,
            bytes,
        }
    }
}
impl Drop for Permit<'_> {
    fn drop(&mut self) {
        let mut usage = self.budget.usage.lock().unwrap();
        usage.bytes -= self.bytes;
        usage.active -= 1;
        self.budget.ready.notify_all();
    }
}
impl BatchRenderer {
    /// Memory limits cover estimated working memory and bounded worker caches,
    /// excluding caller-owned source arrays and returned compressed PNGs.
    pub fn new(workers: usize, memory_limit_mb: usize) -> Result<Self> {
        if !(1..=32).contains(&workers) || !(32..=16384).contains(&memory_limit_mb) {
            return Err("Use 1..32 workers and 32..16384 MiB of working memory".into());
        }
        let memory_limit = memory_limit_mb * 1024 * 1024;
        let cache_per_worker = (32 * 1024 * 1024).min(memory_limit / (4 * workers));
        let pool = rayon::ThreadPoolBuilder::new()
            .num_threads(workers)
            .thread_name(|i| format!("kvickchart-export-{i}"))
            .build()
            .map_err(|e| e.to_string())?;
        Ok(Self {
            pool,
            workers,
            memory_limit,
            cache_per_worker,
        })
    }
    fn estimate(job: &RenderJob<'_>) -> Result<usize> {
        if !(200..=8192).contains(&job.width)
            || !(80..=8192).contains(&job.height)
            || !job.scale.is_finite()
            || !(0.0..=8.0).contains(&job.scale)
            || job.scale == 0.0
        {
            return Err("Invalid native batch dimensions or scale".into());
        }
        let w = (job.width as f64 * job.scale).round();
        let h = (job.height as f64 * job.scale).round();
        if w < 1.0 || h < 1.0 || w * h > 64_000_000.0 || w > 65535.0 || h > 65535.0 {
            return Err("Native batch job exceeds the pixel budget".into());
        }
        if job.data.len() > 160_000_000 {
            return Err("Source exceeds 160 MB".into());
        }
        Ok((w * h) as usize * 16 + job.data.len() * 3 + job.metadata.len() * 4 + 2 * 1024 * 1024)
    }
    pub fn render(&mut self, jobs: &[RenderJob<'_>]) -> BatchOutput {
        self.render_format(jobs, false)
    }
    pub fn render_svg(&mut self, jobs: &[RenderJob<'_>]) -> BatchOutput {
        self.render_format(jobs, true)
    }
    fn render_format(&mut self, jobs: &[RenderJob<'_>], svg: bool) -> BatchOutput {
        let start = Instant::now();
        let reserved = self.workers * self.cache_per_worker;
        let budget = Budget {
            usage: Mutex::new(Usage::default()),
            ready: Condvar::new(),
            limit: self.memory_limit - reserved,
        };
        let estimates: Vec<_> = jobs
            .iter()
            .map(Self::estimate)
            .map(|result| {
                result.and_then(|bytes| {
                    if bytes > budget.limit {
                        Err(
                            "Job exceeds the batch working-memory budget; increase memory_limit_mb"
                                .into(),
                        )
                    } else {
                        Ok(bytes)
                    }
                })
            })
            .collect();
        let mut order: Vec<_> = (0..jobs.len()).collect();
        order.sort_by_key(|i| std::cmp::Reverse(estimates[*i].as_ref().copied().unwrap_or(0)));
        let outputs: Vec<_> = self.pool.install(|| {
            order
                .par_iter()
                .map(|&index| {
                    let begin = Instant::now();
                    let bytes = match &estimates[index] {
                        Ok(bytes) => *bytes,
                        Err(error) => return (index, Err(error.clone()), json!({"error":error})),
                    };
                    let _permit = budget.acquire(bytes);
                    let job = &jobs[index];
                    RESOURCES.with(|slot| {
                        let cached = slot.borrow_mut().take();
                        let reused = cached.is_some();
                        match CssChart::with_resources(
                            job.metadata,
                            job.data,
                            job.css,
                            job.width,
                            job.height,
                            cached,
                        ) {
                            Err(error) => (index, Err(error.clone()), json!({"error":error})),
                            Ok(mut chart) => {
                                let png = if svg {
                                    chart.svg()
                                } else {
                                    chart.png_scaled(job.scale)
                                };
                                let mut metrics = chart.last_metrics.clone();
                                metrics["seconds_including_queue"] =
                                    json!(begin.elapsed().as_secs_f64());
                                metrics["estimated_working_bytes"] = json!(bytes);
                                metrics["reused_renderer"] = json!(reused);
                                metrics["worker"] = json!(rayon::current_thread_index());
                                let resources = chart.into_resources();
                                // Oversized canvases are released rather than becoming permanent worker caches.
                                let retained =
                                    resources.size.0 as usize * resources.size.1 as usize * 16;
                                if retained <= self.cache_per_worker
                                    && resources.rgba.capacity() <= self.cache_per_worker / 4
                                {
                                    *slot.borrow_mut() = Some(resources);
                                }
                                (index, png, metrics)
                            }
                        }
                    })
                })
                .collect()
        });
        let mut ordered: Vec<_> = outputs;
        ordered.sort_by_key(|x| x.0);
        let usage = budget.usage.lock().unwrap();
        let metrics = json!({"workers":self.workers,"memory_limit_bytes":self.memory_limit,"reserved_cache_bytes":reserved,"peak_estimated_working_bytes":usage.peak_bytes+reserved,"peak_concurrent_jobs":usage.peak_active,"seconds":start.elapsed().as_secs_f64(),"jobs":ordered.iter().map(|x|&x.2).collect::<Vec<_>>()});
        BatchOutput {
            images: ordered.into_iter().map(|x| x.1).collect(),
            metrics,
        }
    }
}
