"use client";

import { useEffect } from "react";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { Bold, Heading2, Italic, List } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";

export default function RichTextEditorClient({
  contentHtml = "<p></p>",
  onChange,
  insertTokenRequest,
}) {
  const editor = useEditor({
    extensions: [StarterKit],
    content: contentHtml,
    immediatelyRender: false,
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
    <div className="tiptap-editor overflow-hidden rounded-lg border border-input bg-card shadow-[var(--shadow-sm)]">
      <div className="flex items-center gap-1 border-b border-border bg-muted/45 px-2 py-1.5">
        <Button
          type="button"
          variant={editor.isActive("bold") ? "secondary" : "ghost"}
          size="icon-xs"
          onClick={() => editor.chain().focus().toggleBold().run()}
          title="Bold"
          aria-label="Bold"
        >
          <Bold className="size-3.5" />
        </Button>
        <Button
          type="button"
          variant={editor.isActive("italic") ? "secondary" : "ghost"}
          size="icon-xs"
          onClick={() => editor.chain().focus().toggleItalic().run()}
          title="Italic"
          aria-label="Italic"
        >
          <Italic className="size-3.5" />
        </Button>
        <Separator orientation="vertical" className="mx-1 h-4" />
        <Button
          type="button"
          variant={editor.isActive("heading", { level: 2 }) ? "secondary" : "ghost"}
          size="icon-xs"
          onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
          title="Heading"
          aria-label="Heading"
        >
          <Heading2 className="size-3.5" />
        </Button>
        <Button
          type="button"
          variant={editor.isActive("bulletList") ? "secondary" : "ghost"}
          size="icon-xs"
          onClick={() => editor.chain().focus().toggleBulletList().run()}
          title="Bullet List"
          aria-label="Bullet List"
        >
          <List className="size-3.5" />
        </Button>
      </div>
      <EditorContent editor={editor} />
    </div>
  );
}
