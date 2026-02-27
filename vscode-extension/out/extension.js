// @ts-check
const vscode = require('vscode');
const path = require('path');

// Import the core library from the parent project's dist
const distPath = path.resolve(__dirname, '..', '..', 'dist');

/** @type {Map<string, vscode.WebviewPanel>} */
const panels = new Map();
let debounceTimer = null;

function activate(context) {
  // Lazy-load the core modules (they're ESM, so we need dynamic import)
  let corePromise = null;
  function getCore() {
    if (!corePromise) {
      corePromise = Promise.all([
        import(path.join(distPath, 'parser.js')),
        import(path.join(distPath, 'html-emitter.js')),
      ]).then(([parser, htmlEmitter]) => ({ parser, htmlEmitter }));
    }
    return corePromise;
  }

  // Register preview commands
  context.subscriptions.push(
    vscode.commands.registerCommand('substackdown.preview', () => openPreview(context, getCore, vscode.ViewColumn.Active)),
    vscode.commands.registerCommand('substackdown.previewSide', () => openPreview(context, getCore, vscode.ViewColumn.Beside)),
  );

  // Live update on text change
  context.subscriptions.push(
    vscode.workspace.onDidChangeTextDocument(e => {
      if (e.document.languageId !== 'substackdown') return;
      const uri = e.document.uri.toString();
      const panel = panels.get(uri);
      if (!panel) return;

      // Debounce updates to 150ms
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        updatePreview(panel, e.document, getCore);
      }, 150);
    })
  );

  // Update when switching to a .sub file
  context.subscriptions.push(
    vscode.window.onDidChangeActiveTextEditor(editor => {
      if (!editor || editor.document.languageId !== 'substackdown') return;
      const uri = editor.document.uri.toString();
      const panel = panels.get(uri);
      if (panel) updatePreview(panel, editor.document, getCore);
    })
  );

  // Auto-open preview when opening a .sub file (if setting enabled)
  context.subscriptions.push(
    vscode.workspace.onDidOpenTextDocument(doc => {
      if (doc.languageId === 'substackdown' && !panels.has(doc.uri.toString())) {
        // Don't auto-open, just pre-warm the core
        getCore();
      }
    })
  );
}

async function openPreview(context, getCore, column) {
  const editor = vscode.window.activeTextEditor;
  if (!editor || editor.document.languageId !== 'substackdown') {
    vscode.window.showWarningMessage('Open a .sub file first');
    return;
  }

  const doc = editor.document;
  const uri = doc.uri.toString();

  // If panel already exists, reveal it
  if (panels.has(uri)) {
    panels.get(uri).reveal(column);
    return;
  }

  const fileName = path.basename(doc.fileName);
  const panel = vscode.window.createWebviewPanel(
    'substackdownPreview',
    `Preview: ${fileName}`,
    column,
    {
      enableScripts: false,
      localResourceRoots: [],
    }
  );

  panels.set(uri, panel);

  panel.onDidDispose(() => {
    panels.delete(uri);
  });

  await updatePreview(panel, doc, getCore);
}

async function updatePreview(panel, document, getCore) {
  try {
    const core = await getCore();
    const text = document.getText();
    const doc = core.parser.parse(text);
    const html = core.htmlEmitter.renderDocumentToHtml(doc.body, doc.frontmatter);

    // Wrap with scroll-position preservation
    panel.webview.html = html;
  } catch (err) {
    panel.webview.html = `
      <html><body style="font-family: sans-serif; padding: 40px; color: #cc0000;">
        <h2>Parse Error</h2>
        <pre>${String(err)}</pre>
      </body></html>
    `;
  }
}

function deactivate() {
  for (const panel of panels.values()) {
    panel.dispose();
  }
  panels.clear();
}

module.exports = { activate, deactivate };
