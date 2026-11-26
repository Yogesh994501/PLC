import { relations } from 'drizzle-orm';
import {
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  displayName: text('display_name').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const plcProjects = pgTable(
  'plc_projects',
  {
    id: text('id').notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    manufacturer: text('manufacturer').notNull(),
    plcModel: text('plc_model').notNull(),
    firmware: text('firmware').notNull().default(''),
    version: text('version').notNull().default('1.0.0'),
    documentJson: jsonb('document_json').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ name: 'plc_projects_user_id_id_pk', columns: [table.userId, table.id] }),
    index('plc_projects_updated_idx').on(table.userId, table.updatedAt),
  ]
);

export const chatMessages = pgTable(
  'chat_messages',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    projectId: text('project_id').notNull(),
    role: text('role').notNull(), // 'user' | 'model'
    content: text('content').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('chat_messages_user_proj_idx').on(table.userId, table.projectId, table.id)]
);

export const usersRelations = relations(users, ({ many }) => ({
  projects: many(plcProjects),
  chatMessages: many(chatMessages),
}));

export const plcProjectsRelations = relations(plcProjects, ({ one }) => ({
  owner: one(users, {
    fields: [plcProjects.userId],
    references: [users.id],
  }),
}));

export const chatMessagesRelations = relations(chatMessages, ({ one }) => ({
  author: one(users, {
    fields: [chatMessages.userId],
    references: [users.id],
  }),
}));
