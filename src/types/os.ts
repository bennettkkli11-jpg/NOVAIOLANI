export type AppId =
  | 'writer'
  | 'slides'
  | 'sheets'
  | 'browser'
  | 'messages'
  | 'code'
  | 'store'
  | 'files'
  | 'terminal'
  | 'settings'
  | 'calc'
  | 'paint'
  | 'synth'
  | 'minesweeper'
  | 'notes'
  | 'sysmon'
  | 'tetris'
  | 'bitlife'
  | 'chess'
  | 'weather'
  | 'music'
  | 'fileshare'
  | 'flights'
  | 'shop'
  | 'citations'
  | 'suggestions'
  | 'admindash'
  | 'markdown'
  | 'pomodoro'
  | 'palette'
  | 'snake';

export interface WindowInstance {
  id: string;
  appId: AppId;
  title: string;
  iconName: string;
  x: number;
  y: number;
  width: number;
  height: number;
  minimized: boolean;
  maximized: boolean;
  zIndex: number;
  initialData?: any;
}

export interface FileItem {
  id: string;
  name: string;
  type: 'doc' | 'sheet' | 'slide' | 'code' | 'text' | 'image';
  folder: 'Documents' | 'Sheets' | 'Presentations' | 'Code' | 'Downloads';
  size: string;
  updatedAt: string;
  content: any;
}

export interface AppMetadata {
  id: AppId;
  name: string;
  tagline: string;
  description: string;
  category: 'Productivity' | 'Development' | 'Utilities' | 'Entertainment';
  icon: string;
  rating: number;
  reviewsCount: number;
  version: string;
  installed: boolean;
  system: boolean; // cannot be uninstalled
  adminOnly?: boolean;
  onlineOnly?: boolean;
  size: string;
  screenshots?: string[];
}

export interface SystemNotification {
  id: string;
  title: string;
  message: string;
  timestamp: string;
  type?: 'info' | 'success' | 'warning';
}

export interface SystemSettings {
  wallpaper: string;
  theme: 'dark' | 'light';
  soundEnabled: boolean;
  volume: number;
  brightness: number;
  dockPosition: 'bottom' | 'top';
}
