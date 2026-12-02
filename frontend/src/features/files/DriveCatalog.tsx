import { useEffect, useState } from 'react';
import { ChevronRight, ExternalLink, File, Folder } from 'lucide-react';
import { apiClient } from '@/api/client';
import { Badge } from '@/components/Badge';
import { formatDate, formatFileSize } from '@/utils/format';
import type { FileListItem } from '@/types';

export interface DriveNode {
  id: string;
  name: string;
  url: string;
  active_source: boolean;
  source_kind?: 'tenders' | 'engineers' | 'dispatch' | null;
  size_bytes: number | null;
  created_at: string | null;
  modified_at?: string | null;
  processed_at?: string | null;
  owner: string | null;
  children: DriveNode[] | null;
}

export function flattenDrive(nodes: DriveNode[]): DriveNode[] {
  return [
    ...nodes.filter(node => !node.children),
    ...nodes.flatMap(node => node.children ? flattenDrive(node.children) : []),
  ];
}

export function useDriveCatalog(enabled: boolean) {
  const [nodes, setNodes] = useState<DriveNode[]>();
  const [error, setError] = useState('');
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    apiClient.getDriveCatalog(controller.signal)
      .then(setNodes)
      .catch((failure: Error) => { if (!controller.signal.aborted) setError(failure.message); });
    return () => controller.abort();
  }, [enabled]);
  return { nodes, error };
}

const importStatuses: Record<string, string> = {
  processed: 'Обработан', error: 'Ошибка импорта', failed: 'Ошибка импорта',
  awaiting_confirmation: 'Ожидает подтверждения', processing: 'Обработка', uploaded: 'Загружен',
};

export function FileRow({ node, file, onFileSelect }: {
  node?: DriveNode; file?: FileListItem;
  onFileSelect?: (id: string, name: string) => void;
}) {
  const date = node ? node.modified_at ?? node.created_at : file?.created_at;
  const size = node?.size_bytes ?? file?.file_size_bytes;
  const name = node?.name ?? file?.original_name;
  const link = node?.url ?? file?.google_drive_link;
  const status = file && importStatuses[file.status];

  return <details>
    <summary className="drive-tree-toggle"><ChevronRight size={15} aria-hidden="true" /><File size={17} aria-hidden="true" /><strong>{name}</strong></summary>
    <div className="workspace-catalog-file">
    <div className="workspace-catalog-meta">
      <span>{file?.uploaded_by ? 'Загрузил · ' + file.uploaded_by : node?.owner ? 'Владелец · ' + node.owner : 'Загрузивший не указан'}</span>
      <span>{date ? (node?.modified_at ? 'Изменён на Диске · ' : '') + formatDate(date) : 'Дата недоступна'}</span>
      {size != null && <span>{formatFileSize(size)}</span>}
    </div>
    <div className="workspace-catalog-actions">
      {node && (node.active_source ? <Badge variant="success">{node.source_kind === 'dispatch' ? 'Подключён к диспетчерской' : 'Подключён к импорту'}</Badge> :
        <Badge variant="warning">Парсер не подключён</Badge>)}
      {status && (!node || node.active_source) && <Badge variant={file.status === 'processed' ? 'success' : 'neutral'}>{status}</Badge>}
      {node?.source_kind === 'engineers' && !status && node.processed_at &&
        <Badge variant="success">Обработан</Badge>}
      {file?.status === 'awaiting_confirmation' && onFileSelect && <button type="button" className="workspace-link" onClick={() => onFileSelect(file.id, file.original_name)}>Настроить импорт</button>}
      {link && <a className="workspace-link" href={link} target="_blank" rel="noreferrer">Открыть на Google Диске <ExternalLink size={14} /></a>}
    </div>
    </div>
  </details>;
}

export function DriveTree({ nodes, files, onFileSelect, searching }: {
  nodes: DriveNode[]; files: Map<string, FileListItem>;
  onFileSelect?: (id: string, name: string) => void;
  searching?: boolean;
}) {
  return <ul className="drive-tree-list">
    {nodes.map(node => <li className="drive-tree-row" key={node.id}>
      {node.children ? <details key={String(Boolean(searching))} open={searching || undefined}>
        <summary className="drive-tree-toggle"><ChevronRight size={15} aria-hidden="true" /><Folder size={17} aria-hidden="true" /><strong>{node.name}</strong><small>{flattenDrive(node.children).length}</small></summary>
        {node.url && <a className="drive-tree-folder-link workspace-link" href={node.url} target="_blank" rel="noreferrer">Открыть папку <ExternalLink size={14} /></a>}
        <DriveTree nodes={node.children} files={files} onFileSelect={onFileSelect} searching={searching} />
      </details> : <FileRow node={node} file={files.get(node.id)} onFileSelect={onFileSelect} />}
    </li>)}
  </ul>;
}
