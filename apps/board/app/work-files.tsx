'use client';

import { useEffect, useState, type ReactElement } from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { WorkFileContentView, WorkFileView } from '@agent-board/events';
import { REPORT_PATH, fileBody, formatSize, splitFiles } from '../lib/card-files';
import { serverApi } from './server-api';

/**
 * A general-work card's folder: its report, formatted, then every other file with its size; a file's text shows
 * when it is clicked. Loads again whenever `version` changes, as tasks finish.
 */
export function WorkFiles({ id, version }: { id: string; version: string }): ReactElement {
  const [files, setFiles] = useState<WorkFileView[]>([]);
  const [report, setReport] = useState<WorkFileContentView>();
  const [open, setOpen] = useState<WorkFileContentView>();
  const [error, setError] = useState<string>();
  const fail = (e: unknown) => {
    setError(String(e));
  };

  useEffect(() => {
    const failed = (e: unknown) => {
      setError(String(e));
    };
    serverApi.files(id).then((list) => {
      setFiles(list);
      if (splitFiles(list).report) serverApi.file(id, REPORT_PATH).then(setReport, failed);
    }, failed);
  }, [id, version]);

  return (
    <section className="work-files">
      <h2>Report</h2>
      {report ? <FileBody content={report} markdown /> : <p className="hint">No report yet.</p>}
      <h2>Files</h2>
      {error && <p className="error">{error}</p>}
      <FileList
        files={splitFiles(files).others}
        onOpen={(path) => {
          serverApi.file(id, path).then(setOpen, fail);
        }}
      />
      {open && (
        <div className="file-view">
          <h3>{open.path}</h3>
          <FileBody content={open} />
        </div>
      )}
    </section>
  );
}

function FileList({ files, onOpen }: { files: WorkFileView[]; onOpen: (path: string) => void }): ReactElement {
  if (files.length === 0) return <p className="hint">No other files.</p>;
  return (
    <ul>
      {files.map((file) => (
        <li key={file.path}>
          <button
            type="button"
            className="link"
            onClick={() => {
              onOpen(file.path);
            }}
          >
            {file.path}
          </button>{' '}
          <span className="hint">{formatSize(file.size)}</span>
        </li>
      ))}
    </ul>
  );
}

function FileBody({ content, markdown = false }: { content: WorkFileContentView; markdown?: boolean }): ReactElement {
  const body = fileBody(content);
  if ('note' in body) return <p className="hint">{body.note}</p>;
  if (markdown) {
    return (
      <div className="report">
        <Markdown remarkPlugins={[remarkGfm]}>{body.text}</Markdown>
      </div>
    );
  }
  return <pre className="file-text">{body.text}</pre>;
}
