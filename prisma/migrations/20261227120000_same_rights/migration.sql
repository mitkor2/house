-- Everybody inspects and reviews; an admin also runs the office (DECISIONS.md D51).
INSERT INTO "roles" ("user_id", "role") SELECT u."id", r."role" FROM "users" u CROSS JOIN (VALUES ('engineer'::"RoleName"), ('reviewer'::"RoleName")) AS r("role") ON CONFLICT DO NOTHING;
