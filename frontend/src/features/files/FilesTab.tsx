import { useEffect, useState } from 'react';
import { Folder, Upload } from 'lucide-react';
import { PageHeader } from '@/components/PageHeader';
import { WorkspacePageSearch } from '@/components/WorkspacePageHeader';
import { apiClient } from '@/api/client';
import { DataLoading } from '@/components/DataLoading';
import { DriveTree, FileRow, flattenDrive, useDriveCatalog, type DriveNode } from './DriveCatalog';
import type { FileListItem } from '@/types';
import './drive-tree.css';

function filterTree(nodes: DriveNode[], query: string): DriveNode[] {
  return nodes.flatMap(node => {
    if (node.name.toLocaleLowerCase('ru').includes(query)) return [node];
    if (!node.children) return [];
    const children = filterTree(node.children, query);
    return children.length ? [{ ...node, children }] : [];
  });
}

export function FilesTab({ showDrive, driveLink, updatedAt, onHome, onUpload, onFileSelect }: {
  showDrive: boolean;
  driveLink?: string | null;
  updatedAt?: string;
  onHome?: () => void;
  onUpload?: () => void;
  onFileSelect?: (fileId: string, fileName: string) => void;
}) {
  const { nodes, error: driveError } = useDriveCatalog(showDrive);
  const [files, setFiles] = useState<FileListItem[]>();
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    apiClient.getFiles(controller.signal)
      .then(setFiles)
      .catch((failure: Error) => { if (!controller.signal.aborted) setError(failure.message); });
    return () => controller.abort();
  }, []);

  const driveFiles = flattenDrive(nodes ?? []);
  const driveIds = new Set(driveFiles.map(node => node.id));
  const attached = new Map<string, FileListItem>();
  const local = [];
  for (const file of files ?? []) {
    if (file.google_drive_id && driveIds.has(file.google_drive_id)) {
      if (!attached.has(file.google_drive_id)) attached.set(file.google_drive_id, file);
    } else if (!showDrive || !file.google_drive_id || driveError) {
      local.push(file);
    }
  }
  const loading = (!files && !error) || (showDrive && !nodes && !driveError);

  const search = query.trim().toLocaleLowerCase('ru');
  const visibleNodes = filterTree(nodes ?? [], search);
  const visibleFiles = local.filter(file => file.original_name.toLocaleLowerCase('ru').includes(search));

  return <>
    <PageHeader eyebrow="ФАЙЛЫ" icon={<Folder size={15} />} title="Файлы и папки"
      description="Документы компании и содержимое подключённой папки Google Диска."
      source={driveLink ? { href: driveLink, label: 'Открыть папку в Google Drive' } : undefined}
      updatedAt={updatedAt} onHome={onHome}
      controls={<>
        <WorkspacePageSearch label="Поиск по файлам и папкам" placeholder="Название папки или файла" value={query} onChange={setQuery} />
        {onUpload && <button className="workspace-catalog-button" type="button" onClick={onUpload}><Upload size={16} />Загрузить файл</button>}
      </>} />
    <section className="workspace-panel drive-tree-panel" aria-label="Каталог файлов">
      {loading ? <DataLoading /> : <>
        {driveError && <p role="alert">{driveError}</p>}
        {error && <p role="alert">{error}</p>}
        {visibleNodes.length > 0 && <DriveTree nodes={visibleNodes} files={attached} onFileSelect={onFileSelect} searching={Boolean(search)} />}
        {visibleFiles.map(file => <FileRow key={file.id} file={file} onFileSelect={onFileSelect} />)}
        {!visibleNodes.length && !visibleFiles.length && !driveError && !error &&
          <p className="drive-tree-empty">{search ? 'Ничего не найдено.' : 'В каталоге пока нет файлов.'}</p>}
      </>}
    </section>
  </>;
}
