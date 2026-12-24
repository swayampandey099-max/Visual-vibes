/**
 * VISUAL VIBES — Database Service Layer
 *
 * All frontend components should import database operations from this module
 * instead of importing `firebase/firestore` directly. This keeps database
 * queries, schema normalization, and error handling decoupled from UI code
 * and makes future database migrations straightforward.
 */
export * from '../../lib/firestoreService';
export { getReadableErrorMessage } from '../../lib/firebase';
export {
  buildAdminDatabaseExport,
  buildUserDatabaseExport,
  triggerJsonDownload,
  type MigrationDatabaseBundle,
} from './backupService';
