/**
 * SubstackDown VS Code Extension
 *
 * Bidirectional preview: .sub source editor ↔ TipTap WYSIWYG webview.
 * Left panel edits update right, right panel edits update left.
 */

import * as vscode from 'vscode';
import * as path from 'path';

// Dynamic import of core (ESM)
let corePromise: Promise<{
  parse: typeof import('../../src/parser.js').parse;
  emit: typeof import('../../src/emitter.js').emit;
  decompile: typeof import('../../src/decompiler.js').decompile;
  render: typeof import('../../src/decompiler.js').render;
  renderDocumentToHtml: typeof import('../../src/html-emitter.js').renderDocumentToHtml;
  SUBSTACK_CSS: string;
}> | null = null;

function getCore() {
  if (!corePromise) {
    const distPath = path.resolve(__dirname, '..', '..', 'dist');
    corePromise = Promise.all([
      import(path.join(distPath, 'parser.js')),
      import(path.join(distPath, 'emitter.js')),
      import(path.join(distPath, 'decompiler.js')),
      import(path.join(distPath, 'html-emitter.js')),
    ]).then(([parser, emitter, decompiler, htmlEmitter]) => ({
      parse: parser.parse,
      emit: emitter.emit,
      decompile: decompiler.decompile,
      render: decompiler.render,
      renderDocumentToHtml: htmlEmitter.renderDocumentToHtml,
      SUBSTACK_CSS: htmlEmitter.SUBSTACK_CSS,
    }));
  }
  return corePromise;
}

// Track panels per document URI
const panels = new Map<string, vscode.WebviewPanel>();
let debounceTimer: ReturnType<typeof setTimeout> | null = null;

// Loop prevention flags
let isUpdatingFromWebview = false;
let scrollDisabledCount = 0;

export function activate(context: vscode.ExtensionContext) {
  // Register preview commands
  context.subscriptions.push(
    vscode.commands.registerCommand('substackdown.preview', () =>
      openPreview(context, vscode.ViewColumn.Active)
    ),
    vscode.commands.registerCommand('substackdown.previewSide', () =>
      openPreview(context, vscode.ViewColumn.Beside)
    ),
  );

  // Live update on text change (source → webview)
  context.subscriptions.push(
    vscode.workspace.onDidChangeTextDocument(e => {
      if (e.document.languageId !== 'substackdown') return;
      if (isUpdatingFromWebview) return; // prevent loop

      const uri = e.document.uri.toString();
      const panel = panels.get(uri);
      if (!panel) return;

      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        sendContentToWebview(panel, e.document);
      }, 150);
    })
  );

  // Scroll sync: source editor → webview
  context.subscriptions.push(
    vscode.window.onDidChangeTextEditorVisibleRanges(e => {
      if (e.textEditor.document.languageId !== 'substackdown') return;
      if (scrollDisabledCount > 0) { scrollDisabledCount--; return; }

      const uri = e.textEditor.document.uri.toString();
      const panel = panels.get(uri);
      if (!panel) return;

      const topLine = e.visibleRanges[0]?.start.line ?? 0;
      panel.webview.postMessage({
        type: 'scrollToLine',
        line: topLine + 1, // 1-based
      });
    })
  );

  // Update when switching to a .sub file
  context.subscriptions.push(
    vscode.window.onDidChangeActiveTextEditor(editor => {
      if (!editor || editor.document.languageId !== 'substackdown') return;
      const uri = editor.document.uri.toString();
      const panel = panels.get(uri);
      if (panel) sendContentToWebview(panel, editor.document);
    })
  );

  // Pre-warm core when .sub files are opened
  context.subscriptions.push(
    vscode.workspace.onDidOpenTextDocument(doc => {
      if (doc.languageId === 'substackdown') getCore();
    })
  );
}

