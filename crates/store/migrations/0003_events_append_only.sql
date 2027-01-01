-- The events table is the replay and audit log, so rows must not change after they
-- are written. These triggers enforce that for every connection.
--
-- Side effect: events.run_id is ON DELETE CASCADE, and cascaded deletes fire
-- BEFORE DELETE triggers too. A run that has events therefore cannot be deleted
-- until the log is handled separately. Nothing in the repo deletes runs today.

CREATE TRIGGER IF NOT EXISTS events_no_update
BEFORE UPDATE ON events
BEGIN
    SELECT RAISE(ABORT, 'events are append-only');
END;

CREATE TRIGGER IF NOT EXISTS events_no_delete
BEFORE DELETE ON events
BEGIN
    SELECT RAISE(ABORT, 'events are append-only');
END;
