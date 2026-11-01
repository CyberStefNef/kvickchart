@group(0) @binding(0) var data_layer: texture_2d<f32>;

@vertex fn vs_main(@builtin(vertex_index) index: u32) -> @builtin(position) vec4<f32> {
    let corners = array<vec2<f32>,6>(vec2<f32>(-1,1),vec2<f32>(1,1),vec2<f32>(-1,-1),vec2<f32>(-1,-1),vec2<f32>(1,1),vec2<f32>(1,-1));
    return vec4<f32>(corners[index],0,1);
}

@fragment fn fs_main(@builtin(position) position: vec4<f32>) -> @location(0) vec4<f32> {
    // Exact physical-pixel fetch. No scaling, interpolation, or CPU readback.
    return textureLoad(data_layer,vec2<i32>(position.xy),0);
}
