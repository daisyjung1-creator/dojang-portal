-- The dojang can fix a family's form answers; remember when it did.
alter table event_responses add column if not exists edited_at timestamptz;
