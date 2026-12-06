import React, { useState } from 'react';
import {
  Folder,
  FileText,
  Presentation,
  Table,
  Code2,
  Trash2,
  Download,
  Plus,
  RefreshCw,
  HardDrive,
} from 'lucide-react';
import { fileSystem } from '../../services/fileSystem';
import { FileItem, AppId } from '../../types/os';
import { sound } from '../../services/sound';

interface FileExplorerProps {
  onOpenFile: (file: FileItem) => void;
  onNotify?: (msg: string, type?: 'info' | 'success') => void;
}

export const FileExplorer: React.FC<FileExplorerProps> = ({ onOpenFile, onNotify }) => {
  const [files, setFiles] = useState<FileItem[]>(fileSystem.getFiles());
  const [activeFolder, setActiveFolder] = useState<string>('All');
  const [selectedFileId, setSelectedFileId] = useState<string | null>(null);

  const refresh = () => {
    setFiles(fileSystem.getFiles());
  };

  const filteredFiles = files.filter((f) => {
    if (activeFolder === 'All') return true;
    return f.folder === activeFolder;
  });

  const getIconForType = (type: FileItem['type']) => {
    switch (type) {
      case 'doc':
        return <FileText className="w-5 h-5 text-blue-400" />;
      case 'slide':
        return <Presentation className="w-5 h-5 text-amber-400" />;
      case 'sheet':
        return <Table className="w-5 h-5 text-emerald-400" />;
      case 'code':
        return <Code2 className="w-5 h-5 text-purple-400" />;
      default:
        return <FileText className="w-5 h-5 text-slate-400" />;
    }
  };

  const handleLaunch = (file: FileItem) => {
    sound.playWindowOpen();
    onOpenFile(file);
  };

  const handleDelete = (id: string, name: string) => {
    sound.playClick();
    if (fileSystem.deleteFile(id)) {
      refresh();
      setSelectedFileId(null);
      onNotify?.(`Deleted "${name}"`, 'info');
    }
  };

  const handleDownload = (file: FileItem) => {
    sound.playClick();
    const dataStr = typeof file.content === 'string' ? file.content : JSON.stringify(file.content, null, 2);
    const blob = new Blob([dataStr], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = file.name;
    a.click();
    URL.revokeObjectURL(url);
    onNotify?.(`Downloaded ${file.name}`, 'info');
  };

  return (
    <div className="flex flex-col h-full w-full bg-slate-900 text-slate-100 overflow-hidden select-none">
      {/* Top Header */}
      <div className="flex items-center justify-between px-3 py-2 bg-slate-950 border-b border-slate-800 text-xs">
        <div className="flex items-center gap-2">
          <Folder className="w-4 h-4 text-amber-400" />
          <span className="font-semibold text-white">Files</span>
          <span className="text-slate-500">/</span>
          <span className="text-slate-300 font-medium">{activeFolder}</span>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={refresh}
            title="Refresh Files"
            className="p-1.5 rounded hover:bg-slate-800 text-slate-400 hover:text-white"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Main Split: Folders tree + Files table */}
      <div className="flex flex-1 overflow-hidden">
        {/* Left Sidebar */}
        <div className="w-44 bg-slate-950 border-r border-slate-800 p-2 space-y-1 shrink-0">
          <div className="text-[11px] font-semibold text-slate-500 px-2 py-1 uppercase tracking-wider">
            Directories
          </div>
          {['All', 'Documents', 'Sheets', 'Presentations', 'Code', 'Downloads'].map((folder) => (
            <button
              key={folder}
              onClick={() => {
                sound.playClick();
                setActiveFolder(folder);
              }}
              className={`w-full text-left px-2.5 py-1.5 rounded text-xs flex items-center gap-2 transition-colors ${
                activeFolder === folder
                  ? 'bg-blue-600 text-white font-medium'
                  : 'text-slate-400 hover:bg-slate-900 hover:text-slate-200'
              }`}
            >
              <Folder className="w-3.5 h-3.5" />
              <span>{folder}</span>
            </button>
          ))}

          <div className="pt-8 px-2">
            <div className="flex items-center gap-2 text-[11px] text-slate-500 mb-1">
              <HardDrive className="w-3.5 h-3.5" />
              <span>Storage Used</span>
            </div>
            <div className="w-full bg-slate-800 rounded-full h-1.5 overflow-hidden">
              <div className="bg-blue-500 h-full w-[18%]" />
            </div>
            <div className="text-[10px] text-slate-500 font-mono mt-1">1.8 MB / 50 MB</div>
          </div>
        </div>

        {/* Right Files Grid / List */}
        <div className="flex-1 overflow-y-auto p-4 bg-slate-900">
          {filteredFiles.length === 0 ? (
            <div className="text-center py-16 text-slate-500 text-xs">
              This folder is empty. Save files from Word, Sheets, Slides, or CodeCraft IDE to see them here.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {filteredFiles.map((file) => {
                const isSelected = selectedFileId === file.id;
                return (
                  <div
                    key={file.id}
                    onClick={() => {
                      sound.playClick();
                      setSelectedFileId(file.id);
                    }}
                    onDoubleClick={() => handleLaunch(file)}
                    className={`p-3 rounded-lg border cursor-pointer transition-all flex flex-col justify-between ${
                      isSelected
                        ? 'border-blue-500 bg-blue-950/30 ring-1 ring-blue-500/50'
                        : 'border-slate-800 hover:border-slate-700 bg-slate-950/60'
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <div className="p-2 rounded-lg bg-slate-900 border border-slate-800 shrink-0">
                        {getIconForType(file.type)}
                      </div>
                      <div className="flex-1 min-w-0">
                        <h4 className="text-xs font-semibold text-slate-200 truncate">{file.name}</h4>
                        <div className="flex items-center gap-2 text-[11px] text-slate-500 font-mono mt-0.5">
                          <span>{file.size}</span>
                          <span>·</span>
                          <span>{file.folder}</span>
                        </div>
                        <div className="text-[10px] text-slate-500 mt-1">{file.updatedAt}</div>
                      </div>
                    </div>

                    <div className="flex items-center justify-end gap-1 mt-3 pt-2 border-t border-slate-800/80">
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          handleLaunch(file);
                        }}
                        className="px-2.5 py-1 rounded bg-blue-600 hover:bg-blue-500 text-white font-medium text-[11px] transition-colors"
                      >
                        Open
                      </button>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDownload(file);
                        }}
                        title="Download to PC"
                        className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-white"
                      >
                        <Download className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDelete(file.id, file.name);
                        }}
                        title="Delete File"
                        className="p-1 rounded hover:bg-red-950/50 text-slate-500 hover:text-red-400"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
