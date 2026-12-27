"use client";

import { useMemo, useRef, useState } from "react";
import { EditorContent, Extension, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Underline from "@tiptap/extension-underline";
import TextAlign from "@tiptap/extension-text-align";
import Link from "@tiptap/extension-link";
import Image from "@tiptap/extension-image";
import Table from "@tiptap/extension-table";
import TableRow from "@tiptap/extension-table-row";
import TableHeader from "@tiptap/extension-table-header";
import TableCell from "@tiptap/extension-table-cell";
import TextStyle from "@tiptap/extension-text-style";
import FontFamily from "@tiptap/extension-font-family";
import Color from "@tiptap/extension-color";
import Highlight from "@tiptap/extension-highlight";
import Subscript from "@tiptap/extension-subscript";
import Superscript from "@tiptap/extension-superscript";
import TaskList from "@tiptap/extension-task-list";
import TaskItem from "@tiptap/extension-task-item";
import Placeholder from "@tiptap/extension-placeholder";
import { Button, Divider, Dropdown, Input, Modal, Select, Space, Tooltip } from "antd";
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Bold,
  Braces,
  CheckSquare,
  Columns3,
  CopyPlus,
  FilePlus2,
  Highlighter,
  ImagePlus,
  Italic,
  Link2,
  List,
  ListOrdered,
  Minus,
  PaintBucket,
  Plus,
  Printer,
  Quote,
  Redo2,
  RemoveFormatting,
  Rows3,
  Strikethrough,
  Subscript as SubscriptIcon,
  Superscript as SuperscriptIcon,
  Table as TableIcon,
  Trash2,
  Underline as UnderlineIcon,
  Undo2,
  X,
} from "lucide-react";

const FontSize = Extension.create({
  name: "fontSize",
  addOptions() {
    return { types: ["textStyle"] };
  },
  addGlobalAttributes() {
    return [
      {
        types: this.options.types,
        attributes: {
          fontSize: {
            default: null,
            parseHTML: (el) => el.style.fontSize || null,
            renderHTML: (attrs) => (attrs.fontSize ? { style: `font-size: ${attrs.fontSize}` } : {}),
          },
        },
      },
    ];
  },
  addCommands() {
    return {
      setFontSize:
        (fontSize) =>
        ({ chain }) =>
          chain().setMark("textStyle", { fontSize }).run(),
      unsetFontSize:
        () =>
        ({ chain }) =>
          chain().setMark("textStyle", { fontSize: null }).removeEmptyTextStyle().run(),
    };
  },
});

const FONT_OPTIONS = [
  { value: "Calibri, Carlito, sans-serif", label: "Calibri" },
  { value: "Cambria, Caladea, serif", label: "Cambria" },
  { value: "Arial, Liberation Sans, sans-serif", label: "Arial" },
  { value: "Times New Roman, Liberation Serif, serif", label: "Times New Roman" },
  { value: "Georgia, serif", label: "Georgia" },
  { value: "Courier New, Liberation Mono, monospace", label: "Courier New" },
];

const SIZE_OPTIONS = [
  { value: "10pt", label: "10 pt" },
  { value: "11pt", label: "11 pt" },
  { value: "12pt", label: "12 pt" },
  { value: "14pt", label: "14 pt" },
  { value: "16pt", label: "16 pt" },
  { value: "18pt", label: "18 pt" },
  { value: "22pt", label: "22 pt" },
  { value: "28pt", label: "28 pt" },
];

const HEADING_OPTIONS = [
  { value: "paragraph", label: "Normal" },
  { value: "h1", label: "Heading 1" },
  { value: "h2", label: "Heading 2" },
  { value: "h3", label: "Heading 3" },
  { value: "h4", label: "Heading 4" },
  { value: "blockquote", label: "Quote" },
];

const DEFAULT_PLACEHOLDERS = [
  "contract_title",
  "effective_date",
  "expiry_date",
  "party_name",
  "counterparty_name",
  "contract_value",
  "currency",
  "governing_law",
  "signatory_name",
  "signatory_title",
];

