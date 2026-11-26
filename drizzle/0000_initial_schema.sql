CREATE TABLE IF NOT EXISTS "users" (
  "id" serial PRIMARY KEY NOT NULL,
  "uid" text NOT NULL UNIQUE,
  "email" text NOT NULL,
  "display_name" text DEFAULT '' NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "plc_projects" (
  "id" text NOT NULL,
  "user_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "description" text DEFAULT '' NOT NULL,
  "manufacturer" text NOT NULL,
  "plc_model" text NOT NULL,
  "firmware" text DEFAULT '' NOT NULL,
  "version" text DEFAULT '1.0.0' NOT NULL,
  "document_json" jsonb NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "plc_projects_user_id_id_pk" PRIMARY KEY ("user_id", "id")
);

CREATE INDEX IF NOT EXISTS "plc_projects_updated_idx" ON "plc_projects" ("user_id", "updated_at");

CREATE TABLE IF NOT EXISTS "chat_messages" (
  "id" serial PRIMARY KEY NOT NULL,
  "user_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "project_id" text NOT NULL,
  "role" text NOT NULL,
  "content" text NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS "chat_messages_user_proj_idx" ON "chat_messages" ("user_id", "project_id", "id");
