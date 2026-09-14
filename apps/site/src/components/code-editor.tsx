import { useEffect, useRef } from "react";
import { basicSetup } from "codemirror";
import { EditorView, keymap } from "@codemirror/view";
import { EditorState } from "@codemirror/state";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { tags } from "@lezer/highlight";
import { javascript } from "@codemirror/lang-javascript";

export function CodeEditor({ value, onChange, onRun, label = "Chart source code" }: {
  value: string; onChange: (source: string) => void; onRun: () => void; label?: string;
}) {
  const container = useRef<HTMLDivElement>(null);
  const editor = useRef<EditorView>(null);
  const callbacks = useRef({ onChange, onRun });
  callbacks.current = { onChange, onRun };
  useEffect(() => {
    if (!container.current) return;
    const view = new EditorView({
      parent: container.current,
      state: EditorState.create({ doc: value, extensions: [
        basicSetup,
        javascript({ jsx: true, typescript: true }),
        syntaxHighlighting(HighlightStyle.define([
          { tag: [tags.keyword, tags.operator], color: "var(--syntax-keyword)" },
          { tag: [tags.string, tags.number, tags.bool], color: "var(--syntax-string)" },
          { tag: [tags.function(tags.variableName), tags.typeName, tags.tagName], color: "var(--syntax-function)" },
          { tag: tags.comment, color: "var(--muted-foreground)", fontStyle: "italic" },
        ])),
        EditorView.contentAttributes.of({ "aria-label": label, "data-code-editor": "true", spellcheck: "false" }),
        // Keep Tab available for moving between the editor and preview.
        keymap.of([{ key: "Mod-Enter", run: () => { callbacks.current.onRun(); return true; } }]),
        EditorView.updateListener.of(update => { if (update.docChanged) callbacks.current.onChange(update.state.doc.toString()); }),
        EditorView.theme({
          "&": { height: "100%", backgroundColor: "transparent", color: "var(--foreground)", fontSize: "12px" },
          ".cm-scroller": { overflow: "auto", fontFamily: "var(--font-mono)", lineHeight: "1.8" },
          ".cm-content": { padding: "20px 0", caretColor: "var(--primary)" },
          ".cm-gutters": { backgroundColor: "transparent", color: "var(--muted-foreground)", border: "none", paddingRight: "10px" },
          ".cm-activeLine, .cm-activeLineGutter": { backgroundColor: "var(--accent)" },
          ".cm-cursor": { borderLeftColor: "var(--primary)" },
          "&.cm-focused": { outline: "none" },
          "&.cm-focused .cm-selectionBackground, .cm-selectionBackground": { backgroundColor: "var(--editor-selection)" },
        }),
      ] }),
    });
    editor.current = view;
    return () => { view.destroy(); editor.current = null; };
    // One editor instance per mounted example; edits are synchronized below.
  }, []);
  useEffect(() => {
    const view = editor.current;
    if (view && view.state.doc.toString() !== value) view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: value } });
  }, [value]);
  return <div className="code-editor" ref={container} />;
}
