-- Transition plc_projects from global single-column PK ("id") to user-scoped composite PK ("user_id", "id")
-- Safe to run repeatedly on fresh or existing databases.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_constraint c
    JOIN pg_class t ON c.conrelid = t.oid
    WHERE t.relname = 'plc_projects'
      AND c.conname = 'plc_projects_pkey'
      AND c.contype = 'p'
  ) THEN
    ALTER TABLE "plc_projects" DROP CONSTRAINT "plc_projects_pkey";
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint c
    JOIN pg_class t ON c.conrelid = t.oid
    WHERE t.relname = 'plc_projects'
      AND c.contype = 'p'
  ) THEN
    ALTER TABLE "plc_projects" ADD CONSTRAINT "plc_projects_user_id_id_pk" PRIMARY KEY ("user_id", "id");
  END IF;
END
$$;

CREATE INDEX IF NOT EXISTS "plc_projects_updated_idx" ON "plc_projects" ("user_id", "updated_at");
CREATE INDEX IF NOT EXISTS "chat_messages_user_proj_idx" ON "chat_messages" ("user_id", "project_id", "id");
