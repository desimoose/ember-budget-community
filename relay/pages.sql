CREATE TRIGGER IF NOT EXISTS beta_limit BEFORE INSERT ON ledgers WHEN (SELECT count(*) FROM ledgers)>=100 BEGIN SELECT RAISE(ABORT,'Sync capacity reached'); END;
