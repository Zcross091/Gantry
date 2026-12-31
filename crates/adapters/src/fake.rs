use crate::{
    AdapterCapabilities, AdapterError, AdapterEvent, AdapterEventKind, AdapterEventStream,
    AdapterInput, AdapterMode, AgentAdapter, StartRequest,
};
use std::fs;
use std::path::Path;
use std::sync::mpsc::{self, Sender};

/// Deterministic test adapter that replays recorded NDJSON AdapterEvent lines
/// from a fixture file without requiring live agent binaries or API accounts.
pub struct FakeAdapter {
    recorded: Vec<AdapterEvent>,
    tx: Option<Sender<AdapterEvent>>,
    rx: Option<AdapterEventStream>,
    cursor: usize,
    started: bool,
    stopped: bool,
    received_inputs: Vec<AdapterInput>,
}

impl FakeAdapter {
    /// Loads recorded NDJSON events from disk (one AdapterEvent JSON object per line).
    pub fn from_fixture_path(path: impl AsRef<Path>) -> Result<Self, AdapterError> {
        let raw = fs::read_to_string(path)?;
        Self::from_ndjson(&raw)
    }

    /// Parses recorded NDJSON events directly from an in-memory string.
    pub fn from_ndjson(raw: &str) -> Result<Self, AdapterError> {
        let mut recorded = Vec::new();
        for line in raw.lines() {
            let trimmed = line.trim();
            if trimmed.is_empty() || trimmed.starts_with('#') {
                continue;
            }
            let event: AdapterEvent = serde_json::from_str(trimmed)?;
            recorded.push(event);
        }

        let (tx, rx) = mpsc::channel();
        Ok(Self {
            recorded,
            tx: Some(tx),
            rx: Some(rx),
            cursor: 0,
            started: false,
            stopped: false,
            received_inputs: Vec::new(),
        })
    }

    /// Emits recorded events until the channel pauses at InputRequested/ApprovalRequested
    /// or reaches the end of the fixture.
    pub fn pump_until_pause(&mut self) -> Result<Option<AdapterEventKind>, AdapterError> {
        if !self.started {
            return Err(AdapterError::NotStarted);
        }
        if self.stopped {
            return Err(AdapterError::AlreadyStopped);
        }

        let tx = self.tx.as_ref().ok_or(AdapterError::AlreadyStopped)?;
        while self.cursor < self.recorded.len() {
            let ev = self.recorded[self.cursor].clone();
            let kind = ev.kind;
            self.cursor += 1;
            // Return error if receiver has been dropped (channel closed) instead of silently dropping events
            tx.send(ev).map_err(|_| {
                AdapterError::Other("event channel closed: receiver dropped".to_string())
            })?;

            if matches!(
                kind,
                AdapterEventKind::InputRequested
                    | AdapterEventKind::ApprovalRequested
                    | AdapterEventKind::Completed
                    | AdapterEventKind::Failed
                    | AdapterEventKind::Cancelled
            ) {
                return Ok(Some(kind));
            }
        }
        Ok(None)
    }

    pub fn received_inputs(&self) -> &[AdapterInput] {
        &self.received_inputs
    }
}

impl AgentAdapter for FakeAdapter {
    fn capabilities(&self) -> AdapterCapabilities {
        AdapterCapabilities {
            adapter_id: "fake-replay".to_string(),
            mode: AdapterMode::Fake,
            supports_structured_events: true,
            supports_approvals: true,
            supports_user_input: true,
            supports_cancel: true,
            supports_pty_attach: false,
        }
    }

    fn start(&mut self, _req: StartRequest) -> Result<(), AdapterError> {
        if self.stopped {
            return Err(AdapterError::AlreadyStopped);
        }
        self.started = true;
        self.pump_until_pause()?;
        Ok(())
    }

    fn send(&mut self, input: AdapterInput) -> Result<(), AdapterError> {
        if !self.started {
            return Err(AdapterError::NotStarted);
        }
        if self.stopped {
            return Err(AdapterError::AlreadyStopped);
        }
        self.received_inputs.push(input);
        self.pump_until_pause()?;
        Ok(())
    }

    fn stop(&mut self) -> Result<(), AdapterError> {
        if !self.started {
            return Err(AdapterError::NotStarted);
        }
        if !self.stopped {
            self.stopped = true;
            if let Some(tx) = self.tx.take() {
                // Return error if receiver dropped instead of silently ignoring
                tx.send(AdapterEvent {
                    ts: "2026-12-28T23:00:59Z".to_string(),
                    kind: AdapterEventKind::Cancelled,
                    summary: "Fake session stopped".to_string(),
                    payload: serde_json::json!({ "reason": "stop_called" }),
                })
                .map_err(|_| {
                    AdapterError::Other("event channel closed: receiver dropped".to_string())
                })?;
            }
        }
        Ok(())
    }

    fn events(&mut self) -> Result<AdapterEventStream, AdapterError> {
        self.rx
            .take()
            .ok_or_else(|| AdapterError::Other("event stream already taken".to_string()))
    }
}
