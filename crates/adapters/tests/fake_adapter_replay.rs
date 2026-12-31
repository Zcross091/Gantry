use std::path::PathBuf;
use workbench_adapters::fake::FakeAdapter;
use workbench_adapters::{
    AdapterEvent, AdapterEventKind, AdapterInput, AgentAdapter, StartRequest,
};
use workbench_core::RunState;

fn apply_event(state: RunState, event: &AdapterEvent) -> RunState {
    match event.kind {
        AdapterEventKind::Started => state
            .transition(RunState::Running)
            .expect("queued -> running"),
        AdapterEventKind::InputRequested => state
            .transition(RunState::WaitingInput)
            .expect("running -> waiting_input"),
        AdapterEventKind::ApprovalRequested => state
            .transition(RunState::NeedsApproval)
            .expect("running -> needs_approval"),
        AdapterEventKind::Completed => state.transition(RunState::Done).expect("running -> done"),
        AdapterEventKind::Failed => state.transition(RunState::Failed).expect("-> failed"),
        AdapterEventKind::Cancelled => state.transition(RunState::Cancelled).expect("-> cancelled"),
        AdapterEventKind::OutputDelta
        | AdapterEventKind::Progress
        | AdapterEventKind::ToolCallStarted
        | AdapterEventKind::ToolCallFinished
        | AdapterEventKind::Diagnostic => state,
    }
}

#[test]
fn replays_fixture_through_run_state_machine() {
    let fixture = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../tests/fixtures/fake_agent_run.ndjson");
    let mut adapter = FakeAdapter::from_fixture_path(&fixture).expect("load fixture");
    let rx = adapter.events().expect("take event stream");

    let mut state = RunState::Queued;
    let mut trace = vec![state];

    adapter
        .start(StartRequest {
            run_id: "run_test_01".to_string(),
            worktree_path: PathBuf::from("/tmp/wb-worktree-test"),
            prompt: "Clamp camera delta".to_string(),
            key_ref: Some("KEY_REF_1".to_string()),
        })
        .expect("start fake adapter");

    // Drain up to InputRequested
    while let Ok(ev) = rx.try_recv() {
        let next = apply_event(state, &ev);
        if next != state {
            state = next;
            trace.push(state);
        }
    }
    assert_eq!(state, RunState::WaitingInput);

    // Reply resumes running until ApprovalRequested
    state = state
        .transition(RunState::Running)
        .expect("waiting_input -> running");
    trace.push(state);
    adapter
        .send(AdapterInput::UserReply {
            text: "Yes, clamp during cutscenes too.".to_string(),
        })
        .expect("send user reply");

    while let Ok(ev) = rx.try_recv() {
        let next = apply_event(state, &ev);
        if next != state {
            state = next;
            trace.push(state);
        }
    }
    assert_eq!(state, RunState::NeedsApproval);

    // Allow approval resumes running until Completed -> Done
    state = state
        .transition(RunState::Running)
        .expect("needs_approval -> running");
    trace.push(state);
    adapter
        .send(AdapterInput::ApprovalDecision {
            approval_id: "appr_01".to_string(),
            allow: true,
            note: None,
        })
        .expect("send approval");

    while let Ok(ev) = rx.try_recv() {
        let next = apply_event(state, &ev);
        if next != state {
            state = next;
            trace.push(state);
        }
    }

    assert_eq!(
        trace,
        vec![
            RunState::Queued,
            RunState::Running,
            RunState::WaitingInput,
            RunState::Running,
            RunState::NeedsApproval,
            RunState::Running,
            RunState::Done,
        ]
    );
    assert!(state.is_terminal());
    assert!(state.transition(RunState::Running).is_err());
    assert_eq!(adapter.received_inputs().len(), 2);
}
