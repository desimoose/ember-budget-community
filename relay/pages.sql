CREATE TRIGGER IF NOT EXISTS beta_limit BEFORE INSERT ON ledgers WHEN (SELECT count(*) FROM ledgers)>=100 BEGIN SELECT RAISE(ABORT,'Sync capacity reached'); END;

CREATE TABLE IF NOT EXISTS admissions(id TEXT PRIMARY KEY REFERENCES ledgers(id) ON DELETE CASCADE, created INTEGER NOT NULL);
CREATE TRIGGER IF NOT EXISTS admission_limit BEFORE INSERT ON ledgers WHEN (SELECT count(*) FROM admissions WHERE created>unixepoch()-3600)>=5 OR (SELECT count(*) FROM admissions WHERE created>unixepoch()-86400)>=10 BEGIN SELECT RAISE(ABORT,'Sync capacity reached'); END;
CREATE TRIGGER IF NOT EXISTS admit AFTER INSERT ON ledgers BEGIN INSERT INTO admissions VALUES(NEW.id,unixepoch()); END;
