CREATE TABLE contents(id TEXT PRIMARY KEY, html TEXT NOT NULL);
CREATE TABLE rules(id TEXT PRIMARY KEY,name TEXT UNIQUE NOT NULL,ips TEXT NOT NULL,priority INTEGER NOT NULL,enabled INTEGER NOT NULL,content TEXT NOT NULL REFERENCES contents(id));
CREATE TABLE settings(id INTEGER PRIMARY KEY CHECK(id=1),logging INTEGER NOT NULL,days INTEGER NOT NULL);
CREATE TABLE logs(id INTEGER PRIMARY KEY AUTOINCREMENT,ts INTEGER NOT NULL,ip TEXT,url TEXT,ua TEXT,label TEXT,status INTEGER,content TEXT REFERENCES contents(id));
CREATE INDEX expiry ON logs(ts);
CREATE INDEX versions ON logs(content);
INSERT INTO settings VALUES(1,1,7);
INSERT INTO contents VALUES('initial','<!doctype html><meta charset="utf-8"><h1>기본 페이지</h1>');
INSERT INTO rules VALUES('default','기본 응답','',0,1,'initial');
