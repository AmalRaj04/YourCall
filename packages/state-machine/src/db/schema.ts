// Drizzle schema for YourCall. packages/state-machine owns it because the state
// machine is the only writer of intervention state (CLAUDE.md rule 2, AR-5.1).
//
// Phase 1 adds the tables listed in docs/SPEC.md "Data, storage and deployment":
// interventions, intervention_events (append-only), outbox, packets, calls,
// utterances, protocol_acts, decisions, approvers, policies.
export {};
