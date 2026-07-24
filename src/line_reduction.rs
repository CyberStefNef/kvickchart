#[derive(Clone, Copy)]
struct OrderedPixelPoint {
    order: usize,
    pixel: [f32; 2],
}

pub(crate) struct PixelColumnReducer {
    output: Vec<[f32; 2]>,
    bucket_column: Option<i64>,
    bucket_len: usize,
    small_points: [OrderedPixelPoint; 4],
    first: OrderedPixelPoint,
    min_y: OrderedPixelPoint,
    max_y: OrderedPixelPoint,
    last: OrderedPixelPoint,
}

impl PixelColumnReducer {
    pub(crate) fn new() -> Self {
        let zero = OrderedPixelPoint {
            order: 0,
            pixel: [0.0, 0.0],
        };

        Self {
            output: Vec::new(),
            bucket_column: None,
            bucket_len: 0,
            small_points: [zero; 4],
            first: zero,
            min_y: zero,
            max_y: zero,
            last: zero,
        }
    }

    pub(crate) fn push(&mut self, pixel: [f32; 2]) {
        let column = pixel_column(pixel);
        if self.bucket_column.is_some_and(|current| current != column) {
            self.flush();
        }

        let point = OrderedPixelPoint {
            order: self.bucket_len,
            pixel,
        };
        if self.bucket_len == 0 {
            self.bucket_column = Some(column);
            self.first = point;
            self.min_y = point;
            self.max_y = point;
        }
        if self.bucket_len < self.small_points.len() {
            self.small_points[self.bucket_len] = point;
        }
        if pixel[1] < self.min_y.pixel[1] {
            self.min_y = point;
        }
        if pixel[1] > self.max_y.pixel[1] {
            self.max_y = point;
        }
        self.last = point;
        self.bucket_len += 1;
    }

    pub(crate) fn finish(mut self) -> Vec<[f32; 2]> {
        self.flush();
        self.output
    }

    fn flush(&mut self) {
        if self.bucket_len == 0 {
            return;
        }

        if self.bucket_len <= self.small_points.len() {
            for index in 0..self.bucket_len {
                self.emit(self.small_points[index].pixel);
            }
        } else {
            let mut selected = [self.first, self.min_y, self.max_y, self.last];
            selected.sort_by_key(|point| point.order);

            let mut previous_order = None;
            for point in selected {
                if previous_order == Some(point.order) {
                    continue;
                }
                self.emit(point.pixel);
                previous_order = Some(point.order);
            }
        }

        self.bucket_column = None;
        self.bucket_len = 0;
    }

    fn emit(&mut self, pixel: [f32; 2]) {
        push_unique_pixel(&mut self.output, pixel);
    }
}

pub(crate) fn push_unique_pixel(output: &mut Vec<[f32; 2]>, pixel: [f32; 2]) {
    if output.last().is_none_or(|last| {
        (last[0] - pixel[0]).abs() > f32::EPSILON || (last[1] - pixel[1]).abs() > f32::EPSILON
    }) {
        output.push(pixel);
    }
}

#[cfg(test)]
fn monotonic_direction(values: impl IntoIterator<Item = Option<f64>>) -> Option<i8> {
    let mut direction = 0;
    let mut previous: Option<f64> = None;
    for value in values {
        let value = value?;
        if let Some(previous_value) = previous {
            let delta = value - previous_value;
            if delta.abs() > f64::EPSILON {
                let next_direction = if delta > 0.0 { 1 } else { -1 };
                if direction == 0 {
                    direction = next_direction;
                } else if direction != next_direction {
                    return None;
                }
            }
        }
        previous = Some(value);
    }
    Some(direction)
}

fn pixel_column(pixel: [f32; 2]) -> i64 {
    pixel[0].floor() as i64
}

#[cfg(test)]
#[derive(Clone, Copy, Debug, PartialEq)]
struct PixelLinePoint {
    pixel: [f32; 2],
}

#[cfg(test)]
fn reduce_pixel_line_points(points: &[PixelLinePoint]) -> Vec<[f32; 2]> {
    if points.len() <= 2
        || monotonic_direction(points.iter().map(|point| Some(f64::from(point.pixel[0])))).is_none()
    {
        return points.iter().map(|point| point.pixel).collect();
    }

    let mut output = Vec::with_capacity(points.len());
    let mut start = 0;
    while start < points.len() {
        let column = pixel_column(points[start].pixel);
        let mut end = start + 1;
        while end < points.len() && pixel_column(points[end].pixel) == column {
            end += 1;
        }

        push_pixel_bucket(&mut output, &points[start..end]);
        start = end;
    }

    output
}

#[cfg(test)]
fn push_pixel_bucket(output: &mut Vec<[f32; 2]>, bucket: &[PixelLinePoint]) {
    if bucket.len() <= 4 {
        for point in bucket {
            push_unique_pixel(output, point.pixel);
        }
        return;
    }

    let mut min_y_index = 0;
    let mut max_y_index = 0;
    for (index, point) in bucket.iter().enumerate().skip(1) {
        if point.pixel[1] < bucket[min_y_index].pixel[1] {
            min_y_index = index;
        }
        if point.pixel[1] > bucket[max_y_index].pixel[1] {
            max_y_index = index;
        }
    }

    let mut selected = [0, min_y_index, max_y_index, bucket.len() - 1];
    selected.sort_unstable();

    let mut previous = None;
    for index in selected {
        if previous == Some(index) {
            continue;
        }
        push_unique_pixel(output, bucket[index].pixel);
        previous = Some(index);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pixel_column_reduction_preserves_first_extrema_and_last() {
        let points = pixel_points(&[
            [10.1, 5.0],
            [10.2, 20.0],
            [10.3, 4.0],
            [10.4, -2.0],
            [10.5, 7.0],
            [10.6, 9.0],
            [11.1, 1.0],
        ]);

        let reduced = reduce_pixel_line_points(&points);

        assert_eq!(
            reduced,
            vec![
                [10.1, 5.0],
                [10.2, 20.0],
                [10.4, -2.0],
                [10.6, 9.0],
                [11.1, 1.0],
            ]
        );
    }

    #[test]
    fn pixel_column_reduction_does_not_reduce_distinct_columns() {
        let points = pixel_points(&[[0.1, 1.0], [1.1, 2.0], [2.1, 3.0], [3.1, 4.0]]);

        let reduced = reduce_pixel_line_points(&points);

        assert_eq!(
            reduced,
            vec![[0.1, 1.0], [1.1, 2.0], [2.1, 3.0], [3.1, 4.0]]
        );
    }

    #[test]
    fn non_monotonic_pixel_x_keeps_every_point() {
        let points = pixel_points(&[
            [10.1, 1.0],
            [10.2, 2.0],
            [9.9, 3.0],
            [10.4, 4.0],
            [10.5, 5.0],
        ]);

        let reduced = reduce_pixel_line_points(&points);

        assert_eq!(
            reduced,
            vec![
                [10.1, 1.0],
                [10.2, 2.0],
                [9.9, 3.0],
                [10.4, 4.0],
                [10.5, 5.0],
            ]
        );
    }

    fn pixel_points(points: &[[f32; 2]]) -> Vec<PixelLinePoint> {
        points
            .iter()
            .copied()
            .map(|pixel| PixelLinePoint { pixel })
            .collect()
    }
}