async function openPreview(context: vscode.ExtensionContext, column: vscode.ViewColumn) {
  const editor = vscode.window.activeTextEditor;
  if (!editor || editor.document.languageId !== 'substackdown') {
    vscode.window.showWarningMessage('Open a .sub file first');
    return;
  }

  const doc = editor.document;
  const uri = doc.uri.toString();

  if (panels.has(uri)) {
    panels.get(uri)!.reveal(column);
    return;
  }

  const fileName = path.basename(doc.fileName);

  // Get webview bundle URI
  const webviewBundlePath = vscode.Uri.joinPath(
    context.extensionUri, 'out', 'webview-bundle.js'
  );

  const panel = vscode.window.createWebviewPanel(
    'substackdownPreview',
    `Preview: ${fileName}`,
    column,
    {
      enableScripts: true,
      localResourceRoots: [
        vscode.Uri.joinPath(context.extensionUri, 'out'),
      ],
    }
  );

  panels.set(uri, panel);

  panel.onDidDispose(() => {
    panels.delete(uri);
  });

  // Handle messages FROM the webview (right → left sync)
  panel.webview.onDidReceiveMessage(async (msg) => {
    switch (msg.type) {
      case 'contentChanged': {
        // Webview TipTap editor content changed → update .sub source
        const editor = vscode.window.visibleTextEditors.find(
          e => e.document.uri.toString() === uri
        );
        if (!editor) return;

        try {
          const core = await getCore();
          const pmJson = msg.content; // PM JSON from TipTap
          const doc = core.decompile(pmJson);
          // Preserve frontmatter from current source
          const currentText = editor.document.getText();
          const currentDoc = core.parse(currentText);
          doc.frontmatter = currentDoc.frontmatter;

          const newSub = core.render(doc);

          isUpdatingFromWebview = true;
          const fullRange = new vscode.Range(
            editor.document.positionAt(0),
            editor.document.positionAt(editor.document.getText().length)
          );
          const edit = new vscode.WorkspaceEdit();
          edit.replace(editor.document.uri, fullRange, newSub);
          await vscode.workspace.applyEdit(edit);
          isUpdatingFromWebview = false;
        } catch (err) {
          isUpdatingFromWebview = false;
          console.error('Error applying webview changes:', err);
        }
        break;
      }
      case 'scrollToLine': {
        // Webview scrolled → scroll source editor
        const editor = vscode.window.visibleTextEditors.find(
          e => e.document.uri.toString() === uri
        );
        if (!editor) return;
        scrollDisabledCount++;
        const line = Math.max(0, (msg.line || 1) - 1);
        editor.revealRange(
          new vscode.Range(line, 0, line, 0),
          vscode.TextEditorRevealType.AtTop
        );
        break;
      }
    }
  });

  // Set initial HTML with the webview bundle
  const webviewBundleUri = panel.webview.asWebviewUri(webviewBundlePath);
  const core = await getCore();
  panel.webview.html = getWebviewHtml(webviewBundleUri, core.SUBSTACK_CSS);

  // Send initial content after a tick (let webview initialize)
  setTimeout(() => sendContentToWebview(panel, doc), 100);
}

async function sendContentToWebview(panel: vscode.WebviewPanel, document: vscode.TextDocument) {
  try {
    const core = await getCore();
    const text = document.getText();
    const doc = core.parse(text);
    const pmJson = JSON.parse(core.emit(doc.body));

    panel.webview.postMessage({
      type: 'setContent',
      content: pmJson,
    });
  } catch (err) {
    panel.webview.postMessage({
      type: 'error',
      message: String(err),
    });
  }
}

function getWebviewHtml(bundleUri: vscode.Uri, substackCss: string): string {
  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <style>
    /* Reset */
    * { box-sizing: border-box; }
    html, body { margin: 0; padding: 0; height: 100%; overflow: hidden; }

    /* Editor area */
    #editor {
      height: 100%;
      overflow-y: auto;
      padding: 40px 20px;
      max-width: 680px;
      margin: 0 auto;
    }

    /* Substack-matching styles */
    ${substackCss}

    /* TipTap specific */
    .ProseMirror { outline: none; min-height: 100%; }
    .ProseMirror:focus { outline: none; }

    /* Atom block styling (read-only embedded blocks) */
    .atom-block {
      background: var(--bg-secondary, #f7f7f7);
      border: 1px dashed var(--border, #e5e5e5);
      border-radius: 8px;
      padding: 16px;
      margin: 1em 0;
      text-align: center;
      font-family: var(--font-sans, sans-serif);
      font-size: 14px;
      color: var(--text-secondary, #6b6b6b);
      cursor: default;
      user-select: none;
    }
    .atom-block .atom-label {
      font-weight: 600;
      text-transform: uppercase;
      font-size: 11px;
      letter-spacing: 0.5px;
      margin-bottom: 4px;
    }

    /* Error display */
    #error {
      display: none;
      color: #cc0000;
      background: #fff0f0;
      padding: 12px 16px;
      border-radius: 6px;
      margin: 20px;
      font-family: var(--font-sans, sans-serif);
      font-size: 14px;
    }
  </style>
</head>
<body>
  <div id="error"></div>
  <div id="editor"></div>
  <script src="${bundleUri}"></script>
</body>
</html>`;
}

export function deactivate() {
  for (const panel of panels.values()) {
    panel.dispose();
  }
  panels.clear();
}
