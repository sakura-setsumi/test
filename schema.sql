CREATE TABLE users(name TEXT PRIMARY KEY NOT NULL,salt TEXT NOT NULL,hash TEXT NOT NULL,enabled INTEGER NOT NULL CHECK(enabled IN (0,1)),role TEXT NOT NULL DEFAULT 'user' CHECK(role IN ('admin','user')));
CREATE TABLE sessions(token_hash TEXT PRIMARY KEY NOT NULL,name TEXT NOT NULL,expires INTEGER NOT NULL);
CREATE INDEX session_expiry ON sessions(expires);
CREATE TABLE tasks(id TEXT PRIMARY KEY NOT NULL,owner TEXT NOT NULL);
CREATE TABLE limits(ip_hash TEXT PRIMARY KEY NOT NULL,count INTEGER NOT NULL,expires INTEGER NOT NULL);
CREATE INDEX limit_expiry ON limits(expires);
CREATE TABLE migration(id INTEGER PRIMARY KEY, completed INTEGER NOT NULL, counts TEXT NOT NULL);
CREATE TABLE assets(id TEXT PRIMARY KEY NOT NULL,library TEXT NOT NULL CHECK(library IN ('portraits','wigs','scenes')),name TEXT NOT NULL,mime TEXT NOT NULL,owner TEXT NOT NULL,created INTEGER NOT NULL,data BLOB NOT NULL);
CREATE INDEX assets_library ON assets(library, created);
