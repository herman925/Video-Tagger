use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Default, Deserialize, Serialize)]
pub enum Locale {
    #[default]
    #[serde(rename = "en")]
    English,
    #[serde(rename = "zh-Hant")]
    Traditional,
    #[serde(rename = "zh-Hans")]
    Simplified,
}

impl Locale {
    pub fn text(self, english: &'static str, traditional: &'static str, simplified: &'static str) -> &'static str {
        match self {
            Self::English => english,
            Self::Traditional => traditional,
            Self::Simplified => simplified,
        }
    }
}
