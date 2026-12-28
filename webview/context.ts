// The VS Code bridge, this view's initial state and the elements several modules share.
import type { InitialState } from '../src/types';

declare function acquireVsCodeApi(): {
    postMessage(msg: unknown): void;
    getState(): unknown;
    setState(state: unknown): void;
};

export const vscode = acquireVsCodeApi();

export const state: InitialState = (window as unknown as { initialState: InitialState }).initialState;

// --- DOM refs (may be null in compare mode) ---
export const commitTbody = document.getElementById('commit-tbody') as HTMLTableSectionElement | null;

export const commitDetailPanel = document.getElementById('commit-detail-panel');

export const filesTbody = document.getElementById('files-tbody') as HTMLTableSectionElement;

export const loadMore = document.getElementById('load-more');

export const contextMenu = document.getElementById('context-menu')!;

export const commitContextMenu = document.getElementById('commit-context-menu');
