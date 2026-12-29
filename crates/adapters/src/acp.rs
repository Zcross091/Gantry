use serde::{Deserialize, Serialize};
use serde_json::Value;

/// Line-delimited JSON-RPC 2.0 helper for Agent Client Protocol (ACP) over stdio.
/// Note: Specific agent binary names, versions, launch flags, and auth methods are
/// intentionally NOT hardcoded here — verify them against installed binaries per Spike 4b.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct AcpFrame {
    pub jsonrpc: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub id: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub method: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub params: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub result: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<Value>,
}

impl AcpFrame {
    pub fn request(id: u64, method: impl Into<String>, params: Value) -> Self {
        Self {
            jsonrpc: "2.0".to_string(),
            id: Some(Value::from(id)),
            method: Some(method.into()),
            params: Some(params),
            result: None,
            error: None,
        }
    }

    pub fn notification(method: impl Into<String>, params: Value) -> Self {
        Self {
            jsonrpc: "2.0".to_string(),
            id: None,
            method: Some(method.into()),
            params: Some(params),
            result: None,
            error: None,
        }
    }

    pub fn parse_ndjson_line(line: &str) -> Result<Self, serde_json::Error> {
        serde_json::from_str(line.trim_end_matches(&['\r', '\n'][..]))
    }

    pub fn to_ndjson_line(&self) -> Result<String, serde_json::Error> {
        let mut s = serde_json::to_string(self)?;
        s.push('\n');
        Ok(s)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn roundtrips_acp_initialize_frame() {
        let frame = AcpFrame::request(1, "initialize", json!({ "protocolVersion": 1 }));
        let line = frame.to_ndjson_line().unwrap();
        assert!(line.ends_with('\n'));
        let parsed = AcpFrame::parse_ndjson_line(&line).unwrap();
        assert_eq!(parsed.method.as_deref(), Some("initialize"));
        assert_eq!(parsed.id, Some(Value::from(1)));
    }
}
