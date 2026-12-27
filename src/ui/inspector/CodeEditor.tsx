import { autocompletion, closeBrackets, closeBracketsKeymap, completionKeymap } from '@codemirror/autocomplete';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { bracketMatching, indentOnInput } from '@codemirror/language';
import { setDiagnostics } from '@codemirror/lint';
import { Annotation, EditorState } from '@codemirror/state';
import { EditorView, keymap, lineNumbers } from '@codemirror/view';
import { useEffect, useRef } from 'react';
import type { WgslKind } from './codeKinds.ts';
import { look, wgsl } from './wgsl.ts';
import styles from './Inspector.module.css';

export interface CodeEditorProps {
  /** The kind of node that the code is for. */
  kind: WgslKind;
  label: string;
  value: string;
  /** Such as "Line 3: no such name". */
  problem?: string;
  onChange(to: string): void;
}
/** A change that comes from the project, such as its undo, and shouldn't go back there. */
const FromProject = Annotation.define<boolean>();

/** WGSL with colors. Undo in here is about what was typed. Escape and then Tab leaves it. */
export default function CodeEditor({ kind, label, value, problem, onChange }: CodeEditorProps) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView>(null);
  const change = useRef(onChange);
  const first = useRef(value);
  useEffect(() => {
    change.current = onChange;
  });

  useEffect(() => {
    const it = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: first.current,
        extensions: [
          lineNumbers(),
          history(),
          indentOnInput(),
          bracketMatching(),
          closeBrackets(),
          autocompletion({ icons: false }),
          wgsl(kind),
          look,
          keymap.of([...closeBracketsKeymap, ...completionKeymap, ...defaultKeymap, ...historyKeymap, indentWithTab]),
          EditorView.contentAttributes.of({ 'aria-label': label }),
          EditorView.updateListener.of((u) => {
            if (u.docChanged && !u.transactions.some((one) => one.annotation(FromProject)))
              change.current(u.state.doc.toString());
          }),
        ],
      }),
    });
    view.current = it;
    return () => {
      first.current = it.state.doc.toString();
      it.destroy();
    };
  }, [kind, label]);

  useEffect(() => {
    const it = view.current!;
    if (it.state.doc.toString() !== value)
      it.dispatch({ changes: { from: 0, to: it.state.doc.length, insert: value }, annotations: FromProject.of(true) });
  }, [value]);

  useEffect(() => {
    const it = view.current!;
    const { doc } = it.state;
    const [, number, message] = /^Line (\d+): ([^]*)/.exec(problem ?? '') ?? [];
    const line = number && doc.line(Math.min(Number(number), doc.lines));
    it.dispatch(
      setDiagnostics(
        it.state,
        line ? [{ from: line.from + /^\s*/.exec(line.text)![0].length, to: line.to, severity: 'error', message }] : [],
      ),
    );
  }, [problem, kind, label]);

  return <div className={styles.editor} ref={host} />;
}
