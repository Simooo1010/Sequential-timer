import { backupFileName, createBackup, serializeBackup } from '../../backup/backup';
import { downloadText } from '../../platform/download';
import type { NamespaceStore } from '../../storage';

export interface ExportSummary {
  sequences: number;
  sessions: number;
  /** Stored records that could not be read and were left out. */
  damaged: number;
}

/** Export the saved sequences and history of one namespace to a downloaded file. */
export async function exportToFile(store: NamespaceStore, now = new Date()): Promise<ExportSummary> {
  const [sequences, history] = await Promise.all([store.sequences.list(), store.sessions.history()]);
  const backup = createBackup(sequences.items, history.items, now.getTime());
  downloadText(backupFileName(now), serializeBackup(backup));
  return {
    sequences: backup.sequences.length,
    sessions: backup.history.length,
    damaged: sequences.invalidIds.length + history.invalidIds.length,
  };
}
