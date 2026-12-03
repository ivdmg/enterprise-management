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
  source_kind?: 'tenders' | 'engineers' | 'dispatch' | 'tasks' | null;
  size_bytes: number | null;
  created_at: string | null;
  modified_at?: string | null;
  modified_by?: string | null;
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

export function FileRow({ node, file, onFileSelect }: {
  node?: DriveNode; file?: FileListItem;
  onFileSelect?: (id: string, name: string) => void;
}) {
  const date = node ? node.modified_at ?? node.created_at : file?.created_at;
  const size = node?.size_bytes ?? file?.file_size_bytes;
  const name = node?.name ?? file?.original_name;
  const link = node?.url ?? file?.google_drive_link;

  return <div className="drive-file-row">
    <div className="drive-file-title"><File size={17} aria-hidden="true" />
      {link ? <a href={link} target="_blank" rel="noreferrer" title="Открыть на Google Диске">{name} <ExternalLink size={13} aria-hidden="true" /></a>
        : <strong>{name}</strong>}
    </div>
    <div className="drive-file-meta">
      {date && <time dateTime={date}>{formatDate(date)}</time>}
      {size != null && <span>{formatFileSize(size)}</span>}
    </div>
    <div className="workspace-catalog-actions">
      {node && <Badge variant={node.active_source ? 'success' : 'neutral'}>
        {node.active_source ? 'Подключён к проекту' : 'Не подключён к проекту'}
      </Badge>}
      {file?.status === 'awaiting_confirmation' && onFileSelect && <button type="button" className="workspace-link" onClick={() => onFileSelect(file.id, file.original_name)}>Настроить импорт</button>}
    </div>
  </div>;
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
