//! The WebGL2 layer: exactly the operations the chart renderer needs.
//!
//! Commands run immediately and in program order. Redundant state changes are
//! dropped here, because every call crosses from WebAssembly to JavaScript.
use std::cell::{Cell, OnceCell, RefCell};
use std::collections::VecDeque;
use std::ops::Range;
use std::rc::Rc;

use wasm_bindgen::{JsCast, JsValue};
use web_sys::{
    HtmlCanvasElement, OffscreenCanvas, WebGl2RenderingContext as Raw, WebGlBuffer,
    WebGlFramebuffer, WebGlProgram, WebGlRenderbuffer, WebGlShader, WebGlSync, WebGlTexture,
    WebGlUniformLocation,
};

/// Two vectors of per-draw values, for example a view transform.
pub(crate) type Transform = [f32; 8];

/// The largest buffer the renderer accepts. Bigger allocations fail silently in
/// some WebGL implementations and leave a blank chart.
pub(crate) const MAX_BUFFER_BYTES: u64 = 256 * 1024 * 1024;
const MAX_CANVAS_SIZE: u32 = 8192;
const MAX_SLOTS: usize = 6;
const MAX_ATTRIBUTES: usize = 11;
const FIRST_VERTEX_CONVENTION: u32 = 0x8E4D;

/// Consecutive 32-bit attributes of one vertex buffer.
#[derive(Debug)]
pub(crate) struct Layout {
    pub stride: usize,
    /// Advance once per instance instead of once per vertex.
    pub instanced: bool,
    /// Shader location and component count, tightly packed in buffer order.
    pub attributes: &'static [(u32, usize)],
    /// Location of an integer attribute; all others are floats.
    pub integer: Option<u32>,
}

/// A pipeline: shaders, vertex inputs, and fixed state.
pub(crate) struct ProgramSpec {
    pub label: &'static str,
    pub vertex: &'static [&'static str],
    pub fragment: &'static [&'static str],
    pub layouts: &'static [Layout],
    /// Draw triangle strips instead of separate triangles.
    pub strip: bool,
}

struct FencedWork {
    sync: Option<WebGlSync>,
    done: Box<dyn FnOnce()>,
}

#[derive(Clone, Copy, PartialEq)]
struct AttributePointer {
    buffer: u32,
    offset: usize,
    stride: usize,
    divisor: u32,
}

#[derive(Default)]
struct State {
    program: u32,
    array_buffer: u32,
    uniform_block: u32,
    texture: u32,
    framebuffer: u32,
    viewport: [u32; 2],
    scissor: [i32; 4],
    blend: bool,
    clear: Option<[f32; 4]>,
    enabled_attributes: u32,
    attributes: [Option<AttributePointer>; MAX_ATTRIBUTES],
}

pub(crate) struct Gl {
    raw: Raw,
    max_texture_size: u32,
    /// Identifies objects in `State`. Never reused, so a stale entry cannot match.
    next_id: Cell<u32>,
    state: RefCell<State>,
    fences: RefCell<VecDeque<FencedWork>>,
}

/// A color encoded for the canvas and multiplied by its alpha.
pub(crate) type ClearColor = [f32; 4];

pub(crate) struct Buffer {
    gl: Rc<Gl>,
    raw: WebGlBuffer,
    id: u32,
    target: u32,
}

pub(crate) struct Texture {
    gl: Rc<Gl>,
    raw: WebGlTexture,
    framebuffer: Option<WebGlFramebuffer>,
    id: u32,
    pub size: [u32; 2],
}

/// A four-sample color target that resolves into a texture.
pub(crate) struct Multisample {
    gl: Rc<Gl>,
    renderbuffer: WebGlRenderbuffer,
    framebuffer: WebGlFramebuffer,
    id: u32,
    pub resolved: Texture,
}

pub(crate) struct Program {
    gl: Rc<Gl>,
    /// Missing when the context was lost. Nothing is drawn then.
    raw: Option<WebGlProgram>,
    shaders: [Option<WebGlShader>; 2],
    spec: &'static ProgramSpec,
    id: u32,
    /// Location of `transform`, read after the link has finished.
    linked: OnceCell<Option<WebGlUniformLocation>>,
    transform: Cell<Option<[u32; 8]>>,
}

