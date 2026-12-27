-- A request starts with a name and a phone; the property is described in the call (DECISIONS.md D53).
ALTER TABLE "properties" ALTER COLUMN "type" DROP NOT NULL;
