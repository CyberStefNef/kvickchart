use std::fmt;

pub(crate) type KvickResult<T> = Result<T, KvickError>;

#[derive(Debug, Clone, PartialEq)]
pub(crate) enum KvickError {
    Message(String),
}

impl KvickError {
    pub(crate) fn message(message: impl Into<String>) -> Self {
        Self::Message(message.into())
    }
}

impl fmt::Display for KvickError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Message(message) => write!(f, "{message}"),
        }
    }
}

impl std::error::Error for KvickError {}

impl From<String> for KvickError {
    fn from(value: String) -> Self {
        Self::Message(value)
    }
}

impl From<&str> for KvickError {
    fn from(value: &str) -> Self {
        Self::Message(value.to_string())
    }
}
