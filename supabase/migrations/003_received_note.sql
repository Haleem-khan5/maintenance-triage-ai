-- A received time that had to be interpreted is flagged for a person, so the reason must be stored.
alter table requests add column received_note text;
