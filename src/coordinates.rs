pub type Color = [f32; 4];

#[derive(Debug, Clone, Copy)]
pub struct DataBounds {
    pub x_min: f64,
    pub x_max: f64,
    pub y_min: f64,
    pub y_max: f64,
}

impl DataBounds {
    pub fn empty() -> Self {
        Self {
            x_min: f64::INFINITY,
            x_max: f64::NEG_INFINITY,
            y_min: f64::INFINITY,
            y_max: f64::NEG_INFINITY,
        }
    }

    pub fn include_point(&mut self, x: f64, y: f64) {
        self.x_min = self.x_min.min(x);
        self.x_max = self.x_max.max(x);
        self.y_min = self.y_min.min(y);
        self.y_max = self.y_max.max(y);
    }

    pub fn is_valid(self) -> bool {
        self.x_min.is_finite()
            && self.x_max.is_finite()
            && self.y_min.is_finite()
            && self.y_max.is_finite()
    }
}

pub fn lower_bound_ascending(values: &[f64], target: f64) -> usize {
    let mut left = 0;
    let mut right = values.len();
    while left < right {
        let mid = left + (right - left) / 2;
        if values[mid] < target {
            left = mid + 1;
        } else {
            right = mid;
        }
    }
    left
}

pub fn upper_bound_ascending(values: &[f64], target: f64) -> usize {
    let mut left = 0;
    let mut right = values.len();
    while left < right {
        let mid = left + (right - left) / 2;
        if values[mid] <= target {
            left = mid + 1;
        } else {
            right = mid;
        }
    }
    left
}

pub fn lower_bound_descending(values: &[f64], target: f64) -> usize {
    let mut left = 0;
    let mut right = values.len();
    while left < right {
        let mid = left + (right - left) / 2;
        if values[mid] > target {
            left = mid + 1;
        } else {
            right = mid;
        }
    }
    left
}

pub fn upper_bound_descending(values: &[f64], target: f64) -> usize {
    let mut left = 0;
    let mut right = values.len();
    while left < right {
        let mid = left + (right - left) / 2;
        if values[mid] >= target {
            left = mid + 1;
        } else {
            right = mid;
        }
    }
    left
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn data_bounds_accumulate() {
        let mut bounds = DataBounds::empty();
        bounds.include_point(1.0, 2.0);
        bounds.include_point(5.0, 8.0);
        assert!(bounds.is_valid());
        assert_eq!(bounds.x_min, 1.0);
        assert_eq!(bounds.x_max, 5.0);
        assert_eq!(bounds.y_min, 2.0);
        assert_eq!(bounds.y_max, 8.0);
    }

    #[test]
    fn data_bounds_empty_is_invalid() {
        let bounds = DataBounds::empty();
        assert!(!bounds.is_valid());
    }

    #[test]
    fn lower_bound_ascending_empty() {
        assert_eq!(lower_bound_ascending(&[], 5.0), 0);
    }

    #[test]
    fn lower_bound_ascending_finds_correct_index() {
        let values = [1.0, 3.0, 5.0, 7.0, 9.0];
        assert_eq!(lower_bound_ascending(&values, 4.0), 2);
        assert_eq!(lower_bound_ascending(&values, 1.0), 0);
        assert_eq!(lower_bound_ascending(&values, 10.0), 5);
    }

    #[test]
    fn upper_bound_ascending_finds_correct_index() {
        let values = [1.0, 3.0, 5.0, 7.0, 9.0];
        assert_eq!(upper_bound_ascending(&values, 4.0), 2);
        assert_eq!(upper_bound_ascending(&values, 5.0), 3);
        assert_eq!(upper_bound_ascending(&values, 0.0), 0);
    }

    #[test]
    fn lower_bound_descending_finds_correct_index() {
        let values = [9.0, 7.0, 5.0, 3.0, 1.0];
        assert_eq!(lower_bound_descending(&values, 4.0), 3);
        assert_eq!(lower_bound_descending(&values, 9.0), 0);
        assert_eq!(lower_bound_descending(&values, 0.0), 5);
    }

    #[test]
    fn upper_bound_descending_finds_correct_index() {
        let values = [9.0, 7.0, 5.0, 3.0, 1.0];
        assert_eq!(upper_bound_descending(&values, 4.0), 3);
        assert_eq!(upper_bound_descending(&values, 5.0), 3);
        assert_eq!(upper_bound_descending(&values, 10.0), 0);
    }
}
