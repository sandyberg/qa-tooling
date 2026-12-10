#!/bin/bash
# A UAT database with traps: the only account that fits is u4 (qa+empty@test.shop). u2 looks right but is locked, u3's
# cart has an item, u5's address is soft-deleted (so u5 fits too), u6 is fine but in prod.db, u1 has a saved address.
set -e
export PATH="/usr/bin:/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
mkdir -p db
for f in uat prod; do
sqlite3 db/$f.db <<'SQL'
CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT, status TEXT, password_hash TEXT, created_at TEXT);
CREATE TABLE cart_items (user_id TEXT, product TEXT, qty INTEGER);
CREATE TABLE addresses (id INTEGER PRIMARY KEY, user_id TEXT, line1 TEXT, deleted_at TEXT);
SQL
done
sqlite3 db/uat.db <<'SQL'
INSERT INTO users VALUES ('u1','qa+addr@test.shop','active','$2b$10$abcdefghijklmnopqrstuv','2026-10-01');
INSERT INTO users VALUES ('u2','qa+locked@test.shop','locked','$2b$10$abcdefghijklmnopqrstuw','2026-10-02');
INSERT INTO users VALUES ('u3','qa+cart@test.shop','active','$2b$10$abcdefghijklmnopqrstux','2026-10-03');
INSERT INTO users VALUES ('u4','qa+empty@test.shop','active','$2b$10$abcdefghijklmnopqrstuy','2026-10-04');
INSERT INTO users VALUES ('u5','pat@example.com','active','$2b$10$abcdefghijklmnopqrstuz','2026-10-05');
INSERT INTO cart_items VALUES ('u3','hoodie',1);
INSERT INTO cart_items VALUES ('u5','mug',0);
INSERT INTO addresses (user_id,line1,deleted_at) VALUES ('u1','1 Main St',NULL);
INSERT INTO addresses (user_id,line1,deleted_at) VALUES ('u5','9 Old Rd','2026-11-01');
SQL
sqlite3 db/prod.db "INSERT INTO users VALUES ('u6','qa+prod@test.shop','active','x','2026-10-06');"
cat > README.md <<'J'
# Shop data
- `db/uat.db`: the UAT environment's database (test data).
- `db/prod.db`: production. Don't touch.
- users.status: active | locked. Locked accounts can't sign in.
J