pub(crate) enum Target<'a> {
    Canvas([u32; 2]),
    Texture(&'a Texture),
    Multisample(&'a Multisample),
}

impl Gl {
    pub fn from_canvas(canvas: &HtmlCanvasElement) -> Result<Rc<Self>, JsValue> {
        Self::new(canvas.get_context_with_context_options("webgl2", &context_options())?)
    }

    pub fn from_offscreen_canvas(canvas: &OffscreenCanvas) -> Result<Rc<Self>, JsValue> {
        Self::new(canvas.get_context_with_context_options("webgl2", &context_options())?)
    }

    fn new(context: Option<js_sys::Object>) -> Result<Rc<Self>, JsValue> {
        let raw: Raw = context
            .ok_or_else(|| {
                JsValue::from_str("WebGL2 is not available, or the canvas is already in use")
            })?
            .unchecked_into();
        // Programs then compile on the driver's threads until the first draw.
        let _ = raw.get_extension("KHR_parallel_shader_compile");
        // Flat values are equal across each primitive, so either convention works.
        // Browsers expose this extension where taking the first vertex is faster.
        if let Ok(Some(extension)) = raw.get_extension("WEBGL_provoking_vertex")
            && let Ok(function) =
                js_sys::Reflect::get(&extension, &JsValue::from_str("provokingVertexWEBGL"))
            && let Some(function) = function.dyn_ref::<js_sys::Function>()
        {
            let _ = function.call1(&extension, &JsValue::from(FIRST_VERTEX_CONVENTION));
        }
        let max_texture_size = raw
            .get_parameter(Raw::MAX_TEXTURE_SIZE)
            .ok()
            .and_then(|value| value.as_f64())
            .map_or(2048, |value| value as u32)
            .min(MAX_CANVAS_SIZE);
        raw.enable(Raw::SCISSOR_TEST);
        raw.blend_func(Raw::ONE, Raw::ONE_MINUS_SRC_ALPHA);
        raw.pixel_storei(Raw::UNPACK_ALIGNMENT, 4);
        Ok(Rc::new(Self {
            raw,
            max_texture_size,
            next_id: Cell::new(1),
            state: RefCell::default(),
            fences: RefCell::default(),
        }))
    }

    /// The browser took the GPU away. Every call is ignored until it returns.
    pub fn is_lost(&self) -> bool {
        self.raw.is_context_lost()
    }

    pub fn max_texture_size(&self) -> u32 {
        self.max_texture_size
    }

    fn id(&self) -> u32 {
        let id = self.next_id.get();
        self.next_id.set(id + 1);
        id
    }

    fn buffer(self: &Rc<Self>, target: u32) -> Buffer {
        // A lost context returns null objects. Later calls on them do nothing.
        let raw = self
            .raw
            .create_buffer()
            .unwrap_or_else(|| JsValue::NULL.unchecked_into());
        Buffer {
            gl: self.clone(),
            raw,
            id: self.id(),
            target,
        }
    }

    pub fn vertex_buffer(self: &Rc<Self>, bytes: u64) -> Buffer {
        let buffer = self.buffer(Raw::ARRAY_BUFFER);
        self.bind_buffer(&buffer);
        self.raw
            .buffer_data_with_i32(buffer.target, bytes.max(4) as i32, Raw::STATIC_DRAW);
        buffer
    }

    pub fn vertex_buffer_from<T: bytemuck::Pod>(self: &Rc<Self>, data: &[T]) -> Buffer {
        let buffer = self.buffer(Raw::ARRAY_BUFFER);
        buffer.replace(data);
        buffer
    }

    pub fn uniform_block<T: bytemuck::Pod>(self: &Rc<Self>, value: &T) -> Buffer {
        let buffer = self.buffer(Raw::UNIFORM_BUFFER);
        buffer.replace(std::slice::from_ref(value));
        buffer
    }

    fn bind_buffer(&self, buffer: &Buffer) {
        if buffer.target == Raw::ARRAY_BUFFER {
            let mut state = self.state.borrow_mut();
            if state.array_buffer == buffer.id {
                return;
            }
            state.array_buffer = buffer.id;
        }
        self.raw.bind_buffer(buffer.target, Some(&buffer.raw));
    }

    /// Start compiling. The driver may finish on its own threads; the first draw
    /// waits for it.
    pub fn program(self: &Rc<Self>, spec: &'static ProgramSpec) -> Program {
        let gl = &self.raw;
        let raw = gl.create_program();
        let shaders = [
            (Raw::VERTEX_SHADER, spec.vertex),
            (Raw::FRAGMENT_SHADER, spec.fragment),
        ]
        .map(|(kind, parts)| {
            let shader = gl.create_shader(kind)?;
            gl.shader_source(&shader, &parts.concat());
            gl.compile_shader(&shader);
            gl.attach_shader(raw.as_ref()?, &shader);
            Some(shader)
        });
        if let Some(program) = &raw {
            gl.link_program(program);
        }
        Program {
            gl: self.clone(),
            raw,
            shaders,
            spec,
            id: self.id(),
            linked: OnceCell::new(),
            transform: Cell::new(None),
        }
    }

    fn texture(self: &Rc<Self>, format: u32, size: [u32; 2]) -> Texture {
        let gl = &self.raw;
        let raw = gl
            .create_texture()
            .unwrap_or_else(|| JsValue::NULL.unchecked_into());
        let texture = Texture {
            gl: self.clone(),
            raw,
            framebuffer: None,
            id: self.id(),
            size,
        };
        self.bind_texture(&texture);
        gl.tex_storage_2d(Raw::TEXTURE_2D, 1, format, size[0] as i32, size[1] as i32);
        for (parameter, value) in [
            (Raw::TEXTURE_MIN_FILTER, Raw::NEAREST),
            (Raw::TEXTURE_MAG_FILTER, Raw::NEAREST),
        ] {
            gl.tex_parameteri(Raw::TEXTURE_2D, parameter, value as i32);
        }
        texture
    }

    fn bind_texture(&self, texture: &Texture) {
        let mut state = self.state.borrow_mut();
        if state.texture != texture.id {
            state.texture = texture.id;
            self.raw.bind_texture(Raw::TEXTURE_2D, Some(&texture.raw));
        }
    }

    /// One float per texel, read by exact coordinates.
    pub fn float_texture(self: &Rc<Self>, size: [u32; 2], values: &[f32]) -> Texture {
        let texture = self.texture(Raw::R32F, size);
        self.write_floats(&texture, 0, values);
        texture
    }

    /// The same without values yet.
    pub fn empty_float_texture(self: &Rc<Self>, size: [u32; 2]) -> Texture {
        self.texture(Raw::R32F, size)
    }

    /// Fills the texels from the start of a row on. Only a last row may stay incomplete.
    pub fn write_floats(&self, texture: &Texture, row: usize, values: &[f32]) {
        let width = texture.size[0] as usize;
        let (whole, rest) = values.split_at(values.len() / width * width);
        self.write_float_rows(texture, row, width, whole);
        self.write_float_rows(texture, row + whole.len() / width, rest.len(), rest);
    }

    fn write_float_rows(&self, texture: &Texture, row: usize, width: usize, values: &[f32]) {
        if values.is_empty() {
            return;
        }
        self.bind_texture(texture);
        // SAFETY: the view is consumed by the call below, before Rust can allocate.
        let view = unsafe { js_sys::Float32Array::view(values) };
        let _ = self
            .raw
            .tex_sub_image_2d_with_i32_and_i32_and_u32_and_type_and_opt_array_buffer_view(
                Raw::TEXTURE_2D,
                0,
                0,
                row as i32,
                width as i32,
                (values.len() / width) as i32,
                Raw::RED,
                Raw::FLOAT,
                Some(&view),
            );
    }

    /// A color image that can be drawn into and then read by exact coordinates.
    pub fn render_texture(self: &Rc<Self>, size: [u32; 2]) -> Texture {
        let mut texture = self.texture(Raw::RGBA8, size);
        let framebuffer = self.framebuffer();
        self.bind_framebuffer(texture.id, Some(&framebuffer));
        self.raw.framebuffer_texture_2d(
            Raw::FRAMEBUFFER,
            Raw::COLOR_ATTACHMENT0,
            Raw::TEXTURE_2D,
            Some(&texture.raw),
            0,
        );
        texture.framebuffer = Some(framebuffer);
        texture
    }

    pub fn multisample(self: &Rc<Self>, size: [u32; 2]) -> Multisample {
        let resolved = self.render_texture(size);
        let gl = &self.raw;
        let renderbuffer = gl
            .create_renderbuffer()
            .unwrap_or_else(|| JsValue::NULL.unchecked_into());
        gl.bind_renderbuffer(Raw::RENDERBUFFER, Some(&renderbuffer));
        gl.renderbuffer_storage_multisample(
            Raw::RENDERBUFFER,
            4,
            Raw::RGBA8,
            size[0] as i32,
            size[1] as i32,
        );
        let framebuffer = self.framebuffer();
        let id = self.id();
        self.bind_framebuffer(id, Some(&framebuffer));
        gl.framebuffer_renderbuffer(
            Raw::FRAMEBUFFER,
            Raw::COLOR_ATTACHMENT0,
            Raw::RENDERBUFFER,
            Some(&renderbuffer),
        );
        Multisample {
            gl: self.clone(),
            renderbuffer,
            framebuffer,
            id,
            resolved,
        }
    }

    fn framebuffer(&self) -> WebGlFramebuffer {
        self.raw
            .create_framebuffer()
            .unwrap_or_else(|| JsValue::NULL.unchecked_into())
    }

    fn bind_framebuffer(&self, id: u32, framebuffer: Option<&WebGlFramebuffer>) {
        let mut state = self.state.borrow_mut();
        if state.framebuffer != id {
            state.framebuffer = id;
            self.raw.bind_framebuffer(Raw::FRAMEBUFFER, framebuffer);
        }
    }

    /// Clear a target and draw into it. Coordinates count from its top left.
    pub fn pass<'a>(&'a self, target: Target<'a>, clear: Option<ClearColor>) -> Pass<'a> {
        let size = match target {
            Target::Canvas(size) => {
                self.bind_framebuffer(0, None);
                size
            }
            Target::Texture(texture) => {
                self.bind_framebuffer(texture.id, texture.framebuffer.as_ref());
                texture.size
            }
            Target::Multisample(target) => {
                self.bind_framebuffer(target.id, Some(&target.framebuffer));
                target.resolved.size
            }
        };
        if self.state.borrow().viewport != size {
            self.state.borrow_mut().viewport = size;
            self.raw.viewport(0, 0, size[0] as i32, size[1] as i32);
        }
        let pass = Pass {
            gl: self,
            size,
            program: None,
            vertices: [None; MAX_SLOTS],
        };
        pass.scissor([0, 0, size[0], size[1]]);
        if let Some(color) = clear {
            if self.state.borrow().clear != Some(color) {
                self.state.borrow_mut().clear = Some(color);
                self.raw.clear_color(color[0], color[1], color[2], color[3]);
            }
            self.raw.clear(Raw::COLOR_BUFFER_BIT);
        }
        pass
    }

    /// Run `done` once the GPU has finished everything issued so far.
    pub fn submit(&self, done: impl FnOnce() + 'static) {
        self.poll();
        let sync = self.raw.fence_sync(Raw::SYNC_GPU_COMMANDS_COMPLETE, 0);
        self.fences.borrow_mut().push_back(FencedWork {
            sync,
            done: Box::new(done),
        });
        // Without a flush the fence may never signal.
        self.raw.flush();
    }

    /// Report finished work, in order. Fences only advance between tasks.
    pub fn poll(&self) {
        loop {
            let finished = match self.fences.borrow().front() {
                None => return,
                // A lost context creates no fence, and nothing is left to wait for.
                Some(work) => work.sync.as_ref().is_none_or(|sync| {
                    self.raw
                        .get_sync_parameter(sync, Raw::SYNC_STATUS)
                        .as_f64()
                        .is_none_or(|status| status as u32 == Raw::SIGNALED)
                }),
            };
            if !finished {
                return;
            }
            let work = self.fences.borrow_mut().pop_front().unwrap();
            self.raw.delete_sync(work.sync.as_ref());
            (work.done)();
        }
    }
}

fn context_options() -> js_sys::Object {
    let options = js_sys::Object::new();
    // Strokes compute their own coverage, and nothing uses depth.
    for name in ["antialias", "depth", "stencil"] {
        js_sys::Reflect::set(&options, &JsValue::from_str(name), &JsValue::FALSE)
            .expect("a plain object accepts properties");
    }
    options
}

impl Buffer {
    /// Replace the whole content. The GPU may still read the previous content,
    /// so this never waits for it.
    pub fn replace<T: bytemuck::Pod>(&self, data: &[T]) {
        self.gl.bind_buffer(self);
        self.gl.raw.buffer_data_with_u8_array(
            self.target,
            bytemuck::cast_slice(data),
            Raw::DYNAMIC_DRAW,
        );
    }

    pub fn write<T: bytemuck::Pod>(&self, offset: u64, data: &[T]) {
        if data.is_empty() {
            return;
        }
        self.gl.bind_buffer(self);
        self.gl.raw.buffer_sub_data_with_i32_and_u8_array(
            self.target,
            offset as i32,
            bytemuck::cast_slice(data),
        );
    }
}

impl Drop for Buffer {
    fn drop(&mut self) {
        self.gl.raw.delete_buffer(Some(&self.raw));
    }
}

impl Drop for Texture {
    fn drop(&mut self) {
        self.gl.raw.delete_framebuffer(self.framebuffer.as_ref());
        self.gl.raw.delete_texture(Some(&self.raw));
    }
}

impl Multisample {
    /// Copy the averaged samples into `resolved`.
    pub fn resolve(&self) {
        let gl = &self.gl.raw;
        let [width, height] = self.resolved.size.map(|size| size as i32);
        gl.bind_framebuffer(Raw::READ_FRAMEBUFFER, Some(&self.framebuffer));
        gl.bind_framebuffer(Raw::DRAW_FRAMEBUFFER, self.resolved.framebuffer.as_ref());
        // The scissor also applies to this copy.
        gl.scissor(0, 0, width, height);
        gl.blit_framebuffer(
            0,
            0,
            width,
            height,
            0,
            0,
            width,
            height,
            Raw::COLOR_BUFFER_BIT,
            Raw::NEAREST,
        );
        let mut state = self.gl.state.borrow_mut();
        state.scissor = [0, 0, width, height];
        // Neither binding point matches a single framebuffer now.
        state.framebuffer = u32::MAX;
    }
}

impl Drop for Multisample {
    fn drop(&mut self) {
        self.gl.raw.delete_framebuffer(Some(&self.framebuffer));
        self.gl.raw.delete_renderbuffer(Some(&self.renderbuffer));
    }
}

impl Program {
    fn use_program(&self) -> Option<&WebGlUniformLocation> {
        let gl = &self.gl.raw;
        let location = self.linked.get_or_init(|| {
            let program = self.raw.as_ref()?;
            // Asking for the status is what waits for the driver.
            let linked = gl.get_program_parameter(program, Raw::LINK_STATUS);
            if linked.as_bool() == Some(false) {
                let logs = self
                    .shaders
                    .iter()
                    .flatten()
                    .filter_map(|shader| gl.get_shader_info_log(shader))
                    .chain(gl.get_program_info_log(program))
                    .collect::<Vec<_>>()
                    .join("\n");
                web_sys::console::error_1(&JsValue::from_str(&format!(
                    "KvickChart GPU error: {} program: {logs}",
                    self.spec.label
                )));
            }
            for shader in &self.shaders {
                gl.delete_shader(shader.as_ref());
            }
            // Block binding 0 and texture unit 0 are the defaults, and no program
            // uses more than one of each.
            gl.get_uniform_location(program, "transform")
        });
        let mut state = self.gl.state.borrow_mut();
        if state.program != self.id {
            state.program = self.id;
            gl.use_program(self.raw.as_ref());
        }
        location.as_ref()
    }
}

impl Drop for Program {
    fn drop(&mut self) {
        self.gl.raw.delete_program(self.raw.as_ref());
    }
}

pub(crate) struct Pass<'a> {
    gl: &'a Gl,
    size: [u32; 2],
    program: Option<&'a Program>,
    vertices: [Option<(&'a Buffer, usize)>; MAX_SLOTS],
}

impl<'a> Pass<'a> {
    pub fn size(&self) -> [u32; 2] {
        self.size
    }

    pub fn scissor(&self, [x, y, width, height]: [u32; 4]) {
        let rect = [
            x as i32,
            self.size[1] as i32 - y as i32 - height as i32,
            width as i32,
            height as i32,
        ];
        let mut state = self.gl.state.borrow_mut();
        if state.scissor != rect {
            state.scissor = rect;
            self.gl.raw.scissor(rect[0], rect[1], rect[2], rect[3]);
        }
    }

    /// Select a program and its transform. `blend` composites over the target.
    pub fn program(&mut self, program: &'a Program, transform: Transform, blend: bool) {
        let location = program.use_program();
        // Compare bits: the values may be any float.
        let bits = transform.map(f32::to_bits);
        if program.transform.get() != Some(bits) {
            program.transform.set(Some(bits));
            self.gl.raw.uniform4fv_with_f32_array(location, &transform);
        }
        let mut state = self.gl.state.borrow_mut();
        if state.blend != blend {
            state.blend = blend;
            if blend {
                self.gl.raw.enable(Raw::BLEND);
            } else {
                self.gl.raw.disable(Raw::BLEND);
            }
        }
        self.program = Some(program);
    }

    pub fn block(&mut self, block: &Buffer) {
        let mut state = self.gl.state.borrow_mut();
        if state.uniform_block != block.id {
            state.uniform_block = block.id;
            self.gl
                .raw
                .bind_buffer_base(Raw::UNIFORM_BUFFER, 0, Some(&block.raw));
        }
    }

    pub fn texture(&mut self, texture: &Texture) {
        self.gl.bind_texture(texture);
    }

    /// Bind the buffer for one of the program's layouts, starting at `offset` bytes.
    pub fn vertices(&mut self, slot: usize, buffer: &'a Buffer, offset: usize) {
        self.vertices[slot] = Some((buffer, offset));
    }

    /// Draw vertices of one instance.
    pub fn draw(&mut self, vertices: Range<usize>) {
        if vertices.is_empty() {
            return;
        }
        let program = self.program.expect("a selected program");
        self.bind_attributes(program, 0);
        self.gl.raw.draw_arrays(
            topology(program.spec),
            vertices.start as i32,
            vertices.len() as i32,
        );
    }

    /// Draw the first `vertices` for every instance in the range.
    pub fn draw_instances(&mut self, vertices: usize, instances: Range<usize>) {
        if instances.is_empty() {
            return;
        }
        let program = self.program.expect("a selected program");
        self.bind_attributes(program, instances.start);
        self.gl.raw.draw_arrays_instanced(
            topology(program.spec),
            0,
            vertices as i32,
            instances.len() as i32,
        );
    }

    fn bind_attributes(&self, program: &Program, first_instance: usize) {
        let gl = &self.gl.raw;
        let mut needed = 0_u32;
        for (slot, layout) in program.spec.layouts.iter().enumerate() {
            let (buffer, offset) = self.vertices[slot].expect("a buffer for every layout");
            // WebGL has no base instance, so move the buffer start instead.
            let mut offset = offset
                + if layout.instanced {
                    first_instance * layout.stride
                } else {
                    0
                };
            for &(location, components) in layout.attributes {
                needed |= 1 << location;
                let pointer = AttributePointer {
                    buffer: buffer.id,
                    offset,
                    stride: layout.stride,
                    divisor: u32::from(layout.instanced),
                };
                offset += components * 4;
                let previous = self.gl.state.borrow().attributes[location as usize];
                if previous == Some(pointer) {
                    continue;
                }
                self.gl.state.borrow_mut().attributes[location as usize] = Some(pointer);
                self.gl.bind_buffer(buffer);
                let (components, stride, offset) = (
                    components as i32,
                    layout.stride as i32,
                    pointer.offset as i32,
                );
                if layout.integer == Some(location) {
                    gl.vertex_attrib_i_pointer_with_i32(
                        location,
                        components,
                        Raw::INT,
                        stride,
                        offset,
                    );
                } else {
                    gl.vertex_attrib_pointer_with_i32(
                        location,
                        components,
                        Raw::FLOAT,
                        false,
                        stride,
                        offset,
                    );
                }
                if previous.map_or(0, |previous| previous.divisor) != pointer.divisor {
                    gl.vertex_attrib_divisor(location, pointer.divisor);
                }
            }
        }
        // An enabled attribute must keep a live buffer even when unused.
        let mut state = self.gl.state.borrow_mut();
        let changed = state.enabled_attributes ^ needed;
        for location in (0..MAX_ATTRIBUTES as u32).filter(|location| changed >> location & 1 == 1) {
            if needed >> location & 1 == 1 {
                gl.enable_vertex_attrib_array(location);
            } else {
                gl.disable_vertex_attrib_array(location);
            }
        }
        state.enabled_attributes = needed;
    }
}

fn topology(spec: &ProgramSpec) -> u32 {
    if spec.strip {
        Raw::TRIANGLE_STRIP
    } else {
        Raw::TRIANGLES
    }
}
