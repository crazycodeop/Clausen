"use client";

import { useEffect } from "react";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { Bold, Heading2, Italic, List } from "lucide-react";

export default function RichTextEditorClient({
  contentHtml = "<p></p>",
  onChange,
  insertTokenRequest,
}) {
  const editor = useEditor({
    extensions: [StarterKit],
    content: contentHtml,
    immediatelyRender: false,
    editorProps: {
      attributes: {
        class:
          "prose prose-sm max-w-none min-h-56 p-4 focus:outline-none text-[var(--text-primary)]",
      },
    },
    onUpdate: ({ editor: ed }) => {
      if (onChange) {
        onChange({
          html: ed.getHTML(),
          json: ed.getJSON(),
          text: ed.getText(),
        });
      }
    },
  });

  useEffect(() => {
    if (editor && insertTokenRequest?.text) {
      editor.chain().focus().insertContent(insertTokenRequest.text).run();
    }
  }, [editor, insertTokenRequest]);

  if (!editor) return null;

  return (
    <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden">
      <div className="flex items-center gap-1 border-b border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-2 py-1.5">
        <button
          type="button"
          onClick={() => editor.chain().focus().toggleBold().run()}
          className="rounded p-1.5 text-xs hover:bg-[var(--bg-surface-hover)] cursor-pointer"
          title="Bold"
        >
          <Bold className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => editor.chain().focus().toggleItalic().run()}
          className="rounded p-1.5 text-xs hover:bg-[var(--bg-surface-hover)] cursor-pointer"
          title="Italic"
        >
          <Italic className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
          className="rounded p-1.5 text-xs hover:bg-[var(--bg-surface-hover)] cursor-pointer"
          title="Heading"
        >
          <Heading2 className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => editor.chain().focus().toggleBulletList().run()}
          className="rounded p-1.5 text-xs hover:bg-[var(--bg-surface-hover)] cursor-pointer"
          title="Bullet List"
        >
          <List className="h-3.5 w-3.5" />
        </button>
      </div>
      <EditorContent editor={editor} />
    </div>
  );
}
