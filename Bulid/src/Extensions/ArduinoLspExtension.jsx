// src/Extensions/ArduinoLspExtension.jsx
import React, { useEffect, useRef, useState } from 'react';
import { loader } from '@monaco-editor/react';

// Critical: tells App.jsx to mount this alongside the active UI instead of replacing it
export const extensionType = 'plugin';

const VIRTUAL_ROOT_URI = 'file:///workspace/sketch';
const MARKER_OWNER = 'arduino-lsp';
const DEBOUNCE_MS = 250;
const RECONNECT_MS = 4000;

function resolveLspEndpoint() {
  if (typeof window !== 'undefined' && window.__LSP_ENDPOINT__) {
    return window.__LSP_ENDPOINT__;
  }
  const compiler =
    (typeof window !== 'undefined' && window.__COMPILER_ENDPOINT__) ||
    'http://localhost:8080/build';
  try {
    const u = new URL(compiler);
    u.protocol = u.protocol === 'https:' ? 'wss:' : 'ws:';
    u.pathname = u.pathname.replace(/\/build\/?$/, '') + '/lsp';
    return u.toString();
  } catch {
    return 'ws://localhost:8080/lsp';
  }
}

// Mirrors App.jsx's sanitizeTabFileName so tab filenames stay aligned
function sanitizeTabFileName(rawName, fallbackName, existingNames = new Set()) {
  let cleaned = String(rawName ?? '').trim().replace(/[\\/:*?"<>|]/g, '_');
  if (!cleaned) return fallbackName;
  if (!cleaned.includes('.')) cleaned = `${cleaned}.ino`;
  if (!existingNames.has(cleaned)) return cleaned;

  const dotIdx = cleaned.lastIndexOf('.');
  const base = dotIdx > 0 ? cleaned.slice(0, dotIdx) : cleaned;
  const ext = dotIdx > 0 ? cleaned.slice(dotIdx) : '';
  let suffix = 1;
  while (existingNames.has(`${base}_${suffix}${ext}`)) suffix += 1;
  return `${base}_${suffix}${ext}`;
}

function buildTabUriMap(tabs) {
  const usedNames = new Set();
  const byId = new Map();
  const byUri = new Map();

  tabs.forEach((tab, idx) => {
    const fallback = idx === 0 ? 'main.ino' : `sketch${idx}.ino`;
    const fileName = sanitizeTabFileName(tab.name, fallback, usedNames);
    usedNames.add(fileName);
    const uri = `${VIRTUAL_ROOT_URI}/${encodeURIComponent(fileName)}`;
    byId.set(tab.id, { tab, fileName, uri });
    byUri.set(uri, tab);
  });

  return { byId, byUri };
}

function findTabForModel(monaco, model, tabs, currentTab) {
  const uriStr = model.uri.toString();
  const exact = tabs.find((t) => monaco.Uri.parse(t.id).toString() === uriStr);
  if (exact) return exact;

  // Fallback in case a custom UI extension passes path={currentTab.name}
  const byName = tabs.find(
    (t) =>
      monaco.Uri.parse(t.name).toString() === uriStr ||
      model.uri.path.endsWith(`/${t.name}`)
  );
  if (byName) return byName;

  // Fallback in case a custom UI extension omits path (inmemory://model/...)
  if (model.uri.scheme === 'inmemory') return currentTab || null;
  return null;
}

function findModelForTab(monaco, tab, currentTab) {
  if (!tab) return null;
  const models = monaco.editor.getModels();
  const targetIdUri = monaco.Uri.parse(tab.id).toString();
  const exact = models.find((m) => m.uri.toString() === targetIdUri);
  if (exact) return exact;

  const targetNameUri = monaco.Uri.parse(tab.name).toString();
  const byName = models.find(
    (m) =>
      m.uri.toString() === targetNameUri || m.uri.path.endsWith(`/${tab.name}`)
  );
  if (byName) return byName;

  if (tab.id === currentTab?.id) {
    return (
      models.find(
        (m) => m.uri.scheme === 'inmemory' && m.getLanguageId() === 'cpp'
      ) || null
    );
  }
  return null;
}

function toMonacoRange(range) {
  return {
    startLineNumber: range.start.line + 1,
    startColumn: range.start.character + 1,
    endLineNumber: range.end.line + 1,
    endColumn: range.end.character + 1,
  };
}

function mapSeverity(monaco, severity) {
  switch (severity) {
    case 1: return monaco.MarkerSeverity.Error;
    case 2: return monaco.MarkerSeverity.Warning;
    case 3: return monaco.MarkerSeverity.Information;
    case 4: return monaco.MarkerSeverity.Hint;
    default: return monaco.MarkerSeverity.Info;
  }
}

function mapCompletionKind(monaco, kind) {
  const K = monaco.languages.CompletionItemKind;
  const map = {
    1: K.Text, 2: K.Method, 3: K.Function, 4: K.Constructor, 5: K.Field,
    6: K.Variable, 7: K.Class, 8: K.Interface, 9: K.Module, 10: K.Property,
    11: K.Unit, 12: K.Value, 13: K.Enum, 14: K.Keyword, 15: K.Snippet,
    16: K.Color, 17: K.File, 18: K.Reference, 19: K.Folder, 20: K.EnumMember,
    21: K.Constant, 22: K.Struct, 23: K.Event, 24: K.Operator, 25: K.TypeParameter,
  };
  return map[kind] ?? K.Text;
}

function normalizeHoverContents(contents) {
  if (!contents) return [];
  const items = Array.isArray(contents) ? contents : [contents];
  return items
    .map((item) => {
      if (typeof item === 'string') return { value: item };
      if (item && typeof item.value === 'string') {
        if (item.language) {
          return { value: `\`\`\`${item.language}\n${item.value}\n\`\`\`` };
        }
        return { value: item.value };
      }
      return null;
    })
    .filter(Boolean);
}

function getFullRange(text) {
  let line = 0;
  let lastLineStart = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    if (ch === 13) {
      if (i + 1 < text.length && text.charCodeAt(i + 1) === 10) i++;
      line++;
      lastLineStart = i + 1;
    } else if (ch === 10) {
      line++;
      lastLineStart = i + 1;
    }
  }
  return {
    start: { line: 0, character: 0 },
    end: { line, character: text.length - lastLineStart },
  };
}

export default function ArduinoLspExtension({ tabs = [], currentTab = null }) {
  const [status, setStatus] = useState('connecting');
  const [retryTick, setRetryTick] = useState(0);

  const tabsRef = useRef(tabs);
  const currentTabRef = useRef(currentTab);
  const monacoRef = useRef(null);
  const clientRef = useRef(null);
  const connectedRef = useRef(false);
  const syncedDocsRef = useRef(new Map()); // tabId -> { uri, text, version }
  const debounceTimersRef = useRef(new Map()); // tabId -> timeoutId
  const diagnosticsByUriRef = useRef(new Map()); // uri -> LSP Diagnostic[]

  tabsRef.current = tabs;
  currentTabRef.current = currentTab;

  const clearTimer = (tabId) => {
    const t = debounceTimersRef.current.get(tabId);
    if (t) {
      clearTimeout(t);
      debounceTimersRef.current.delete(tabId);
    }
  };

  const applyDiagnosticsForUri = (uri) => {
    const monaco = monacoRef.current;
    if (!monaco) return;
    const { byUri } = buildTabUriMap(tabsRef.current);
    const tab = byUri.get(uri);
    if (!tab) return;
    const model = findModelForTab(monaco, tab, currentTabRef.current);
    if (!model) return;

    const diags = diagnosticsByUriRef.current.get(uri) || [];
    const markers = diags.map((d) => ({
      severity: mapSeverity(monaco, d.severity),
      message: d.message,
      source: d.source || 'clangd',
      ...toMonacoRange(d.range),
    }));
    monaco.editor.setModelMarkers(model, MARKER_OWNER, markers);
  };

  const clearAllMarkers = () => {
    const monaco = monacoRef.current;
    if (!monaco) return;
    monaco.editor.getModels().forEach((m) => {
      monaco.editor.setModelMarkers(m, MARKER_OWNER, []);
    });
  };

  const flushDocText = (tabId, text) => {
    const client = clientRef.current;
    if (!client || !connectedRef.current) return null;
    clearTimer(tabId);

    const { byId } = buildTabUriMap(tabsRef.current);
    const entry = byId.get(tabId);
    if (!entry) return null;

    const prev = syncedDocsRef.current.get(tabId);
    if (!prev || prev.uri !== entry.uri) {
      if (prev) {
        client.notify('textDocument/didClose', { textDocument: { uri: prev.uri } });
      }
      client.notify('textDocument/didOpen', {
        textDocument: {
          uri: entry.uri,
          languageId: 'cpp',
          version: 1,
          text,
        },
      });
      syncedDocsRef.current.set(tabId, { uri: entry.uri, text, version: 1 });
      return entry.uri;
    }

if (prev.text !== text) {
      const nextVersion = prev.version + 1;
      client.notify('textDocument/didChange', {
        textDocument: { uri: entry.uri, version: nextVersion },
        contentChanges: [{ range: getFullRange(prev.text), text }],
      });
      syncedDocsRef.current.set(tabId, {
        uri: entry.uri,
        text,
        version: nextVersion,
      });
    }
    return entry.uri;
  };

  const syncTabs = (tabList, immediate = false) => {
    const client = clientRef.current;
    if (!client || !connectedRef.current) return;

    const { byId } = buildTabUriMap(tabList);

    // Close removed or renamed tabs
    for (const [tabId, prev] of syncedDocsRef.current.entries()) {
      const next = byId.get(tabId);
      if (!next || next.uri !== prev.uri) {
        clearTimer(tabId);
        client.notify('textDocument/didClose', { textDocument: { uri: prev.uri } });
        diagnosticsByUriRef.current.delete(prev.uri);
        syncedDocsRef.current.delete(tabId);
      }
    }

    // Open new tabs & update changed tabs
    for (const [tabId, { tab, uri }] of byId.entries()) {
      const text = tab.content ?? '';
      const prev = syncedDocsRef.current.get(tabId);

      if (!prev) {
        client.notify('textDocument/didOpen', {
          textDocument: { uri, languageId: 'cpp', version: 1, text },
        });
        syncedDocsRef.current.set(tabId, { uri, text, version: 1 });
        continue;
      }

      if (prev.text === text) {
        clearTimer(tabId);
        continue;
      }

      if (immediate) {
        flushDocText(tabId, text);
      } else {
        clearTimer(tabId);
        const timer = setTimeout(() => {
          debounceTimersRef.current.delete(tabId);
          flushDocText(tabId, text);
        }, DEBOUNCE_MS);
        debounceTimersRef.current.set(tabId, timer);
      }
    }
  };

  // Main lifecycle: init Monaco providers + connect WebSocket LSP bridge
  useEffect(() => {
    let disposed = false;
    let ws = null;
    let reconnectTimer = null;
    let nextId = 1;
    const pending = new Map();
    const disposables = [];

    const rejectAllPending = (reason) => {
      for (const { reject } of pending.values()) reject(new Error(reason));
      pending.clear();
    };

    const client = {
      request(method, params) {
        if (!ws || ws.readyState !== WebSocket.OPEN) {
          return Promise.reject(new Error('LSP WebSocket is not open.'));
        }
        const id = nextId++;
        return new Promise((resolve, reject) => {
          pending.set(id, { resolve, reject });
          ws.send(JSON.stringify({ jsonrpc: '2.0', id, method, params }));
        });
      },
      notify(method, params) {
        if (ws && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ jsonrpc: '2.0', method, params }));
        }
      },
    };
    clientRef.current = client;

    (async () => {
      let monaco;
      try {
        monaco = await loader.init();
      } catch (err) {
        console.warn('[ArduinoLSP] Failed to initialize Monaco loader:', err);
        setStatus('offline');
        return;
      }
      if (disposed) return;
      monacoRef.current = monaco;

      // Apply cached diagnostics when Monaco lazily creates a model for a newly clicked tab
      disposables.push(
        monaco.editor.onDidCreateModel(() => {
          for (const uri of diagnosticsByUriRef.current.keys()) {
            applyDiagnosticsForUri(uri);
          }
        })
      );

      // Autocomplete provider (Arduino core + custom Libraries/)
      disposables.push(
        monaco.languages.registerCompletionItemProvider('cpp', {
          triggerCharacters: ['.', '>', ':', '#'],
          async provideCompletionItems(model, position) {
            if (!connectedRef.current) return { suggestions: [] };
            const tab = findTabForModel(
              monaco,
              model,
              tabsRef.current,
              currentTabRef.current
            );
            if (!tab) return { suggestions: [] };

            const uri = flushDocText(tab.id, model.getValue());
            if (!uri) return { suggestions: [] };

            try {
              const res = await client.request('textDocument/completion', {
                textDocument: { uri },
                position: {
                  line: position.lineNumber - 1,
                  character: position.column - 1,
                },
              });
              const items = Array.isArray(res) ? res : res?.items || [];
              const word = model.getWordUntilPosition(position);
              const defaultRange = {
                startLineNumber: position.lineNumber,
                endLineNumber: position.lineNumber,
                startColumn: word.startColumn,
                endColumn: word.endColumn,
              };

              return {
                suggestions: items.map((item) => {
                  const hasEdit = Boolean(item.textEdit);
                  const range = hasEdit
                    ? item.textEdit.range
                      ? toMonacoRange(item.textEdit.range)
                      : {
                          insert: toMonacoRange(item.textEdit.insert),
                          replace: toMonacoRange(item.textEdit.replace),
                        }
                    : defaultRange;
                  const insertText = hasEdit
                    ? item.textEdit.newText
                    : item.insertText || String(item.label);
                  const documentation =
                    typeof item.documentation === 'string'
                      ? item.documentation
                      : item.documentation?.value
                      ? { value: item.documentation.value }
                      : undefined;

                  return {
                    label: String(item.label),
                    kind: mapCompletionKind(monaco, item.kind),
                    insertText,
                    insertTextRules:
                      item.insertTextFormat === 2
                        ? monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet
                        : undefined,
                    detail: item.detail || '',
                    documentation,
                    range,
                    sortText: item.sortText,
                    filterText: item.filterText,
                  };
                }),
              };
            } catch {
              return { suggestions: [] };
            }
          },
        })
      );

      // Hover tooltips
      disposables.push(
        monaco.languages.registerHoverProvider('cpp', {
          async provideHover(model, position) {
            if (!connectedRef.current) return null;
            const tab = findTabForModel(
              monaco,
              model,
              tabsRef.current,
              currentTabRef.current
            );
            if (!tab) return null;

            const uri = flushDocText(tab.id, model.getValue());
            if (!uri) return null;

            try {
              const res = await client.request('textDocument/hover', {
                textDocument: { uri },
                position: {
                  line: position.lineNumber - 1,
                  character: position.column - 1,
                },
              });
              const contents = normalizeHoverContents(res?.contents);
              if (contents.length === 0) return null;
              return {
                contents,
                range: res?.range ? toMonacoRange(res.range) : undefined,
              };
            } catch {
              return null;
            }
          },
        })
      );

      // Signature help (parameter hints inside function calls)
      disposables.push(
        monaco.languages.registerSignatureHelpProvider('cpp', {
          signatureHelpTriggerCharacters: ['(', ','],
          async provideSignatureHelp(model, position) {
            if (!connectedRef.current) return null;
            const tab = findTabForModel(
              monaco,
              model,
              tabsRef.current,
              currentTabRef.current
            );
            if (!tab) return null;

            const uri = flushDocText(tab.id, model.getValue());
            if (!uri) return null;

            try {
              const res = await client.request('textDocument/signatureHelp', {
                textDocument: { uri },
                position: {
                  line: position.lineNumber - 1,
                  character: position.column - 1,
                },
              });
              if (!res?.signatures?.length) return null;
              return {
                value: {
                  activeSignature: res.activeSignature ?? 0,
                  activeParameter: res.activeParameter ?? 0,
                  signatures: res.signatures.map((sig) => ({
                    label: sig.label,
                    documentation:
                      typeof sig.documentation === 'string'
                        ? sig.documentation
                        : sig.documentation?.value
                        ? { value: sig.documentation.value }
                        : undefined,
                    parameters: (sig.parameters || []).map((p) => ({
                      label: p.label,
                      documentation:
                        typeof p.documentation === 'string'
                          ? p.documentation
                          : p.documentation?.value
                          ? { value: p.documentation.value }
                          : undefined,
                    })),
                  })),
                },
                dispose() {},
              };
            } catch {
              return null;
            }
          },
        })
      );

      // Connect WebSocket to server/'s LSP bridge
      const wsUrl = resolveLspEndpoint();
      setStatus('connecting');

      try {
        ws = new WebSocket(wsUrl);
      } catch {
        setStatus('offline');
        return;
      }

      ws.onopen = async () => {
        if (disposed) return;
        try {
          await client.request('initialize', {
            processId: null,
            rootUri: VIRTUAL_ROOT_URI,
            capabilities: {
              textDocument: {
                completion: {
                  completionItem: {
                    snippetSupport: true,
                    documentationFormat: ['markdown', 'plaintext'],
                  },
                },
                hover: { contentFormat: ['markdown', 'plaintext'] },
                signatureHelp: {
                  signatureInformation: {
                    documentationFormat: ['markdown', 'plaintext'],
                  },
                },
                publishDiagnostics: {},
              },
            },
          });
          if (disposed) return;
          client.notify('initialized', {});
          connectedRef.current = true;
          syncedDocsRef.current.clear();
          setStatus('ready');
          syncTabs(tabsRef.current, true);
        } catch (err) {
          console.warn('[ArduinoLSP] Initialize failed:', err);
          ws?.close();
        }
      };

      ws.onmessage = (event) => {
        if (disposed) return;
        let msg;
        try {
          msg = JSON.parse(event.data);
        } catch {
          return;
        }

        if (msg.id !== undefined && pending.has(msg.id)) {
          const { resolve, reject } = pending.get(msg.id);
          pending.delete(msg.id);
          msg.error ? reject(msg.error) : resolve(msg.result);
        } else if (msg.method === 'textDocument/publishDiagnostics' && msg.params?.uri) {
          diagnosticsByUriRef.current.set(
            msg.params.uri,
            msg.params.diagnostics || []
          );
          applyDiagnosticsForUri(msg.params.uri);
        }
      };

      ws.onerror = () => {
        // onclose always follows and handles reconnection
      };

      ws.onclose = () => {
        connectedRef.current = false;
        syncedDocsRef.current.clear();
        debounceTimersRef.current.forEach((t) => clearTimeout(t));
        debounceTimersRef.current.clear();
        rejectAllPending('LSP connection closed.');
        clearAllMarkers();
        if (!disposed) {
          setStatus('offline');
          reconnectTimer = setTimeout(() => setRetryTick((n) => n + 1), RECONNECT_MS);
        }
      };
    })();

    return () => {
      disposed = true;
      connectedRef.current = false;
      clearTimeout(reconnectTimer);
      debounceTimersRef.current.forEach((t) => clearTimeout(t));
      debounceTimersRef.current.clear();
      rejectAllPending('Extension unmounted.');
      disposables.forEach((d) => d.dispose());
      clearAllMarkers();
      if (ws) ws.close();
      clientRef.current = null;
    };
  }, [retryTick]);

  // Sync tab edits, additions, renames, and closures to LSP without reconnecting
  useEffect(() => {
    syncTabs(tabs, false);
  }, [tabs]);

  // Reapply cached diagnostics when switching tabs
  useEffect(() => {
    if (!currentTab) return;
    const { byId } = buildTabUriMap(tabsRef.current);
    const entry = byId.get(currentTab.id);
    if (entry) applyDiagnosticsForUri(entry.uri);
  }, [currentTab?.id]);

  // Unobtrusive status badge (set window.__HIDE_LSP_BADGE__ = true to hide completely)
  if (typeof window !== 'undefined' && window.__HIDE_LSP_BADGE__) return null;

  const dotColor =
    status === 'ready'
      ? 'bg-emerald-500'
      : status === 'connecting'
      ? 'bg-amber-400 animate-pulse'
      : 'bg-zinc-500';

  return (
    <button
      type="button"
      onClick={() => status === 'offline' && setRetryTick((n) => n + 1)}
      title={status === 'offline' ? 'Click to retry LSP connection' : `Arduino LSP: ${status}`}
      className="fixed bottom-1.5 right-1.5 z-50 flex items-center gap-1.5 px-2 py-0.5 rounded text-[10px] font-mono bg-stone-900/85 text-stone-200 border border-stone-700/70 backdrop-blur-sm hover:bg-stone-800/90"
    >
      <span className={`w-1.5 h-1.5 rounded-full ${dotColor}`} />
      <span>LSP: {status}</span>
    </button>
  );
}