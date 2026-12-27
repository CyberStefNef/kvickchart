use std::fmt;

pub(crate) type KvickResult<T> = Result<T, KvickError>;

#[derive(Debug, Clone, PartialEq)]
pub(crate) struct KvickError(String);

impl KvickError {
    pub(crate) fn message(message: impl Into<String>) -> Self {
        Self(message.into())
    }
}

impl fmt::Display for KvickError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}