function stripHtml(html) {
  return String(html || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function EditorSheet({
  initialContent,
  headerText,
  footerText,
  showHeaderFooter,
  pageNumber,
  totalPages,
  onUpdate,
  onFocusEditor,
  onSelectionChange,
}) {
  const editor = useEditor({
    immediatelyRender: false,
    extensions: [
      StarterKit,
      Underline,
      TextStyle,
      FontFamily,
      FontSize,
      Color,
      Highlight.configure({ multicolor: true }),
      Subscript,
      Superscript,
      Link.configure({ openOnClick: false }),
      Image.configure({ inline: false, allowBase64: true }),
      TextAlign.configure({ types: ["heading", "paragraph"] }),
      TaskList,
      TaskItem.configure({ nested: true }),
      Table.configure({ resizable: true }),
      TableRow,
      TableHeader,
      TableCell,
      Placeholder.configure({ placeholder: "Start typing your contract template..." }),
    ],
    content: initialContent,
    onUpdate: ({ editor: ed }) => {
      onUpdate(ed.getHTML());
      onSelectionChange(ed);
    },
    onFocus: ({ editor: ed }) => {
      onFocusEditor(ed);
      onSelectionChange(ed);
    },
    onSelectionUpdate: ({ editor: ed }) => onSelectionChange(ed),
  });

  return (
    <div
      className="cl-editor-sheet"
      style={{
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        position: "relative",
      }}
    >
      {showHeaderFooter && headerText ? (
        <div
          style={{
            fontSize: 10.5,
            color: "#6b7280",
            borderBottom: "1px solid #e5e7eb",
            paddingBottom: 8,
            marginBottom: 20,
            textAlign: "right",
          }}
        >
          {headerText}
        </div>
      ) : null}

      <div style={{ flex: 1 }}>
        <EditorContent editor={editor} />
      </div>

      {showHeaderFooter ? (
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            fontSize: 10.5,
            color: "#6b7280",
            borderTop: "1px solid #e5e7eb",
            paddingTop: 8,
            marginTop: 24,
          }}
        >
          <span>{footerText || ""}</span>
          <span>
            Page {pageNumber} of {totalPages}
          </span>
        </div>
      ) : null}
    </div>
  );
}

function ToolbarBtn({ title, active = false, disabled = false, icon, onClick }) {
  return (
    <Tooltip title={title}>
      <Button
        size="small"
        type={active ? "primary" : "default"}
        disabled={disabled}
        aria-label={title}
        icon={icon}
        onClick={onClick}
      />
    </Tooltip>
  );
}

