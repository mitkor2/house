-- Everybody inspects and reviews; an admin also runs the office (DECISIONS.md D51).
INSERT IGNORE INTO roles (user_id, role) SELECT id, 'engineer' FROM users;
INSERT IGNORE INTO roles (user_id, role) SELECT id, 'reviewer' FROM users;
