# Local AnyRender Vello CPU adapter patch

Source: `anyrender_vello_cpu` 0.18.0 from crates.io, by the AnyRender/Dioxus contributors.
Upstream: https://github.com/dioxuslabs/anyrender (MIT OR Apache-2.0).
This copy is distributed under Apache-2.0; see LICENSE-APACHE.

Kvickchart changes rectangle command dispatch in src/scene.rs: recover single
axis-aligned rectangles after AnyRender scene recording and call Vello's
fill_rect. Other paths, clips, text, resources and image caches keep the upstream
implementation. Vello handles rotated/skewed transforms through its normal
fallback. No rasterization threads are enabled.

Keep this patch local until it can be replaced by an upstream rectangle fast
path. Compare against the registry release when updating the pinned adapter.
