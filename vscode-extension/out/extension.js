"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/extension.ts
var extension_exports = {};
__export(extension_exports, {
  activate: () => activate,
  deactivate: () => deactivate
});
module.exports = __toCommonJS(extension_exports);
var vscode = __toESM(require("vscode"));
var path = __toESM(require("path"));
var corePromise = null;
function getCore() {
  if (!corePromise) {
    const distPath = path.resolve(__dirname, "..", "..", "dist");
    corePromise = Promise.all([
      import(path.join(distPath, "parser.js")),
      import(path.join(distPath, "emitter.js")),
      import(path.join(distPath, "decompiler.js")),
      import(path.join(distPath, "html-emitter.js"))
    ]).then(([parser, emitter, decompiler, htmlEmitter]) => ({
      parse: parser.parse,
      emit: emitter.emit,
      decompile: decompiler.decompile,
      render: decompiler.render,
      renderDocumentToHtml: htmlEmitter.renderDocumentToHtml,
      SUBSTACK_CSS: htmlEmitter.SUBSTACK_CSS
    }));
  }
  return corePromise;
}
var panels = /* @__PURE__ */ new Map();
var debounceTimer = null;
var isUpdatingFromWebview = false;
var scrollDisabledCount = 0;
function activate(context) {
  context.subscriptions.push(
    vscode.commands.registerCommand(
      "substackdown.preview",
      () => openPreview(context, vscode.ViewColumn.Active)
    ),
    vscode.commands.registerCommand(
      "substackdown.previewSide",
      () => openPreview(context, vscode.ViewColumn.Beside)
    )
  );
  context.subscriptions.push(
    vscode.workspace.onDidChangeTextDocument((e) => {
      if (e.document.languageId !== "substackdown") return;
      if (isUpdatingFromWebview) return;
      const uri = e.document.uri.toString();
      const panel = panels.get(uri);
      if (!panel) return;
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        sendContentToWebview(panel, e.document);
      }, 150);
    })
  );
  context.subscriptions.push(
    vscode.window.onDidChangeTextEditorVisibleRanges((e) => {
      if (e.textEditor.document.languageId !== "substackdown") return;
      if (scrollDisabledCount > 0) {
        scrollDisabledCount--;
        return;
      }
      const uri = e.textEditor.document.uri.toString();
      const panel = panels.get(uri);
      if (!panel) return;
      const topLine = e.visibleRanges[0]?.start.line ?? 0;
      panel.webview.postMessage({
        type: "scrollToLine",
        line: topLine + 1
        // 1-based
      });
    })
  );
  context.subscriptions.push(
    vscode.window.onDidChangeActiveTextEditor((editor) => {
      if (!editor || editor.document.languageId !== "substackdown") return;
      const uri = editor.document.uri.toString();
      const panel = panels.get(uri);
      if (panel) sendContentToWebview(panel, editor.document);
    })
  );
  context.subscriptions.push(
    vscode.workspace.onDidOpenTextDocument((doc) => {
      if (doc.languageId === "substackdown") getCore();
    })
  );
}
async function openPreview(context, column) {
  const editor = vscode.window.activeTextEditor;
  if (!editor || editor.document.languageId !== "substackdown") {
    vscode.window.showWarningMessage("Open a .sub file first");
    return;
  }
  const doc = editor.document;
  const uri = doc.uri.toString();
  if (panels.has(uri)) {
    panels.get(uri).reveal(column);
    return;
  }
  const fileName = path.basename(doc.fileName);
  const webviewBundlePath = vscode.Uri.joinPath(
    context.extensionUri,
    "out",
    "webview-bundle.js"
  );
  const panel = vscode.window.createWebviewPanel(
    "substackdownPreview",
    `Preview: ${fileName}`,
    column,
    {
      enableScripts: true,
      localResourceRoots: [
        vscode.Uri.joinPath(context.extensionUri, "out")
      ]
    }
  );
  panels.set(uri, panel);
  panel.onDidDispose(() => {
    panels.delete(uri);
  });
  panel.webview.onDidReceiveMessage(async (msg) => {
    switch (msg.type) {
      case "contentChanged": {
        const editor2 = vscode.window.visibleTextEditors.find(
          (e) => e.document.uri.toString() === uri
        );
        if (!editor2) return;
        try {
          const core2 = await getCore();
          const pmJson = msg.content;
          const doc2 = core2.decompile(pmJson);
          const currentText = editor2.document.getText();
          const currentDoc = core2.parse(currentText);
          doc2.frontmatter = currentDoc.frontmatter;
          const newSub = core2.render(doc2);
          isUpdatingFromWebview = true;
          const fullRange = new vscode.Range(
            editor2.document.positionAt(0),
            editor2.document.positionAt(editor2.document.getText().length)
          );
          const edit = new vscode.WorkspaceEdit();
          edit.replace(editor2.document.uri, fullRange, newSub);
          await vscode.workspace.applyEdit(edit);
          isUpdatingFromWebview = false;
        } catch (err) {
          isUpdatingFromWebview = false;
          console.error("Error applying webview changes:", err);
        }
        break;
      }
      case "scrollToLine": {
        const editor2 = vscode.window.visibleTextEditors.find(
          (e) => e.document.uri.toString() === uri
        );
        if (!editor2) return;
        scrollDisabledCount++;
        const line = Math.max(0, (msg.line || 1) - 1);
        editor2.revealRange(
          new vscode.Range(line, 0, line, 0),
          vscode.TextEditorRevealType.AtTop
        );
        break;
      }
    }
  });
  const webviewBundleUri = panel.webview.asWebviewUri(webviewBundlePath);
  const core = await getCore();
  panel.webview.html = getWebviewHtml(webviewBundleUri, core.SUBSTACK_CSS);
  setTimeout(() => sendContentToWebview(panel, doc), 100);
}
async function sendContentToWebview(panel, document) {
  try {
    const core = await getCore();
    const text = document.getText();
    const doc = core.parse(text);
    const pmJson = JSON.parse(core.emit(doc.body));
    panel.webview.postMessage({
      type: "setContent",
      content: pmJson
    });
  } catch (err) {
    panel.webview.postMessage({
      type: "error",
      message: String(err)
    });
  }
}
function getWebviewHtml(bundleUri, substackCss) {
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
function deactivate() {
  for (const panel of panels.values()) {
    panel.dispose();
  }
  panels.clear();
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  activate,
  deactivate
});
//# sourceMappingURL=extension.js.map
