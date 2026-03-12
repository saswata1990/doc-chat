/**
 * Document Chatbot UI  v3
 * React + TypeScript + shadcn/ui
 * Connects to FastAPI backend at http://localhost:8001
 *
 * New in v3:
 *  - Home screen shows all persisted documents from GET /documents
 *  - "Resume" opens a saved session and loads its history from GET /history
 *  - Sidebar shows SQLite + ChromaDB persistence indicators
 *  - "Close" returns to the library without deleting anything
 *  - "Delete" permanently removes the session and its vectors
 */

import { useState, useRef, useEffect, useCallback } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { toast, Toaster } from "sonner";
import {
  Upload, Send, FileText, Bot, User, Loader2, Trash2,
  ChevronDown, ChevronUp, Database, Cpu, X, Paperclip,
  MessageSquare, Search, ArrowLeft, RefreshCw, Clock,
  HardDrive, Layers,
} from "lucide-react";

// ─── Config ───────────────────────────────────────────────────────────────────
const API_BASE = "http://localhost:8001";

// ─── Types ────────────────────────────────────────────────────────────────────
interface Message {
  id: string;
  role: "user" | "assistant";
  content: string;
  timestamp: Date;
  chunksRetrieved?: number;
  excerpts?: string[];
  model?: string;
}

interface SessionInfo {
  session_id: string;
  filename: string;
  file_type: string;
  total_chars: number;
  total_chunks: number;
  conversation_turns: number;
  created_at: string;
  chroma_collection: string;
}

// Matches GET /documents response items
interface DocumentSummary {
  session_id: string;
  filename: string;
  file_type: string;
  total_chunks: number;
  conversation_turns: number;
  created_at: string;
}

// Matches GET /history response items
interface HistoryEntry {
  role: "user" | "assistant";
  content: string;
  model: string | null;
  created_at: string;
}

interface UploadResponse {
  session_id: string;
  filename: string;
  file_type: string;
  total_chunks: number;
  total_chars: number;
  embedding_model: string;
  message: string;
}

interface ChatResponse {
  session_id: string;
  question: string;
  answer: string;
  model: string;
  chunks_retrieved: number;
  retrieved_excerpts: string[];
}

// ─── Helpers ──────────────────────────────────────────────────────────────────
function genId() { return Math.random().toString(36).slice(2, 10); }
function formatChars(chars: number) {
  if (chars < 1000) return `${chars} chars`;
  return `${(chars / 1000).toFixed(1)}k chars`;
}
function formatTime(date: Date) {
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}
function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" });
}

const EXT_COLORS: Record<string, string> = {
  pdf:  "bg-red-500/10 text-red-500 border-red-500/20",
  docx: "bg-blue-500/10 text-blue-500 border-blue-500/20",
  txt:  "bg-green-500/10 text-green-500 border-green-500/20",
  md:   "bg-orange-500/10 text-orange-500 border-orange-500/20",
  csv:  "bg-teal-500/10 text-teal-500 border-teal-500/20",
  json: "bg-yellow-500/10 text-yellow-600 border-yellow-500/20",
};
function extColor(ft: string) {
  return EXT_COLORS[ft] ?? "bg-violet-500/10 text-violet-500 border-violet-500/20";
}

// ─── TypingIndicator ──────────────────────────────────────────────────────────
function TypingIndicator() {
  return (
    <div className="flex items-end gap-3 animate-in fade-in slide-in-from-bottom-2 duration-300">
      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-violet-600 to-indigo-600 shadow-md">
        <Bot className="h-4 w-4 text-white" />
      </div>
      <div className="rounded-2xl rounded-bl-sm bg-card border border-border px-4 py-3 shadow-sm">
        <div className="flex gap-1.5 items-center h-4">
          {[0, 1, 2].map((i) => (
            <span key={i} className="h-2 w-2 rounded-full bg-muted-foreground/50 animate-bounce"
              style={{ animationDelay: `${i * 150}ms` }} />
          ))}
        </div>
      </div>
    </div>
  );
}

