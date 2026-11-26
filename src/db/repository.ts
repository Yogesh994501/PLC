import { and, asc, desc, eq } from 'drizzle-orm';
import { DatabaseNotConfiguredError, getDb, type DbInstance } from './index.ts';
import { chatMessages, plcProjects, users } from './schema.ts';
import type { PLCProject } from '../core/types.ts';

export interface RepositoryOptions {
  database?: DbInstance;
}

export class ProjectPersistenceError extends Error {
  constructor(message = 'Project persistence affected 0 rows.') {
    super(message);
    this.name = 'ProjectPersistenceError';
  }
}

function resolveDatabase(options?: RepositoryOptions): DbInstance {
  return options?.database ?? getDb();
}

export async function getOrCreateUser(
  uid: string,
  email: string,
  displayName = '',
  options?: RepositoryOptions
) {
  const database = resolveDatabase(options);
  try {
    const result = await database
      .insert(users)
      .values({
        uid,
        email,
        displayName,
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email,
          displayName,
        },
      })
      .returning();
    if (!result[0]) {
      throw new Error('Unable to synchronize user profile (0 rows returned).');
    }
    return result[0];
  } catch (error) {
    if (error instanceof DatabaseNotConfiguredError) throw error;
    console.error('Database query failed (getOrCreateUser):', error);
    throw new Error('Unable to synchronize user profile.', { cause: error });
  }
}

export async function listUserProjects(
  uid: string,
  options?: RepositoryOptions
): Promise<PLCProject[]> {
  const database = resolveDatabase(options);
  try {
    const rows = await database
      .select({
        documentJson: plcProjects.documentJson,
      })
      .from(plcProjects)
      .innerJoin(users, eq(plcProjects.userId, users.id))
      .where(eq(users.uid, uid))
      .orderBy(desc(plcProjects.updatedAt));

    return rows.map((r) => r.documentJson as PLCProject);
  } catch (error) {
    if (error instanceof DatabaseNotConfiguredError) throw error;
    console.error('Database query failed (listUserProjects):', error);
    throw new Error('Failed to load projects from storage.', { cause: error });
  }
}

export async function upsertUserProject(
  uid: string,
  email: string,
  displayName: string,
  project: PLCProject,
  options?: RepositoryOptions
): Promise<PLCProject> {
  const database = resolveDatabase(options);
  try {
    const user = await getOrCreateUser(uid, email, displayName, options);
    const now = new Date();
    const updatedProject: PLCProject = {
      ...project,
      updatedAt: now.toISOString(),
    };

    const persisted = await database
      .insert(plcProjects)
      .values({
        id: updatedProject.id,
        userId: user.id,
        name: updatedProject.name,
        description: updatedProject.description || '',
        manufacturer: updatedProject.manufacturer,
        plcModel: updatedProject.plcModel,
        firmware: updatedProject.firmware || '',
        version: updatedProject.version || '1.0.0',
        documentJson: updatedProject,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [plcProjects.userId, plcProjects.id],
        set: {
          name: updatedProject.name,
          description: updatedProject.description || '',
          manufacturer: updatedProject.manufacturer,
          plcModel: updatedProject.plcModel,
          firmware: updatedProject.firmware || '',
          version: updatedProject.version || '1.0.0',
          documentJson: updatedProject,
          updatedAt: now,
        },
      })
      .returning({ id: plcProjects.id });

    if (persisted.length === 0) {
      throw new ProjectPersistenceError('Project persistence affected 0 rows.');
    }

    return updatedProject;
  } catch (error) {
    if (error instanceof DatabaseNotConfiguredError || error instanceof ProjectPersistenceError) {
      throw error;
    }
    console.error('Database query failed (upsertUserProject):', error);
    throw new Error('Failed to save project.', { cause: error });
  }
}

export async function deleteUserProject(
  uid: string,
  projectId: string,
  options?: RepositoryOptions
): Promise<boolean> {
  const database = resolveDatabase(options);
  try {
    const existingUsers = await database.select().from(users).where(eq(users.uid, uid));
    const user = existingUsers[0];
    if (!user) return false;

    const deleted = await database
      .delete(plcProjects)
      .where(and(eq(plcProjects.id, projectId), eq(plcProjects.userId, user.id)))
      .returning({ id: plcProjects.id });

    return deleted.length > 0;
  } catch (error) {
    if (error instanceof DatabaseNotConfiguredError) throw error;
    console.error('Database query failed (deleteUserProject):', error);
    throw new Error('Failed to delete project.', { cause: error });
  }
}

export async function listChatHistory(
  uid: string,
  projectId: string,
  options?: RepositoryOptions
) {
  const database = resolveDatabase(options);
  try {
    return await database
      .select({
        id: chatMessages.id,
        role: chatMessages.role,
        content: chatMessages.content,
        createdAt: chatMessages.createdAt,
      })
      .from(chatMessages)
      .innerJoin(users, eq(chatMessages.userId, users.id))
      .where(and(eq(users.uid, uid), eq(chatMessages.projectId, projectId)))
      .orderBy(asc(chatMessages.id));
  } catch (error) {
    if (error instanceof DatabaseNotConfiguredError) throw error;
    console.error('Database query failed (listChatHistory):', error);
    throw new Error('Failed to load chat history.', { cause: error });
  }
}

export async function appendChatMessages(
  uid: string,
  email: string,
  displayName: string,
  projectId: string,
  entries: Array<{ role: 'user' | 'model'; content: string }>,
  options?: RepositoryOptions
) {
  const database = resolveDatabase(options);
  try {
    const user = await getOrCreateUser(uid, email, displayName, options);
    if (entries.length === 0) return;
    await database.insert(chatMessages).values(
      entries.map((entry) => ({
        userId: user.id,
        projectId,
        role: entry.role,
        content: entry.content,
      }))
    );
  } catch (error) {
    if (error instanceof DatabaseNotConfiguredError) throw error;
    console.error('Database query failed (appendChatMessages):', error);
    throw new Error('Failed to save chat messages.', { cause: error });
  }
}

export async function clearChatHistory(
  uid: string,
  projectId: string,
  options?: RepositoryOptions
) {
  const database = resolveDatabase(options);
  try {
    const existingUsers = await database.select().from(users).where(eq(users.uid, uid));
    const user = existingUsers[0];
    if (!user) return;
    await database
      .delete(chatMessages)
      .where(and(eq(chatMessages.userId, user.id), eq(chatMessages.projectId, projectId)));
  } catch (error) {
    if (error instanceof DatabaseNotConfiguredError) throw error;
    console.error('Database query failed (clearChatHistory):', error);
    throw new Error('Failed to clear chat history.', { cause: error });
  }
}