export default function RichTextEditorClient({ value = "", onChange }) {
  const [pages, setPages] = useState(() => {
    if (value && value.includes('class="page-break"')) {
      return value.split(/<div class="page-break"><\/div>/i).map((html, idx) => ({
        id: idx + 1,
        html: html || "<p></p>",
      }));
    }
    return [{ id: 1, html: value || "<p></p>" }];
  });
  const [activeEditor, setActiveEditor] = useState(null);
  const [, setTick] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [showHeaderFooter, setShowHeaderFooter] = useState(true);
  const [headerText, setHeaderText] = useState("");
  const [footerText, setFooterText] = useState("Confidential");

  const [linkOpen, setLinkOpen] = useState(false);
  const [linkUrl, setLinkUrl] = useState("");
  const [customPhOpen, setCustomPhOpen] = useState(false);
  const [customPh, setCustomPh] = useState("");
  const imageInputRef = useRef(null);

  const rerenderToolbar = (ed) => {
    setActiveEditor(ed);
    setTick((n) => n + 1);
  };

  function syncHtml(nextPages) {
    if (onChange) {
      onChange(nextPages.map((p) => p.html).join('<div class="page-break"></div>'));
    }
  }

  function addPage(afterIndex = null) {
    const newPage = { id: Date.now() + Math.floor(Math.random() * 1000), html: "<p></p>" };
    const next = [...pages];
    if (afterIndex === null || afterIndex >= pages.length - 1) {
      next.push(newPage);
    } else {
      next.splice(afterIndex + 1, 0, newPage);
    }
    setPages(next);
    syncHtml(next);
  }

  function duplicatePage(index) {
    const src = pages[index];
    if (!src) return;
    const copy = { id: Date.now() + Math.floor(Math.random() * 1000), html: src.html };
    const next = [...pages];
    next.splice(index + 1, 0, copy);
    setPages(next);
    syncHtml(next);
  }

  function removePage(id) {
    if (pages.length <= 1) return;
    const next = pages.filter((p) => p.id !== id);
    setPages(next);
    syncHtml(next);
  }

  function handleBlockStyle(val) {
    if (!activeEditor) return;
    const chain = activeEditor.chain().focus();
    if (val === "paragraph") chain.setParagraph().run();
    else if (val === "blockquote") chain.toggleBlockquote().run();
    else {
      const level = Number(val.replace("h", ""));
      chain.toggleHeading({ level }).run();
    }
  }

  function currentBlockValue() {
    if (!activeEditor) return "paragraph";
    if (activeEditor.isActive("blockquote")) return "blockquote";
    for (const lv of [1, 2, 3, 4]) {
      if (activeEditor.isActive("heading", { level: lv })) return `h${lv}`;
    }
    return "paragraph";
  }

  function handleImageUpload(e) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !activeEditor) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        activeEditor.chain().focus().setImage({ src: reader.result, alt: file.name }).run();
      }
    };
    reader.readAsDataURL(file);
  }

  function insertPlaceholder(key) {
    if (!activeEditor) return;
    const clean = key.replace(/[^a-zA-Z0-9_]/g, "_").toLowerCase();
    if (!clean) return;
    activeEditor.chain().focus().insertContent(`{{${clean}}}`).run();
  }

  const inTable = Boolean(activeEditor?.isActive("table"));

  const stats = useMemo(() => {
    const fullText = pages.map((p) => stripHtml(p.html)).filter(Boolean).join(" ");
    const words = fullText ? fullText.split(/\s+/).length : 0;
    return { words, chars: fullText.length };
  }, [pages]);

  const placeholderMenuItems = [
    ...DEFAULT_PLACEHOLDERS.map((key) => ({
      key,
      label: <span className="font-mono-meta">{`{{${key}}}`}</span>,
      onClick: () => insertPlaceholder(key),
    })),
    { type: "divider" },
    {
      key: "__custom__",
      label: "Custom placeholder…",
      onClick: () => {
        setCustomPh("");
        setCustomPhOpen(true);
      },
    },
  ];

  return (
    <div
      style={{
        border: "1px solid var(--cl-border)",
        borderRadius: 8,
        overflow: "hidden",
      }}
    >
      {/* Hidden image picker */}
      <input
        ref={imageInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/svg+xml"
        style={{ display: "none" }}
        onChange={handleImageUpload}
      />

      {/* Row 1: Typography & Text Formatting */}
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          gap: 6,
          padding: "8px 12px",
          borderBottom: "1px solid var(--cl-border)",
          background: "var(--cl-surface-subtle)",
        }}
      >
        <Space size={4}>
          <ToolbarBtn
            title="Undo"
            icon={<Undo2 size={14} />}
            onClick={() => activeEditor?.chain().focus().undo().run()}
          />
          <ToolbarBtn
            title="Redo"
            icon={<Redo2 size={14} />}
            onClick={() => activeEditor?.chain().focus().redo().run()}
          />
        </Space>

        <Divider type="vertical" style={{ margin: "0 2px" }} />

        <Select
          size="small"
          value={currentBlockValue()}
          options={HEADING_OPTIONS}
          style={{ width: 112 }}
          onChange={handleBlockStyle}
        />
        <Select
          size="small"
          placeholder="Font"
          options={FONT_OPTIONS}
          style={{ width: 132 }}
          onChange={(val) => activeEditor?.chain().focus().setFontFamily(val).run()}
        />
        <Select
          size="small"
          placeholder="Size"
          options={SIZE_OPTIONS}
          style={{ width: 78 }}
          onChange={(val) => activeEditor?.chain().focus().setFontSize(val).run()}
        />

        <Divider type="vertical" style={{ margin: "0 2px" }} />

        <Space size={4}>
          <ToolbarBtn
            title="Bold"
            active={Boolean(activeEditor?.isActive("bold"))}
            icon={<Bold size={14} />}
            onClick={() => activeEditor?.chain().focus().toggleBold().run()}
          />
          <ToolbarBtn
            title="Italic"
            active={Boolean(activeEditor?.isActive("italic"))}
            icon={<Italic size={14} />}
            onClick={() => activeEditor?.chain().focus().toggleItalic().run()}
          />
          <ToolbarBtn
            title="Underline"
            active={Boolean(activeEditor?.isActive("underline"))}
            icon={<UnderlineIcon size={14} />}
            onClick={() => activeEditor?.chain().focus().toggleUnderline().run()}
          />
          <ToolbarBtn
            title="Strikethrough"
            active={Boolean(activeEditor?.isActive("strike"))}
            icon={<Strikethrough size={14} />}
            onClick={() => activeEditor?.chain().focus().toggleStrike().run()}
          />
          <ToolbarBtn
            title="Superscript"
            active={Boolean(activeEditor?.isActive("superscript"))}
            icon={<SuperscriptIcon size={14} />}
            onClick={() => activeEditor?.chain().focus().toggleSuperscript().run()}
          />
          <ToolbarBtn
            title="Subscript"
            active={Boolean(activeEditor?.isActive("subscript"))}
            icon={<SubscriptIcon size={14} />}
            onClick={() => activeEditor?.chain().focus().toggleSubscript().run()}
          />
        </Space>

        <Divider type="vertical" style={{ margin: "0 2px" }} />

        <Space size={4}>
          <Tooltip title="Text color">
            <label
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 3,
                cursor: "pointer",
                padding: "0 6px",
                height: 24,
                borderRadius: 6,
                border: "1px solid var(--cl-border)",
                background: "var(--cl-surface)",
              }}
            >
              <PaintBucket size={13} />
              <input
                type="color"
                aria-label="Text color"
                defaultValue="#111827"
                style={{ width: 14, height: 14, border: "none", padding: 0, cursor: "pointer" }}
                onChange={(e) => activeEditor?.chain().focus().setColor(e.target.value).run()}
              />
            </label>
          </Tooltip>
          <Tooltip title="Highlight color">
            <label
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 3,
                cursor: "pointer",
                padding: "0 6px",
                height: 24,
                borderRadius: 6,
                border: "1px solid var(--cl-border)",
                background: "var(--cl-surface)",
              }}
            >
              <Highlighter size={13} />
              <input
                type="color"
                aria-label="Highlight color"
                defaultValue="#fef08a"
                style={{ width: 14, height: 14, border: "none", padding: 0, cursor: "pointer" }}
                onChange={(e) =>
                  activeEditor?.chain().focus().toggleHighlight({ color: e.target.value }).run()
                }
              />
            </label>
          </Tooltip>
          <ToolbarBtn
            title="Clear formatting"
            icon={<RemoveFormatting size={14} />}
            onClick={() => activeEditor?.chain().focus().unsetAllMarks().clearNodes().run()}
          />
        </Space>
      </div>

      {/* Row 2: Layout, Insert, Placeholders & Pages */}
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
          padding: "7px 12px",
          borderBottom: "1px solid var(--cl-border)",
          background: "var(--cl-surface-subtle)",
        }}
      >
        <Space wrap size={4}>
          <ToolbarBtn
            title="Align left"
            active={Boolean(activeEditor?.isActive({ textAlign: "left" }))}
            icon={<AlignLeft size={14} />}
            onClick={() => activeEditor?.chain().focus().setTextAlign("left").run()}
          />
          <ToolbarBtn
            title="Align center"
            active={Boolean(activeEditor?.isActive({ textAlign: "center" }))}
            icon={<AlignCenter size={14} />}
            onClick={() => activeEditor?.chain().focus().setTextAlign("center").run()}
          />
          <ToolbarBtn
            title="Align right"
            active={Boolean(activeEditor?.isActive({ textAlign: "right" }))}
            icon={<AlignRight size={14} />}
            onClick={() => activeEditor?.chain().focus().setTextAlign("right").run()}
          />
          <ToolbarBtn
            title="Justify"
            active={Boolean(activeEditor?.isActive({ textAlign: "justify" }))}
            icon={<AlignJustify size={14} />}
            onClick={() => activeEditor?.chain().focus().setTextAlign("justify").run()}
          />

          <Divider type="vertical" style={{ margin: "0 2px" }} />

          <ToolbarBtn
            title="Bullet list"
            active={Boolean(activeEditor?.isActive("bulletList"))}
            icon={<List size={14} />}
            onClick={() => activeEditor?.chain().focus().toggleBulletList().run()}
          />
          <ToolbarBtn
            title="Numbered list"
            active={Boolean(activeEditor?.isActive("orderedList"))}
            icon={<ListOrdered size={14} />}
            onClick={() => activeEditor?.chain().focus().toggleOrderedList().run()}
          />
          <ToolbarBtn
            title="Checklist"
            active={Boolean(activeEditor?.isActive("taskList"))}
            icon={<CheckSquare size={14} />}
            onClick={() => activeEditor?.chain().focus().toggleTaskList().run()}
          />
          <ToolbarBtn
            title="Blockquote"
            active={Boolean(activeEditor?.isActive("blockquote"))}
            icon={<Quote size={14} />}
            onClick={() => activeEditor?.chain().focus().toggleBlockquote().run()}
          />

          <Divider type="vertical" style={{ margin: "0 2px" }} />

          <ToolbarBtn
            title="Insert link"
            active={Boolean(activeEditor?.isActive("link"))}
            icon={<Link2 size={14} />}
            onClick={() => {
              const prev = activeEditor?.getAttributes("link")?.href || "";
              setLinkUrl(prev);
              setLinkOpen(true);
            }}
          />
          <ToolbarBtn
            title="Insert image"
            icon={<ImagePlus size={14} />}
            onClick={() => imageInputRef.current?.click()}
          />
          <ToolbarBtn
            title="Horizontal line"
            icon={<Minus size={14} />}
            onClick={() => activeEditor?.chain().focus().setHorizontalRule().run()}
          />
          <ToolbarBtn
            title="Insert 3×3 table"
            icon={<TableIcon size={14} />}
            onClick={() =>
              activeEditor
                ?.chain()
                .focus()
                .insertTable({ rows: 3, cols: 3, withHeaderRow: true })
                .run()
            }
          />

          {inTable ? (
            <Space size={4}>
              <Tooltip title="Add row below">
                <Button
                  size="small"
                  icon={<Rows3 size={13} />}
                  onClick={() => activeEditor?.chain().focus().addRowAfter().run()}
                >
                  +Row
                </Button>
              </Tooltip>
              <Tooltip title="Add column right">
                <Button
                  size="small"
                  icon={<Columns3 size={13} />}
                  onClick={() => activeEditor?.chain().focus().addColumnAfter().run()}
                >
                  +Col
                </Button>
              </Tooltip>
              <Tooltip title="Delete row">
                <Button
                  size="small"
                  onClick={() => activeEditor?.chain().focus().deleteRow().run()}
                >
                  −Row
                </Button>
              </Tooltip>
              <Tooltip title="Delete column">
                <Button
                  size="small"
                  onClick={() => activeEditor?.chain().focus().deleteColumn().run()}
                >
                  −Col
                </Button>
              </Tooltip>
              <Tooltip title="Delete table">
                <Button
                  size="small"
                  danger
                  icon={<Trash2 size={12} />}
                  onClick={() => activeEditor?.chain().focus().deleteTable().run()}
                />
              </Tooltip>
            </Space>
          ) : null}

          <Dropdown menu={{ items: placeholderMenuItems }} trigger={["click"]}>
            <Button size="small" icon={<Braces size={13} />}>
              Placeholder
            </Button>
          </Dropdown>
        </Space>

        <Space wrap size={6}>
          <Select
            size="small"
            value={zoom}
            style={{ width: 78 }}
            onChange={setZoom}
            options={[
              { value: 0.75, label: "75%" },
              { value: 1, label: "100%" },
              { value: 1.25, label: "125%" },
            ]}
          />
          <ToolbarBtn
            title={showHeaderFooter ? "Hide header & footer" : "Show header & footer"}
            active={showHeaderFooter}
            icon={<Printer size={14} />}
            onClick={() => setShowHeaderFooter((v) => !v)}
          />
          <Button
            type="primary"
            size="small"
            icon={<FilePlus2 size={14} />}
            onClick={() => addPage()}
          >
            Add Page
          </Button>
        </Space>
      </div>

      {/* Optional Header / Footer Controls */}
      {showHeaderFooter ? (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
            gap: 8,
            padding: "6px 12px",
            borderBottom: "1px solid var(--cl-border)",
            background: "var(--cl-surface)",
          }}
        >
          <Input
            size="small"
            addonBefore="Header"
            placeholder="Optional document header text"
            value={headerText}
            onChange={(e) => setHeaderText(e.target.value)}
          />
          <Input
            size="small"
            addonBefore="Footer"
            placeholder="Optional document footer text"
            value={footerText}
            onChange={(e) => setFooterText(e.target.value)}
          />
        </div>
      ) : null}

      {/* Page Canvas */}
      <div
        style={{
          padding: 24,
          background: "var(--cl-bg-canvas)",
          maxHeight: "70vh",
          overflow: "auto",
        }}
      >
        <div
          style={{
            transform: zoom === 1 ? "none" : `scale(${zoom})`,
            transformOrigin: "top center",
          }}
        >
          {pages.map((pg, idx) => (
            <div key={pg.id} style={{ marginBottom: 20 }}>
              <div
                style={{
                  width: 816,
                  margin: "0 auto 6px",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                }}
              >
                <span style={{ fontSize: 12, fontWeight: 500, color: "var(--cl-text-muted)" }}>
                  Page {idx + 1} of {pages.length}
                </span>
                <Space size={4}>
                  <Button
                    size="small"
                    icon={<Plus size={12} />}
                    onClick={() => addPage(idx)}
                  >
                    Insert Page Below
                  </Button>
                  <Button
                    size="small"
                    icon={<CopyPlus size={12} />}
                    onClick={() => duplicatePage(idx)}
                  >
                    Duplicate
                  </Button>
                  {pages.length > 1 ? (
                    <Button
                      size="small"
                      danger
                      icon={<Trash2 size={12} />}
                      onClick={() => removePage(pg.id)}
                    >
                      Remove
                    </Button>
                  ) : null}
                </Space>
              </div>
              <EditorSheet
                initialContent={pg.html}
                headerText={headerText}
                footerText={footerText}
                showHeaderFooter={showHeaderFooter}
                pageNumber={idx + 1}
                totalPages={pages.length}
                onFocusEditor={rerenderToolbar}
                onSelectionChange={rerenderToolbar}
                onUpdate={(html) => {
                  const next = pages.map((x) => (x.id === pg.id ? { ...x, html } : x));
                  setPages(next);
                  syncHtml(next);
                }}
              />
            </div>
          ))}
        </div>
      </div>

      {/* Status Bar */}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          padding: "6px 14px",
          borderTop: "1px solid var(--cl-border)",
          background: "var(--cl-surface-subtle)",
          fontSize: 12,
          color: "var(--cl-text-muted)",
        }}
      >
        <Space size={14}>
          <span>
            {pages.length} {pages.length === 1 ? "page" : "pages"}
          </span>
          <span>{stats.words} words</span>
          <span>{stats.chars} characters</span>
        </Space>
        <span>Click any page to edit · Use Placeholder to insert dynamic fields</span>
      </div>

      {/* Link Modal */}
      <Modal
        open={linkOpen}
        onCancel={() => setLinkOpen(false)}
        title="Insert Link"
        closeIcon={<X size={16} />}
        footer={[
          <Button
            key="remove"
            onClick={() => {
              activeEditor?.chain().focus().unsetLink().run();
              setLinkOpen(false);
            }}
          >
            Remove Link
          </Button>,
          <Button key="cancel" onClick={() => setLinkOpen(false)}>
            Cancel
          </Button>,
          <Button
            key="apply"
            type="primary"
            onClick={() => {
              if (linkUrl.trim()) {
                activeEditor
                  ?.chain()
                  .focus()
                  .extendMarkRange("link")
                  .setLink({ href: linkUrl.trim() })
                  .run();
              }
              setLinkOpen(false);
            }}
          >
            Apply
          </Button>,
        ]}
      >
        <Input
          placeholder="https://example.com"
          value={linkUrl}
          onChange={(e) => setLinkUrl(e.target.value)}
        />
      </Modal>

      {/* Custom Placeholder Modal */}
      <Modal
        open={customPhOpen}
        onCancel={() => setCustomPhOpen(false)}
        title="Insert Custom Placeholder"
        closeIcon={<X size={16} />}
        footer={[
          <Button key="cancel" onClick={() => setCustomPhOpen(false)}>
            Cancel
          </Button>,
          <Button
            key="insert"
            type="primary"
            disabled={!customPh.trim()}
            onClick={() => {
              insertPlaceholder(customPh.trim());
              setCustomPhOpen(false);
            }}
          >
            Insert
          </Button>,
        ]}
      >
        <Input
          placeholder="e.g. renewal_notice_days"
          value={customPh}
          onChange={(e) => setCustomPh(e.target.value)}
          addonBefore="{{"
          addonAfter="}}"
        />
      </Modal>
    </div>
  );
}