// ─── ExcerptPanel ─────────────────────────────────────────────────────────────
function ExcerptPanel({ excerpts }: { excerpts: string[] }) {
  const [open, setOpen] = useState(false);
  if (!excerpts.length) return null;
  return (
    <div className="mt-2 ml-11">
      <button onClick={() => setOpen(p => !p)}
        className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors">
        <Search className="h-3 w-3" />
        {excerpts.length} source{excerpts.length > 1 ? "s" : ""} retrieved
        {open ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
      </button>
      {open && (
        <div className="mt-2 space-y-2 animate-in fade-in slide-in-from-top-1 duration-200">
          {excerpts.map((ex, i) => (
            <div key={i} className="rounded-lg border border-border/60 bg-muted/40 px-3 py-2 text-xs text-muted-foreground font-mono leading-relaxed">
              <span className="text-violet-500 font-semibold mr-2">[{i + 1}]</span>{ex}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ─── MessageBubble ────────────────────────────────────────────────────────────
function MessageBubble({ msg }: { msg: Message }) {
  const isUser = msg.role === "user";
  return (
    <div className={`flex items-end gap-3 animate-in fade-in slide-in-from-bottom-2 duration-300 ${isUser ? "flex-row-reverse" : ""}`}>
      <div className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full shadow-md ${isUser
        ? "bg-gradient-to-br from-emerald-500 to-teal-600"
        : "bg-gradient-to-br from-violet-600 to-indigo-600"}`}>
        {isUser ? <User className="h-4 w-4 text-white" /> : <Bot className="h-4 w-4 text-white" />}
      </div>
      <div className={`max-w-[75%] space-y-1 flex flex-col ${isUser ? "items-end" : "items-start"}`}>
        <div className={`rounded-2xl px-4 py-3 text-sm leading-relaxed shadow-sm ${isUser
          ? "rounded-br-sm bg-gradient-to-br from-violet-600 to-indigo-600 text-white"
          : "rounded-bl-sm bg-card border border-border text-foreground"}`}>
          <p className="whitespace-pre-wrap">{msg.content}</p>
        </div>
        <div className={`flex items-center gap-2 px-1 ${isUser ? "flex-row-reverse" : ""}`}>
          <span className="text-[10px] text-muted-foreground">{formatTime(msg.timestamp)}</span>
          {msg.chunksRetrieved !== undefined && (
            <Badge variant="secondary" className="text-[10px] h-4 px-1.5 gap-0.5">
              <Database className="h-2.5 w-2.5" />{msg.chunksRetrieved}
            </Badge>
          )}
          {msg.model && (
            <Badge variant="outline" className="text-[10px] h-4 px-1.5 gap-0.5">
              <Cpu className="h-2.5 w-2.5" />{msg.model.split(":")[0]}
            </Badge>
          )}
        </div>
        {!isUser && msg.excerpts && <ExcerptPanel excerpts={msg.excerpts} />}
      </div>
    </div>
  );
}

// ─── UploadZone ───────────────────────────────────────────────────────────────
function UploadZone({ onUpload, uploading }: { onUpload: (f: File) => void; uploading: boolean }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault(); setDragging(false);
    const file = e.dataTransfer.files[0]; if (file) onUpload(file);
  };
  return (
    <div
      onDragOver={e => { e.preventDefault(); setDragging(true); }}
      onDragLeave={() => setDragging(false)}
      onDrop={handleDrop}
      onClick={() => !uploading && inputRef.current?.click()}
      className={`group relative flex flex-col items-center justify-center gap-4 rounded-2xl border-2 border-dashed p-10 transition-all duration-300 cursor-pointer select-none
        ${dragging ? "border-violet-500 bg-violet-500/5 scale-[1.01]" : "border-border hover:border-violet-400/60 hover:bg-muted/30"}
        ${uploading ? "pointer-events-none opacity-60" : ""}`}
    >
      <input ref={inputRef} type="file" className="hidden"
        accept=".pdf,.docx,.doc,.txt,.md,.csv,.json,.html,.rst"
        onChange={e => e.target.files?.[0] && onUpload(e.target.files[0])} />
      <div className={`flex h-14 w-14 items-center justify-center rounded-2xl transition-all duration-300
        ${dragging ? "bg-violet-500/20 scale-110" : "bg-muted group-hover:bg-violet-500/10 group-hover:scale-105"}`}>
        {uploading
          ? <Loader2 className="h-7 w-7 text-violet-500 animate-spin" />
          : <Upload className={`h-7 w-7 transition-colors ${dragging ? "text-violet-500" : "text-muted-foreground group-hover:text-violet-500"}`} />}
      </div>
      <div className="text-center space-y-1">
        <p className="font-semibold text-foreground text-sm">
          {uploading ? "Embedding document…" : "Upload a new document"}
        </p>
        <p className="text-xs text-muted-foreground">
          {uploading ? "Chunking & indexing into ChromaDB" : "PDF, DOCX, TXT, MD, CSV, JSON — click or drag & drop"}
        </p>
      </div>
    </div>
  );
}

// ─── DocumentCard — shown in the library grid ─────────────────────────────────
function DocumentCard({
  doc,
  onResume,
  onDelete,
  deleting,
}: {
  doc: DocumentSummary;
  onResume: () => void;
  onDelete: () => void;
  deleting: boolean;
}) {
  return (
    <div className="group relative flex flex-col gap-3 rounded-2xl border border-border bg-card p-4 shadow-sm
                    hover:border-violet-400/50 hover:shadow-md transition-all duration-200">
      {/* File type badge + name */}
      <div className="flex items-start gap-2.5">
        <div className={`mt-0.5 shrink-0 rounded-md border px-1.5 py-0.5 text-[10px] font-bold uppercase ${extColor(doc.file_type)}`}>
          {doc.file_type}
        </div>
        <p className="text-sm font-semibold leading-tight break-all line-clamp-2">{doc.filename}</p>
      </div>

      {/* Stats row */}
      <div className="flex items-center gap-3 text-[11px] text-muted-foreground">
        <span className="flex items-center gap-1"><Layers className="h-3 w-3" />{doc.total_chunks} chunks</span>
        <span className="flex items-center gap-1"><MessageSquare className="h-3 w-3" />{doc.conversation_turns} turns</span>
        <span className="flex items-center gap-1 ml-auto"><Clock className="h-3 w-3" />{formatDate(doc.created_at)}</span>
      </div>

      <Separator />

      {/* Actions */}
      <div className="flex items-center gap-2">
        <Button size="sm" onClick={onResume}
          className="flex-1 h-8 text-xs bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-500 hover:to-indigo-500 text-white shadow-sm">
          {doc.conversation_turns > 0 ? "Resume Chat" : "Start Chat"}
        </Button>
        <Button size="icon" variant="ghost" onClick={onDelete} disabled={deleting}
          className="h-8 w-8 text-muted-foreground hover:text-destructive hover:bg-destructive/10 shrink-0"
          title="Permanently delete">
          {deleting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
        </Button>
      </div>
    </div>
  );
}

// ─── Sidebar ──────────────────────────────────────────────────────────────────
function Sidebar({
  session,
  onClose,
  onDelete,
}: {
  session: SessionInfo | null;
  onClose: () => void;       // just close chat, keep data
  onDelete: () => void;      // permanently delete
}) {
  if (!session) {
    return (
      <aside className="hidden lg:flex flex-col w-64 shrink-0 border-r border-border bg-card/50 p-5 gap-4">
        <p className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">Session</p>
        <p className="text-sm text-muted-foreground">No document loaded</p>
      </aside>
    );
  }
  return (
    <aside className="hidden lg:flex flex-col w-64 shrink-0 border-r border-border bg-card/50 p-5 gap-5">

      {/* Document info */}
      <div>
        <p className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground mb-3">Document</p>
        <div className="rounded-xl border border-border bg-background p-3 space-y-2">
          <div className="flex items-start gap-2">
            <div className={`mt-0.5 shrink-0 rounded-md border px-1.5 py-0.5 text-[10px] font-bold uppercase ${extColor(session.file_type)}`}>
              {session.file_type}
            </div>
            <p className="text-sm font-medium leading-tight break-all">{session.filename}</p>
          </div>
          <Separator />
          <div className="grid grid-cols-2 gap-x-2 gap-y-1 text-xs">
            <span className="text-muted-foreground">Size</span>
            <span className="text-right font-mono">{formatChars(session.total_chars)}</span>
            <span className="text-muted-foreground">Chunks</span>
            <span className="text-right font-mono">{session.total_chunks}</span>
            <span className="text-muted-foreground">Turns</span>
            <span className="text-right font-mono">{session.conversation_turns}</span>
          </div>
        </div>
      </div>

      {/* Persistence indicators */}
      <div>
        <p className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground mb-3">Persistence</p>
        <div className="rounded-xl border border-border bg-background p-3 space-y-2.5">
          {/* ChromaDB */}
          <div className="flex items-center gap-2">
            <div className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse shrink-0" />
            <div>
              <p className="text-xs font-medium text-emerald-600">ChromaDB Active</p>
              <p className="text-[10px] font-mono text-muted-foreground break-all leading-relaxed">
                {session.chroma_collection}
              </p>
            </div>
          </div>
          <Separator />
          {/* SQLite */}
          <div className="flex items-center gap-2">
            <HardDrive className="h-3.5 w-3.5 text-blue-500 shrink-0" />
            <div>
              <p className="text-xs font-medium text-blue-600">SQLite Saved</p>
              <p className="text-[10px] text-muted-foreground">History persists across restarts</p>
            </div>
          </div>
        </div>
      </div>

      {/* Actions */}
      <div className="mt-auto space-y-2">
        {/* Back to library — does NOT delete anything */}
        <Button variant="outline" size="sm" className="w-full gap-2" onClick={onClose}>
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Library
        </Button>
        {/* Permanent delete */}
        <Button variant="outline" size="sm"
          className="w-full gap-2 text-destructive hover:text-destructive hover:bg-destructive/10 border-destructive/30"
          onClick={onDelete}>
          <Trash2 className="h-3.5 w-3.5" />
          Delete Document
        </Button>
      </div>
    </aside>
  );
}

// ─── Main App ─────────────────────────────────────────────────────────────────
export default function DocumentChatbot() {
  // Screen: "library" | "chat"
  const [screen, setScreen]           = useState<"library" | "chat">("library");
  const [documents, setDocuments]     = useState<DocumentSummary[]>([]);
  const [loadingDocs, setLoadingDocs] = useState(false);
  const [deletingId, setDeletingId]   = useState<string | null>(null);

  const [sessionId, setSessionId]     = useState<string | null>(null);
  const [sessionInfo, setSessionInfo] = useState<SessionInfo | null>(null);
  const [messages, setMessages]       = useState<Message[]>([]);
  const [input, setInput]             = useState("");
  const [uploading, setUploading]     = useState(false);
  const [sending, setSending]         = useState(false);
  const [model, setModel]             = useState("llama3.2");

  const bottomAnchorRef = useRef<HTMLDivElement>(null);
  const inputRef        = useRef<HTMLInputElement>(null);

  useEffect(() => {
    bottomAnchorRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, sending]);

  // ── Load document library ──────────────────────────────────────────────────
  const loadDocuments = useCallback(async () => {
    setLoadingDocs(true);
    try {
      const r = await fetch(`${API_BASE}/documents`);
      if (r.ok) setDocuments(await r.json());
    } catch { /* non-critical */ }
    finally { setLoadingDocs(false); }
  }, []);

  useEffect(() => { loadDocuments(); }, [loadDocuments]);

  // ── Fetch session metadata ─────────────────────────────────────────────────
  const fetchSessionInfo = useCallback(async (sid: string) => {
    try {
      const r = await fetch(`${API_BASE}/session?session_id=${sid}`);
      if (r.ok) setSessionInfo(await r.json());
    } catch { /* non-critical */ }
  }, []);

  // ── Upload new document ────────────────────────────────────────────────────
  const handleUpload = async (file: File) => {
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const r = await fetch(`${API_BASE}/upload`, { method: "POST", body: fd });
      if (!r.ok) { const e = await r.json(); throw new Error(e.detail ?? "Upload failed"); }
      const data: UploadResponse = await r.json();
      toast.success("Document saved", { description: `${data.total_chunks} chunks indexed.` });
      await loadDocuments();          // refresh library
      await openSession(data.session_id);  // open straight into chat
    } catch (e: any) {
      toast.error("Upload failed", { description: e.message });
    } finally {
      setUploading(false);
    }
  };

  // ── Open (resume) a session — loads history from SQLite ───────────────────
  const openSession = async (sid: string) => {
    setSessionId(sid);
    await fetchSessionInfo(sid);

    // Load persisted history
    try {
      const r = await fetch(`${API_BASE}/history?session_id=${sid}`);
      if (r.ok) {
        const entries: HistoryEntry[] = await r.json();
        const loaded: Message[] = entries.map(e => ({
          id:        genId(),
          role:      e.role,
          content:   e.content,
          timestamp: new Date(e.created_at),
          model:     e.model ?? undefined,
        }));
        // Prepend a welcome-back message if there's existing history
        if (loaded.length > 0) {
          const doc = documents.find(d => d.session_id === sid);
          setMessages([
            {
              id: genId(), role: "assistant",
              content: `👋 Welcome back! Resuming conversation about **${doc?.filename ?? "your document"}**. Your previous ${Math.floor(loaded.length / 2)} turn(s) have been restored.`,
              timestamp: new Date(),
            },
            ...loaded,
          ]);
        } else {
          const doc = documents.find(d => d.session_id === sid);
          setMessages([{
            id: genId(), role: "assistant",
            content: `📄 Ready to chat about **${doc?.filename ?? "your document"}**. Ask me anything!`,
            timestamp: new Date(),
          }]);
        }
      }
    } catch { /* show empty chat */ }

    setScreen("chat");
    setTimeout(() => inputRef.current?.focus(), 150);
  };

  // ── Close chat — back to library, data is preserved ───────────────────────
  const handleClose = () => {
    setScreen("library");
    setSessionId(null);
    setSessionInfo(null);
    setMessages([]);
    setInput("");
    loadDocuments();   // refresh turn counts
  };

  // ── Permanently delete a session ──────────────────────────────────────────
  const handleDelete = async (sid: string) => {
    setDeletingId(sid);
    try {
      const r = await fetch(`${API_BASE}/session?session_id=${sid}`, { method: "DELETE" });
      if (!r.ok) throw new Error("Delete failed");
      toast.success("Document deleted");
      if (sessionId === sid) handleClose();
      await loadDocuments();
    } catch (e: any) {
      toast.error("Delete failed", { description: e.message });
    } finally {
      setDeletingId(null);
    }
  };

  // ── Send message ───────────────────────────────────────────────────────────
  const handleSend = async () => {
    const text = input.trim();
    if (!text || !sessionId || sending) return;
    setMessages(p => [...p, { id: genId(), role: "user", content: text, timestamp: new Date() }]);
    setInput("");
    setSending(true);
    try {
      const r = await fetch(`${API_BASE}/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ session_id: sessionId, message: text, model, temperature: 0.59, top_k: 8 }),
      });
      if (!r.ok) { const e = await r.json(); throw new Error(e.detail ?? "Chat failed"); }
      const data: ChatResponse = await r.json();
      setMessages(p => [...p, {
        id: genId(), role: "assistant", content: data.answer, timestamp: new Date(),
        chunksRetrieved: data.chunks_retrieved, excerpts: data.retrieved_excerpts, model: data.model,
      }]);
      await fetchSessionInfo(sessionId);
    } catch (e: any) {
      toast.error("Error", { description: e.message });
      setMessages(p => [...p, { id: genId(), role: "assistant", content: `⚠️ ${e.message}`, timestamp: new Date() }]);
    } finally {
      setSending(false);
      setTimeout(() => inputRef.current?.focus(), 50);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); handleSend(); }
  };

  // ─── Render ────────────────────────────────────────────────────────────────
  return (
    <div className="flex h-screen w-full bg-background text-foreground overflow-hidden font-sans">

      {/* Sidebar only shown in chat screen */}
      {screen === "chat" && (
        <Sidebar
          session={sessionInfo}
          onClose={handleClose}
          onDelete={() => sessionId && handleDelete(sessionId)}
        />
      )}

      {/* Main panel */}
      <div className="flex flex-1 flex-col min-w-0 min-h-0">

        {/* ── Header ── */}
        <header className="flex items-center justify-between border-b border-border bg-card/80 backdrop-blur-sm px-5 py-3 shrink-0">
          <div className="flex items-center gap-3">
            {screen === "chat" && (
              <button onClick={handleClose}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors mr-1"
                title="Back to library">
                <ArrowLeft className="h-4 w-4" />
              </button>
            )}
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-violet-600 to-indigo-600 shadow-md shadow-violet-500/20">
              <MessageSquare className="h-5 w-5 text-white" />
            </div>
            <div>
              <h1 className="text-sm font-semibold tracking-tight">DocChat</h1>
              <p className="text-[10px] text-muted-foreground">
                {screen === "chat" && sessionInfo
                  ? sessionInfo.filename
                  : "Ollama · ChromaDB · SQLite · RAG"}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Model picker — always visible */}
            <div className="flex items-center gap-1.5 rounded-lg border border-border bg-muted/50 px-2.5 py-1.5">
              <Cpu className="h-3.5 w-3.5 text-muted-foreground" />
              <input value={model} onChange={e => setModel(e.target.value)}
                className="w-28 bg-transparent text-xs outline-none placeholder:text-muted-foreground"
                placeholder="llama3.2" title="Ollama model name" />
            </div>
            {/* Refresh library */}
            {screen === "library" && (
              <Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground"
                onClick={loadDocuments} title="Refresh library" disabled={loadingDocs}>
                <RefreshCw className={`h-4 w-4 ${loadingDocs ? "animate-spin" : ""}`} />
              </Button>
            )}
            {/* Close chat */}
            {screen === "chat" && (
              <Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground hover:text-foreground"
                onClick={handleClose} title="Back to library">
                <X className="h-4 w-4" />
              </Button>
            )}
          </div>
        </header>

        {/* ── Body ── */}
        <div className="flex flex-1 flex-col min-h-0">

          {/* ════════════════════ LIBRARY SCREEN ════════════════════ */}
          {screen === "library" && (
            <div className="flex-1 overflow-y-auto
                            [&::-webkit-scrollbar]:w-1.5
                            [&::-webkit-scrollbar-track]:bg-transparent
                            [&::-webkit-scrollbar-thumb]:rounded-full
                            [&::-webkit-scrollbar-thumb]:bg-border
                            hover:[&::-webkit-scrollbar-thumb]:bg-muted-foreground/40">
              <div className="max-w-4xl mx-auto px-6 py-8 space-y-8">

                {/* Hero */}
                <div className="text-center space-y-2">
                  <div className="flex justify-center">
                    <div className="flex h-16 w-16 items-center justify-center rounded-3xl bg-gradient-to-br from-violet-600 to-indigo-600 shadow-xl shadow-violet-500/25">
                      <FileText className="h-8 w-8 text-white" />
                    </div>
                  </div>
                  <h2 className="text-2xl font-bold tracking-tight mt-3">Document Library</h2>
                  <p className="text-muted-foreground text-sm max-w-md mx-auto">
                    Your documents are saved permanently. Resume any previous conversation
                    or upload a new document to get started.
                  </p>
                </div>

                {/* Upload zone */}
                <div className="max-w-lg mx-auto">
                  <UploadZone onUpload={handleUpload} uploading={uploading} />
                </div>

                {/* Supported formats */}
                <div className="flex flex-wrap justify-center gap-2">
                  {["PDF", "DOCX", "TXT", "MD", "CSV", "JSON"].map(ext => (
                    <Badge key={ext} variant="secondary" className="text-xs">.{ext.toLowerCase()}</Badge>
                  ))}
                </div>

                {/* Saved documents */}
                {loadingDocs ? (
                  <div className="flex justify-center py-8">
                    <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
                  </div>
                ) : documents.length > 0 ? (
                  <div>
                    <div className="flex items-center justify-between mb-4">
                      <h3 className="text-sm font-semibold">
                        Saved Documents
                        <span className="ml-2 text-xs font-normal text-muted-foreground">
                          ({documents.length})
                        </span>
                      </h3>
                      <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                        <HardDrive className="h-3.5 w-3.5 text-blue-500" />
                        Persisted in SQLite
                      </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                      {documents.map(doc => (
                        <DocumentCard
                          key={doc.session_id}
                          doc={doc}
                          onResume={() => openSession(doc.session_id)}
                          onDelete={() => handleDelete(doc.session_id)}
                          deleting={deletingId === doc.session_id}
                        />
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="text-center py-8 text-muted-foreground text-sm">
                    No saved documents yet. Upload one above to get started.
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ════════════════════ CHAT SCREEN ════════════════════ */}
          {screen === "chat" && (
            <div className="flex flex-col flex-1 min-h-0">

              {/* Scrollable messages */}
              <div className="flex-1 min-h-0 overflow-y-auto scroll-smooth
                              [&::-webkit-scrollbar]:w-1.5
                              [&::-webkit-scrollbar-track]:bg-transparent
                              [&::-webkit-scrollbar-thumb]:rounded-full
                              [&::-webkit-scrollbar-thumb]:bg-border
                              hover:[&::-webkit-scrollbar-thumb]:bg-muted-foreground/40">
                <div className="px-5 py-6 space-y-5 max-w-3xl mx-auto">
                  {messages.map(msg => <MessageBubble key={msg.id} msg={msg} />)}
                  {sending && <TypingIndicator />}
                  <div ref={bottomAnchorRef} className="h-px" />
                </div>
              </div>

              {/* Pinned input bar */}
              <div className="shrink-0 border-t border-border bg-card/80 backdrop-blur-sm px-4 py-3">
                <div className="max-w-3xl mx-auto">
                  <div className="flex items-center gap-2 rounded-xl border border-border bg-background shadow-sm
                                  focus-within:border-violet-500/60 focus-within:shadow-violet-500/10
                                  focus-within:shadow-md transition-all duration-200">
                    {/* Upload a different doc */}
                    <label className="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center
                                      rounded-l-xl text-muted-foreground hover:text-violet-500 transition-colors ml-0.5"
                      title="Upload a new document">
                      <Paperclip className="h-4 w-4" />
                      <input type="file" className="hidden"
                        accept=".pdf,.docx,.doc,.txt,.md,.csv,.json,.html"
                        onChange={e => e.target.files?.[0] && handleUpload(e.target.files[0])} />
                    </label>
                    <Input ref={inputRef} value={input}
                      onChange={e => setInput(e.target.value)}
                      onKeyDown={handleKeyDown}
                      placeholder="Ask anything about your document…"
                      className="flex-1 border-0 bg-transparent shadow-none focus-visible:ring-0 text-sm px-0 py-2.5"
                      disabled={sending} />
                    <Button size="icon" onClick={handleSend}
                      disabled={!input.trim() || sending}
                      className="h-8 w-8 shrink-0 mr-1 rounded-lg bg-gradient-to-br from-violet-600 to-indigo-600
                                 hover:from-violet-500 hover:to-indigo-500 shadow-md disabled:opacity-40">
                      {sending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                    </Button>
                  </div>
                  <p className="mt-1.5 text-center text-[10px] text-muted-foreground">
                    Enter to send · Shift+Enter for new line · 📎 to upload a new document
                  </p>
                </div>
              </div>

            </div>
          )}
        </div>
      </div>

      <Toaster richColors position="bottom-right" />
    </div>
  );
}